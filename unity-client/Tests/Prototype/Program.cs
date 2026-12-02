using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using KamenSerdtsa.Audio;
using KamenSerdtsa.Input;
using KamenSerdtsa.Network;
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
        if (args.Length > 1) TestCamera(args[1]);
        if (args.Length > 2) TestHeights(terrain, args[2]);
        Console.WriteLine("Terrain, token store, camera, height, command and audio tests passed. DPAPI itself requires Windows testing.");
    }
}
