using System;
using System.Collections.Generic;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace KamenSerdtsa.Network
{
    // Prototype transport for the root namespace of the existing Socket.IO 4 / EIO 4 server.
    // Callbacks run on the receive task, NOT on Unity's main thread.
    public sealed class SocketPacket
    {
        public int Type { get; internal set; } // 2/5: event; 3/6: acknowledgement
        public long? AckId { get; internal set; }
        // Socket.IO JSON array, with placeholders for binary attachments.
        public string Json { get; internal set; }
        public IReadOnlyList<byte[]> Attachments { get; internal set; }
    }

    public sealed class SocketIoWebSocket : IDisposable
    {
        const int MaxMessageBytes = 16 * 1024 * 1024;
        const int MaxAttachments = 8;
        readonly ClientWebSocket socket = new ClientWebSocket();
        readonly SemaphoreSlim sendLock = new SemaphoreSlim(1, 1);
        readonly CancellationTokenSource lifetime = new CancellationTokenSource();
        readonly TaskCompletionSource<bool> connected = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        readonly string deviceId;
        Task receiveTask;
        SocketPacket pending;
        List<byte[]> pendingBytes;
        int expectedAttachments;
        bool opened;
        bool disposed;
        public event Action<SocketPacket> Packet;
        // Faulted when the server closes unexpectedly or a malformed packet arrives.
        public Task Completion => receiveTask;

        public SocketIoWebSocket(string deviceId = "")
        {
            if (deviceId == null || deviceId.Length > 64) throw new ArgumentException("Device id must be at most 64 characters.", nameof(deviceId));
            this.deviceId = deviceId;
            // These headers were used by the desktop shell to bypass interstitials
            // on common tunnels. WebSocket support at the tunnel is still required.
            socket.Options.SetRequestHeader("tuna-skip-browser-warning", "true");
            socket.Options.SetRequestHeader("ngrok-skip-browser-warning", "true");
            socket.Options.SetRequestHeader("bypass-tunnel-reminder", "true");
            socket.Options.SetRequestHeader("tunnl-skip-browser-warning", "true");
        }

        public static Uri Endpoint(string address)
        {
            var uri = new Uri(address, UriKind.Absolute);
            if ((uri.Scheme != "http" && uri.Scheme != "https" && uri.Scheme != "ws" && uri.Scheme != "wss") ||
                !string.IsNullOrEmpty(uri.UserInfo) || !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment))
                throw new ArgumentException("Server address must be HTTP(S) or WS(S), without credentials, query or fragment.", nameof(address));
            var builder = new UriBuilder(uri);
            builder.Scheme = uri.Scheme == "https" || uri.Scheme == "wss" ? "wss" : "ws";
            builder.Path = uri.AbsolutePath.TrimEnd('/') + "/socket.io/";
            builder.Query = "EIO=4&transport=websocket";
            return builder.Uri;
        }

        // Create a fresh instance for each connection. Cancellation aborts an unfinished open.
        public async Task OpenAsync(string address, CancellationToken cancellationToken)
        {
            if (opened || disposed) throw new InvalidOperationException("A transport instance can only be opened once.");
            opened = true;
            using (var linked = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, lifetime.Token))
            {
                try
                {
                    await socket.ConnectAsync(Endpoint(address), linked.Token).ConfigureAwait(false);
                    receiveTask = ReceiveLoopAsync();
                    var cancelled = Task.Delay(Timeout.Infinite, linked.Token);
                    if (await Task.WhenAny(connected.Task, cancelled).ConfigureAwait(false) != connected.Task)
                        linked.Token.ThrowIfCancellationRequested();
                    await connected.Task.ConfigureAwait(false);
                }
                catch { lifetime.Cancel(); socket.Abort(); throw; }
            }
        }

        // jsonPayload must be valid, safely serialised JSON. Never concatenate user input into it.
        // Optional ackId lets the caller correlate replies; this class does not retry commands.
        public Task EmitAsync(string name, string jsonPayload, long? ackId, CancellationToken cancellationToken)
        {
            if (!connected.Task.IsCompleted || connected.Task.IsFaulted || lifetime.IsCancellationRequested)
                throw new InvalidOperationException("Not connected.");
            if (string.IsNullOrEmpty(name) || jsonPayload == null) throw new ArgumentException("Event and JSON payload are required.");
            if (ackId < 0) throw new ArgumentOutOfRangeException(nameof(ackId));
            string id = ackId.HasValue ? ackId.Value.ToString(System.Globalization.CultureInfo.InvariantCulture) : "";
            return SendTextAsync("42" + id + "[" + Quote(name) + "," + jsonPayload + "]", cancellationToken);
        }

        internal static string Quote(string s)
        {
            var b = new StringBuilder("\"");
            foreach (char c in s)
            {
                if (c == '"' || c == '\\') b.Append('\\').Append(c);
                else if (c < 0x20) b.Append("\\u").Append(((int)c).ToString("x4"));
                else b.Append(c);
            }
            return b.Append('"').ToString();
        }

        async Task SendTextAsync(string text, CancellationToken ct)
        {
            byte[] data = Encoding.UTF8.GetBytes(text);
            if (data.Length > MaxMessageBytes) throw new InvalidDataException("Outgoing message too large.");
            using (var linked = CancellationTokenSource.CreateLinkedTokenSource(ct, lifetime.Token))
            {
                await sendLock.WaitAsync(linked.Token).ConfigureAwait(false);
                try { await socket.SendAsync(new ArraySegment<byte>(data), WebSocketMessageType.Text, true, linked.Token).ConfigureAwait(false); }
                finally { sendLock.Release(); }
            }
        }

        async Task ReceiveLoopAsync()
        {
            try
            {
                var buffer = new byte[8192];
                while (!lifetime.IsCancellationRequested)
                {
                    using (var data = new MemoryStream())
                    {
                        WebSocketReceiveResult result;
                        do
                        {
                            result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), lifetime.Token).ConfigureAwait(false);
                            if (result.MessageType == WebSocketMessageType.Close) throw new IOException("Server closed the connection.");
                            if (data.Length + result.Count > MaxMessageBytes) throw new InvalidDataException("Incoming message too large.");
                            data.Write(buffer, 0, result.Count);
                        } while (!result.EndOfMessage);
                        byte[] bytes = data.ToArray();
                        if (result.MessageType == WebSocketMessageType.Binary) HandleBinary(bytes);
                        else await HandleTextAsync(new UTF8Encoding(false, true).GetString(bytes)).ConfigureAwait(false);
                    }
                }
            }
            catch (Exception ex)
            {
                connected.TrySetException(ex);
                if (!lifetime.IsCancellationRequested) throw;
            }
            finally { lifetime.Cancel(); }
        }

        async Task HandleTextAsync(string frame)
        {
            if (frame.Length == 0) throw new InvalidDataException("Empty Engine.IO frame.");
            if (frame[0] == '2') { await SendTextAsync("3" + frame.Substring(1), lifetime.Token).ConfigureAwait(false); return; }
            if (frame[0] == '0') { await SendTextAsync("40{\"dev\":" + Quote(deviceId) + "}", lifetime.Token).ConfigureAwait(false); return; }
            if (frame[0] == '1') throw new IOException("Engine.IO closed.");
            if (frame[0] != '4' || frame.Length < 2) throw new InvalidDataException("Unsupported Engine.IO frame.");
            if (frame[1] == '0') { connected.TrySetResult(true); return; }
            if (frame[1] == '1') throw new IOException("Socket.IO disconnected.");
            if (frame[1] == '4') throw new IOException("Socket.IO connection rejected.");
            if (pending != null) throw new InvalidDataException("Socket.IO packet received before all binary attachments.");
            int type = frame[1] - '0';
            if (type != 2 && type != 3 && type != 5 && type != 6) throw new InvalidDataException("Unsupported Socket.IO packet type.");
            int pos = 2, attachments = 0;
            if (type == 5 || type == 6)
            {
                int start = pos;
                while (pos < frame.Length && char.IsDigit(frame[pos])) pos++;
                if (start == pos || pos >= frame.Length || frame[pos++] != '-' ||
                    !int.TryParse(frame.Substring(start, pos - start - 1), out attachments) || attachments < 1 || attachments > MaxAttachments)
                    throw new InvalidDataException("Invalid binary attachment count.");
            }
            if (pos < frame.Length && frame[pos] == '/') throw new InvalidDataException("Only the root namespace is supported.");
            int first = pos;
            while (pos < frame.Length && frame[pos] >= '0' && frame[pos] <= '9') pos++;
            long? ack = null;
            if (pos > first)
            {
                if (!long.TryParse(frame.Substring(first, pos - first), out long id)) throw new InvalidDataException("Invalid ack ID.");
                ack = id;
            }
            if (pos >= frame.Length || frame[pos] != '[') throw new InvalidDataException("Expected Socket.IO JSON array.");
            var packet = new SocketPacket { Type = type, AckId = ack, Json = frame.Substring(pos), Attachments = Array.Empty<byte[]>() };
            if (attachments == 0) Packet?.Invoke(packet);
            else { pending = packet; pendingBytes = new List<byte[]>(attachments); expectedAttachments = attachments; }
        }

        void HandleBinary(byte[] bytes)
        {
            if (pending == null) throw new InvalidDataException("Unexpected binary attachment.");
            pendingBytes.Add(bytes);
            if (pendingBytes.Count == expectedAttachments)
            {
                var complete = pending;
                complete.Attachments = pendingBytes.ToArray();
                pending = null; pendingBytes = null; expectedAttachments = 0;
                Packet?.Invoke(complete);
            }
        }

        public async Task StopAsync()
        {
            lifetime.Cancel(); socket.Abort();
            if (receiveTask != null) try { await receiveTask.ConfigureAwait(false); } catch (Exception) { /* inspect Completion for unexpected faults */ }
        }
        public void Dispose()
        {
            if (disposed) return;
            disposed = true; lifetime.Cancel(); socket.Abort(); socket.Dispose();
            // Do not dispose lifetime/sendLock: in-flight async operations may still use them.
        }
    }
}
