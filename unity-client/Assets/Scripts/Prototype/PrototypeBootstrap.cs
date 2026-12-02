using UnityEngine;

namespace KamenSerdtsa.Prototype
{
    // Runtime settings for the performance target: 60 FPS, vertical sync on,
    // deterministic frame rate in builds. The FPS goal itself can only be proven
    // with a real measurement on the target hardware (see PerformanceProbe).
    public sealed class PrototypeBootstrap : MonoBehaviour
    {
        public int TargetFrameRate = 60;
        void Awake()
        {
            Application.targetFrameRate = Mathf.Clamp(TargetFrameRate, 30, 240);
            QualitySettings.vSyncCount = 1;
            Application.runInBackground = true;
        }
    }
}
