using System;

namespace KamenSerdtsa.Network
{
    // Binary payload s.b from server/game.js. This does not implement Socket.IO.
    public readonly struct UnitState
    {
        public readonly uint Id;
        public readonly double X, Z, Y, Rotation;
        public readonly byte State;
        public readonly ushort EncodedHp, BagCount;

        public UnitState(uint id, double x, double z, double y, double rotation,
            byte state, ushort encodedHp, ushort bagCount)
        {
            Id = id; X = x; Z = z; Y = y; Rotation = rotation;
            State = state; EncodedHp = encodedHp; BagCount = bagCount;
        }

        // MaxHp is metadata received separately in init / unit:meta.
        // Identical to entities.js, including scaling and the final HP clamp.
        public double Health(double maxHp)
        {
            if (double.IsNaN(maxHp) || double.IsInfinity(maxHp) || maxHp < 0)
                throw new ArgumentOutOfRangeException(nameof(maxHp));
            double scale = maxHp > 65000 ? Math.Ceiling(maxHp / 65000.0) : 1;
            return Math.Min(EncodedHp * scale, maxHp);
        }
    }

    public static class UnitStateCodec
    {
        public const int RecordSize = 17;
        // Keep in sync with POS_SCALE in public/shared/data.js.
        public const double PositionScale = 20.0;

        // count may include an incomplete final record: as in the web client,
        // the final incomplete bytes are ignored. offset supports Socket.IO slices.
        public static UnitState[] Decode(byte[] data, int offset, int count)
        {
            if (data == null) throw new ArgumentNullException(nameof(data));
            if (offset < 0 || count < 0 || offset > data.Length || count > data.Length - offset)
                throw new ArgumentOutOfRangeException(nameof(count));
            var states = new UnitState[count / RecordSize];
            for (int i = 0; i < states.Length; i++)
            {
                int p = offset + i * RecordSize;
                states[i] = new UnitState(U32(data, p), U16(data, p + 4) / PositionScale,
                    U16(data, p + 6) / PositionScale, I16(data, p + 8) / 100.0,
                    I16(data, p + 10) / 10000.0, data[p + 12],
                    U16(data, p + 13), U16(data, p + 15));
            }
            return states;
        }

        private static ushort U16(byte[] a, int i) => (ushort)(a[i] | (a[i + 1] << 8));
        private static short I16(byte[] a, int i) => unchecked((short)U16(a, i));
        private static uint U32(byte[] a, int i) => (uint)(a[i] | (a[i + 1] << 8) | (a[i + 2] << 16) | (a[i + 3] << 24));
    }
}
