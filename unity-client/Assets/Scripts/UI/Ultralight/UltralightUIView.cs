using System;
using System.Runtime.InteropServices;
using System.Text;
using UnityEngine;
using UnityEngine.UI;
using KamenSerdtsa.UI.Ultralight;

namespace KamenSerdtsa.UI
{
    // Unity host for ONE Ultralight view (stable 1.4.x C API, CPU bitmap surface).
    // This component does NOT grant the page arbitrary access: the page can only
    // send BridgeProtocol messages, which the application validates and routes to
    // UiCommandBridge / selection. Requires the native SDK DLLs (x86_64) in
    // Assets/Plugins/Ultralight and a licensed Ultralight download. NOT verified
    // in this environment: Unity Editor, Windows and the SDK were unavailable.
    public sealed class UltralightUIView : MonoBehaviour
    {
        public string PageUrl = "";               // default: file:// StreamingAssets/Ultralight/hud.html
        public string StreamingAssetsBase = "";   // AppCore file system base; default: StreamingAssets
        public bool AllowRemoteUrl = false;       // must stay false for untrusted content
        public int TargetWidth = 0, TargetHeight = 0; // 0 = main display size
        public float UiScale = 1f;

        public event Action<BridgeMessage> CommandReceived;

        IntPtr renderer, view;
        Texture2D texture; RawImage image;
        UltralightCApi.ChangeCursorCallback cursorCallback;
        UltralightCApi.AddConsoleMessageCallback consoleCallback;
        UltralightCApi.FailLoadingCallback failCallback;
        UltralightCApi.ChangeUrlCallback urlCallback;
        float drainTimer, stateTimer; float fps;
        string lastError = "", status = "Ultralight не запущен.";
        Vector3 previousMouse;
        bool ready, disposed;

        void Start()
        {
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            try
            {
                uint major = UltralightCApi.VersionMajor();
                Debug.Log("Ultralight " + major + "." + UltralightCApi.VersionMinor() + "." + UltralightCApi.VersionPatch());
            }
            catch (DllNotFoundException e) { lastError = status = "Нет нативных DLL Ultralight: " + e.Message + " — см. README."; return; }
            try
            {
                string baseDir = string.IsNullOrEmpty(StreamingAssetsBase) ? Application.streamingAssetsPath : StreamingAssetsBase;
                IntPtr baseDirString = UltralightCApi.CreateString(baseDir);
                try { UltralightCApi.EnablePlatformFileSystem(baseDirString); UltralightCApi.EnablePlatformFontLoader(); }
                finally { UltralightCApi.DestroyString(baseDirString); }

                renderer = UltralightCApi.CreateRenderer(IntPtr.Zero);
                if (renderer == IntPtr.Zero) { lastError = status = "ulCreateRenderer failed."; return; }

                int width = TargetWidth > 0 ? TargetWidth : Display.main.systemWidth;
                int height = TargetHeight > 0 ? TargetHeight : Display.main.systemHeight;
                view = UltralightCApi.CreateView(renderer, (uint)(width / UiScale), (uint)(height / UiScale), true, UltralightCApi.DefaultSession(renderer), true);
                if (view == IntPtr.Zero) { lastError = status = "ulCreateView failed."; return; }

                cursorCallback = OnCursor; consoleCallback = OnConsole; failCallback = OnFail; urlCallback = OnUrl;
                UltralightCApi.ViewSetChangeCursorCallback(view, cursorCallback, IntPtr.Zero);
                UltralightCApi.ViewSetAddConsoleMessageCallback(view, consoleCallback, IntPtr.Zero);
                UltralightCApi.ViewSetFailLoadingCallback(view, failCallback, IntPtr.Zero);
                UltralightCApi.ViewSetChangeUrlCallback(view, urlCallback, IntPtr.Zero);

                CreateTexture(width, height);
                string url = string.IsNullOrEmpty(PageUrl) ? "file://" + Application.streamingAssetsPath + "/Ultralight/hud.html" : PageUrl;
                if (!AllowRemoteUrl && !url.StartsWith("file://", StringComparison.Ordinal))
                { lastError = status = "Remote URL rejected: AllowRemoteUrl=false."; return; }
                IntPtr urlString = UltralightCApi.CreateString(url);
                try { UltralightCApi.ViewLoadUrl(view, urlString); } finally { UltralightCApi.DestroyString(urlString); }
                UltralightCApi.ViewFocus(view);
                status = "Ultralight загружает " + url;
                previousMouse = UnityEngine.Input.mousePosition;
            }
            catch (Exception e) { lastError = status = "Ultralight init: " + e.Message; }
#else
            lastError = status = "Ultralight host поддерживает только Windows-сборки/редактор.";
#endif
        }

        void CreateTexture(int width, int height)
        {
            var canvas = new GameObject("UltralightCanvas");
            var canvasComponent = canvas.AddComponent<Canvas>();
            canvasComponent.renderMode = RenderMode.ScreenSpaceOverlay;
            canvasComponent.sortingOrder = 500;
            image = canvas.AddComponent<RawImage>();
            image.raycastTarget = false;
            image.rectTransform.anchorMin = Vector2.zero; image.rectTransform.anchorMax = Vector2.one;
            image.rectTransform.offsetMin = Vector2.zero; image.rectTransform.offsetMax = Vector2.zero;
            texture = new Texture2D(width, height, TextureFormat.BGRA32, false, true) { filterMode = FilterMode.Bilinear };
            image.texture = texture;
            ClearTexture();
        }

        void ClearTexture()
        {
            var pixels = texture.GetRawTextureData<byte>();
            for (int i = 0; i < pixels.Length; i++) pixels[i] = 0;
            texture.Apply(false, false);
        }

        void Update()
        {
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            if (renderer == IntPtr.Zero || view == IntPtr.Zero) return;
            fps = fps * .95f + (1f / Mathf.Max(Time.unscaledDeltaTime, 1e-4f)) * .05f;
            UltralightCApi.Update(renderer);
            ForwardInput();
            drainTimer += Time.unscaledDeltaTime;
            if (drainTimer >= .1f) { drainTimer = 0; DrainQueue(); }
            if (view != IntPtr.Zero && !ready)
            {
                string result = UltralightCApi.EvaluateScript(view, "typeof window.__kamenDrain==='function'", out _);
                if (result == "true") { ready = true; status = "Мост страницы готов."; }
            }
#endif
        }

        // Renders and blits the CPU surface. Called after the game has drawn, so the
        // HUD texture copy is fresh for this frame.
        void LateUpdate()
        {
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            if (renderer == IntPtr.Zero || view == IntPtr.Zero || texture == null) return;
            UltralightCApi.Render(renderer);
            BlitSurface();
#endif
        }

        // No 'unsafe' blocks: batch imports compile scripts BEFORE -executeMethod
        // can set PlayerSettings.allowUnsafeCode, so unsafe code broke the build
        // with CS0227. Marshal.Copy is just as fast for a full-surface blit.
        void BlitSurface()
        {
            IntPtr surface = UltralightCApi.ViewGetSurface(view);
            if (surface == IntPtr.Zero) return;
            IntPtr bitmap = UltralightCApi.BitmapSurfaceGetBitmap(surface);
            if (bitmap == IntPtr.Zero) return;
            uint w = UltralightCApi.BitmapGetWidth(bitmap), h = UltralightCApi.BitmapGetHeight(bitmap);
            if (UltralightCApi.BitmapGetFormat(bitmap) != UltralightCApi.BitmapFormat.Bgra8UNormSrgb || UltralightCApi.BitmapGetBpp(bitmap) != 4)
            { lastError = "Неожиданный формат поверхности Ultralight."; return; }
            if (w != (uint)texture.width || h != (uint)texture.height)
            {
                Destroy(texture);
                texture = new Texture2D((int)w, (int)h, TextureFormat.BGRA32, false, true);
                image.texture = texture;
            }
            UltralightCApi.BitmapLockPixels(bitmap);
            try
            {
                IntPtr pixels = UltralightCApi.BitmapRawPixels(bitmap);
                uint rowBytes = UltralightCApi.BitmapGetRowBytes(bitmap);
                // LoadRawTextureData(byte[]) instead of GetRawTextureData<T>():
                // the generic overload returns NativeArray<byte>, which Marshal.Copy
                // does not accept.
                var bytes = new byte[w * 4u * h];
                if (rowBytes == w * 4u)
                {
                    Marshal.Copy(pixels, bytes, 0, bytes.Length);
                }
                else // padded rows: copy row by row through a scratch buffer
                {
                    var scratch = new byte[rowBytes];
                    int stride = (int)(w * 4u);
                    for (int y = 0; y < (int)h; y++)
                    {
                        Marshal.Copy(pixels + y * (int)rowBytes, scratch, 0, stride);
                        Array.Copy(scratch, 0, bytes, y * stride, stride);
                    }
                }
                texture.LoadRawTextureData(bytes);
            }
            finally { UltralightCApi.BitmapUnlockPixels(bitmap); }
            texture.Apply(false, false);
            UltralightCApi.SurfaceClearDirtyBounds(surface);
        }

        void ForwardInput()
        {
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            Vector3 mouse = UnityEngine.Input.mousePosition;
            int x = Mathf.RoundToInt(mouse.x / UiScale), y = Mathf.RoundToInt((Screen.height - mouse.y) / UiScale);
            if (mouse != previousMouse)
            {
                UltralightCApi.FireMouseEvent(view, UltralightCApi.MouseEventType.MouseMoved, x, y, UltralightCApi.MouseButton.None);
                previousMouse = mouse;
            }
            if (UnityEngine.Input.GetMouseButtonDown(0)) UltralightCApi.FireMouseEvent(view, UltralightCApi.MouseEventType.MouseDown, x, y, UltralightCApi.MouseButton.Left);
            if (UnityEngine.Input.GetMouseButtonUp(0)) UltralightCApi.FireMouseEvent(view, UltralightCApi.MouseEventType.MouseUp, x, y, UltralightCApi.MouseButton.Left);
            if (UnityEngine.Input.GetMouseButtonDown(1)) UltralightCApi.FireMouseEvent(view, UltralightCApi.MouseEventType.MouseDown, x, y, UltralightCApi.MouseButton.Right);
            if (UnityEngine.Input.GetMouseButtonUp(1)) UltralightCApi.FireMouseEvent(view, UltralightCApi.MouseEventType.MouseUp, x, y, UltralightCApi.MouseButton.Right);
            float scroll = UnityEngine.Input.mouseScrollDelta.y;
            if (scroll != 0) UltralightCApi.FireScrollEvent(view, 0, Mathf.RoundToInt(-scroll * 100f));
            // Keyboard: mapped codes only. Full text input needs proper text events
            // and is not implemented in this prototype.
            if (UnityEngine.Input.anyKeyDown)
                foreach (var pair in KeyMap)
                    if (UnityEngine.Input.GetKeyDown(pair.Key))
                        UltralightCApi.FireKeyEvent(view, UltralightCApi.KeyEventType.KeyDown, Modifiers(), pair.Value, TextFor(pair.Value));
            foreach (var pair in KeyMap)
                if (UnityEngine.Input.GetKeyUp(pair.Key))
                    UltralightCApi.FireKeyEvent(view, UltralightCApi.KeyEventType.KeyUp, Modifiers(), pair.Value, TextFor(pair.Value));
#endif
        }

        static uint Modifiers()
        {
            uint m = 0;
            if (UnityEngine.Input.GetKey(KeyCode.LeftAlt) || UnityEngine.Input.GetKey(KeyCode.RightAlt)) m |= (uint)UltralightCApi.KeyEventModifiers.Alt;
            if (UnityEngine.Input.GetKey(KeyCode.LeftControl) || UnityEngine.Input.GetKey(KeyCode.RightControl)) m |= (uint)UltralightCApi.KeyEventModifiers.Ctrl;
            if (UnityEngine.Input.GetKey(KeyCode.LeftShift) || UnityEngine.Input.GetKey(KeyCode.RightShift)) m |= (uint)UltralightCApi.KeyEventModifiers.Shift;
            if (UnityEngine.Input.GetKey(KeyCode.LeftApple) || UnityEngine.Input.GetKey(KeyCode.RightApple)) m |= (uint)UltralightCApi.KeyEventModifiers.Meta;
            return m;
        }

        // Windows VK codes for the keys the HUD prototype uses.
        static readonly System.Collections.Generic.Dictionary<KeyCode, int> KeyMap = new System.Collections.Generic.Dictionary<KeyCode, int>
        {
            { KeyCode.Escape, 27 }, { KeyCode.Tab, 9 }, { KeyCode.Return, 13 }, { KeyCode.Backspace, 8 }, { KeyCode.Space, 32 },
            { KeyCode.LeftArrow, 37 }, { KeyCode.UpArrow, 38 }, { KeyCode.RightArrow, 39 }, { KeyCode.DownArrow, 40 },
            { KeyCode.LeftShift, 16 }, { KeyCode.RightShift, 16 }, { KeyCode.LeftControl, 17 }, { KeyCode.RightControl, 17 },
            { KeyCode.A, 65 }, { KeyCode.B, 66 }, { KeyCode.C, 67 }, { KeyCode.D, 68 }, { KeyCode.E, 69 }, { KeyCode.F, 70 },
            { KeyCode.G, 71 }, { KeyCode.H, 72 }, { KeyCode.I, 73 }, { KeyCode.J, 74 }, { KeyCode.K, 75 }, { KeyCode.L, 76 },
            { KeyCode.M, 77 }, { KeyCode.N, 78 }, { KeyCode.O, 79 }, { KeyCode.P, 80 }, { KeyCode.Q, 81 }, { KeyCode.R, 82 },
            { KeyCode.S, 83 }, { KeyCode.T, 84 }, { KeyCode.U, 85 }, { KeyCode.V, 86 }, { KeyCode.W, 87 }, { KeyCode.X, 88 },
            { KeyCode.Y, 89 }, { KeyCode.Z, 90 },
            { KeyCode.Alpha0, 48 }, { KeyCode.Alpha1, 49 }, { KeyCode.Alpha2, 50 }, { KeyCode.Alpha3, 51 }, { KeyCode.Alpha4, 52 },
            { KeyCode.Alpha5, 53 }, { KeyCode.Alpha6, 54 }, { KeyCode.Alpha7, 55 }, { KeyCode.Alpha8, 56 }, { KeyCode.Alpha9, 57 },
            { KeyCode.F1, 112 }, { KeyCode.F2, 113 }, { KeyCode.F3, 114 }, { KeyCode.F4, 115 }, { KeyCode.F5, 116 }, { KeyCode.F6, 117 },
        };

        static string TextFor(int windowsKeyCode)
        {
            switch (windowsKeyCode)
            {
                case 13: return "\r";
                case 8: return "\b";
                case 9: return "\t";
                case 27: return "\x1B";
                case 32: return " ";
                case 38: return "\x1B[A";
                case 40: return "\x1B[B";
                case 37: return "\x1B[D";
                case 39: return "\x1B[C";
                case 65: return "a"; case 66: return "b"; case 67: return "c"; case 68: return "d"; case 69: return "e";
                case 70: return "f"; case 71: return "g"; case 72: return "h"; case 73: return "i"; case 74: return "j";
                case 75: return "k"; case 76: return "l"; case 77: return "m"; case 78: return "n"; case 79: return "o";
                case 80: return "p"; case 81: return "q"; case 82: return "r"; case 83: return "s"; case 84: return "t";
                case 85: return "u"; case 86: return "v"; case 87: return "w"; case 88: return "x"; case 89: return "y"; case 90: return "z";
                default: return windowsKeyCode >= 48 && windowsKeyCode <= 57 ? ((char)windowsKeyCode).ToString() : "";
            }
        }

        void DrainQueue()
        {
            if (!ready) return;
            string json = UltralightCApi.EvaluateScript(view, "window.__kamenDrain()", out string exception);
            if (exception != null) { lastError = "JS exception: " + exception; return; }
            if (string.IsNullOrEmpty(json) || json == "[]" || json.Length < 2) return;
            if (!BridgeProtocol.TryParseArray(json, out BridgeMessage[] messages, out string error))
            { lastError = "Мост: " + error + " Сообщение отброшено."; return; }
            foreach (var message in messages)
                try { CommandReceived?.Invoke(message); }
                catch (Exception e) { lastError = "Обработчик команды: " + e.Message; }
        }

        // Push host state to the page. json must come from BridgeProtocol.StateJson
        // or the application; it is embedded verbatim, so it must be trusted JSON.
        public void PushState(string json)
        {
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            if (view == IntPtr.Zero || json == null || json.Length > BridgeProtocol.MaxMessageChars) return;
            UltralightCApi.EvaluateScript(view, "window.kamenPush&&window.kamenPush(" + json + ")", out _);
#endif
        }

        void OnCursor(IntPtr view, UltralightCApi.Cursor cursor, IntPtr userData) => cursorCallbackSafe(cursor);
        void cursorCallbackSafe(UltralightCApi.Cursor cursor)
        {
            try
            {
                switch (cursor)
                {
                    case UltralightCApi.Cursor.Hand: Cursor.SetCursor(null, Vector2.zero, CursorMode.Auto); break;
                    case UltralightCApi.Cursor.IBeam: Cursor.SetCursor(null, Vector2.zero, CursorMode.Auto); break;
                    default: Cursor.SetCursor(null, Vector2.zero, CursorMode.Auto); break;
                }
            }
            catch { /* cursor resources are optional */ }
        }
        void OnConsole(IntPtr view, UltralightCApi.MessageSource source, UltralightCApi.MessageLevel level, IntPtr message, uint line, uint column, IntPtr sourceId, IntPtr userData)
        {
            string text = UltralightCApi.ReadString(message);
            if (level == UltralightCApi.MessageLevel.Error) Debug.LogWarning("Ultralight console: " + text);
        }
        void OnFail(IntPtr view, ulong frameId, bool isMainFrame, IntPtr url, IntPtr description, IntPtr errorDomain, int errorCode, IntPtr userData)
        {
            lastError = status = "Загрузка страницы не удалась: " + UltralightCApi.ReadString(description);
        }
        void OnUrl(IntPtr view, IntPtr url, IntPtr userData)
        {
            // Guardrail: the view must stay on the local prototype page.
            string value = UltralightCApi.ReadString(url);
            if (!AllowRemoteUrl && !value.StartsWith("file://", StringComparison.Ordinal))
            {
                lastError = "Страница пыталась сменить адрес: " + value;
                IntPtr html = UltralightCApi.CreateString("<body style='background:#200;color:#eee'>Навигация заблокирована хостом.</body>");
                try { UltralightCApi.ViewLoadHtml(view, html); } finally { UltralightCApi.DestroyString(html); }
            }
        }

        void OnGUI()
        {
            if (lastError.Length > 0) GUI.Label(new Rect(12, 280, 600, 60), lastError);
        }

        void OnDestroy()
        {
            if (disposed) return; disposed = true;
            if (view != IntPtr.Zero) { UltralightCApi.DestroyView(view); view = IntPtr.Zero; }
            if (renderer != IntPtr.Zero) { UltralightCApi.DestroyRenderer(renderer); renderer = IntPtr.Zero; }
            if (texture != null) Destroy(texture);
            cursorCallback = null; consoleCallback = null; failCallback = null; urlCallback = null;
        }
    }
}
