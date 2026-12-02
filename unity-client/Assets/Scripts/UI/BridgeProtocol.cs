using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace KamenSerdtsa.UI
{
    public enum BridgeCommand { Move, Stop, Gather, Attack, Home, Guard, Fish, Pickup, Drop, Board, CarriageMove, CarriageStop, Climb, Crew, View, Select, Ready }

    public struct BridgeMessage
    {
        public BridgeCommand Command;
        public uint[] Units;          // move/stop/gather/attack/home/guard/fish/pickup/drop/board/climb/crew/select
        public uint[] Targets;        // gather (resource ids), pickup (loot ids)
        public uint[] Queue;          // gather
        public uint[] AttackIds;      // attack
        public string[] AttackTypes;  // attack: "u" | "b" | "c"
        public uint Id;               // board/climb/crew/carriageMove/carriageStop/drop
        public string TargetType;     // attack single target type? no — per-target; drop: "w" | "c"
        public double X, Z, R;        // move/fish: X,Z; view: X,Z,R
        public bool Flag;             // move: deck; guard: on
        public override string ToString() => Command + (Units != null ? " units=" + Units.Length : "");
    }

    // JSON protocol between the Ultralight page and the Unity host. Zero-dependency
    // parser so the same code compiles in Unity and in the offline test harness.
    // The host must treat every page message as untrusted: sizes are capped, ids
    // are checked against known units, and the server re-validates ownership.
    public static class BridgeProtocol
    {
        public const int MaxMessageChars = 64 * 1024;
        public const int MaxMessagesPerDrain = 64;
        public const int MaxUnits = 10000, MaxTargets = 10000, MaxQueue = 800;
        const int MaxDepth = 8;
        public const double MaxCoordinate = 30000, MaxViewRadius = 1200;

        public static bool TryParseArray(string json, out BridgeMessage[] messages, out string error)
        {
            messages = null; error = null;
            if (string.IsNullOrEmpty(json) || json.Length > MaxMessageChars) { error = "Message size limit exceeded."; return false; }
            var p = new Parser(json);
            p.Skip();
            var list = new BridgeMessage[MaxMessagesPerDrain + 1];
            int count = 0;
            if (p.Take('['))
            {
                p.Skip();
                if (p.Take(']')) { messages = Array.Empty<BridgeMessage>(); return true; }
                do
                {
                    if (count >= MaxMessagesPerDrain) { error = "Too many messages in one drain."; return false; }
                    if (!ParseOne(p, ref list[count], ref error)) return false;
                    count++;
                    p.Skip();
                } while (p.Take(','));
                p.Skip();
                if (!p.Take(']')) { error = "Unterminated array."; return false; }
            }
            else if (!ParseOne(p, ref list[0], ref error)) return false;
            else count = 1;
            p.Skip();
            if (!p.AtEnd) { error = "Trailing characters."; return false; }
            messages = new BridgeMessage[count];
            Array.Copy(list, messages, count);
            return true;
        }

        public static bool TryParse(string json, out BridgeMessage message, out string error)
        {
            message = default; error = null;
            if (string.IsNullOrEmpty(json) || json.Length > MaxMessageChars) { error = "Message size limit exceeded."; return false; }
            var p = new Parser(json);
            p.Skip();
            bool ok = ParseOne(p, ref message, ref error);
            if (ok) { p.Skip(); if (!p.AtEnd) { error = "Trailing characters."; return false; } }
            return ok;
        }

        static bool ParseOne(Parser p, ref BridgeMessage msg, ref string error)
        {
            p.Skip();
            if (!p.Take('{')) { error = "Message must be a JSON object."; return false; }
            string cmd = null; bool hasCmd = false;
            var units = new NumList(); var targets = new NumList(); var queue = new NumList();
            var attackTypes = new StrList(); var attackIds = new NumList();
            double x = 0, z = 0, r = 0; bool hasX = false, hasZ = false, hasR = false, flag = false;
            string targetType = null; double id = -1;
            p.Skip();
            if (!p.Take('}'))
            {
                do
                {
                    string key = p.SkipAndString(ref error); if (key == null) return false;
                    p.Skip();
                    if (!p.Take(':')) { error = "Missing ':' after key."; return false; }
                    p.Skip();
                    switch (key)
                    {
                        case "cmd":
                            cmd = p.String(ref error); hasCmd = cmd != null; break;
                        case "units": if (!p.ArrayOfNumbers(units, ref error)) return false; break;
                        case "targets":
                            if (p.SkipPeek == '[' && !p.PeekObjectAt(1)) { if (!p.ArrayOfNumbers(targets, ref error)) return false; }
                            else if (!p.ArrayOfObjects(attackTypes, attackIds, ref error)) return false;
                            break;
                        case "queue": if (!p.ArrayOfNumbers(queue, ref error)) return false; break;
                        case "x": case "z": case "r":
                            double v = p.Number(ref error); if (double.IsNaN(v)) return false;
                            if (key == "x") { x = v; hasX = true; } else if (key == "z") { z = v; hasZ = true; } else { r = v; hasR = true; }
                            break;
                        case "id": id = p.Number(ref error); if (double.IsNaN(id)) return false; break;
                        case "deck": case "on":
                            bool b = p.Bool(ref error); if (error != null) return false;
                            flag = b; break;
                        case "t": targetType = p.String(ref error); if (targetType == null) return false; break;
                        default: if (!p.SkipValue()) { error = "Invalid value."; return false; } break;
                    }
                    p.Skip();
                } while (p.Take(','));
                p.Skip();
                if (!p.Take('}')) { error = "Unterminated object."; return false; }
            }
            if (!hasCmd) { error = "Missing cmd."; return false; }
            switch (cmd)
            {
                case "move":
                    if (!hasX || !hasZ) { error = "move requires x and z."; return false; }
                    if (Math.Abs(x) > MaxCoordinate || Math.Abs(z) > MaxCoordinate) { error = "move coordinate out of range."; return false; }
                    if (!CheckIds(units, MaxUnits, 1, ref error)) return false;
                    msg = new BridgeMessage { Command = BridgeCommand.Move, Units = units.ToArray(), X = x, Z = z, Flag = flag };
                    return true;
                case "stop":
                    if (!CheckIds(units, MaxUnits, 1, ref error)) return false;
                    msg = new BridgeMessage { Command = BridgeCommand.Stop, Units = units.ToArray() }; return true;
                case "gather":
                    if (!CheckIds(units, MaxUnits, 1, ref error)) return false;
                    if (!CheckIds(targets, MaxTargets, 1, ref error)) return false;
                    if (!CheckIds(queue, MaxQueue, 0, ref error)) return false;
                    msg = new BridgeMessage { Command = BridgeCommand.Gather, Units = units.ToArray(), Targets = targets.ToArray(), Queue = queue.ToArray() }; return true;
                case "attack":
                    if (!CheckIds(units, MaxUnits, 1, ref error)) return false;
                    if (attackIds.Count == 0 || attackIds.Count != attackTypes.Count || attackIds.Count > MaxTargets) { error = "attack requires targets."; return false; }
                    for (int i = 0; i < attackTypes.Count; i++)
                        if (attackTypes[i] != "u" && attackTypes[i] != "b" && attackTypes[i] != "c") { error = "Unknown attack target type."; return false; }
                    msg = new BridgeMessage { Command = BridgeCommand.Attack, Units = units.ToArray(), AttackTypes = attackTypes.ToArray(), AttackIds = attackIds.ToArray() }; return true;
                case "home":
                    if (!CheckIds(units, MaxUnits, 1, ref error)) return false;
                    msg = new BridgeMessage { Command = BridgeCommand.Home, Units = units.ToArray() }; return true;
                case "guard":
                    if (!CheckIds(units, MaxUnits, 1, ref error)) return false;
                    msg = new BridgeMessage { Command = BridgeCommand.Guard, Units = units.ToArray(), Flag = flag }; return true;
                case "fish":
                    if (!hasX || !hasZ) { error = "fish requires x and z."; return false; }
                    if (Math.Abs(x) > MaxCoordinate || Math.Abs(z) > MaxCoordinate) { error = "fish coordinate out of range."; return false; }
                    if (!CheckIds(units, MaxUnits, 1, ref error)) return false;
                    msg = new BridgeMessage { Command = BridgeCommand.Fish, Units = units.ToArray(), X = x, Z = z }; return true;
                case "pickup":
                    if (!CheckIds(targets, MaxTargets, 1, ref error)) return false;
                    if (!CheckIds(units, MaxUnits, 1, ref error)) return false;
                    msg = new BridgeMessage { Command = BridgeCommand.Pickup, Targets = targets.ToArray(), Units = units.ToArray() }; return true;
                case "drop":
                    if (targetType != "w" && targetType != "c") { error = "drop target type must be w or c."; return false; }
                    if (id < 0 || id > uint.MaxValue) { error = "drop requires id."; return false; }
                    if (!CheckIds(units, MaxUnits, 1, ref error)) return false;
                    msg = new BridgeMessage { Command = BridgeCommand.Drop, Units = units.ToArray(), TargetType = targetType, Id = (uint)id }; return true;
                case "board": case "climb": case "crew":
                    if (id < 0 || id > uint.MaxValue) { error = cmd + " requires id."; return false; }
                    if (!CheckIds(units, MaxUnits, 1, ref error)) return false;
                    msg = new BridgeMessage { Command = cmd == "board" ? BridgeCommand.Board : cmd == "climb" ? BridgeCommand.Climb : BridgeCommand.Crew, Units = units.ToArray(), Id = (uint)id }; return true;
                case "carriageMove":
                    if (!hasX || !hasZ || id < 0 || id > uint.MaxValue) { error = "carriageMove requires id, x and z."; return false; }
                    msg = new BridgeMessage { Command = BridgeCommand.CarriageMove, Id = (uint)id, X = x, Z = z }; return true;
                case "carriageStop":
                    if (id < 0 || id > uint.MaxValue) { error = "carriageStop requires id."; return false; }
                    msg = new BridgeMessage { Command = BridgeCommand.CarriageStop, Id = (uint)id }; return true;
                case "view":
                    if (!hasX || !hasZ || !hasR || r < 90 || r > MaxViewRadius) { error = "view requires x, z and r in 90..1200."; return false; }
                    msg = new BridgeMessage { Command = BridgeCommand.View, X = x, Z = z, R = r }; return true;
                case "select":
                    if (!CheckIds(units, MaxUnits, 0, ref error)) return false;
                    msg = new BridgeMessage { Command = BridgeCommand.Select, Units = units.ToArray() }; return true;
                case "ready":
                    msg = new BridgeMessage { Command = BridgeCommand.Ready }; return true;
                default:
                    error = "Unknown command: " + cmd; return false;
            }
        }

        static bool CheckIds(NumList list, int max, int minCount, ref string error)
        {
            if (list.Count < minCount) { error = "At least " + minCount + " id(s) required."; return false; }
            if (list.Count > max) { error = "Too many ids."; return false; }
            for (int i = 0; i < list.Count; i++)
                if (list[i] < 0 || list[i] > uint.MaxValue) { error = "Invalid id."; return false; }
            return true;
        }

        // Host -> page status push. Small fixed shape; no player-sensitive data.
        public static string StateJson(string sessionState, string status, string error, int unitCount, uint[] selectedIds, double fps)
        {
            return StateJson(sessionState, status, error, unitCount, selectedIds, fps, null, null, null);
        }

        // Extended push for the 1:1 HUD page: wallet + selected unit rows + squads.
        // Each fragment must already be BridgeProtocol-produced JSON (or null).
        public static string StateJson(string sessionState, string status, string error, int unitCount, uint[] selectedIds, double fps,
            string meJson, string unitRowsJson, string squadsJson)
        {
            var b = new StringBuilder(256);
            b.Append("{\"type\":\"state\",\"session\":").Append(Json(sessionState ?? ""))
             .Append(",\"status\":").Append(Json(status ?? ""))
             .Append(",\"error\":").Append(Json(error ?? ""))
             .Append(",\"units\":").Append(unitCount)
             .Append(",\"selected\":").Append(selectedIds == null ? 0 : selectedIds.Length);
            if (selectedIds != null && selectedIds.Length > 0)
            {
                b.Append(",\"selectedIds\":[");
                for (int i = 0; i < selectedIds.Length && i < MaxUnits; i++)
                {
                    if (i > 0) b.Append(',');
                    b.Append(selectedIds[i].ToString(CultureInfo.InvariantCulture));
                }
                b.Append(']');
            }
            b.Append(",\"fps\":").Append(double.IsNaN(fps) || double.IsInfinity(fps) || fps < 0 || fps > 10000 ? "0" : fps.ToString("F1", CultureInfo.InvariantCulture));
            if (!string.IsNullOrEmpty(meJson) && meJson.Length <= 8192) b.Append(",\"me\":").Append(meJson);
            if (!string.IsNullOrEmpty(unitRowsJson) && unitRowsJson.Length <= 48 * 1024) b.Append(",\"unitRows\":").Append(unitRowsJson);
            if (!string.IsNullOrEmpty(squadsJson) && squadsJson.Length <= 16384) b.Append(",\"squads\":").Append(squadsJson);
            b.Append('}');
            return b.ToString();
        }

        public const int MaxHudRows = 120, MaxResKeys = 32, MaxSquads = 64;

        public struct HudUnitRow
        {
            public uint Id;
            public string Name;
            public byte State, Rank;
            public double Hp, MaxHp;
            public ushort BagCount;
            public bool Guard;
        }

        // Port of hud.js fmt() so the page and the host agree on display values.
        public static string MeJson(int pop, int popMax, int targetsMax, IReadOnlyList<KeyValuePair<string, double>> resources)
        {
            var b = new StringBuilder(256);
            b.Append("{\"pop\":").Append(ClampInt(pop, 0, 1000000))
             .Append(",\"popMax\":").Append(ClampInt(popMax, 0, 1000000))
             .Append(",\"targetsMax\":").Append(ClampInt(targetsMax, 0, 1000))
             .Append(",\"res\":{");
            bool first = true; int added = 0;
            if (resources != null)
                foreach (var pair in resources)
                {
                    if (added >= MaxResKeys) break;
                    if (string.IsNullOrEmpty(pair.Key)) continue;
                    if (!first) b.Append(',');
                    first = false;
                    b.Append(Json(pair.Key)).Append(':').Append(ClampNum(pair.Value));
                    added++;
                }
            b.Append("}}");
            return b.ToString();
        }

        public static string UnitRowsJson(IReadOnlyList<HudUnitRow> rows)
        {
            var b = new StringBuilder(1024);
            b.Append('[');
            int added = 0;
            if (rows != null)
                foreach (var row in rows)
                {
                    if (added >= MaxHudRows) break;
                    if (added > 0) b.Append(',');
                    b.Append("{\"i\":").Append(row.Id.ToString(CultureInfo.InvariantCulture))
                     .Append(",\"n\":").Append(Json((row.Name ?? "").Substring(0, Math.Min(row.Name == null ? 0 : row.Name.Length, 64))))
                     .Append(",\"s\":").Append(row.State)
                     .Append(",\"h\":").Append(ClampNum(row.Hp))
                     .Append(",\"m\":").Append(ClampNum(row.MaxHp))
                     .Append(",\"b\":").Append(ClampInt(row.BagCount, 0, 65535))
                     .Append(",\"g\":").Append(row.Guard ? '1' : '0')
                     .Append('}');
                    added++;
                }
            b.Append(']');
            return b.ToString();
        }

        public static string SquadsJson(IReadOnlyList<KeyValuePair<string, IReadOnlyList<uint>>> squads)
        {
            var b = new StringBuilder(256);
            b.Append('[');
            int added = 0;
            if (squads != null)
                foreach (var squad in squads)
                {
                    if (added >= MaxSquads) break;
                    if (added > 0) b.Append(',');
                    b.Append("{\"n\":").Append(Json(squad.Key ?? "")).Append(",\"ids\":[");
                    int ids = 0;
                    if (squad.Value != null)
                        foreach (uint id in squad.Value)
                        {
                            if (ids >= 200) break;
                            if (ids > 0) b.Append(',');
                            b.Append(id.ToString(CultureInfo.InvariantCulture));
                            ids++;
                        }
                    b.Append("]}");
                    added++;
                }
            b.Append(']');
            return b.ToString();
        }

        static int ClampInt(long v, int min, int max) { return v < min ? min : v > max ? max : (int)v; }
        static string ClampNum(double v)
        {
            if (double.IsNaN(v) || double.IsInfinity(v)) return "0";
            if (v < -1000000000.0) v = -1000000000.0;
            if (v > 1000000000.0) v = 1000000000.0;
            return v.ToString("0.###", CultureInfo.InvariantCulture);
        }

        public static string Json(string value)
        {
            var b = new StringBuilder(value.Length + 2);
            b.Append('"');
            foreach (char c in value)
            {
                switch (c)
                {
                    case '"': b.Append("\\\""); break;
                    case '\\': b.Append("\\\\"); break;
                    case '\n': b.Append("\\n"); break;
                    case '\r': b.Append("\\r"); break;
                    case '\t': b.Append("\\t"); break;
                    default:
                        if (c < 32) b.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                        else b.Append(c);
                        break;
                }
            }
            return b.Append('"').ToString();
        }

        class NumList
        {
            double[] items = new double[8];
            public int Count;
            public double this[int i] => items[i];
            public void Add(double v) { if (Count == items.Length) Array.Resize(ref items, Math.Min(Count * 2, MaxUnits + 2)); if (Count < items.Length) items[Count++] = v; else throw new OverflowException(); }
            public uint[] ToArray() { var result = new uint[Count]; for (int i = 0; i < Count; i++) result[i] = (uint)items[i]; return result; }
        }
        class StrList
        {
            string[] items = new string[8];
            public int Count;
            public string this[int i] => items[i];
            public void Add(string v) { if (Count == items.Length) Array.Resize(ref items, Math.Min(Count * 2, MaxTargets + 2)); if (Count < items.Length) items[Count++] = v; else throw new OverflowException(); }
            public string[] ToArray() { var result = new string[Count]; Array.Copy(items, result, Count); return result; }
        }

        // Minimal strict JSON reader: strings with escapes, numbers, booleans,
        // arrays, flat objects and one-level {"t":"u","id":5} objects.
        class Parser
        {
            readonly string text; int at;
            public bool AtEnd => at >= text.Length;
            public char SkipPeek { get { Skip(); return at < text.Length ? text[at] : '\0'; } }
            public Parser(string text) { this.text = text ?? ""; }
            public void Skip() { while (at < text.Length && (text[at] == ' ' || text[at] == '\n' || text[at] == '\r' || text[at] == '\t')) at++; }
            public bool Take(char c) { Skip(); if (at < text.Length && text[at] == c) { at++; return true; } return false; }
            public bool PeekObjectAt(int offset)
            {
                int i = at + offset; while (i < text.Length && (text[i] == ' ' || text[i] == '\n' || text[i] == '\r' || text[i] == '\t')) i++;
                return i < text.Length && text[i] == '{';
            }
            public string String(ref string error)
            {
                Skip();
                if (at >= text.Length || text[at] != '"') { error = "Expected string."; return null; }
                at++;
                var b = new StringBuilder();
                while (at < text.Length)
                {
                    char c = text[at++];
                    if (c == '"') return b.ToString();
                    if (c < 32) { error = "Control character in string."; return null; }
                    if (c != '\\') { b.Append(c); continue; }
                    if (at >= text.Length) break;
                    switch (text[at++])
                    {
                        case '"': b.Append('"'); break; case '\\': b.Append('\\'); break; case '/': b.Append('/'); break;
                        case 'b': b.Append('\b'); break; case 'f': b.Append('\f'); break; case 'n': b.Append('\n'); break;
                        case 'r': b.Append('\r'); break; case 't': b.Append('\t'); break;
                        case 'u':
                            if (at + 4 > text.Length || !ushort.TryParse(text.Substring(at, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out ushort ch)) { error = "Invalid unicode escape."; return null; }
                            b.Append((char)ch); at += 4; break;
                        default: error = "Invalid escape."; return null;
                    }
                }
                error = "Unterminated string."; return null;
            }
            public string SkipAndString(ref string error) { Skip(); return String(ref error); }
            public double Number(ref string error)
            {
                Skip();
                int start = at;
                while (at < text.Length && "-+0123456789.eE".IndexOf(text[at]) >= 0) at++;
                if (start == at || at - start > 24 || !double.TryParse(text.Substring(start, at - start), NumberStyles.Float, CultureInfo.InvariantCulture, out double value) || double.IsNaN(value) || double.IsInfinity(value))
                { error = "Invalid number."; return double.NaN; }
                return value;
            }
            public bool Bool(ref string error)
            {
                Skip();
                if (Word("true")) return true;
                if (Word("false")) return false;
                error = "Expected boolean."; return false;
            }
            bool Word(string word)
            {
                if (at + word.Length > text.Length || string.CompareOrdinal(text, at, word, 0, word.Length) != 0) return false;
                at += word.Length; return true;
            }
            public bool ArrayOfNumbers(NumList list, ref string error)
            {
                Skip();
                if (!Take('[')) { error = "Expected array."; return false; }
                Skip();
                if (Take(']')) return true;
                do
                {
                    double v = Number(ref error); if (double.IsNaN(v)) return false;
                    try { list.Add(v); } catch (OverflowException) { error = "Too many ids."; return false; }
                    Skip();
                } while (Take(','));
                Skip();
                if (!Take(']')) { error = "Unterminated array."; return false; }
                return true;
            }
            public bool ArrayOfObjects(StrList types, NumList ids, ref string error)
            {
                Skip();
                if (!Take('[')) { error = "Expected array."; return false; }
                Skip();
                if (Take(']')) return true;
                do
                {
                    Skip();
                    if (!Take('{')) { error = "Expected object in array."; return false; }
                    string t = null; double id = double.NaN; bool hasId = false;
                    Skip();
                    if (!Take('}'))
                    {
                        do
                        {
                            string key = SkipAndString(ref error); if (key == null) return false;
                            Skip(); if (!Take(':')) { error = "Missing ':'."; return false; } Skip();
                            if (key == "t") { t = String(ref error); if (t == null) return false; }
                            else if (key == "id") { id = Number(ref error); hasId = !double.IsNaN(id); }
                            else if (!SkipValue()) { error = "Invalid value."; return false; }
                            Skip();
                        } while (Take(','));
                        Skip();
                        if (!Take('}')) { error = "Unterminated object."; return false; }
                    }
                    if (t == null || !hasId) { error = "Target object requires t and id."; return false; }
                    try { types.Add(t); ids.Add(id); } catch (OverflowException) { error = "Too many targets."; return false; }
                    Skip();
                } while (Take(','));
                Skip();
                if (!Take(']')) { error = "Unterminated array."; return false; }
                return true;
            }
            public bool SkipValue()
            {
                if (!SkipValue(0)) return false;
                return true;
            }
            bool SkipValue(int depth)
            {
                if (depth > MaxDepth) return false;
                Skip();
                if (at >= text.Length) return false;
                char c = text[at];
                if (c == '"') { string err = null; return String(ref err) != null; }
                if (c == '{')
                {
                    at++;
                    Skip();
                    if (Take('}')) return true;
                    do
                    {
                        string err = null; if (SkipAndString(ref err) == null) return false;
                        Skip(); if (!Take(':')) return false;
                        if (!SkipValue(depth + 1)) return false;
                        Skip();
                    } while (Take(','));
                    Skip();
                    return Take('}');
                }
                if (c == '[')
                {
                    at++;
                    Skip();
                    if (Take(']')) return true;
                    do { if (!SkipValue(depth + 1)) return false; Skip(); } while (Take(','));
                    Skip();
                    return Take(']');
                }
                if (Word("true") || Word("false") || Word("null")) return true;
                string nerr = null; double v = Number(ref nerr);
                return nerr == null && !double.IsNaN(v);
            }
        }
    }
}
