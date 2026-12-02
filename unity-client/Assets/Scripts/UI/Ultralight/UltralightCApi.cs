using System;
using System.Runtime.InteropServices;
using System.Text;

namespace KamenSerdtsa.UI.Ultralight
{
    // P/Invoke for the STABLE Ultralight 1.4.x C API (Ultralight.dll + AppCore.dll).
    // Signatures cross-checked against the public MIT bindings (UltralightSharp,
    // UltralightNet). The native SDK is NOT part of this repository and must not be
    // committed: the user downloads it, accepts the Ultralight license and places
    // Ultralight.dll, UltralightCore.dll, WebCore.dll and AppCore.dll (x86_64)
    // into Assets/Plugins/Ultralight/. Until then every call throws DllNotFoundException.
    public static class UltralightCApi
    {
        const string Lib = "Ultralight";
        const string AppCoreLib = "AppCore";

        public enum KeyEventType : int { KeyDown = 0, KeyUp = 1, RawKeyDown = 2 }
        public enum MouseEventType : int { MouseMoved = 0, MouseDown = 1, MouseUp = 2 }
        public enum MouseButton : int { None = 0, Left = 1, Middle = 2, Right = 3 }
        public enum ScrollEventType : int { ScrollByPixel = 0, ScrollByPage = 1 }
        public enum BitmapFormat : int { A8UNorm = 0, Bgra8UNormSrgb = 1 }
        public enum MessageSource : int { Console = 0, Network = 1 }
        public enum MessageLevel : int { Error = 0, Warning = 1, Log = 2, Debug = 3, Info = 4 }
        [Flags] public enum KeyEventModifiers : uint { Alt = 1, Ctrl = 2, Shift = 4, Meta = 8 }
        // Legacy ULCursor values, in the API's enum order.
        public enum Cursor : int { Pointer = 0, Cross, Hand, IBeam, Wait, EastWestResize, NorthSouthResize, NorthEastSouthWestResize, NorthWestSouthEastResize, MiddlePanning, EastPanning, NorthPanning, WestPanning, SouthPanning, Moving, Grab, Grabbing, CellMenu, NoDrop, Copy, None }

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void ChangeTitleCallback(IntPtr view, IntPtr title, IntPtr userData);
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void ChangeUrlCallback(IntPtr view, IntPtr url, IntPtr userData);
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void ChangeCursorCallback(IntPtr view, Cursor cursor, IntPtr userData);
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void AddConsoleMessageCallback(IntPtr view, MessageSource source, MessageLevel level, IntPtr message, uint lineNumber, uint columnNumber, IntPtr sourceId, IntPtr userData);
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void BeginLoadingCallback(IntPtr view, ulong frameId, [MarshalAs(UnmanagedType.U1)] bool isMainFrame, IntPtr url, IntPtr userData);
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void FailLoadingCallback(IntPtr view, ulong frameId, [MarshalAs(UnmanagedType.U1)] bool isMainFrame, IntPtr url, IntPtr description, IntPtr errorDomain, int errorCode, IntPtr userData);
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void DomReadyCallback(IntPtr view, ulong frameId, [MarshalAs(UnmanagedType.U1)] bool isMainFrame, IntPtr url, IntPtr userData);

        // ---- strings: ULString is a UTF-16 string with a UTF-8 constructor. ----
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulCreateStringUTF8")]
        static extern IntPtr ulCreateStringUtf8(byte[] utf8, UIntPtr length);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulDestroyString")]
        static extern void ulDestroyString(IntPtr str);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulStringGetData")]
        static extern IntPtr ulStringGetData(IntPtr str);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulStringGetLength")]
        static extern UIntPtr ulStringGetLength(IntPtr str);

        public static IntPtr CreateString(string value)
        {
            if (value == null) return IntPtr.Zero;
            byte[] utf8 = Encoding.UTF8.GetBytes(value);
            IntPtr result = ulCreateStringUtf8(utf8, (UIntPtr)utf8.Length);
            Array.Clear(utf8, 0, utf8.Length);
            return result;
        }
        public static void DestroyString(IntPtr str) { if (str != IntPtr.Zero) ulDestroyString(str); }
        public static string ReadString(IntPtr str)
        {
            if (str == IntPtr.Zero) return "";
            int chars = checked((int)ulStringGetLength(str));
            if (chars <= 0) return "";
            var buffer = new char[chars];
            Marshal.Copy(ulStringGetData(str), buffer, 0, chars);
            return new string(buffer);
        }

        // ---- core ----
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulVersionMajor")] public static extern uint VersionMajor();
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulVersionMinor")] public static extern uint VersionMinor();
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulVersionPatch")] public static extern uint VersionPatch();
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulCreateConfig")] public static extern IntPtr CreateConfig(IntPtr config /* ULConfig* or NULL */);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulDestroyConfig")] public static extern void DestroyConfig(IntPtr config);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulCreateRenderer")] public static extern IntPtr CreateRenderer(IntPtr config);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulDestroyRenderer")] public static extern void DestroyRenderer(IntPtr renderer);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulUpdate")] public static extern void Update(IntPtr renderer);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulRender")] public static extern void Render(IntPtr renderer);
        // В этом билде SDK (см. Assets/Plugins/Ultralight/NOTICE.txt) очистка
        // памяти экспортируется как ulPurgeMemory, логгер — ulPlatformSetLogger
        // (принимает указатель на Logger-объект, а не пару callback/userData).
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulPurgeMemory")] public static extern void PurgeMemory(IntPtr renderer);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulPlatformSetLogger")] public static extern void SetLogger(IntPtr logger);
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void LoggerCallback(IntPtr logState, MessageLevel level, IntPtr message, IntPtr userData);

        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulDefaultSession")] public static extern IntPtr DefaultSession(IntPtr renderer);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulCreateSession")] public static extern IntPtr CreateSession(IntPtr renderer, IntPtr sessionName, [MarshalAs(UnmanagedType.U1)] bool persistent, IntPtr diskPath);

        // ---- platform services (AppCore.dll) ----
        [DllImport(AppCoreLib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulEnablePlatformFontLoader")] public static extern void EnablePlatformFontLoader();
        [DllImport(AppCoreLib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulEnablePlatformFileSystem")] public static extern void EnablePlatformFileSystem(IntPtr baseDir);
        [DllImport(AppCoreLib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulEnableDefaultLogger")] public static extern void EnableDefaultLogger(IntPtr logPath);

        // ---- views: legacy ulCreateView(renderer, w, h, transparent, session, force_cpu_renderer) ----
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulCreateView")]
        public static extern IntPtr CreateView(IntPtr renderer, uint width, uint height, [MarshalAs(UnmanagedType.U1)] bool transparent, IntPtr session, [MarshalAs(UnmanagedType.U1)] bool forceCpuRenderer);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulDestroyView")] public static extern void DestroyView(IntPtr view);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewLoadURL")] public static extern void ViewLoadUrl(IntPtr view, IntPtr url);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewLoadHTML")] public static extern void ViewLoadHtml(IntPtr view, IntPtr html);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewResize")] public static extern void ViewResize(IntPtr view, uint width, uint height);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewFocus")] public static extern void ViewFocus(IntPtr view);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewUnfocus")] public static extern void ViewUnfocus(IntPtr view);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewEvaluateScript")]
        static extern IntPtr ulViewEvaluateScript(IntPtr view, IntPtr script, out IntPtr exception);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewGetSurface")] public static extern IntPtr ViewGetSurface(IntPtr view);

        public static string EvaluateScript(IntPtr view, string script, out string exception)
        {
            IntPtr js = CreateString(script);
            try
            {
                IntPtr result = ulViewEvaluateScript(view, js, out IntPtr exceptionString);
                exception = exceptionString != IntPtr.Zero ? ReadString(exceptionString) : null;
                string value = ReadString(result);
                if (result != IntPtr.Zero) DestroyString(result);
                if (exceptionString != IntPtr.Zero) DestroyString(exceptionString);
                return value;
            }
            finally { DestroyString(js); }
        }

        // ---- input ----
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulCreateKeyEvent")]
        static extern IntPtr ulCreateKeyEvent(KeyEventType type, uint modifiers, int virtualKeyCode, int nativeKeyCode, IntPtr text, IntPtr unmodifiedText, [MarshalAs(UnmanagedType.U1)] bool isKeypad, [MarshalAs(UnmanagedType.U1)] bool isAutoRepeat, [MarshalAs(UnmanagedType.U1)] bool isSystemKey);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulDestroyKeyEvent")] static extern void ulDestroyKeyEvent(IntPtr evt);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewFireKeyEvent")] public static extern void ViewFireKeyEvent(IntPtr view, IntPtr evt);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulCreateMouseEvent")]
        static extern IntPtr ulCreateMouseEvent(MouseEventType type, int x, int y, MouseButton button);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulDestroyMouseEvent")] static extern void ulDestroyMouseEvent(IntPtr evt);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewFireMouseEvent")] public static extern void ViewFireMouseEvent(IntPtr view, IntPtr evt);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulCreateScrollEvent")]
        static extern IntPtr ulCreateScrollEvent(ScrollEventType type, int deltaX, int deltaY);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulDestroyScrollEvent")] static extern void ulDestroyScrollEvent(IntPtr evt);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewFireScrollEvent")] public static extern void ViewFireScrollEvent(IntPtr view, IntPtr evt);

        public static void FireKeyEvent(IntPtr view, KeyEventType type, uint modifiers, int windowsKeyCode, string text, bool isAutoRepeat = false)
        {
            IntPtr keyText = CreateString(text), empty = CreateString("");
            try
            {
                IntPtr evt = ulCreateKeyEvent(type, (uint)modifiers, windowsKeyCode, windowsKeyCode, keyText, empty, false, isAutoRepeat, false);
                if (evt != IntPtr.Zero) { ViewFireKeyEvent(view, evt); ulDestroyKeyEvent(evt); }
            }
            finally { DestroyString(keyText); DestroyString(empty); }
        }
        public static void FireMouseEvent(IntPtr view, MouseEventType type, int x, int y, MouseButton button)
        {
            IntPtr evt = ulCreateMouseEvent(type, x, y, button);
            if (evt != IntPtr.Zero) { ViewFireMouseEvent(view, evt); ulDestroyMouseEvent(evt); }
        }
        public static void FireScrollEvent(IntPtr view, int deltaX, int deltaY)
        {
            IntPtr evt = ulCreateScrollEvent(ScrollEventType.ScrollByPixel, deltaX, deltaY);
            if (evt != IntPtr.Zero) { ViewFireScrollEvent(view, evt); ulDestroyScrollEvent(evt); }
        }

        // ---- view callbacks ----
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewSetChangeTitleCallback")] public static extern void ViewSetChangeTitleCallback(IntPtr view, ChangeTitleCallback callback, IntPtr userData);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewSetChangeURLCallback")] public static extern void ViewSetChangeUrlCallback(IntPtr view, ChangeUrlCallback callback, IntPtr userData);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewSetChangeCursorCallback")] public static extern void ViewSetChangeCursorCallback(IntPtr view, ChangeCursorCallback callback, IntPtr userData);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewSetAddConsoleMessageCallback")] public static extern void ViewSetAddConsoleMessageCallback(IntPtr view, AddConsoleMessageCallback callback, IntPtr userData);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewSetBeginLoadingCallback")] public static extern void ViewSetBeginLoadingCallback(IntPtr view, BeginLoadingCallback callback, IntPtr userData);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewSetFailLoadingCallback")] public static extern void ViewSetFailLoadingCallback(IntPtr view, FailLoadingCallback callback, IntPtr userData);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulViewSetDOMReadyCallback")] public static extern void ViewSetDomReadyCallback(IntPtr view, DomReadyCallback callback, IntPtr userData);

        // ---- CPU bitmap surface ----
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulSurfaceGetDirtyBounds")]
        public static extern UltralightRect SurfaceGetDirtyBounds(IntPtr surface);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulSurfaceClearDirtyBounds")] public static extern void SurfaceClearDirtyBounds(IntPtr surface);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulBitmapSurfaceGetBitmap")] public static extern IntPtr BitmapSurfaceGetBitmap(IntPtr surface);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulBitmapGetWidth")] public static extern uint BitmapGetWidth(IntPtr bitmap);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulBitmapGetHeight")] public static extern uint BitmapGetHeight(IntPtr bitmap);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulBitmapGetFormat")] public static extern BitmapFormat BitmapGetFormat(IntPtr bitmap);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulBitmapGetBpp")] public static extern uint BitmapGetBpp(IntPtr bitmap);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulBitmapGetRowBytes")] public static extern uint BitmapGetRowBytes(IntPtr bitmap);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulBitmapGetSize")] public static extern uint BitmapGetSize(IntPtr bitmap);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulBitmapLockPixels")] public static extern void BitmapLockPixels(IntPtr bitmap);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulBitmapUnlockPixels")] public static extern void BitmapUnlockPixels(IntPtr bitmap);
        [DllImport(Lib, CallingConvention = CallingConvention.Cdecl, EntryPoint = "ulBitmapRawPixels")] public static extern IntPtr BitmapRawPixels(IntPtr bitmap);
    }

    // Legacy ULRect: float {left, top, right, bottom}, passed by value.
    [StructLayout(LayoutKind.Sequential)]
    public struct UltralightRect
    {
        public float Left, Top, Right, Bottom;
        public int WidthInt => (int)(Right - Left);
        public int HeightInt => (int)(Bottom - Top);
    }
}
