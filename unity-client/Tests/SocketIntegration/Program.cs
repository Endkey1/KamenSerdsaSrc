using System;
using System.Collections.Generic;
using System.Net.Http;
using System.IO;
using KamenSerdtsa.Updates;
using KamenSerdtsa.UI;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using KamenSerdtsa.Network;
using KamenSerdtsa.Input;

static class Program
{
    static void Check(bool ok, string message) { if (!ok) throw new Exception(message); }
    static bool IsEvent(SocketPacket p, string name)
    {
        if (p.Type != 2 && p.Type != 5) return false;
        using (var json = JsonDocument.Parse(p.Json)) return json.RootElement[0].GetString() == name;
    }
    sealed class Inbox
    {
        readonly List<SocketPacket> packets = new List<SocketPacket>();
        public void Add(SocketPacket p) { lock (packets) packets.Add(p); }
        public async Task<SocketPacket> Take(Func<SocketPacket, bool> predicate, CancellationToken token)
        {
            while (true)
            {
                token.ThrowIfCancellationRequested();
                lock (packets)
                {
                    int i = packets.FindIndex(p => predicate(p));
                    if (i >= 0) { var p = packets[i]; packets.RemoveAt(i); return p; }
                }
                await Task.Delay(10, token);
            }
        }
    }
    static async Task Run(string address)
    {
        var endpoint = SocketIoWebSocket.Endpoint("https://example.invalid/gateway");
        Check(endpoint.Scheme == "wss" && endpoint.Host == "example.invalid" && endpoint.AbsolutePath == "/gateway/socket.io/" && endpoint.Query == "?EIO=4&transport=websocket", "HTTPS endpoint");
        bool rejected = false;
        try { SocketIoWebSocket.Endpoint("https://name:password@example.invalid/"); } catch (ArgumentException) { rejected = true; }
        Check(rejected, "address with credentials should be rejected");
        using (var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60)))
        using (var first = new SocketIoWebSocket("integration-device"))
        using (var http = new HttpClient())
        {
            var ct = timeout.Token;
            var inbox = new Inbox(); first.Packet += inbox.Add;
            await first.OpenAsync(address, ct);
            string name = "U" + Guid.NewGuid().ToString("N").Substring(0, 10);
            const string pass = "local-test-only";
            string registration = JsonSerializer.Serialize(new { name, pass, color = "#3b7dd8" });
            await first.EmitAsync("auth:register", registration, 1, ct);
            var ack = await inbox.Take(p => p.Type == 3 && p.AckId == 1, ct);
            using (var j = JsonDocument.Parse(ack.Json)) Check(j.RootElement[0].GetProperty("ok").GetBoolean(), "registration failed");
            var auth = await inbox.Take(p => IsEvent(p, "auth:ok"), ct);
            using (var j = JsonDocument.Parse(auth.Json)) Check(j.RootElement[1].GetProperty("name").GetString() == name, "auth:ok name");
            var init = await inbox.Take(p => IsEvent(p, "init"), ct);
            using (var j = JsonDocument.Parse(init.Json))
            {
                var data = j.RootElement[1];
                Check(data.GetProperty("me").GetProperty("name").GetString() == name, "initial snapshot");
                Check(data.TryGetProperty("units", out _) && data.TryGetProperty("buildings", out _), "missing snapshot lists");
            }
            string headers = await Dev(http, address, "const s=[...game.sockets.values()][0]; return ['tuna-skip-browser-warning','ngrok-skip-browser-warning','bypass-tunnel-reminder','tunnl-skip-browser-warning'].every(k=>s.handshake.headers[k]==='true');", ct);
            using (var j = JsonDocument.Parse(headers)) Check(j.RootElement.GetProperty("r").GetBoolean(), "tunnel headers");
            await first.EmitAsync("net:ping", "{\"marker\":123}", 2, ct);
            var ping = await inbox.Take(p => p.Type == 3 && p.AckId == 2, ct);
            using (var j = JsonDocument.Parse(ping.Json)) Check(j.RootElement[0].GetProperty("t").GetProperty("marker").GetInt32() == 123, "ping ack");
            // Local-only test hook: encode a unit using the real Game encoder and
            // deliver the actual Socket.IO binary event to the authenticated client.
            string dev = "const u={id:3456789012,x:42.5,z:19.25,y:-3.5,elevated:true,rot:-1.25,st:7,hp:99,maxHp:100,bagN:14}; game.encodeUnit(u); for(const s of game.sockets.values()) s.emit('s',{b:Buffer.from(u._enc),c:[],t:game.time}); return true;";
            using (var content = new StringContent(dev, Encoding.UTF8, "text/plain"))
            using (var response = await http.PostAsync(address.TrimEnd('/') + "/__dev", content, ct))
                Check(response.IsSuccessStatusCode, "local dev hook failed");
            var state = await inbox.Take(p => {
                if (p.Type != 5 || p.Attachments.Count != 1 || !IsEvent(p, "s")) return false;
                var decoded = UnitStateCodec.Decode(p.Attachments[0], 0, p.Attachments[0].Length);
                foreach (var unit in decoded) if (unit.Id == 3456789012U) return true;
                return false;
            }, ct);
            using (var j = JsonDocument.Parse(state.Json))
            {
                var placeholder = j.RootElement[1].GetProperty("b");
                Check(placeholder.GetProperty("_placeholder").GetBoolean() && placeholder.GetProperty("num").GetInt32() == 0, "binary placeholder");
            }
            var u = UnitStateCodec.Decode(state.Attachments[0], 0, state.Attachments[0].Length)[0];
            Check(u.Id == 3456789012U && u.X == 42.5 && u.Z == 19.25 && u.Y == -3.5 && u.Rotation == -1.25 && u.State == 7 && u.Health(100) == 99 && u.BagCount == 14, "binary state decoding");
            if (Environment.GetEnvironmentVariable("CHECK_HEARTBEAT") == "1")
            {
                // Engine.IO sends its first heartbeat after about 25 seconds by default.
                await Task.Delay(TimeSpan.FromSeconds(27), ct);
                await first.EmitAsync("net:ping", "{\"marker\":456}", 4, ct);
                var afterHeartbeat = await inbox.Take(p => p.Type == 3 && p.AckId == 4, ct);
                using (var j = JsonDocument.Parse(afterHeartbeat.Json)) Check(j.RootElement[0].GetProperty("t").GetProperty("marker").GetInt32() == 456, "heartbeat");
                Console.WriteLine("OK: connection survived Engine.IO heartbeat");
            }
            await first.StopAsync();
            // Explicit reconnect using a fresh transport and the existing password.
            using (var second = new SocketIoWebSocket("integration-device"))
            {
                var inbox2 = new Inbox(); second.Packet += inbox2.Add;
                await second.OpenAsync(address, ct);
                await second.EmitAsync("auth:login", JsonSerializer.Serialize(new { name, pass = "wrong-test-password" }), 5, ct);
                var wrong = await inbox2.Take(p => p.Type == 3 && p.AckId == 5, ct);
                using (var j = JsonDocument.Parse(wrong.Json)) Check(!j.RootElement[0].GetProperty("ok").GetBoolean(), "invalid password should be rejected");
                await second.EmitAsync("auth:login", JsonSerializer.Serialize(new { name, pass }), 3, ct);
                var login = await inbox2.Take(p => p.Type == 3 && p.AckId == 3, ct);
                using (var j = JsonDocument.Parse(login.Json)) Check(j.RootElement[0].GetProperty("ok").GetBoolean(), "login after reconnect");
                await inbox2.Take(p => IsEvent(p, "init"), ct);
                await second.StopAsync();
            }
            Console.WriteLine("OK: registration, snapshot, command ack, binary state and login after reconnect");
        }
    }
    static async Task<string> Dev(HttpClient http, string address, string code, CancellationToken ct)
    {
        using (var content = new StringContent(code, Encoding.UTF8, "text/plain"))
        using (var response = await http.PostAsync(address.TrimEnd('/') + "/__dev", content, ct))
        {
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadAsStringAsync();
        }
    }
    static async Task WaitUntil(Func<bool> predicate, CancellationToken ct)
    {
        while (!predicate()) { ct.ThrowIfCancellationRequested(); await Task.Delay(10, ct); }
    }
    static void TestEnvelopes()
    {
        Check(SessionJson.EventName("[ \"in\\u0069t\" , {}]") == "init", "escaped event name");
        Check(SessionJson.AuthReply("[ { \"extra\": {\"array\":[1,\"true\",false]}, \"ok\":true } ]") == SessionJson.AuthResult.Success, "auth field order");
        Check(SessionJson.AuthReply("[{\"ok\":false}]") == SessionJson.AuthResult.Rejected, "invalid token");
        Check(SessionJson.AuthReply("[{\"ok\":false,\"err\":\"rate limit\"}]") == SessionJson.AuthResult.Retry, "transient auth");
        Check(SessionJson.AuthReply("[{\"err\":\"banned\",\"ok\":false,\"banned\":true}]") == SessionJson.AuthResult.Rejected, "ban");
        bool malformed = false;
        try { SessionJson.AuthReply("[{\"ok\":true,\"ok\":false}]"); } catch (FormatException) { malformed = true; }
        Check(malformed, "duplicate auth status");
    }
    static async Task TestStaging(string address, HttpClient http, CancellationToken ct)
    {
        var entries = new List<ClientFile>();
        using (var doc = JsonDocument.Parse(await http.GetStringAsync(address + "/__client/manifest")))
        {
            Check(doc.RootElement.GetProperty("v").GetInt32() == 1, "manifest version");
            foreach (var file in doc.RootElement.GetProperty("files").EnumerateObject())
                entries.Add(new ClientFile(file.Name, file.Value[0].GetString(), file.Value[1].GetInt64()));
        }
        string root = Path.Combine(Path.GetTempPath(), "kamen-update-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            string stage = await ClientUpdateStager.StageAsync(root, entries, (path, token) => http.GetStreamAsync(address + "/__client/file?p=" + Uri.EscapeDataString(path)), ct);
            Check(File.Exists(Path.Combine(stage, "index.html")), "staged index");
            Check(Directory.GetFiles(stage, "*", SearchOption.AllDirectories).Length == entries.Count, "all manifest files staged");
            Directory.Delete(stage, true);
            bool rejected = false;
            try { await ClientUpdateStager.StageAsync(root, new[] { new ClientFile("/index.html", new string('0', 40), 1) }, (path, token) => Task.FromResult<Stream>(new MemoryStream(new byte[] { 1 })), ct); }
            catch (InvalidDataException) { rejected = true; }
            Check(rejected && Directory.GetDirectories(root).Length == 0, "corrupt staging cleanup");
            foreach (string bad in new[] { "/../secret", "/CON.txt", "/x\\\\evil", "/dev/a", "/x:evil", "/x./z", "//host/file" })
            { rejected = false; try { ClientUpdateStager.ValidatePath(bad); } catch (InvalidDataException) { rejected = true; } Check(rejected, "bad path " + bad); }
            Console.WriteLine("OK: staged " + entries.Count + " actual server manifest files; corruption and unsafe paths rejected");
        }
        finally { if (Directory.Exists(root)) Directory.Delete(root, true); }
    }
    static async Task RunRecovery(string address)
    {
        TestEnvelopes();
        using (var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25)))
        using (var http = new HttpClient())
        {
            var ct = timeout.Token;
            await TestStaging(address, http, ct);
            string name = "R" + Guid.NewGuid().ToString("N").Substring(0, 10), token;
            using (var first = new SocketIoWebSocket("recovery-test"))
            {
                var inbox = new Inbox(); first.Packet += inbox.Add;
                await first.OpenAsync(address, ct);
                await first.EmitAsync("auth:register", JsonSerializer.Serialize(new { name, pass = "test-only", color = "#3b7dd8" }), 9, ct);
                var auth = await inbox.Take(p => IsEvent(p, "auth:ok"), ct);
                using (var j = JsonDocument.Parse(auth.Json)) token = j.RootElement[1].GetProperty("token").GetString();
                var ack = await inbox.Take(p => p.Type == 3 && p.AckId == 9, ct);
                using (var j = JsonDocument.Parse(ack.Json)) Check(j.RootElement[0].GetProperty("ok").GetBoolean(), "recovery registration");
                await first.StopAsync();
            }
            using (var session = new RecoveringSession(address, token, "recovery-test", responseTimeout: TimeSpan.FromSeconds(2), retryDelay: TimeSpan.FromMilliseconds(100)))
            {
                bool notReady = false;
                try { await session.SendCommandAsync("net:ping", "{}", ct); } catch (InvalidOperationException) { notReady = true; }
                Check(notReady, "offline command must not be sent");
                var states = new List<(SessionState, int)>(); var inits = new HashSet<int>();
                session.StateChanged += (state, gen) => { lock (states) states.Add((state, gen)); };
                session.Packet += (packet, gen) => { if (IsEvent(packet, "init")) lock (states) inits.Add(gen); };
                var running = session.RunAsync(ct);
                await WaitUntil(() => { lock (states) return states.Exists(x => x.Item1 == SessionState.Ready && x.Item2 == 1); }, ct);
                lock (states) Check(inits.Contains(1), "ready before init");
                var ping = await session.SendCommandAsync("net:ping", "{\"n\":987}", ct);
                using (var j = JsonDocument.Parse(ping.Json)) Check(j.RootElement[0].GetProperty("t").GetProperty("n").GetInt32() == 987, "recovery command ack");
                // Test actual server actions with an isolated unit, not just JSON serialization.
                string created = await Dev(http, address, "const p=game.players.get([...game.sockets.keys()][0]); const u=game.spawnUnit(p,'normal',1344,1344); game._unityTestUnit=u.id; return {id:u.id,x:u.x,z:u.z};", ct);
                uint unit; double x, z;
                using (var j = JsonDocument.Parse(created)) { var u = j.RootElement.GetProperty("r"); unit = u.GetProperty("id").GetUInt32(); x = u.GetProperty("x").GetDouble(); z = u.GetProperty("z").GetDouble(); }
                var bridge = new UiCommandBridge(session);
                var move = await bridge.Move(new[] { unit }, x + 15, z + 15, false, ct);
                using (var j = JsonDocument.Parse(move.Json)) Check(j.RootElement[0].GetProperty("ok").GetBoolean(), "move ack");
                var taskState = await Dev(http, address, "return game.units.get(game._unityTestUnit).task.type;", ct);
                using (var j = JsonDocument.Parse(taskState)) Check(j.RootElement.GetProperty("r").GetString() == "move", "server move task");
                var stop = await GameCommands.Stop(new[] { unit }).SendAsync(session, ct);
                using (var j = JsonDocument.Parse(stop.Json)) Check(j.RootElement[0].GetProperty("ok").GetBoolean(), "stop ack");
                taskState = await Dev(http, address, "return game.units.get(game._unityTestUnit).task.type;", ct);
                using (var j = JsonDocument.Parse(taskState)) Check(j.RootElement.GetProperty("r").GetString() == "idle", "server stop task");
                // The test-only handler increments once, then drops the transport before acknowledging.
                await Dev(http, address, "game._unityDropCount=0; for(const s of game.sockets.values()) s.on('integration:drop',()=>{game._unityDropCount++; setTimeout(()=>s.conn.close(),25)}); return true;", ct);
                bool unknown = false;
                try { await session.SendCommandAsync("integration:drop", "{}", ct); }
                catch (CommandOutcomeUnknownException) { unknown = true; }
                Check(unknown, "unacknowledged command must have unknown outcome");
                await WaitUntil(() => { lock (states) return states.Exists(x => x.Item1 == SessionState.Ready && x.Item2 >= 2); }, ct);
                lock (states) Check(inits.Contains(2), "reconnect ready without a fresh init");
                var count = await Dev(http, address, "return game._unityDropCount", ct);
                using (var j = JsonDocument.Parse(count)) Check(j.RootElement.GetProperty("r").GetInt32() == 1, "command must not be replayed");
                unknown = false;
                try { await session.SendCommandAsync("integration:no-ack", "{}", ct); }
                catch (CommandOutcomeUnknownException) { unknown = true; }
                Check(unknown, "missing ack should time out as unknown");
                await Dev(http, address, "for(const s of game.sockets.values()){s.emit('kicked','test'); s.disconnect(true)} return true;", ct);
                await running;
                Check(session.State == SessionState.Kicked, "kicked client must not reconnect");
            }
            using (var cancellation = new CancellationTokenSource())
            using (var active = new RecoveringSession(address, token, retryDelay: TimeSpan.FromMilliseconds(100)))
            {
                var task = active.RunAsync(cancellation.Token);
                await WaitUntil(() => active.State == SessionState.Ready, ct);
                cancellation.Cancel();
                await task;
                Check(active.State == SessionState.Stopped, "cancelling an active session must stop it");
            }
            using (var invalid = new RecoveringSession(address, "invalid-local-test-token", responseTimeout: TimeSpan.FromSeconds(2), retryDelay: TimeSpan.FromMilliseconds(100)))
            {
                await invalid.RunAsync(ct);
                Check(invalid.State == SessionState.AuthenticationRejected, "invalid token must stop reconnecting");
            }
            // Unavailable server: observe retry, then stop promptly without reconnecting again.
            var listener = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
            listener.Start(); int unusedPort = ((System.Net.IPEndPoint)listener.LocalEndpoint).Port; listener.Stop();
            using (var offline = new RecoveringSession("http://127.0.0.1:" + unusedPort, token, connectTimeout: TimeSpan.FromSeconds(1), retryDelay: TimeSpan.FromMilliseconds(100)))
            {
                int retries = 0;
                offline.StateChanged += (state, gen) => { if (state == SessionState.Retrying) Interlocked.Increment(ref retries); };
                var task = offline.RunAsync(ct);
                await WaitUntil(() => Volatile.Read(ref retries) > 0, ct);
                await offline.StopAsync(); await task;
                Check(offline.State == SessionState.Stopped, "stopped offline session");
            }
            Console.WriteLine("OK: auto reconnect, token reauthentication, fresh init, command ambiguity, no replay, kick and rejected token");
        }
    }
    static int Main(string[] args)
    {
        try { Run(args[0]).GetAwaiter().GetResult(); RunRecovery(args[0]).GetAwaiter().GetResult(); return 0; }
        catch (Exception e) { Console.Error.WriteLine(e); return 1; }
    }
}
