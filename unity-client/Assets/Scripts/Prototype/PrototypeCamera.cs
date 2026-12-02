using UnityEngine;
using KamenSerdtsa.Input;
using KamenSerdtsa.World;

namespace KamenSerdtsa.Prototype
{
    // Offline preview controls only. A real UI host must block input over UI and
    // supply live terrain, bridge/deck and building collision queries.
    public sealed class PrototypeCamera : MonoBehaviour
    {
        CameraRigState rig; TerrainReference terrain; PrototypeAudio audioSystem;
        Vector3 previousMouse, pressMouse; bool rotating, rotationMoved;
        public CameraRigState Rig { get { return rig; } }
        public void Initialize(TerrainReference data)
        {
            terrain = data; rig = new CameraRigState(data.WorldSize); previousMouse = UnityEngine.Input.mousePosition;
            audioSystem = GetComponent<PrototypeAudio>();
        }
        bool Key(KeyCode a, KeyCode b) { return UnityEngine.Input.GetKey(a) || UnityEngine.Input.GetKey(b); }
        void Update()
        {
            if (rig == null) return;
            if ((UnityEngine.Input.anyKeyDown || UnityEngine.Input.GetMouseButtonDown(0) || UnityEngine.Input.GetMouseButtonDown(1) || UnityEngine.Input.GetMouseButtonDown(2)) && audioSystem != null) audioSystem.Begin();
            Vector3 mouse = UnityEngine.Input.mousePosition;
            float dx = mouse.x - previousMouse.x, dy = previousMouse.y - mouse.y;
            previousMouse = mouse;
            if (UnityEngine.Input.GetMouseButtonDown(1)) { rotating = true; rotationMoved = false; pressMouse = mouse; }
            if (UnityEngine.Input.GetMouseButtonUp(1)) rotating = false;
            if (rotating)
            {
                if (Mathf.Abs(mouse.x - pressMouse.x) + Mathf.Abs(mouse.y - pressMouse.y) > 6) rotationMoved = true;
                if (rotationMoved) rig.RotateDrag(dx, dy);
            }
            else if (UnityEngine.Input.GetMouseButton(2) || (UnityEngine.Input.GetMouseButton(0) && UnityEngine.Input.GetKey(KeyCode.Space))) rig.PanDrag(dx, dy, Mathf.Max(1, Screen.height));
            // Unity reports wheel notches, not browser deltaY. This mapping is approximate.
            float wheel = UnityEngine.Input.mouseScrollDelta.y;
            if (wheel != 0) rig.Wheel(-120 * wheel);
            rig.Update(Time.deltaTime, Key(KeyCode.W, KeyCode.UpArrow), Key(KeyCode.S, KeyCode.DownArrow), Key(KeyCode.A, KeyCode.LeftArrow), Key(KeyCode.D, KeyCode.RightArrow), UnityEngine.Input.GetKey(KeyCode.Q), UnityEngine.Input.GetKey(KeyCode.E), terrain.HeightAt, terrain.HeightAt);
            transform.position = new Vector3((float)rig.CameraX, (float)rig.CameraY, (float)rig.CameraZ);
            transform.LookAt(new Vector3((float)rig.TargetX, (float)rig.LookY, (float)rig.TargetZ));
        }
    }
}
