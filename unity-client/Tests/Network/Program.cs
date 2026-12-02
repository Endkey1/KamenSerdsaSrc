using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text.Json;
using KamenSerdtsa.Network;

static class Program
{
    static void Check(bool condition, string message) { if (!condition) throw new Exception(message); }
    static void Near(double a, double b, string message) { Check(Math.Abs(a - b) < 1e-9, message + ": " + a.ToString("R", CultureInfo.InvariantCulture) + " != " + b.ToString("R", CultureInfo.InvariantCulture)); }
    static double D(JsonElement o, string key) => o.GetProperty(key).GetDouble();
    static byte[] Hex(string s)
    {
        var b = new byte[s.Length / 2];
        for (int i = 0; i < b.Length; i++) b[i] = byte.Parse(s.Substring(i * 2, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        return b;
    }
    static int Main(string[] args)
    {
        try
        {
            using (var json = JsonDocument.Parse(File.ReadAllText(args[0])))
            {
                var root = json.RootElement;
                Near(UnitStateCodec.PositionScale, D(root, "positionScale"), "POS_SCALE mismatch");
                var source = root.GetProperty("records");
                var all = new List<byte> { 77, 88, 99 };
                foreach (var record in source.EnumerateArray()) all.AddRange(Hex(record.GetProperty("hex").GetString()));
                all.Add(44); all.Add(55); // the browser ignores incomplete records
                var decoded = UnitStateCodec.Decode(all.ToArray(), 3, all.Count - 3);
                Check(decoded.Length == source.GetArrayLength(), "record count or slice offset");
                int i = 0;
                foreach (var expected in source.EnumerateArray())
                {
                    var actual = decoded[i++];
                    Check(actual.Id == expected.GetProperty("id").GetUInt32(), "id " + i);
                    Near(actual.X, D(expected, "x"), "x " + i); Near(actual.Z, D(expected, "z"), "z " + i);
                    Near(actual.Y, D(expected, "y"), "y " + i); Near(actual.Rotation, D(expected, "rotation"), "rot " + i);
                    Check(actual.State == expected.GetProperty("state").GetByte(), "state " + i);
                    Check(actual.EncodedHp == expected.GetProperty("hp").GetUInt16(), "hp " + i);
                    Check(actual.BagCount == expected.GetProperty("bag").GetUInt16(), "bag " + i);
                    Near(actual.Health(D(expected, "maxHp")), D(expected, "health"), "health " + i);
                }
                Check(UnitStateCodec.Decode(new byte[0], 0, 0).Length == 0, "empty packet");
                bool rejected = false;
                try { UnitStateCodec.Decode(new byte[1], 1, 1); } catch (ArgumentOutOfRangeException) { rejected = true; }
                Check(rejected, "invalid slice should throw");
                foreach (var scenario in root.GetProperty("scenarios").EnumerateArray())
                {
                    var buf = new PositionBuffer();
                    Check(!buf.TrySample(0, out _, out _), "empty snapshot buffer");
                    foreach (var push in scenario.GetProperty("pushes").EnumerateArray()) buf.Push(push[0].GetDouble(), push[1].GetDouble(), push[2].GetDouble());
                    Check(buf.Count == scenario.GetProperty("count").GetInt32(), "snapshot count");
                    Near(buf.SampleInterval, D(scenario, "interval"), "snapshot interval");
                    var queries = scenario.GetProperty("queries"); var results = scenario.GetProperty("results");
                    for (int j = 0; j < queries.GetArrayLength(); j++)
                    {
                        Check(buf.TrySample(queries[j].GetDouble(), out double x, out double z), "missing snapshot");
                        Near(x, results[j][0].GetDouble(), "interpolated x"); Near(z, results[j][1].GetDouble(), "interpolated z");
                    }
                    buf.Clear(); Check(buf.Count == 0 && buf.SampleInterval == 0, "clear");
                }
                Console.WriteLine("OK: " + source.GetArrayLength() + " server records and " + root.GetProperty("scenarios").GetArrayLength() + " web interpolation scenarios");
            }
            return 0;
        }
        catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
    }
}
