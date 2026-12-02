using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using KamenSerdtsa.Network;

namespace KamenSerdtsa.Input
{
    public sealed class GameCommand
    {
        public string Event { get; private set; }
        public string Payload { get; private set; }
        internal GameCommand(string name, string payload) { Event = name; Payload = payload; }
        public Task<SocketPacket> SendAsync(RecoveringSession session, CancellationToken ct)
        {
            if (session == null) throw new ArgumentNullException(nameof(session));
            // No optimistic simulation or command replay: server is authoritative.
            return session.SendCommandAsync(Event, Payload, ct);
        }
    }
    public struct AttackTarget
    {
        public string Type; public uint Id;
        public AttackTarget(string type, uint id) { Type = type; Id = id; }
    }
    // Typed builders for a subset of existing input.js commands. Does not decide
    // selection, ownership, pathfinding or action success; server validates those.
    public static class GameCommands
    {
        static string Number(double n)
        {
            if (double.IsNaN(n) || double.IsInfinity(n)) throw new ArgumentOutOfRangeException(nameof(n));
            return n.ToString("R", CultureInfo.InvariantCulture);
        }
        static string Ids(IEnumerable<uint> ids, int max, bool allowEmpty = false)
        {
            if (ids == null) throw new ArgumentNullException(nameof(ids));
            var b = new StringBuilder("["); int n = 0;
            foreach (uint id in ids) { if (++n > max) throw new ArgumentException("Too many ids."); if (n > 1) b.Append(','); b.Append(id.ToString(CultureInfo.InvariantCulture)); }
            if (!allowEmpty && n == 0) throw new ArgumentException("At least one id is required.");
            return b.Append(']').ToString();
        }
        public static GameCommand Move(IEnumerable<uint> units, double x, double z, bool deck)
        { return new GameCommand("cmd:move", "{\"units\":" + Ids(units, 10000) + ",\"x\":" + Number(x) + ",\"z\":" + Number(z) + ",\"deck\":" + (deck ? "true" : "false") + "}"); }
        public static GameCommand Stop(IEnumerable<uint> units)
        { return new GameCommand("cmd:stop", "{\"units\":" + Ids(units, 10000) + "}"); }
        public static GameCommand Gather(IEnumerable<uint> units, IEnumerable<uint> targets, IEnumerable<uint> queue)
        { return new GameCommand("cmd:gather", "{\"units\":" + Ids(units, 10000) + ",\"targets\":" + Ids(targets, 10000) + ",\"queue\":" + Ids(queue, 800, true) + "}"); }
        public static GameCommand Attack(IEnumerable<uint> units, IEnumerable<AttackTarget> targets)
        {
            if (targets == null) throw new ArgumentNullException(nameof(targets));
            var b = new StringBuilder("["); int n = 0;
            foreach (var t in targets)
            {
                if (t.Type != "u" && t.Type != "b" && t.Type != "c") throw new ArgumentException("Unknown target type.");
                if (++n > 10000) throw new ArgumentException("Too many targets.");
                if (n > 1) b.Append(','); b.Append("{\"t\":\"").Append(t.Type).Append("\",\"id\":").Append(t.Id.ToString(CultureInfo.InvariantCulture)).Append('}');
            }
            if (n == 0) throw new ArgumentException("At least one target is required.");
            b.Append(']'); return new GameCommand("cmd:attack", "{\"units\":" + Ids(units, 10000) + ",\"targets\":" + b + "}");
        }
        public static GameCommand Build(IEnumerable<uint> units, uint buildingId, bool queue)
        { return new GameCommand("cmd:build", "{\"id\":" + buildingId.ToString(CultureInfo.InvariantCulture) + ",\"units\":" + Ids(units, 10000) + ",\"queue\":" + (queue ? "true" : "false") + "}"); }
        public static GameCommand PlaceBase(double x, double z)
        { return new GameCommand("base:place", "{\"x\":" + Number(x) + ",\"z\":" + Number(z) + "}"); }
        public static GameCommand Home(IEnumerable<uint> units)
        { return new GameCommand("cmd:home", "{\"units\":" + Ids(units, 10000) + "}"); }
        public static GameCommand Guard(IEnumerable<uint> units, bool on)
        { return new GameCommand("cmd:guard", "{\"units\":" + Ids(units, 10000) + ",\"on\":" + (on ? "true" : "false") + "}"); }
        public static GameCommand Fish(IEnumerable<uint> units, double x, double z)
        { return new GameCommand("cmd:fish", "{\"units\":" + Ids(units, 10000) + ",\"x\":" + Number(x) + ",\"z\":" + Number(z) + "}"); }
        public static GameCommand Pickup(IEnumerable<uint> units, IEnumerable<uint> lootIds)
        { return new GameCommand("cmd:pickup", "{\"ids\":" + Ids(lootIds, 10000) + ",\"units\":" + Ids(units, 10000) + "}"); }
        public static GameCommand Drop(IEnumerable<uint> units, string targetType, uint targetId)
        {
            if (targetType != "w" && targetType != "c") throw new ArgumentException("Unknown drop target type.");
            return new GameCommand("cmd:drop", "{\"units\":" + Ids(units, 10000) + ",\"target\":{\"t\":\"" + targetType + "\",\"id\":" + targetId.ToString(CultureInfo.InvariantCulture) + "}}");
        }
        public static GameCommand Board(IEnumerable<uint> units, uint carriageId)
        { return new GameCommand("cmd:board", "{\"id\":" + carriageId.ToString(CultureInfo.InvariantCulture) + ",\"units\":" + Ids(units, 10000) + "}"); }
        public static GameCommand CarriageMove(uint carriageId, double x, double z)
        { return new GameCommand("cmd:carriageMove", "{\"id\":" + carriageId.ToString(CultureInfo.InvariantCulture) + ",\"x\":" + Number(x) + ",\"z\":" + Number(z) + "}"); }
        public static GameCommand CarriageStop(uint carriageId)
        { return new GameCommand("cmd:carriageStop", "{\"id\":" + carriageId.ToString(CultureInfo.InvariantCulture) + "}"); }
        public static GameCommand Climb(IEnumerable<uint> units, uint buildingId)
        { return new GameCommand("cmd:climb", "{\"id\":" + buildingId.ToString(CultureInfo.InvariantCulture) + ",\"units\":" + Ids(units, 10000) + "}"); }
        public static GameCommand Crew(IEnumerable<uint> units, uint buildingId)
        { return new GameCommand("cmd:crew", "{\"id\":" + buildingId.ToString(CultureInfo.InvariantCulture) + ",\"units\":" + Ids(units, 10000) + "}"); }
        public static GameCommand View(double x, double z, double r)
        { return new GameCommand("view", "{\"x\":" + Number(x) + ",\"z\":" + Number(z) + ",\"r\":" + Number(r) + "}"); }
    }
}
