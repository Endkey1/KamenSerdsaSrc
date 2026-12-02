using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace KamenSerdtsa.Network
{
    public interface ITokenProtector
    {
        byte[] Protect(byte[] data, byte[] entropy);
        byte[] Unprotect(byte[] data, byte[] entropy);
    }
    // Caller must opt in to persistent login. Never use PlayerPrefs or log tokens.
    // The protector must be authenticated OS-backed encryption, not a reversible obfuscator.
    public sealed class TokenStore
    {
        readonly string directory;
        readonly ITokenProtector protector;
        public TokenStore(string directory, ITokenProtector protector)
        {
            if (string.IsNullOrEmpty(directory)) throw new ArgumentException("A private directory is required.", nameof(directory));
            this.directory = Path.GetFullPath(directory);
            this.protector = protector ?? throw new ArgumentNullException(nameof(protector));
        }
        static byte[] Entropy(string address)
        {
            // The normalized endpoint binds tokens to server host, port and path.
            var endpoint = SocketIoWebSocket.Endpoint(address);
            using (var sha = SHA256.Create()) return sha.ComputeHash(Encoding.UTF8.GetBytes("KamenSerdtsa.Token.v1|" + endpoint.AbsoluteUri));
        }
        string PathFor(byte[] entropy)
        {
            var b = new StringBuilder(); foreach (byte c in entropy) b.Append(c.ToString("x2"));
            return Path.Combine(directory, b + ".token");
        }
        public void Save(string address, string token)
        {
            if (string.IsNullOrEmpty(token)) throw new ArgumentException("Token is required.", nameof(token));
            byte[] plain = Encoding.UTF8.GetBytes(token);
            byte[] entropy, cipher;
            try
            {
                if (plain.Length > 4096) throw new ArgumentException("Token too long.", nameof(token));
                entropy = Entropy(address);
                cipher = protector.Protect(plain, entropy);
            }
            finally { Array.Clear(plain, 0, plain.Length); }
            if (cipher == null || cipher.Length == 0 || cipher.Length > 16384) throw new CryptographicException("Invalid encrypted token.");
            Directory.CreateDirectory(directory);
            string dest = PathFor(entropy), temp = Path.Combine(directory, Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                using (var file = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096, FileOptions.WriteThrough)) { file.Write(cipher, 0, cipher.Length); file.Flush(); }
                if (File.Exists(dest)) File.Replace(temp, dest, null);
                else File.Move(temp, dest);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }
        public string Load(string address)
        {
            byte[] entropy = Entropy(address); string path = PathFor(entropy);
            if (!File.Exists(path)) return null;
            byte[] cipher;
            using (var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (file.Length <= 0 || file.Length > 16384) throw new InvalidDataException("Invalid encrypted token file.");
                cipher = new byte[(int)file.Length]; int at = 0;
                while (at < cipher.Length) { int n = file.Read(cipher, at, cipher.Length - at); if (n == 0) throw new EndOfStreamException(); at += n; }
            }
            byte[] plain = protector.Unprotect(cipher, entropy);
            if (plain == null) throw new CryptographicException("Invalid decrypted token.");
            try
            {
                if (plain.Length == 0 || plain.Length > 4096) throw new CryptographicException("Invalid decrypted token.");
                return new UTF8Encoding(false, true).GetString(plain);
            }
            finally { Array.Clear(plain, 0, plain.Length); }
        }
        public void Delete(string address) { string path = PathFor(Entropy(address)); if (File.Exists(path)) File.Delete(path); }
    }
}
