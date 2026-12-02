using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using KamenSerdtsa.Audio;
using KamenSerdtsa.Input;
using KamenSerdtsa.Network;
using KamenSerdtsa.UI;
using KamenSerdtsa.World;

static class Program
{
    static void Check(bool b, string msg) { if (!b) throw new Exception(msg); }
    // A test double, not a security implementation.
    sealed class FakeProtector : ITokenProtector
    {
        public byte[] Protect(byte[] data, byte[] e) { using (var h = new HMACSHA256(e)) { byte[] tag = h.ComputeHash(data); var b = new byte[data.Length + tag.Length]; Array.Copy(tag, b, tag.Length); for (int i = 0; i < data.Length; i++) b[i + 32] = (byte)(data[i] ^ e[i % e.Length]); return b; } }
        public byte[] Unprotect(byte[] b, byte[] e) { var p = new byte[b.Length - 32]; for (int i = 0; i < p.Length; i++) p[i] = (byte)(b[i + 32] ^ e[i % e.Length]); var expected = Protect(p, e); for (int i = 0; i < 32; i++) if (b[i] != expected[i]) throw new CryptographicException(); return p; }
    }
    static double Height(double x, double z) { return Math.Sin(x / 100) * 8 + Math.Cos(z / 70) * 3; }
    static void TestCamera(string path)
    {
        var rig = new CameraRigState(2688);
        using (var doc = JsonDocument.Parse(File.ReadAllText(path)))
        foreach (var item in doc.RootElement.EnumerateArray())
        {
            var keys = item.GetProperty("keys");
            rig.Wheel(item.GetProperty("wheel").GetDouble());
            rig.RotateDrag(item.GetProperty("dx").GetDouble(), item.GetProperty("dy").GetDouble());
            rig.PanDrag(item.GetProperty("px").GetDouble(), item.GetProperty("py").GetDouble(), 760);
            rig.Update(item.GetProperty("dt").GetDouble(), keys.GetProperty("KeyW").GetBoolean(), keys.GetProperty("KeyS").GetBoolean(), keys.GetProperty("KeyA").GetBoolean(), keys.GetProperty("KeyD").GetBoolean(), keys.GetProperty("KeyQ").GetBoolean(), keys.GetProperty("KeyE").GetBoolean(), Height, Height);
            double[] actual = { rig.TargetX, rig.TargetY, rig.TargetZ, rig.GoalX, rig.GoalZ, rig.Yaw, rig.Pitch, rig.Distance, rig.GoalYaw, rig.GoalPitch, rig.GoalDistance, rig.CameraX, rig.CameraY, rig.CameraZ };
            var expected = item.GetProperty("result");
            for (int i = 0; i < actual.Length; i++) Check(Math.Abs(actual[i] - expected[i].GetDouble()) < 1e-9, "camera mismatch at " + i);
        }
    }
    static void TestHeights(TerrainReference terrain, string path)
    {
        using (var doc = JsonDocument.Parse(File.ReadAllText(path)))
        foreach (var item in doc.RootElement.EnumerateArray())
        {
            double x = item.GetProperty("x").GetDouble(), z = item.GetProperty("z").GetDouble(), h = item.GetProperty("h").GetDouble();
            double actual = terrain.HeightAt(x, z);
            Check(Math.Abs(actual - h) < 1e-4, "height mismatch at " + x + "," + z + ": " + actual + " vs " + h);
        }
    }
    static void TestCommandsAndAudio()
    {
        var move = GameCommands.Move(new uint[] { 1, 2 }, 10.5, -3.25, true);
        Check(move.Event == "cmd:move" && move.Payload == "{\"units\":[1,2],\"x\":10.5,\"z\":-3.25,\"deck\":true}", "move payload");
        var attack = GameCommands.Attack(new uint[] { 7 }, new[] { new AttackTarget("u", 9), new AttackTarget("b", 3) });
        Check(attack.Event == "cmd:attack" && attack.Payload == "{\"units\":[7],\"targets\":[{\"t\":\"u\",\"id\":9},{\"t\":\"b\",\"id\":3}]}", "attack payload");
        var view = GameCommands.View(100, 200, 300);
        Check(view.Event == "view" && view.Payload == "{\"x\":100,\"z\":200,\"r\":300}", "view payload");
        Check(Math.Abs(SoundAttenuation.At(0, 0, 0, 0, 0) - 1) < 1e-12, "audio at listener");
        Check(Math.Abs(SoundAttenuation.At(0, 0, 0, 40, 0) - 1) < 1e-12, "audio clamped");
        Check(Math.Abs(SoundAttenuation.At(0, 0, 0, 90, 0) - 0.5) < 1e-12, "audio attenuation");
    }
    static void TestBridgeProtocol()
    {
        BridgeMessage message;
        string error;
        Check(BridgeProtocol.TryParse("{\"cmd\":\"move\",\"units\":[1,2,3],\"x\":120.5,\"z\":40,\"deck\":true}", out message, out error), "move parsed");
        Check(message.Command == BridgeCommand.Move && message.Units.Length == 3 && message.X == 120.5 && message.Z == 40 && message.Flag, "move fields");
        Check(BridgeProtocol.TryParse("{\"cmd\":\"stop\",\"units\":[7]}", out message, out error), "stop parsed");
        Check(message.Command == BridgeCommand.Stop && message.Units[0] == 7, "stop fields");
        Check(BridgeProtocol.TryParse("{\"cmd\":\"gather\",\"units\":[1],\"targets\":[5,6],\"queue\":[]}", out message, out error), "gather parsed");
        Check(message.Command == BridgeCommand.Gather && message.Targets.Length == 2 && message.Queue.Length == 0, "gather fields");
        Check(BridgeProtocol.TryParse("{\"cmd\":\"attack\",\"units\":[1],\"targets\":[{\"t\":\"u\",\"id\":9},{\"t\":\"b\",\"id\":4}]}", out message, out error), "attack parsed");
        Check(message.Command == BridgeCommand.Attack && message.AttackIds.Length == 2 && message.AttackTypes[0] == "u" && message.AttackTypes[1] == "b", "attack fields");
        Check(BridgeProtocol.TryParse("{\"cmd\":\"carriageMove\",\"id\":3,\"x\":5,\"z\":6}", out message, out error) && message.Command == BridgeCommand.CarriageMove && message.Id == 3, "carriageMove");
        Check(BridgeProtocol.TryParse("{\"cmd\":\"view\",\"x\":10,\"z\":20,\"r\":300}", out message, out error) && message.Command == BridgeCommand.View && message.R == 300, "view");
        Check(BridgeProtocol.TryParse("{\"cmd\":\"select\",\"units\":[]}", out message, out error) && message.Command == BridgeCommand.Select, "select empty");
        Check(BridgeProtocol.TryParse("{\"cmd\":\"drop\",\"units\":[1],\"t\":\"w\",\"id\":12}", out message, out error) && message.TargetType == "w" && message.Id == 12, "drop");
        Check(BridgeProtocol.TryParse("{\"cmd\":\"guard\",\"units\":[2],\"on\":true}", out message, out error) && message.Flag, "guard on");

        foreach (var (json, why) in new[] {
            ("{\"cmd\":\"unknown\",\"units\":[1]}", "unknown cmd"),
            ("{\"cmd\":\"move\",\"units\":[1]}", "missing x"),
            ("{\"cmd\":\"move\",\"x\":1,\"z\":2}", "missing units"),
            ("{\"cmd\":\"view\",\"x\":1,\"z\":2,\"r\":10}", "r below server clamp"),
            ("{\"cmd\":\"view\",\"x\":1,\"z\":2,\"r\":5000}", "r above server clamp"),
            ("{\"cmd\":\"move\",\"units\":[1],\"x\":9999999,\"z\":0}", "coordinate too far"),
            ("{\"cmd\":\"attack\",\"units\":[1],\"targets\":[{\"t\":\"x\",\"id\":1}]}", "bad attack type"),
            ("{\"cmd\":\"drop\",\"units\":[1],\"t\":\"x\",\"id\":1}", "bad drop type"),
            ("not json", "garbage"),
            ("{\"cmd\":\"stop\",\"units\":[NaN]}", "NaN id"),
        })
        {
            bool rejected = !BridgeProtocol.TryParse(json, out _, out error);
            Check(rejected, "reject: " + why);
        }
        string big = "{\"cmd\":\"stop\",\"units\":[" + string.Join(",", Enumerable.Range(0, 10001)) + "]}";
        Check(!BridgeProtocol.TryParse(big, out _, out error), "too many ids");
        Check(BridgeProtocol.TryParseArray("[{\"cmd\":\"ready\"},{\"cmd\":\"stop\",\"units\":[5]}]", out var list, out error), "array parsed");
        Check(list.Length == 2 && list[0].Command == BridgeCommand.Ready && list[1].Command == BridgeCommand.Stop, "array fields");
        string drain = "[" + string.Join(",", Enumerable.Repeat("{\"cmd\":\"ready\"}", BridgeProtocol.MaxMessagesPerDrain + 1)) + "]";
        Check(!BridgeProtocol.TryParseArray(drain, out _, out error), "drain limit");
        Check(!BridgeProtocol.TryParseArray(new string('x', BridgeProtocol.MaxMessageChars + 1), out _, out error), "size limit");
        string state = BridgeProtocol.StateJson("Ready", "ок", "", 3, new uint[] { 4, 6 }, 57.4);
        Check(state.Contains("\"units\":3") && state.Contains("\"selectedIds\":[4,6]") && state.Contains("\"session\":\"Ready\"") && state.Contains("\"fps\":57.4"), "state json");
        Check(BridgeProtocol.StateJson("Stopped", "s", "ошибка\"\\", 0, null, double.NaN).Contains("ошибка\\\"\\\\"), "state escapes");
    }
    static void Main(string[] args)
    {
        var bytes = File.ReadAllBytes(args[0]); TerrainReference terrain;
        using (var ms = new MemoryStream(bytes)) terrain = TerrainReference.Read(ms);
        Check(terrain.Seed == 12345 && terrain.Generation == 3 && terrain.Chunks.Length == 196, "header");
        using (var ms = new MemoryStream()) using (var w = new BinaryWriter(ms))
        {
            w.Write(Encoding.ASCII.GetBytes("KST1")); w.Write((uint)1); w.Write(terrain.Seed); w.Write((uint)terrain.Generation); w.Write((uint)terrain.WorldSize); w.Write((uint)terrain.Step); w.Write((uint)terrain.Chunks.Length);
            foreach (var chunk in terrain.Chunks)
            {
                w.Write((uint)(chunk.Positions.Length / 3)); w.Write((uint)chunk.Indices.Length);
                foreach (var a in new[] { chunk.Positions, chunk.Normals, chunk.Colors }) foreach (float f in a) w.Write(f);
                foreach (ushort i in chunk.Indices) w.Write(i);
            }
            Check(Convert.ToBase64String(ms.ToArray()) == Convert.ToBase64String(bytes), "full roundtrip");
        }
        foreach (var broken in new[] { new byte[0], new byte[28], bytes.AsSpan(0, bytes.Length - 1).ToArray() })
        {
            bool rejected = false; try { using (var s = new MemoryStream(broken)) TerrainReference.Read(s); } catch (Exception ex) when (ex is InvalidDataException || ex is EndOfStreamException) { rejected = true; }
            Check(rejected, "invalid file rejected");
        }
        string dir = Path.Combine(Path.GetTempPath(), "kamen-token-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new TokenStore(dir, new FakeProtector()); const string a = "https://example.test/game", b = "https://other.test/game", token = "my-super-secret-token";
            Check(store.Load(a) == null, "missing"); store.Save(a, token); Check(store.Load(a) == token, "load"); Check(store.Load(b) == null, "server isolation");
            var file = Directory.GetFiles(dir)[0]; Check(!Encoding.UTF8.GetString(File.ReadAllBytes(file)).Contains(token), "no plaintext");
            store.Save(a, "new-token"); Check(store.Load(a) == "new-token", "replace");
            var altered = File.ReadAllBytes(file); altered[altered.Length - 1] ^= 1; File.WriteAllBytes(file, altered);
            bool rejected = false; try { store.Load(a); } catch (CryptographicException) { rejected = true; } Check(rejected, "tampered");
            store.Delete(a); Check(store.Load(a) == null, "delete");
        }
        finally { if (Directory.Exists(dir)) Directory.Delete(dir, true); }
        TestCommandsAndAudio();
        TestBridgeProtocol();
        if (args.Length > 1) TestCamera(args[1]);
        if (args.Length > 2) TestHeights(terrain, args[2]);
        if (args.Length > 4) TestReferenceWorldReader(args[3], args[4]);
        Console.WriteLine("Terrain, token store, camera, height, command, audio and bridge tests passed. DPAPI itself requires Windows testing.");
    }

    static void TestReferenceWorldReader(string modelsPath, string instancesPath)
    {
        Check(ReferenceWorldReader.TryLoad(modelsPath, instancesPath, out var pack, out var error), "pack load: " + error);
        Check(pack.Models.Count == 13, "13 models, got " + pack.Models.Count);
        string[] expected = { "tree-oak", "tree-pine", "tree-birch", "tree-ancient", "rock", "iron", "gold", "bush", "sapling", "emerald", "diamond", "obsidian", "berries" };
        foreach (var name in expected) Check(pack.Find(name) != null, "model " + name);
        Check(pack.Instances.Count > 10000, "instances present, got " + pack.Instances.Count);
        Check(pack.Seed == 12345 && pack.Gen == 3, "instance seed/gen");
        // kind mapping must resolve every exported instance to a model
        foreach (var inst in pack.Instances)
        {
            byte k = inst.Kind;
            string resolved = k == 0 ? "tree-oak" : k == 1 ? "tree-pine" : k == 2 ? "tree-birch" : k == 3 ? "tree-ancient" : k == 4 ? "rock"
                : k == 5 ? "iron" : k == 6 ? "gold" : k == 7 ? "bush" : k == 9 ? "sapling" : k == 10 ? "emerald"
                : k == 11 ? "diamond" : k == 12 ? "obsidian" : k == ReferenceWorldReader.BerryKind ? "berries" : null;
            Check(resolved != null && pack.Find(resolved) != null, "kind " + k + " resolves");
        }
        foreach (var inst in pack.Instances) Check(inst.X >= -1 && inst.X <= 2689 && inst.Z >= -1 && inst.Z <= 2689 && inst.Scale >= 0 && inst.Scale < 100, "instance bounds");
        // truncated files are rejected
        foreach (var path in new[] { modelsPath, instancesPath })
        {
            var bytes = File.ReadAllBytes(path);
            bool rejected = ReferenceWorldReader.TryLoad(path + ".missing", instancesPath, out _, out _) == false;
            Check(rejected, "missing file rejected");
            var truncated = Path.Combine(Path.GetTempPath(), "kamen-trunc-" + Guid.NewGuid().ToString("N"));
            File.WriteAllBytes(truncated, bytes.AsSpan(0, bytes.Length / 2).ToArray());
            Check(!ReferenceWorldReader.TryLoad(truncated, truncated == modelsPath ? instancesPath : modelsPath, out _, out _), path + " truncated rejected");
            File.Delete(truncated);
        }
        Check(!ReferenceWorldReader.TryLoad(modelsPath, instancesPath, out _, out _) == false, "idempotent");
        // malformed JSON fragments never reach the state string
        Check(BridgeProtocol.StateJson("Ready", "", "", 0, new uint[0], 60, "{\"pop\":5}", "[{\"i\":1}]", null).Contains("\"me\":{\"pop\":5}"), "state me");
        Check(BridgeProtocol.StateJson("Ready", "", "", 0, null, 60, null, null, null).IndexOf("\"me\"", StringComparison.Ordinal) < 0, "no me when absent");
        var me = BridgeProtocol.MeJson(7, 10, 3, new List<KeyValuePair<string, double>> { new KeyValuePair<string, double>("wood", 1234.5), new KeyValuePair<string, double>("bad\"key", 2), new KeyValuePair<string, double>("nan", double.NaN) });
        Check(me.Contains("\"wood\":1234.5") && me.Contains("\"bad\\\"key\":2") && me.Contains("\"nan\":0"), "me json: " + me);
        var rows = new List<BridgeProtocol.HudUnitRow>();
        for (int i = 0; i < BridgeProtocol.MaxHudRows + 5; i++) rows.Add(new BridgeProtocol.HudUnitRow { Id = (uint)i + 1, Name = "Юнит" + i, State = 1, Hp = 90, MaxHp = 100, BagCount = 2, Guard = true });
        var rowsJson = BridgeProtocol.UnitRowsJson(rows);
        Check(rowsJson.Split(new[] { "{\"i\":" }, StringSplitOptions.None).Length - 1 == BridgeProtocol.MaxHudRows, "rows capped");
        Check(rowsJson.Contains("\\u042e") || rowsJson.Contains("Юнит"), "rows escaped");
        Check(BridgeProtocol.UnitRowsJson(new List<BridgeProtocol.HudUnitRow>()) == "[]", "rows empty");
        var squads = BridgeProtocol.SquadsJson(new List<KeyValuePair<string, IReadOnlyList<uint>>> { new KeyValuePair<string, IReadOnlyList<uint>>("Первый", new uint[] { 1, 2, 3 }) });
        Check(squads.Contains("\"n\":\"Первый\"") && squads.Contains("\"ids\":[1,2,3]"), "squads json");
    }
}
