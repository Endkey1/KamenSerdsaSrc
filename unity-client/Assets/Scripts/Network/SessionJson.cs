using System;
using System.Text;

namespace KamenSerdtsa.Network
{
    // Narrow JSON reader for the protocol envelope, not a general-purpose JSON API.
    // Other game data stays as JSON and must be parsed by the application.
    internal sealed class SessionJson
    {
        readonly string text;
        int at;
        SessionJson(string text) { this.text = text ?? ""; }
        void Ws() { while (at < text.Length && (text[at] == ' ' || text[at] == '\n' || text[at] == '\r' || text[at] == '\t')) at++; }
        bool Take(char c) { Ws(); if (at < text.Length && text[at] == c) { at++; return true; } return false; }
        void Need(char c) { if (!Take(c)) throw new FormatException("Invalid JSON envelope"); }
        bool Word(string word)
        {
            Ws();
            if (at + word.Length > text.Length || string.CompareOrdinal(text, at, word, 0, word.Length) != 0) return false;
            at += word.Length; return true;
        }
        string String()
        {
            Need('"'); var b = new StringBuilder();
            while (at < text.Length)
            {
                char c = text[at++];
                if (c == '"') return b.ToString();
                if (c < 32) throw new FormatException("Invalid JSON string");
                if (c != '\\') { b.Append(c); continue; }
                if (at == text.Length) throw new FormatException("Invalid JSON escape");
                switch (text[at++])
                {
                    case '"': b.Append('"'); break; case '\\': b.Append('\\'); break; case '/': b.Append('/'); break;
                    case 'b': b.Append('\b'); break; case 'f': b.Append('\f'); break; case 'n': b.Append('\n'); break;
                    case 'r': b.Append('\r'); break; case 't': b.Append('\t'); break;
                    case 'u':
                        if (at + 4 > text.Length || !ushort.TryParse(text.Substring(at, 4), System.Globalization.NumberStyles.HexNumber, System.Globalization.CultureInfo.InvariantCulture, out ushort ch)) throw new FormatException("Invalid Unicode escape");
                        b.Append((char)ch); at += 4; break;
                    default: throw new FormatException("Invalid JSON escape");
                }
            }
            throw new FormatException("Unterminated JSON string");
        }
        void Skip(int depth)
        {
            if (depth > 64) throw new FormatException("JSON nesting limit");
            Ws(); if (at == text.Length) throw new FormatException("Missing value");
            if (text[at] == '"') { String(); return; }
            if (Take('{'))
            {
                if (Take('}')) return;
                do { String(); Need(':'); Skip(depth + 1); } while (Take(','));
                Need('}'); return;
            }
            if (Take('['))
            {
                if (Take(']')) return;
                do { Skip(depth + 1); } while (Take(','));
                Need(']'); return;
            }
            if (Word("true") || Word("false") || Word("null")) return;
            int start = at;
            while (at < text.Length && "-+0123456789.eE".IndexOf(text[at]) >= 0) at++;
            if (start == at || !double.TryParse(text.Substring(start, at - start), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out _)) throw new FormatException("Invalid JSON value");
        }
        public static string EventName(string json)
        {
            var p = new SessionJson(json); p.Need('['); string name = p.String();
            if (!p.Take(',') && !p.Take(']')) throw new FormatException("Invalid event envelope");
            return name;
        }
        internal enum AuthResult { Success, Rejected, Retry }
        public static AuthResult AuthReply(string json)
        {
            var p = new SessionJson(json); p.Need('['); p.Need('{'); bool found = false, ok = false, banned = false, error = false;
            if (!p.Take('}'))
            {
                do
                {
                    string key = p.String(); p.Need(':');
                    if (key == "ok")
                    {
                        if (found) throw new FormatException("Duplicate ok");
                        found = true;
                        if (p.Word("true")) ok = true;
                        else if (p.Word("false")) ok = false;
                        else throw new FormatException("Invalid ok");
                    }
                    else if (key == "banned")
                    {
                        if (p.Word("true")) banned = true;
                        else if (p.Word("false")) banned = false;
                        else throw new FormatException("Invalid banned");
                    }
                    else if (key == "err") error = p.String().Length > 0;
                    else p.Skip(0);
                } while (p.Take(','));
                p.Need('}');
            }
            p.Need(']'); p.Ws();
            if (!found || p.at != p.text.Length) throw new FormatException("Invalid auth response");
            if (ok) return AuthResult.Success;
            // The server's rate limiter sends {ok:false,err:...} without banned;
            // invalid tokens have no error text and bans have banned:true.
            return error && !banned ? AuthResult.Retry : AuthResult.Rejected;
        }
    }
}
