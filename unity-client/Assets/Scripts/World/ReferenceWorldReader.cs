// Pure-C# reader for the binary packs produced by
// tools/unity-prototype/export-models-pack.mjs (no UnityEngine types, so the
// PrototypeTests can validate the files without a Unity install):
//   models.kst    'KMP1' u32 count, per entry: u8 nameLen + ascii name +
//                 u32 vertexCount u32 indexCount + f32x3 pos + f32x3 nrm +
//                 f32x3 col + u32x index
//   resources.kst 'KRS1' u32 version u32 seed u32 gen u32 count,
//                 per instance: u8 kind + f32 x y z rot s
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace KamenSerdtsa.World
{
    public sealed class ModelData
    {
        public string Name;
        public float[] Position;   // 3 per vertex
        public float[] Normal;
        public float[] Color;      // rgb, 3 per vertex
        public uint[] Index;
    }

    public struct ResourceInstance
    {
        public byte Kind;
        public float X, Y, Z, Rotation, Scale;
    }

    public sealed class ModelPackData
    {
        public List<ModelData> Models = new List<ModelData>();
        public List<ResourceInstance> Instances = new List<ResourceInstance>();
        public uint Seed, Gen;
        public long ModelsBytes, InstancesBytes;

        public ModelData Find(string name)
        {
            foreach (var model in Models) if (model.Name == name) return model;
            return null;
        }
    }

    public static class ReferenceWorldReader
    {
        public const int InstanceRecordSize = 21; // u8 kind + f32 x/y/z/rot/s
        public const byte BerryKind = 13;

        public static bool TryLoad(string modelsPath, string instancesPath, out ModelPackData pack, out string error)
        {
            pack = null; error = null;
            try
            {
                pack = new ModelPackData();
                if (!LoadModels(modelsPath, pack, out error)) { pack = null; return false; }
                if (!LoadInstances(instancesPath, pack, out error)) { pack = null; return false; }
                return true;
            }
            catch (Exception e) { error = e.Message; pack = null; return false; }
        }

        static bool LoadModels(string path, ModelPackData pack, out string error)
        {
            error = null;
            var bytes = File.ReadAllBytes(path);
            pack.ModelsBytes = bytes.Length;
            if (bytes.Length < 12 || bytes[0] != 'K' || bytes[1] != 'M' || bytes[2] != 'P' || bytes[3] != '1') { error = "models.kst: bad magic"; return false; }
            uint count = ReadU32(bytes, 4);
            if (count == 0 || count > 256) { error = "models.kst: bad entry count"; return false; }
            int at = 8;
            for (int e = 0; e < count; e++)
            {
                if (at + 1 > bytes.Length) { error = "models.kst: truncated at name"; return false; }
                int nameLen = bytes[at++];
                if (nameLen == 0 || at + nameLen > bytes.Length) { error = "models.kst: bad name"; return false; }
                var model = new ModelData { Name = Encoding.ASCII.GetString(bytes, at, nameLen) };
                at += nameLen;
                if (at + 8 > bytes.Length) { error = "models.kst: truncated at sizes"; return false; }
                uint vertices = ReadU32(bytes, at), indices = ReadU32(bytes, at + 4);
                at += 8;
                if (vertices == 0 || vertices > 4_000_000 || indices == 0 || indices > 4_000_000) { error = "models.kst: bad counts in " + model.Name; return false; }
                long need = (long)vertices * 36 + (long)indices * 4; // at already sits past the 8-byte sizes header
                if (at + need > bytes.Length) { error = "models.kst: truncated body in " + model.Name + " (at=" + at + " need=" + need + " len=" + bytes.Length + " v=" + vertices + " i=" + indices + ")"; return false; }
                model.Position = new float[vertices * 3];
                model.Normal = new float[vertices * 3];
                model.Color = new float[vertices * 3];
                model.Index = new uint[indices];
                ReadFloat3(bytes, at, model.Position); at += (int)(vertices * 12);
                ReadFloat3(bytes, at, model.Normal); at += (int)(vertices * 12);
                ReadFloat3(bytes, at, model.Color); at += (int)(vertices * 12);
                for (int i = 0; i < indices; i++) { model.Index[i] = ReadU32(bytes, at); at += 4; if (model.Index[i] >= vertices) { error = "models.kst: index out of range in " + model.Name; return false; } }
                pack.Models.Add(model);
            }
            if (at != bytes.Length) { error = "models.kst: trailing bytes"; return false; }
            return true;
        }

        static bool LoadInstances(string path, ModelPackData pack, out string error)
        {
            error = null;
            var bytes = File.ReadAllBytes(path);
            pack.InstancesBytes = bytes.Length;
            if (bytes.Length < 20 || bytes[0] != 'K' || bytes[1] != 'R' || bytes[2] != 'S' || bytes[3] != '1') { error = "resources.kst: bad magic"; return false; }
            if (ReadU32(bytes, 4) != 1) { error = "resources.kst: bad version"; return false; }
            pack.Seed = ReadU32(bytes, 8);
            pack.Gen = ReadU32(bytes, 12);
            uint count = ReadU32(bytes, 16);
            if (bytes.Length != 20 + (long)count * InstanceRecordSize) { error = "resources.kst: size mismatch"; return false; }
            for (int i = 0; i < count; i++)
            {
                int at = 20 + i * InstanceRecordSize;
                var inst = new ResourceInstance { Kind = bytes[at] };
                inst.X = ReadF32(bytes, at + 1); inst.Y = ReadF32(bytes, at + 5); inst.Z = ReadF32(bytes, at + 9);
                inst.Rotation = ReadF32(bytes, at + 13); inst.Scale = ReadF32(bytes, at + 17);
                if (!IsFinite(inst.X) || !IsFinite(inst.Y) || !IsFinite(inst.Z) || !IsFinite(inst.Rotation) || !IsFinite(inst.Scale)) { error = "resources.kst: non-finite instance"; return false; }
                pack.Instances.Add(inst);
            }
            return true;
        }

        static uint ReadU32(byte[] b, int at) { return (uint)(b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24); }
        static float ReadF32(byte[] b, int at) { return BitConverter.ToSingle(new byte[] { b[at], b[at + 1], b[at + 2], b[at + 3] }, 0); }

        static void ReadFloat3(byte[] b, int at, float[] target)
        {
            for (int i = 0; i < target.Length; i++)
            {
                target[i] = ReadF32(b, at);
                at += 4;
            }
        }

        static bool IsFinite(float v) { return !double.IsNaN(v) && !double.IsInfinity(v); }
    }
}
