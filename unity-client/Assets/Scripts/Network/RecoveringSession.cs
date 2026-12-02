using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace KamenSerdtsa.Network
{
    public enum SessionState { Connecting, Authenticating, Ready, Retrying, AuthenticationRejected, Kicked, Stopped }
    public sealed class CommandOutcomeUnknownException : Exception
    {
        public CommandOutcomeUnknownException(string message, Exception inner = null) : base(message, inner) { }
    }

    // WebSocket-only recovery, using the existing server's auth:token and a fresh init.
    // A session token must already have been obtained by login/registration; it is
    // held in memory only. Socket.IO connection-state-recovery is not used.
    public sealed class RecoveringSession : IDisposable
    {
        readonly string address, token, deviceId;
        readonly TimeSpan connectTimeout, responseTimeout, retryDelay;
        readonly CancellationTokenSource stop = new CancellationTokenSource();
        readonly object gate = new object();
        readonly Dictionary<long, TaskCompletionSource<SocketPacket>> pending = new Dictionary<long, TaskCompletionSource<SocketPacket>>();
        SocketIoWebSocket current;
        SessionState state = SessionState.Stopped;
        long nextAck;
        bool started, disposed;
        int generation;
        // Callbacks are on background threads and MUST NOT touch Unity objects.
        // On every init the application must replace old world state, not merge it.
        public event Action<SessionState, int> StateChanged;
        public event Action<SocketPacket, int> Packet;
        public SessionState State { get { lock (gate) return state; } }

        public RecoveringSession(string address, string token, string deviceId = "", TimeSpan? connectTimeout = null, TimeSpan? responseTimeout = null, TimeSpan? retryDelay = null)
        {
            SocketIoWebSocket.Endpoint(address); // validate once; credentials in URLs are forbidden
            if (string.IsNullOrEmpty(token)) throw new ArgumentException("An existing session token is required.", nameof(token));
            if (deviceId == null || deviceId.Length > 64) throw new ArgumentException("Device id must be at most 64 characters.", nameof(deviceId));
            this.address = address; this.token = token; this.deviceId = deviceId;
            this.connectTimeout = connectTimeout ?? TimeSpan.FromSeconds(10);
            this.responseTimeout = responseTimeout ?? TimeSpan.FromSeconds(8);
            this.retryDelay = retryDelay ?? TimeSpan.FromSeconds(1);
            if (this.connectTimeout <= TimeSpan.Zero || this.responseTimeout <= TimeSpan.Zero || this.retryDelay <= TimeSpan.Zero)
                throw new ArgumentOutOfRangeException("Timeouts must be positive.");
        }
        void Change(SessionState value, int gen)
        {
            lock (gate) state = value;
            StateChanged?.Invoke(value, gen);
        }
        void FailPending()
        {
            List<TaskCompletionSource<SocketPacket>> old;
            lock (gate) { old = new List<TaskCompletionSource<SocketPacket>>(pending.Values); pending.Clear(); }
            foreach (var item in old) item.TrySetException(new CommandOutcomeUnknownException("Connection lost: the server may have executed the command. Do not blindly resend it."));
        }
        static TaskCompletionSource<T> Signal<T>() => new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        static async Task<T> Wait<T>(Task<T> wanted, Task disconnected, Task kicked, TimeSpan timeout, CancellationToken ct)
        {
            var delay = Task.Delay(timeout, ct);
            var done = await Task.WhenAny(wanted, disconnected, kicked, delay).ConfigureAwait(false);
            ct.ThrowIfCancellationRequested();
            // Server can send kicked immediately before closing; never reconnect that session.
            if (kicked.IsCompleted) throw new KickedException();
            if (done == wanted) return await wanted.ConfigureAwait(false);
            if (done == disconnected) { await disconnected.ConfigureAwait(false); throw new IOException("Connection closed."); }
            throw new TimeoutException("Server response timed out.");
        }
        sealed class KickedException : Exception { }

        // Run once until cancellation, rejected token, or kicked. The caller owns the task.
        public async Task RunAsync(CancellationToken cancellationToken)
        {
            lock (gate) { if (started || disposed) throw new InvalidOperationException("Session can only run once."); started = true; }
            using (var linked = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, stop.Token))
            {
                var ct = linked.Token;
                try
                {
                    int failures = 0;
                    while (!ct.IsCancellationRequested)
                    {
                        int gen = ++generation;
                        bool terminal = false;
                        long readyAt = 0;
                        var auth = Signal<SessionJson.AuthResult>(); var initial = Signal<bool>(); var kicked = Signal<bool>();
                        using (var socket = new SocketIoWebSocket(deviceId))
                        {
                            lock (gate) current = socket;
                            socket.Packet += packet => {
                                if ((packet.Type == 3 || packet.Type == 6) && packet.AckId.HasValue)
                                {
                                    if (packet.AckId.Value == 0)
                                    {
                                        try { auth.TrySetResult(SessionJson.AuthReply(packet.Json)); }
                                        catch (Exception e) { auth.TrySetException(e); }
                                    }
                                    else
                                    {
                                        TaskCompletionSource<SocketPacket> result = null;
                                        lock (gate) { if (pending.TryGetValue(packet.AckId.Value, out result)) pending.Remove(packet.AckId.Value); }
                                        result?.TrySetResult(packet);
                                    }
                                }
                                if (packet.Type == 2 || packet.Type == 5)
                                {
                                    string name = SessionJson.EventName(packet.Json);
                                    if (name == "kicked") kicked.TrySetResult(true);
                                    // Forward init before marking it complete, so callers can queue the full snapshot.
                                    Packet?.Invoke(packet, gen);
                                    if (name == "init") initial.TrySetResult(true);
                                }
                            };
                            try
                            {
                                Change(SessionState.Connecting, gen);
                                using (var connectionTimeout = CancellationTokenSource.CreateLinkedTokenSource(ct))
                                {
                                    connectionTimeout.CancelAfter(connectTimeout);
                                    await socket.OpenAsync(address, connectionTimeout.Token).ConfigureAwait(false);
                                }
                                Change(SessionState.Authenticating, gen);
                                await socket.EmitAsync("auth:token", "{\"token\":" + SocketIoWebSocket.Quote(token) + "}", 0, ct).ConfigureAwait(false);
                                var result = await Wait(auth.Task, socket.Completion, kicked.Task, responseTimeout, ct).ConfigureAwait(false);
                                if (result == SessionJson.AuthResult.Rejected) { Change(SessionState.AuthenticationRejected, gen); terminal = true; }
                                else if (result == SessionJson.AuthResult.Retry) throw new IOException("Temporary authentication failure.");
                                else
                                {
                                    await Wait(initial.Task, socket.Completion, kicked.Task, responseTimeout, ct).ConfigureAwait(false);
                                    lock (gate) state = SessionState.Ready;
                                    readyAt = System.Diagnostics.Stopwatch.GetTimestamp();
                                    StateChanged?.Invoke(SessionState.Ready, gen);
                                    await Task.WhenAny(socket.Completion, kicked.Task, Task.Delay(Timeout.Infinite, ct)).ConfigureAwait(false);
                                    ct.ThrowIfCancellationRequested();
                                    if (kicked.Task.IsCompleted) throw new KickedException();
                                    await socket.Completion.ConfigureAwait(false);
                                }
                            }
                            catch (KickedException) { Change(SessionState.Kicked, gen); terminal = true; }
                            catch (OperationCanceledException) { if (ct.IsCancellationRequested) break; }
                            catch (Exception) { if (ct.IsCancellationRequested) break; }
                            finally
                            {
                                lock (gate) { if (current == socket) current = null; if (!terminal) state = SessionState.Retrying; }
                                FailPending();
                                await socket.StopAsync().ConfigureAwait(false);
                            }
                        }
                        if (terminal) return;
                        ct.ThrowIfCancellationRequested();
                        Change(SessionState.Retrying, gen);
                        if (readyAt != 0 && (System.Diagnostics.Stopwatch.GetTimestamp() - readyAt) / (double)System.Diagnostics.Stopwatch.Frequency >= 30) failures = 0;
                        double factor = Math.Pow(2, Math.Min(failures++, 5));
                        double jitter = 0.8 + new Random().NextDouble() * 0.4;
                        var delay = TimeSpan.FromMilliseconds(Math.Min(30000, retryDelay.TotalMilliseconds * factor * jitter));
                        await Task.Delay(delay, ct).ConfigureAwait(false);
                    }
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
                finally { lock (gate) current = null; FailPending(); if (ct.IsCancellationRequested) Change(SessionState.Stopped, generation); }
            }
        }

        // Never queues or retries commands. A timeout/disconnect after starting a
        // send is ambiguous: the server might have executed it without replying.
        public async Task<SocketPacket> SendCommandAsync(string name, string jsonPayload, CancellationToken cancellationToken)
        {
            SocketIoWebSocket socket; long id; var response = Signal<SocketPacket>();
            lock (gate)
            {
                if (state != SessionState.Ready || current == null) throw new InvalidOperationException("Session is not ready; command not sent.");
                socket = current; id = ++nextAck; pending.Add(id, response);
            }
            try
            {
                try { await socket.EmitAsync(name, jsonPayload, id, cancellationToken).ConfigureAwait(false); }
                catch (Exception e) { throw new CommandOutcomeUnknownException("Send failed; the command may have reached the server.", e); }
                var delay = Task.Delay(responseTimeout, cancellationToken);
                if (await Task.WhenAny(response.Task, delay).ConfigureAwait(false) != response.Task)
                    throw new CommandOutcomeUnknownException("Command response timed out or was cancelled; the server may have executed it.");
                return await response.Task.ConfigureAwait(false);
            }
            finally { lock (gate) pending.Remove(id); }
        }
        public async Task StopAsync()
        {
            stop.Cancel(); SocketIoWebSocket socket; lock (gate) socket = current;
            if (socket != null) await socket.StopAsync().ConfigureAwait(false);
        }
        public void Dispose() { if (disposed) return; disposed = true; stop.Cancel(); lock (gate) current?.Dispose(); }
    }
}
