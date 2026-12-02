using System;
using System.Threading;
using System.Threading.Tasks;
using KamenSerdtsa.Input;
using KamenSerdtsa.Network;

namespace KamenSerdtsa.UI
{
    // Transport-independent entry point for a future trusted UI host. This is
    // NOT an Ultralight integration and does not grant arbitrary Socket.IO access.
    // The host must reject untrusted documents/navigations, dispatch Unity work on
    // its main thread, limit message sizes and handle ack/timeouts explicitly.
    public sealed class UiCommandBridge
    {
        readonly RecoveringSession session;
        public UiCommandBridge(RecoveringSession session) { this.session = session ?? throw new ArgumentNullException(nameof(session)); }
        public Task<SocketPacket> Move(uint[] selectedUnitIds, double x, double z, bool deck, CancellationToken ct)
        { return GameCommands.Move(selectedUnitIds, x, z, deck).SendAsync(session, ct); }
        public Task<SocketPacket> Stop(uint[] selectedUnitIds, CancellationToken ct)
        { return GameCommands.Stop(selectedUnitIds).SendAsync(session, ct); }
        public Task<SocketPacket> Gather(uint[] selectedUnitIds, uint[] targets, uint[] queue, CancellationToken ct)
        { return GameCommands.Gather(selectedUnitIds, targets, queue).SendAsync(session, ct); }
        public Task<SocketPacket> Attack(uint[] selectedUnitIds, AttackTarget[] targets, CancellationToken ct)
        { return GameCommands.Attack(selectedUnitIds, targets).SendAsync(session, ct); }
        public Task<SocketPacket> Home(uint[] selectedUnitIds, CancellationToken ct)
        { return GameCommands.Home(selectedUnitIds).SendAsync(session, ct); }
        public Task<SocketPacket> Guard(uint[] selectedUnitIds, bool on, CancellationToken ct)
        { return GameCommands.Guard(selectedUnitIds, on).SendAsync(session, ct); }
        public Task<SocketPacket> Fish(uint[] selectedUnitIds, double x, double z, CancellationToken ct)
        { return GameCommands.Fish(selectedUnitIds, x, z).SendAsync(session, ct); }
        public Task<SocketPacket> Pickup(uint[] selectedUnitIds, uint[] lootIds, CancellationToken ct)
        { return GameCommands.Pickup(selectedUnitIds, lootIds).SendAsync(session, ct); }
        public Task<SocketPacket> Drop(uint[] selectedUnitIds, string targetType, uint targetId, CancellationToken ct)
        { return GameCommands.Drop(selectedUnitIds, targetType, targetId).SendAsync(session, ct); }
        public Task<SocketPacket> Board(uint[] selectedUnitIds, uint carriageId, CancellationToken ct)
        { return GameCommands.Board(selectedUnitIds, carriageId).SendAsync(session, ct); }
        public Task<SocketPacket> CarriageMove(uint carriageId, double x, double z, CancellationToken ct)
        { return GameCommands.CarriageMove(carriageId, x, z).SendAsync(session, ct); }
        public Task<SocketPacket> CarriageStop(uint carriageId, CancellationToken ct)
        { return GameCommands.CarriageStop(carriageId).SendAsync(session, ct); }
        public Task<SocketPacket> Climb(uint[] selectedUnitIds, uint buildingId, CancellationToken ct)
        { return GameCommands.Climb(selectedUnitIds, buildingId).SendAsync(session, ct); }
        public Task<SocketPacket> Crew(uint[] selectedUnitIds, uint buildingId, CancellationToken ct)
        { return GameCommands.Crew(selectedUnitIds, buildingId).SendAsync(session, ct); }
        public Task<SocketPacket> View(double x, double z, double r, CancellationToken ct)
        { return GameCommands.View(x, z, r).SendAsync(session, ct); }
    }
}
