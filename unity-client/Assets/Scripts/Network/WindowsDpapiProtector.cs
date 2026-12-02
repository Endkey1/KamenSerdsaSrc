using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

namespace KamenSerdtsa.Network
{
    // Windows DPAPI, CurrentUser scope. Windows player/editor only.
    public sealed class WindowsDpapiProtector : ITokenProtector
    {
        [StructLayout(LayoutKind.Sequential)] struct Blob { public int Size; public IntPtr Data; }
        [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern bool CryptProtectData(ref Blob data, string description, ref Blob entropy, IntPtr reserved, IntPtr prompt, int flags, out Blob output);
        [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern bool CryptUnprotectData(ref Blob data, IntPtr description, ref Blob entropy, IntPtr reserved, IntPtr prompt, int flags, out Blob output);
        [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr handle);
        public byte[] Protect(byte[] data, byte[] entropy) { return Transform(data, entropy, true); }
        public byte[] Unprotect(byte[] data, byte[] entropy) { return Transform(data, entropy, false); }
        static byte[] Transform(byte[] data, byte[] entropy, bool protect)
        {
            if (Environment.OSVersion.Platform != PlatformID.Win32NT) throw new PlatformNotSupportedException("DPAPI requires Windows.");
            if (data == null || entropy == null) throw new ArgumentNullException();
            var d = new Blob(); var e = new Blob(); var output = new Blob();
            try
            {
                d.Size = data.Length; d.Data = Marshal.AllocHGlobal(data.Length); Marshal.Copy(data, 0, d.Data, data.Length);
                e.Size = entropy.Length; e.Data = Marshal.AllocHGlobal(entropy.Length); Marshal.Copy(entropy, 0, e.Data, entropy.Length);
                bool ok = protect ? CryptProtectData(ref d, null, ref e, IntPtr.Zero, IntPtr.Zero, 1, out output)
                                  : CryptUnprotectData(ref d, IntPtr.Zero, ref e, IntPtr.Zero, IntPtr.Zero, 1, out output);
                if (!ok) throw new CryptographicException("Windows DPAPI failed.", new Win32Exception(Marshal.GetLastWin32Error()));
                var result = new byte[output.Size]; Marshal.Copy(output.Data, result, 0, result.Length); return result;
            }
            finally
            {
                if (d.Data != IntPtr.Zero) { for (int i = 0; i < d.Size; i++) Marshal.WriteByte(d.Data, i, 0); Marshal.FreeHGlobal(d.Data); }
                if (e.Data != IntPtr.Zero) Marshal.FreeHGlobal(e.Data);
                if (output.Data != IntPtr.Zero) { for (int i = 0; i < output.Size; i++) Marshal.WriteByte(output.Data, i, 0); LocalFree(output.Data); }
            }
        }
    }
}
