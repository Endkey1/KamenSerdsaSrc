using System;
using System.IO;
using System.Text;
using UnityEngine;
using KamenSerdtsa.Input;
using KamenSerdtsa.World;

namespace KamenSerdtsa.Prototype
{
    // Deterministic FPS probe: replays camera fixture frames (the same file format
    // as tools/unity-prototype/make-camera-fixtures.mjs) through CameraRigState and
    // writes a CSV of frame times to persistentDataPath. Run in a build or the
    // editor, then copy the CSV out. Toggle the overlay with F9.
    public sealed class PerformanceProbe : MonoBehaviour
    {
        public string FixtureFile = "camera-frames.json"; // inside StreamingAssets/KamenShots
        public TerrainReference Terrain;                  // optional: use real heights
        public bool Replaying { get; private set; }
        CameraRigState rig; string[][] frames; float nextSwitch;
        StringBuilder csv; int index; float totalMs, worstMs; long framesDone;
        bool overlay = true; double fixtureTime;
        static readonly string[] EmptyKeys = Array.Empty<string>();

        void Start()
        {
            Application.targetFrameRate = 60; QualitySettings.vSyncCount = 1;
            string path = Path.Combine(Path.Combine(Application.streamingAssetsPath, "KamenShots"), FixtureFile);
            try
            {
                var parsed = Newtonsoft.Json.Linq.JArray.Parse(File.ReadAllText(path));
                frames = new string[parsed.Count][];
                rig = new CameraRigState(2688);
                for (int i = 0; i < parsed.Count; i++)
                {
                    var item = (Newtonsoft.Json.Linq.JObject)parsed[i];
                    var keys = item["keys"] as Newtonsoft.Json.Linq.JObject;
                    var held = new string[keys == null ? 0 : keys.Count];
                    if (keys != null)
                    {
                        int n = 0;
                        foreach (var pair in keys.Properties())
                            if (pair.Value is Newtonsoft.Json.Linq.JValue v && v.ToObject<bool>()) held[n++] = pair.Name;
                    }
                    frames[i] = held;
                }
                Replaying = true; index = 0;
                csv = new StringBuilder("frame_index,time_ms,fps,camera_x,camera_y,camera_z,fixture_time\n");
            }
            catch (Exception e) { Debug.LogWarning("PerformanceProbe: не удалось прочитать " + path + ": " + e.Message); Replaying = false; }
        }

        void Update()
        {
            float ms = Time.unscaledDeltaTime * 1000f;
            totalMs += ms; worstMs = Mathf.Max(worstMs, ms); framesDone++;
            if (rig != null && Replaying && frames != null)
            {
                nextSwitch -= Time.unscaledDeltaTime;
                if (nextSwitch <= 0f)
                {
                    string[] held = frames[index % frames.Length];
                    bool w = Contains(held, "KeyW"), s = Contains(held, "KeyS"), a = Contains(held, "KeyA"), d = Contains(held, "KeyD"),
                        q = Contains(held, "KeyQ"), e = Contains(held, "KeyE");
                    // One fixture item = one frame input; replay at ~60 fps.
                    rig.Update(1f / 60f, w, s, a, d, q, e, LevelAt, LevelAt);
                    index++; nextSwitch = 1f / 60f;
                }
                transform.position = new Vector3((float)rig.CameraX, (float)rig.CameraY, (float)rig.CameraZ);
                transform.LookAt(new Vector3((float)rig.TargetX, (float)rig.LookY, (float)rig.TargetZ));
                fixtureTime += Time.unscaledDeltaTime;
                if (Time.frameCount % 5 == 0)
                    csv.AppendLine(index + "," + ms.ToString("F2", System.Globalization.CultureInfo.InvariantCulture)
                        + "," + (1f / Mathf.Max(Time.unscaledDeltaTime, 1e-4f)).ToString("F1", System.Globalization.CultureInfo.InvariantCulture)
                        + "," + rig.CameraX.ToString("F2", System.Globalization.CultureInfo.InvariantCulture)
                        + "," + rig.CameraY.ToString("F2", System.Globalization.CultureInfo.InvariantCulture)
                        + "," + rig.CameraZ.ToString("F2", System.Globalization.CultureInfo.InvariantCulture)
                        + "," + fixtureTime.ToString("F2", System.Globalization.CultureInfo.InvariantCulture));
            }
            if (UnityEngine.Input.GetKeyDown(KeyCode.F9)) overlay = !overlay;
        }

        static bool Contains(string[] list, string value)
        {
            foreach (string item in list) if (item == value) return true;
            return false;
        }
        double LevelAt(double x, double z) => Terrain != null ? Terrain.HeightAt(x, z) : 0;

        void OnGUI()
        {
            if (!overlay) return;
            float avg = framesDone > 0 ? totalMs / framesDone : 0;
            GUI.Label(new Rect(12, 344, 560, 30), (Replaying ? "FPS-зонд: кадр " + framesDone + ", средний " + avg.ToString("F2") + " мс, худший " + worstMs.ToString("F2") + " мс (F9 скрыть)" : "FPS-зонд без фикстур: " + avg.ToString("F2") + " мс (F9 скрыть)"));
        }

        void OnApplicationQuit()
        {
            if (csv == null || framesDone == 0) return;
            string file = Path.Combine(Application.persistentDataPath, "kamen-fps-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".csv");
            File.WriteAllText(file, csv.ToString());
            float avg = totalMs / framesDone;
            Debug.Log("PerformanceProbe: " + framesDone + " кадров, средний кадр " + avg.ToString("F2") + " мс (" + (1000f / Mathf.Max(avg, 1e-4f)).ToString("F0") + " FPS), худший " + worstMs.ToString("F2") + " мс → " + file);
        }
    }
}
