using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace KamenSerdtsa.Updates
{
    public sealed class ClientFile
    {
        public string Path { get; private set; }
        public string Sha1 { get; private set; }
        public long Size { get; private set; }
        public ClientFile(string path, string sha1, long size) { Path = path; Sha1 = sha1; Size = size; }
    }
    // Inactive staging only. This DOES NOT authenticate or activate updates.
    // Existing server's SHA-1 hashes detect accidental corruption, not malicious code.
    // The caller must use a trusted server and authenticated transport, vet the
    // manifest and UI host's permissions, and implement atomic activation/rollback.
    public static class ClientUpdateStager
    {
        const long MaxFile = 32L * 1024 * 1024, MaxTotal = 256L * 1024 * 1024;
        static readonly HashSet<string> Reserved = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9" };
        public static string ValidatePath(string path)
        {
            if (string.IsNullOrEmpty(path) || path.Length > 240 || path[0] != '/' || path.StartsWith("//", StringComparison.Ordinal)) throw new InvalidDataException("Invalid client path.");
            string[] parts = path.Substring(1).Split('/');
            foreach (var part in parts)
            {
                if (part.Length == 0 || part.Length > 120 || part == "." || part == ".." || part.EndsWith(".", StringComparison.Ordinal) || part.EndsWith(" ", StringComparison.Ordinal) || Reserved.Contains(part.Split('.')[0])) throw new InvalidDataException("Invalid client path component.");
                foreach (char c in part) if (c < 32 || c == 127 || "\\:*?\"<>|".IndexOf(c) >= 0) throw new InvalidDataException("Invalid client path character.");
            }
            if (parts[0].Equals("dev", StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Dev files are not client assets.");
            return string.Join(Path.DirectorySeparatorChar.ToString(), parts);
        }
        static bool IsSha1(string hash)
        {
            if (hash == null || hash.Length != 40) return false;
            foreach (char c in hash) if (!(c >= '0' && c <= '9') && !(c >= 'a' && c <= 'f')) return false;
            return true;
        }
        static string Hex(byte[] bytes) { var s = new StringBuilder(bytes.Length * 2); foreach (byte b in bytes) s.Append(b.ToString("x2")); return s.ToString(); }
        // root is an application-private folder. A fresh random child is returned;
        // failures remove it and leave the active version untouched. Caller owns it.
        public static async Task<string> StageAsync(string root, IReadOnlyList<ClientFile> files, Func<string, CancellationToken, Task<Stream>> fetch, CancellationToken ct)
        {
            if (string.IsNullOrEmpty(root) || files == null || fetch == null) throw new ArgumentNullException();
            if (files.Count == 0 || files.Count > 10000) throw new InvalidDataException("Invalid file count.");
            long total = 0; var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase); var names = new List<string>(files.Count);
            foreach (var entry in files)
            {
                if (entry == null || !IsSha1(entry.Sha1) || entry.Size < 0 || entry.Size > MaxFile) throw new InvalidDataException("Invalid file metadata.");
                string name = ValidatePath(entry.Path);
                if (!paths.Add(name)) throw new InvalidDataException("Duplicate client path.");
                total += entry.Size; if (total > MaxTotal) throw new InvalidDataException("Client update too large."); names.Add(name);
            }
            // Reject file/directory collisions on case-insensitive Windows.
            foreach (string name in names)
            {
                string parent = Path.GetDirectoryName(name);
                while (!string.IsNullOrEmpty(parent)) { if (paths.Contains(parent)) throw new InvalidDataException("File/directory collision."); parent = Path.GetDirectoryName(parent); }
            }
            Directory.CreateDirectory(root);
            string stage = Path.Combine(Path.GetFullPath(root), "stage-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            try
            {
                for (int i = 0; i < files.Count; i++)
                {
                    ct.ThrowIfCancellationRequested(); var entry = files[i]; string dest = Path.Combine(stage, names[i]); Directory.CreateDirectory(Path.GetDirectoryName(dest));
                    using (var source = await fetch(entry.Path, ct).ConfigureAwait(false))
                    using (var output = new FileStream(dest, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true))
                    using (var sha = SHA1.Create())
                    {
                        if (source == null || !source.CanRead) throw new IOException("Invalid client download.");
                        var buffer = new byte[81920]; long received = 0; int n;
                        while ((n = await source.ReadAsync(buffer, 0, buffer.Length, ct).ConfigureAwait(false)) != 0)
                        {
                            received += n; if (received > entry.Size) throw new InvalidDataException("Client file too large.");
                            sha.TransformBlock(buffer, 0, n, buffer, 0); await output.WriteAsync(buffer, 0, n, ct).ConfigureAwait(false);
                        }
                        sha.TransformFinalBlock(buffer, 0, 0);
                        if (received != entry.Size || Hex(sha.Hash) != entry.Sha1) throw new InvalidDataException("Client file hash or size mismatch.");
                        await output.FlushAsync(ct).ConfigureAwait(false);
                    }
                }
                return stage;
            }
            catch { try { Directory.Delete(stage, true); } catch { } throw; }
        }
    }
}
