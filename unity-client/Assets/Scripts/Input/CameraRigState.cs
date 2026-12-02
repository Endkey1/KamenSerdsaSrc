using System;

namespace KamenSerdtsa.Input
{
    // Mathematics of public/js/scene.js CameraRig, independent of Unity.
    public sealed class CameraRigState
    {
        public double TargetX, TargetY, TargetZ, GoalX, GoalZ;
        public double Yaw = Math.PI * .25, Pitch = .85, Distance = 70;
        public double GoalYaw = Math.PI * .25, GoalPitch = .85, GoalDistance = 70;
        public double CameraX, CameraY, CameraZ;
        public double LookY { get { return TargetY + .8; } }
        public double WorldSize { get; private set; }
        public CameraRigState(double worldSize)
        {
            if (worldSize <= 0 || double.IsNaN(worldSize) || double.IsInfinity(worldSize)) throw new ArgumentOutOfRangeException(nameof(worldSize));
            WorldSize = worldSize; TargetX = GoalX = worldSize / 2; TargetZ = GoalZ = worldSize / 2;
        }
        static double Clamp(double value, double min, double max) { return Math.Max(min, Math.Min(max, value)); }
        public void Jump(double x, double z) { GoalX = x; GoalZ = z; }
        public void Wheel(double deltaY) { GoalDistance = Clamp(GoalDistance * Math.Pow(1.0015, deltaY), 3.5, 1200); }
        public void RotateDrag(double dx, double dy) { GoalYaw -= dx * .006; GoalPitch = Clamp(GoalPitch + dy * .004, .06, 1.45); }
        // dy uses browser screen coordinates (positive downward).
        public void PanDrag(double dx, double dy, double screenHeight)
        {
            if (screenHeight <= 0) throw new ArgumentOutOfRangeException(nameof(screenHeight));
            double k = (GoalDistance * .9 + 20) / screenHeight * 1.6, sn = Math.Sin(GoalYaw), cs = Math.Cos(GoalYaw);
            GoalX -= (dx * cs + dy * sn) * k; GoalZ -= (-dx * sn + dy * cs) * k;
        }
        // levelAt includes platforms if supplied by the caller; heightAt is terrain.
        public void Update(double dt, bool w, bool s, bool a, bool d, bool q, bool e, Func<double, double, double> levelAt, Func<double, double, double> heightAt, Func<double, double, double, double> collide = null)
        {
            if (dt < 0 || double.IsNaN(dt) || double.IsInfinity(dt)) throw new ArgumentOutOfRangeException(nameof(dt));
            if (levelAt == null || heightAt == null) throw new ArgumentNullException();
            int mx = (d ? 1 : 0) - (a ? 1 : 0), mz = (s ? 1 : 0) - (w ? 1 : 0);
            double pan = (GoalDistance * .9 + 25) * dt, sn = Math.Sin(GoalYaw), cs = Math.Cos(GoalYaw);
            GoalX += (mx * cs + mz * sn) * pan; GoalZ += (-mx * sn + mz * cs) * pan;
            if (q) GoalYaw += dt * 1.6; if (e) GoalYaw -= dt * 1.6;
            GoalX = Clamp(GoalX, 0, WorldSize); GoalZ = Clamp(GoalZ, 0, WorldSize);
            double f = 1 - Math.Exp(-dt * 10);
            TargetX += (GoalX - TargetX) * f; TargetZ += (GoalZ - TargetZ) * f;
            TargetY += (Math.Max(levelAt(TargetX, TargetZ), 0) - TargetY) * f;
            Yaw += (GoalYaw - Yaw) * f; Pitch += (GoalPitch - Pitch) * f; Distance += (GoalDistance - Distance) * f;
            double cp = Math.Cos(Pitch);
            CameraX = TargetX + Math.Sin(Yaw) * cp * Distance;
            CameraY = TargetY + Math.Sin(Pitch) * Distance + .8;
            CameraZ = TargetZ + Math.Cos(Yaw) * cp * Distance;
            CameraY = Math.Max(CameraY, Math.Max(heightAt(CameraX, CameraZ), 0) + .6);
            if (collide != null) CameraY = Math.Max(CameraY, collide(CameraX, CameraZ, CameraY));
        }
    }
}
