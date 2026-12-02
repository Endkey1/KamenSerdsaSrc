using System;
namespace KamenSerdtsa.Audio
{
    // Original audio.js att(x,z). No spatial panning was used there.
    public static class SoundAttenuation
    {
        public static double At(double listenerX, double listenerZ, double cameraDistance, double x, double z)
        {
            double dx = x - listenerX, dz = z - listenerZ;
            double distance = Math.Sqrt(dx * dx + dz * dz) + cameraDistance * .6;
            return Math.Max(0, Math.Min(1, 50 / (distance + 10)));
        }
    }
}
