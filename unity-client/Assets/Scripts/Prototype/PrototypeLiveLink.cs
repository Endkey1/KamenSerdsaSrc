using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using UnityEngine;
using KamenSerdtsa.Audio;
using KamenSerdtsa.Network;
using KamenSerdtsa.Updates;
using KamenSerdtsa.UI;
using KamenSerdtsa.UI.Ultralight;

namespace KamenSerdtsa.Prototype
{
    // LIVE session link for the prototype scene: real server, binary unit state,
    // commands, tree-fall sound and update staging. This is NOT the game:
    // units are coloured capsules, buildings/carriages are not drawn, resources,
    // fog, water, HUD, models and synthesized sounds are not transferred.
    // A real UI host must replace the OnGUI form and trusted-token input.
    public sealed class PrototypeLiveLink : MonoBehaviour
    {
        class LiveUnit
        {
            public Transform Marker; public Renderer Renderer;
            public readonly PositionBuffer Buffer = new PositionBuffer();
            public double X, Z, Y, Rotation; public ushort EncodedHp, BagCount;
            public double MaxHp; public uint Owner; public bool Own, Selected;
            public string Name; public byte State;
        }
        class LiveCarriage { public Transform Marker; public double X, Z; }

        public string ServerAddress = "";
        public string Token = "";
        public string DeviceId = "";
        public bool SaveToken = false;
        public bool StageUpdates = true;

        RecoveringSession session; UiCommandBridge bridge; CancellationTokenSource stop;
        readonly ConcurrentQueue<Action> mainThread = new ConcurrentQueue<Action>();
        readonly Dictionary<uint, LiveUnit> units = new Dictionary<uint, LiveUnit>();
        readonly Dictionary<uint, LiveCarriage> carriages = new Dictionary<uint, LiveCarriage>();
        readonly HashSet<uint> selection = new HashSet<uint>();
        Material own, other, selected;
        UnityEngine.Camera mainCamera; PrototypeAudio audio; PrototypeCamera cameraRig;
        string status = "Живая сессия не запущена. Заполните адрес и токен ниже.";
        string lastError = "";
        int buildingCount, fxCount; double lastServerTime;
        // Wallet/state for the HUD page, fed by the server 'me' event.
        readonly Dictionary<string, double> myRes = new Dictionary<string, double>();
        readonly List<KeyValuePair<string, List<uint>>> squads = new List<KeyValuePair<string, List<uint>>>();
        int pop, popMax = 10, targetsMax = 3;
        // Port of entities.js netClock: _off, _jit, _D and the render delay.
        double? clockOff; double clockJit = .03, clockDelay = .14; int clockFar;
        bool disposed; double clickGuard;
        TerrainPreview terrainPreview;
        UltralightUIView ultralight; float uiStateTimer; double lastFps;

        void Start()
        {
            mainCamera = UnityEngine.Camera.main;
            if (mainCamera != null) { audio = mainCamera.GetComponent<PrototypeAudio>(); cameraRig = mainCamera.GetComponent<PrototypeCamera>(); }
            own = new Material(Shader.Find("Standard")) { color = new Color(.2f, .75f, .25f) };
            other = new Material(Shader.Find("Standard")) { color = new Color(.8f, .2f, .15f) };
            selected = new Material(Shader.Find("Standard")) { color = new Color(.95f, .85f, .1f) };
            ultralight = FindObjectOfType<UltralightUIView>();
            if (ultralight != null) ultralight.CommandReceived += HandleBridgeMessage;
            if (Application.platform == RuntimePlatform.WindowsPlayer || Application.platform == RuntimePlatform.WindowsEditor)
            {
                try
                {
                    var store = new TokenStore(Path(), new WindowsDpapiProtector());
                    if (string.IsNullOrEmpty(Token) && !string.IsNullOrEmpty(ServerAddress))
                    { string saved = store.Load(ServerAddress); if (saved != null) { Token = saved; status = "Токен загружен из защищённого хранилища (DPAPI)."; } }
                }
                catch (Exception e) { lastError = "TokenStore: " + e.Message; }
            }
            if (!string.IsNullOrEmpty(ServerAddress) && !string.IsNullOrEmpty(Token)) Connect();
        }
        string Path() => System.IO.Path.Combine(Application.persistentDataPath, "KamenPrototypeTokens");

        // ---- connection lifecycle -------------------------------------------------
        public void Connect()
        {
            Disconnect();
            stop = new CancellationTokenSource();
            try
            {
                session = new RecoveringSession(ServerAddress, Token, DeviceId);
                bridge = new UiCommandBridge(session);
                session.StateChanged += (state, gen) => mainThread.Enqueue(() => status = "Сессия: " + state + " (поколение " + gen + ")");
                session.Packet += OnPacket;
                var ct = stop.Token;
                var run = session.RunAsync(ct);
                _ = Task.Run(() => run.GetAwaiter().GetResult(), ct).ContinueWith(t =>
                {
                    if (t.Exception != null && !ct.IsCancellationRequested)
                        mainThread.Enqueue(() => lastError = "Сессия остановлена: " + t.Exception.GetBaseException().Message);
                }, TaskContinuationOptions.OnlyOnFaulted);
                status = "Подключение к " + ServerAddress + " ...";
                if (StageUpdates) _ = StageServerUpdateAsync();
                if (SaveToken && (Application.platform == RuntimePlatform.WindowsPlayer || Application.platform == RuntimePlatform.WindowsEditor))
                { try { new TokenStore(Path(), new WindowsDpapiProtector()).Save(ServerAddress, Token); } catch (Exception e) { lastError = "TokenStore save: " + e.Message; } }
            }
            catch (Exception e) { lastError = "Не удалось начать сессию: " + e.Message; CleanupSession(); }
        }
        public void Disconnect() { stop?.Cancel(); CleanupSession(); status = "Сессия остановлена."; }
        void CleanupSession()
        {
            if (session != null) { session.Packet -= OnPacket; session.Dispose(); session = null; }
            clockOff = null; selection.Clear(); ApplySelectionColors();
            foreach (var u in units) if (u.Value.Marker != null) Destroy(u.Value.Marker);
            foreach (var c in carriages) if (c.Value.Marker != null) Destroy(c.Value.Marker);
            units.Clear(); carriages.Clear(); buildingCount = fxCount = 0;
        }

        // ---- packet intake (background thread) ------------------------------------
        void OnPacket(SocketPacket packet, int generation)        {
            if (packet.Type != 2 && packet.Type != 5) return;
            string name; try { name = SessionJson.EventName(packet.Json); } catch { return; }
            switch (name)
            {
                case "s":
                    JArray s = null; try { s = JArray.Parse(packet.Json); } catch { return; }
                    byte[] binary = packet.Attachments != null && packet.Attachments.Count > 0 ? packet.Attachments[0] : null;
                    mainThread.Enqueue(() => ApplyState(s.Count > 1 ? s[1] as JObject : null, binary));
                    break;
                case "init":
                    JArray init = null; try { init = JArray.Parse(packet.Json); } catch { return; }
                    mainThread.Enqueue(() => ApplyInit(init.Count > 1 ? init[1] as JObject : null));
                    break;
                case "fx": case "fxs":
                    JArray fx = null; try { fx = JArray.Parse(packet.Json); } catch { return; }
                    mainThread.Enqueue(() => ApplyFx(fx.Count > 1 ? fx[1] : null));
                    break;
                case "unit:add":
                    JArray add = null; try { add = JArray.Parse(packet.Json); } catch { return; }
                    mainThread.Enqueue(() => AddUnit(add.Count > 1 ? add[1] as JObject : null));
                    break;
                case "unit:remove":
                    JArray rem = null; try { rem = JArray.Parse(packet.Json); } catch { return; }
                    mainThread.Enqueue(() => { if (rem.Count > 1 && rem[1] is JObject o && o["id"] != null && uint.TryParse(o["id"].ToString(), out uint id)) RemoveUnit(id); });
                    break;
                case "me":
                    JArray me = null; try { me = JArray.Parse(packet.Json); } catch { return; }
                    mainThread.Enqueue(() => ApplyMe(me.Count > 1 ? me[1] as JObject : null));
                    break;
                case "unit:meta":
                    JArray meta = null; try { meta = JArray.Parse(packet.Json); } catch { return; }
                    mainThread.Enqueue(() => ApplyUnitMeta(meta.Count > 1 ? meta[1] as JObject : null));
                    break;
                case "building:add": case "building:remove": case "building:update":
                    JArray b = null; try { b = JArray.Parse(packet.Json); } catch { return; }
                    mainThread.Enqueue(() => buildingCount += name == "building:add" ? 1 : name == "building:remove" ? -1 : 0);
                    break;
            }
        }

        // ---- world application (main thread) --------------------------------------
        void ApplyMe(JObject d)
        {
            if (d == null) return;
            if (d["res"] is JObject res)
            {
                myRes.Clear();
                foreach (var property in res.Properties())
                    if (property.Value is JValue v && (v.Type == JTokenType.Integer || v.Type == JTokenType.Float))
                        myRes[property.Name] = v.Value<double>();
            }
            pop = d["pop"]?.Value<int>() ?? pop;
            popMax = d["popMax"]?.Value<int>() ?? popMax;
            targetsMax = d["targetsMax"]?.Value<int>() ?? targetsMax;
            if (d["squads"] is JArray list)
            {
                squads.Clear();
                foreach (var item in list)
                {
                    if (!(item is JObject s) || s["name"] == null) continue;
                    var ids = new List<uint>();
                    if (s["ids"] is JArray idList)
                        foreach (var id in idList)
                            if (uint.TryParse(id.ToString(), out uint parsed)) ids.Add(parsed);
                    squads.Add(new KeyValuePair<string, List<uint>>(s["name"].ToString(), ids));
                }
            }
        }

        void ApplyUnitMeta(JObject d)
        {
            if (d == null || d["id"] == null || !uint.TryParse(d["id"].ToString(), out uint id) || !units.TryGetValue(id, out LiveUnit unit)) return;
            unit.Name = d["name"]?.ToString() ?? unit.Name;
            if (d["maxHp"] is JValue mh) unit.MaxHp = mh.Value<double>();
        }

        double UnitHealth(LiveUnit unit)
        {
            if (unit.MaxHp <= 0) return 0;
            // Same scale as UnitStateCodec.Health: hp u16 clamps to maxHp.
            double scale = unit.MaxHp > 65000.0 ? unit.MaxHp / 65000.0 : 1.0;
            return Math.Min(unit.EncodedHp * scale, unit.MaxHp);
        }

        void ApplyInit(JObject d)
        {
            if (d == null) return;
            foreach (var u in units) if (u.Value.Marker != null) Destroy(u.Value.Marker);
            foreach (var c in carriages) if (c.Value.Marker != null) Destroy(c.Value.Marker);
            units.Clear(); carriages.Clear(); selection.Clear(); clockOff = null;
            uint myUid = d["me"]?["uid"] is JValue v && uint.TryParse(v.ToString(), out uint uid) ? uid : 0;
            if (d["units"] is JArray list)
                foreach (var item in list) AddUnit(item as JObject, myUid);
            if (d["buildings"] is JArray buildings) buildingCount = buildings.Count;
            lastServerTime = d["time"]?.Value<double>() ?? 0;
            if (cameraRig?.Rig != null && d["players"] is JArray players)
                foreach (var p in players)
                    if (p["uid"] is JValue pv && pv.ToString() == myUid.ToString() && p["base"] is JObject base_)
                        cameraRig.Rig.Jump(base_["x"]?.Value<double>() ?? 0, base_["z"]?.Value<double>() ?? 0);
            status = "init: seed=" + (d["seed"]?.Value<long>() ?? 0) + ", gen=" + (d["gen"]?.Value<int>() ?? 0)
                + ", юнитов=" + units.Count + ", построек=" + buildingCount + ". Маркеры юнитов, не модели.";
        }
        void AddUnit(JObject d, uint myUid = 0)
        {
            if (d == null || d["id"] == null || !uint.TryParse(d["id"].ToString(), out uint id) || units.ContainsKey(id)) return;
            var unit = new LiveUnit
            {
                X = d["x"]?.Value<double>() ?? 0, Z = d["z"]?.Value<double>() ?? 0, Y = d["y"]?.Value<double>() ?? 0,
                MaxHp = d["maxHp"]?.Value<double>() ?? 0, Owner = d["owner"] is JValue o && uint.TryParse(o.ToString(), out uint ow) ? ow : 0,
                Name = d["name"]?.ToString() ?? "",
            };
            unit.Own = myUid != 0 && unit.Owner == myUid;
            var marker = GameObject.CreatePrimitive(PrimitiveType.Capsule);
            marker.name = "Unit" + id;
            marker.transform.SetParent(transform, false);
            marker.transform.localScale = new Vector3(1.1f, .9f, 1.1f);
            marker.GetComponent<Collider>().enabled = unit.Own; // only own units are clickable
            unit.Marker = marker.transform; unit.Renderer = marker.GetComponent<Renderer>();
            units[id] = unit;
            PlaceMarker(id, unit);
        }
        void RemoveUnit(uint id)
        {
            if (!units.TryGetValue(id, out LiveUnit unit)) return;
            if (unit.Marker != null) Destroy(unit.Marker);
            units.Remove(id); selection.Remove(id); ApplySelectionColors();
        }
        void ApplyState(JObject d, byte[] binary)
        {
            if (d == null) return;
            double st = d["t"]?.Value<double>() ?? double.NaN;
            if (!double.IsNaN(st)) NetClock(st);
            if (binary != null)
                foreach (var s in UnitStateCodec.Decode(binary, 0, binary.Length))
                {
                    if (!units.TryGetValue(s.Id, out LiveUnit unit)) continue;
                    unit.X = s.X; unit.Z = s.Z; unit.Y = s.Y; unit.Rotation = s.Rotation;
                    if (!double.IsNaN(st)) unit.Buffer.Push(st, s.X, s.Z);
                    unit.EncodedHp = s.EncodedHp; unit.BagCount = s.BagCount; unit.State = s.State;
                    PlaceMarker(s.Id, unit);
                }
            if (d["c"] is JArray c)
                for (int i = 0; i + 4 < c.Count; i += 5)
                {
                    if (!uint.TryParse(c[i].ToString(), out uint id)) continue;
                    if (!carriages.TryGetValue(id, out LiveCarriage carriage))
                    {
                        var marker = GameObject.CreatePrimitive(PrimitiveType.Cube);
                        marker.name = "Carriage" + id; marker.transform.SetParent(transform, false);
                        marker.transform.localScale = new Vector3(3, 1.6f, 1.5f);
                        marker.GetComponent<Renderer>().material.color = new Color(.55f, .45f, .3f);
                        carriage = new LiveCarriage { Marker = marker.transform };
                        carriages[id] = carriage;
                    }
                    carriage.X = c[i + 1].Value<double>() / 10; carriage.Z = c[i + 2].Value<double>() / 10;
                    carriage.Marker.position = new Vector3((float)carriage.X, (float)GroundY(carriage.X, carriage.Z) + .8f, (float)carriage.Z);
                }
        }
        void NetClock(double st)
        {
            double now = Time.realtimeSinceStartup, smp = now - st;
            clockFar = smp > (clockOff ?? smp) + 2.5 ? clockFar + 1 : 0;
            if (clockOff == null || smp < clockOff - 1 || clockFar > 15)
            {
                clockOff = smp; clockJit = .03; clockDelay = .14; clockFar = 0;
                foreach (var u in units) u.Value.Buffer.Clear();
                return;
            }
            clockOff = Math.Min(smp, clockOff.Value + .0006);
            clockJit = clockJit * .96 + Math.Max(0, smp - clockOff.Value) * .04;
        }
        double GroundY(double x, double z)
        {
            if (terrainPreview == null) terrainPreview = FindObjectOfType<TerrainPreview>();
            var terrain = terrainPreview != null ? terrainPreview.Terrain : null;
            return terrain != null ? terrain.HeightAt(x, z) : 0;
        }
        void PlaceMarker(uint id, LiveUnit unit)
        {
            float y = unit.Y > 0 ? (float)unit.Y : (float)GroundY(unit.X, unit.Z);
            unit.Marker.position = new Vector3((float)unit.X, y + .45f, (float)unit.Z);
            ApplySelectionColors(id, unit);
        }
        void ApplySelectionColors(uint onlyId = 0)
        {
            foreach (var pair in units)
                if (onlyId == 0 || pair.Key == onlyId)
                    ApplySelectionColors(pair.Key, pair.Value);
        }
        void ApplySelectionColors(uint id, LiveUnit unit)
        {
            if (unit.Renderer == null) return;
            unit.Selected = selection.Contains(id);
            unit.Renderer.sharedMaterial = unit.Selected ? selected : unit.Own ? own : other;
        }
        void ApplyFx(JToken payload)
        {
            if (payload is JArray list)
            {
                foreach (var item in list) ApplyFx(item);
                return;
            }
            if (!(payload is JObject d) || d["type"]?.ToString() != "treeFall") return;
            fxCount++;
            if (audio != null)
            {
                double lx = cameraRig?.Rig?.TargetX ?? 0, lz = cameraRig?.Rig?.TargetZ ?? 0, dist = cameraRig?.Rig?.Distance ?? 70;
                audio.PlayTree(lx, lz, dist, d["x"]?.Value<double>() ?? 0, d["z"]?.Value<double>() ?? 0);
            }
        }

        // ---- input: select, move, stop --------------------------------------------
        void Update()
        {
            while (mainThread.TryDequeue(out Action action)) action();
            lastFps = 1.0 / Mathf.Max(Time.unscaledDeltaTime, 1e-4f);
            if (ultralight != null)
            {
                uiStateTimer += Time.unscaledDeltaTime;
                if (uiStateTimer >= .5f)
                {
                    uiStateTimer = 0;
                    var ids = Ids();
                    var rows = new List<BridgeProtocol.HudUnitRow>();
                    foreach (var pair in units)
                    {
                        if (!pair.Value.Own) continue;
                        if (rows.Count >= BridgeProtocol.MaxHudRows) break;
                        var unit = pair.Value;
                        rows.Add(new BridgeProtocol.HudUnitRow
                        {
                            Id = pair.Key,
                            Name = string.IsNullOrEmpty(unit.Name) ? "Юнит #" + pair.Key : unit.Name,
                            State = unit.State,
                            Hp = UnitHealth(unit),
                            MaxHp = unit.MaxHp,
                            BagCount = unit.BagCount,
                            Guard = false,
                        });
                    }
                    var resList = new List<KeyValuePair<string, double>>(myRes.Count);
                    foreach (var pair in myRes) resList.Add(pair);
                    var squadList = new List<KeyValuePair<string, IReadOnlyList<uint>>>(squads.Count);
                    foreach (var pair in squads) squadList.Add(new KeyValuePair<string, IReadOnlyList<uint>>(pair.Key, pair.Value));
                    ultralight.PushState(BridgeProtocol.StateJson(session != null ? session.State.ToString() : "Stopped",
                        status, lastError, units.Count, ids, lastFps,
                        myRes.Count > 0 ? BridgeProtocol.MeJson(pop, popMax, targetsMax, resList) : null,
                        BridgeProtocol.UnitRowsJson(rows),
                        squads.Count > 0 ? BridgeProtocol.SquadsJson(squadList) : null));
                }
            }
            if (session == null || session.State != SessionState.Ready) return;
            if (clockOff != null)
            {
                double want = .1 + Math.Min(.35, Math.Max(.04, clockJit * 2 + .02));
                clockDelay += (want - clockDelay) * Math.Min(1, Time.deltaTime * .8);
                double rt = Time.realtimeSinceStartup - clockOff.Value - clockDelay;
                foreach (var pair in units)
                {
                    var unit = pair.Value;
                    if (unit.Buffer.TrySample(rt, out double x, out double z)) { unit.X = x; unit.Z = z; PlaceMarker(pair.Key, unit); }
                }
            }
            HandleInput();
        }
        void HandleInput()
        {
            clickGuard -= Time.deltaTime;
            if (mainCamera == null || clickGuard > 0) return;
            if (UnityEngine.Input.GetKey(KeyCode.LeftControl) && UnityEngine.Input.GetKeyDown(KeyCode.A))
            {
                selection.Clear();
                foreach (var pair in units) if (pair.Value.Own) selection.Add(pair.Key);
                ApplySelectionColors(); return;
            }
            if (UnityEngine.Input.GetKeyDown(KeyCode.Escape)) { selection.Clear(); ApplySelectionColors(); return; }
            if (UnityEngine.Input.GetKeyDown(KeyCode.X) && selection.Count > 0)
            {
                var ids = Ids();
                Send(() => bridge.Stop(ids, stop.Token), "cmd:stop");
            }
            var mouse = UnityEngine.Input.mousePosition;
            if (UnityEngine.Input.GetMouseButtonDown(0))
            {
                var ray = mainCamera.ScreenPointToRay(mouse);
                var hit = Physics.Raycast(ray, out RaycastHit rh, 3000) ? rh : default(RaycastHit?);
                uint clicked = hit != null && hit.Value.transform.name.StartsWith("Unit", StringComparison.Ordinal)
                    && uint.TryParse(hit.Value.transform.name.Substring(4), out uint id) ? id : 0;
                if (clicked != 0)
                {
                    if (!UnityEngine.Input.GetKey(KeyCode.LeftShift)) selection.Clear();
                    if (selection.Contains(clicked)) selection.Remove(clicked); else selection.Add(clicked);
                    ApplySelectionColors();
                }
                else if (!UnityEngine.Input.GetKey(KeyCode.LeftShift)) { selection.Clear(); ApplySelectionColors(); }
            }
            if (UnityEngine.Input.GetMouseButtonDown(1) && selection.Count > 0)
            {
                var ray = mainCamera.ScreenPointToRay(mouse);
                if (Physics.Raycast(ray, out RaycastHit ground, 3000) && ground.transform.name.StartsWith("TerrainChunk", StringComparison.Ordinal))
                {
                    var p = ground.point;
                    var ids = Ids();
                    Send(() => bridge.Move(ids, p.x, p.z, false, stop.Token), "cmd:move");
                    clickGuard = .25f;
                }
            }
        }
        uint[] Ids()
        {
            var copy = new uint[selection.Count]; selection.CopyTo(copy); return copy;
        }
        // Commands from the Ultralight page. The page is untrusted input: only unit
        // ids currently known as own units are forwarded; the server re-validates.
        void HandleBridgeMessage(BridgeMessage message)
        {
            if (session == null || session.State != SessionState.Ready) { lastError = "Мост: сессия не готова, команда не отправлена."; return; }
            if (message.Units != null)
                foreach (uint id in message.Units)
                    if (!units.TryGetValue(id, out LiveUnit unit) || !unit.Own)
                    { lastError = "Мост: в команде чужой или неизвестный id " + id + " — отклонено."; return; }
            switch (message.Command)
            {
                case BridgeCommand.Move:
                    {
                        var ids = message.Units; double x = message.X, z = message.Z; bool deck = message.Flag;
                        Send(() => bridge.Move(ids, x, z, deck, stop.Token), "UI move");
                    }
                    break;
                case BridgeCommand.Stop:
                    { var ids = message.Units; Send(() => bridge.Stop(ids, stop.Token), "UI stop"); }
                    break;
                case BridgeCommand.Gather:
                    { var u = message.Units; var t = message.Targets; var q = message.Queue; Send(() => bridge.Gather(u, t, q, stop.Token), "UI gather"); }
                    break;
                case BridgeCommand.Attack:
                    {
                        var u = message.Units; var targets = new KamenSerdtsa.Input.AttackTarget[message.AttackIds.Length];
                        for (int i = 0; i < targets.Length; i++) targets[i] = new KamenSerdtsa.Input.AttackTarget(message.AttackTypes[i], message.AttackIds[i]);
                        Send(() => bridge.Attack(u, targets, stop.Token), "UI attack");
                    }
                    break;
                case BridgeCommand.Home: { var ids = message.Units; Send(() => bridge.Home(ids, stop.Token), "UI home"); } break;
                case BridgeCommand.Guard: { var ids = message.Units; bool on = message.Flag; Send(() => bridge.Guard(ids, on, stop.Token), "UI guard"); } break;
                case BridgeCommand.Fish: { var ids = message.Units; double x = message.X, z = message.Z; Send(() => bridge.Fish(ids, x, z, stop.Token), "UI fish"); } break;
                case BridgeCommand.Pickup: { var ids = message.Units; var loot = message.Targets; Send(() => bridge.Pickup(ids, loot, stop.Token), "UI pickup"); } break;
                case BridgeCommand.Drop: { var ids = message.Units; string t = message.TargetType; uint id = message.Id; Send(() => bridge.Drop(ids, t, id, stop.Token), "UI drop"); } break;
                case BridgeCommand.Board: { var ids = message.Units; uint id = message.Id; Send(() => bridge.Board(ids, id, stop.Token), "UI board"); } break;
                case BridgeCommand.Climb: { var ids = message.Units; uint id = message.Id; Send(() => bridge.Climb(ids, id, stop.Token), "UI climb"); } break;
                case BridgeCommand.Crew: { var ids = message.Units; uint id = message.Id; Send(() => bridge.Crew(ids, id, stop.Token), "UI crew"); } break;
                case BridgeCommand.CarriageMove: { uint id = message.Id; double x = message.X, z = message.Z; Send(() => bridge.CarriageMove(id, x, z, stop.Token), "UI carriageMove"); } break;
                case BridgeCommand.CarriageStop: { uint id = message.Id; Send(() => bridge.CarriageStop(id, stop.Token), "UI carriageStop"); } break;
                case BridgeCommand.View: { double x = message.X, z = message.Z, r = message.R; Send(() => bridge.View(x, z, r, stop.Token), "UI view"); } break;
                case BridgeCommand.Select:
                    selection.Clear();
                    if (message.Units != null) foreach (uint id in message.Units) if (units.TryGetValue(id, out LiveUnit unit) && unit.Own) selection.Add(id);
                    ApplySelectionColors();
                    break;
                case BridgeCommand.Ready: lastError = ""; status += " | HUD готов."; break;
            }
        }
        void Send(Func<Task> send, string label)
        {
            _ = Task.Run(async () =>
            {
                try { await send(); mainThread.Enqueue(() => lastError = label + ": отправлено и подтверждено."); }
                catch (CommandOutcomeUnknownException) { mainThread.Enqueue(() => lastError = label + ": результат неизвестен (обрыв/таймаут). Команда НЕ повторена."); }
                catch (Exception e) { mainThread.Enqueue(() => lastError = label + ": " + e.Message); }
            });
        }

        // ---- update staging (inactive, informational) ------------------------------
        async Task StageServerUpdateAsync()
        {
            try
            {
                string base_ = BaseUrl();
                using (var http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) })
                {
                    var manifest = JObject.Parse(await http.GetStringAsync(base_ + "/__client/manifest"));
                    var files = new List<ClientFile>();
                    if (manifest["files"] is JObject map)
                        foreach (var pair in map.Properties())
                            files.Add(new ClientFile("/" + pair.Name.TrimStart('/'), pair.Value[0]?.ToString() ?? "", pair.Value[1]?.Value<long>() ?? 0));
                    string stage = await ClientUpdateStager.StageAsync(
                        System.IO.Path.Combine(Application.temporaryCachePath, "KamenUpdateStage"), files,
                        async (path, ct) => await http.GetStreamAsync(base_ + "/__client/file?p=" + System.Uri.EscapeDataString(path)),
                        stop.Token);
                    mainThread.Enqueue(() => status += " | Обновления: " + files.Count + " файлов помещены во временную папку (не активированы).");
                }
            }
            catch (OperationCanceledException) { }
            catch (Exception e) { mainThread.Enqueue(() => lastError = "Обновления: " + e.Message); }
        }
        string BaseUrl()
        {
            var uri = new Uri(ServerAddress, UriKind.Absolute);
            string path = uri.AbsolutePath.TrimEnd('/');
            if (path.EndsWith("/socket.io", StringComparison.Ordinal)) path = path.Substring(0, path.Length - "/socket.io".Length);
            return uri.GetLeftPart(UriPartial.Authority) + path;
        }

        // ---- OnGUI form -------------------------------------------------------------
        void OnGUI()
        {
            GUILayout.BeginArea(new Rect(12, 66, 460, 210), GUI.skin.box);
            if (session == null)
            {
                GUILayout.Label("Живая сессия (прототип). Токен: в браузере localStorage rts_<wipe>_token.");
                ServerAddress = GUILayout.TextField(ServerAddress);
                Token = GUILayout.PasswordField(Token, '*');
                DeviceId = GUILayout.TextField(DeviceId, 64);
                SaveToken = GUILayout.Toggle(SaveToken, "Сохранить токен (только Windows DPAPI)");
                GUILayout.BeginHorizontal();
                if (GUILayout.Button("Подключиться") && !string.IsNullOrEmpty(ServerAddress) && !string.IsNullOrEmpty(Token)) Connect();
                GUILayout.EndHorizontal();
            }
            else
            {
                GUILayout.Label(status);
                if (GUILayout.Button("Отключиться")) Disconnect();
            }
            if (!string.IsNullOrEmpty(lastError)) GUILayout.Label(lastError);
            GUILayout.EndArea();
        }

        void OnDestroy()
        {
            if (disposed) return; disposed = true;
            if (ultralight != null) ultralight.CommandReceived -= HandleBridgeMessage;
            stop?.Cancel(); if (session != null) { session.Packet -= OnPacket; session.Dispose(); }
            if (own != null) Destroy(own); if (other != null) Destroy(other); if (selected != null) Destroy(selected);
        }
    }
}
