using System;
using System.Collections.Generic;

namespace KamenSerdtsa.Network
{
    // Port of pushSnap/snapPos in public/js/entities.js. The caller owns the
    // network clock, render delay and lifecycle; these are not implemented here.
    public sealed class PositionBuffer
    {
        private readonly struct Snapshot
        {
            public readonly double Time, X, Z;
            public Snapshot(double time, double x, double z) { Time = time; X = x; Z = z; }
        }
        private readonly List<Snapshot> snapshots = new List<Snapshot>(8);
        public double SampleInterval { get; private set; }
        public int Count => snapshots.Count;

        public void Clear() { snapshots.Clear(); SampleInterval = 0; }

        public void Push(double t, double x, double z)
        {
            int n = snapshots.Count;
            if (n == 0) { snapshots.Add(new Snapshot(t, x, z)); return; }
            var last = snapshots[n - 1];
            if (t <= last.Time) { snapshots[n - 1] = new Snapshot(last.Time, x, z); return; }
            double dt = t - last.Time;
            if (dt > 0.45) snapshots.Add(new Snapshot(t - 0.1, last.X, last.Z));
            else SampleInterval = SampleInterval != 0 ? SampleInterval * 0.8 + dt * 0.2 : dt;
            snapshots.Add(new Snapshot(t, x, z));
            if (snapshots.Count > 8) snapshots.RemoveRange(0, snapshots.Count - 8);
        }

        // false means no samples. The caller must not render an absent position.
        public bool TrySample(double renderTime, out double x, out double z)
        {
            int n = snapshots.Count;
            if (n == 0) { x = z = 0; return false; }
            var last = snapshots[n - 1];
            if (n == 1) { x = last.X; z = last.Z; return true; }
            var previous = snapshots[n - 2];
            if (renderTime >= last.Time)
            {
                double extra = Math.Min(renderTime - last.Time, 0.12), dt = last.Time - previous.Time;
                if (dt > 1e-3 && dt < 0.45 && extra > 0)
                {
                    double k = extra / dt;
                    x = last.X + (last.X - previous.X) * k;
                    z = last.Z + (last.Z - previous.Z) * k;
                }
                else { x = last.X; z = last.Z; }
                return true;
            }
            int j = n - 2;
            while (j > 0 && snapshots[j].Time > renderTime) j--;
            var a = snapshots[j]; var b = snapshots[j + 1];
            if (renderTime <= a.Time) { x = a.X; z = a.Z; return true; }
            double factor = (renderTime - a.Time) / Math.Max(1e-4, b.Time - a.Time);
            double dx = b.X - a.X, dz = b.Z - a.Z;
            if (dx * dx + dz * dz > 64) { x = b.X; z = b.Z; return true; }
            x = a.X + dx * factor; z = a.Z + dz * factor;
            return true;
        }
    }
}
