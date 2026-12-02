# Unity-клиент: прототип

Здесь подготовлен **незавершённый Unity-проект**, а не готовая игра или EXE. Редактор Unity в этой среде недоступен: открытие, сборка и внешний вид ещё не проверены.

## Тестовая сцена и модели

1. Установите Unity **2022.3.62f1** и откройте папку `unity-client` в Unity Hub. Внешних git-зависимостей у проекта нет (glTFast убран: модели мира идут через models.kst/resources.kst).
2. Из корня исходной игры с установленным Node.js и выполненным `npm ci` подготовьте эталонные файлы. Целевая папка должна отсутствовать; генератор не перезаписывает существующие файлы:

   ```sh
   node tools/unity-prototype/export-terrain.mjs unity-client/Assets/StreamingAssets/KamenPrototype 12345 3
   node tools/unity-prototype/copy-sounds.mjs unity-client/Assets/StreamingAssets/KamenSounds
   ```

   В текущем рабочем пространстве эти файлы уже созданы, но в Git они не входят. Экспорт использует исходный JS-генератор карты и исходную геометрию рельефа, но рассчитан только для указанного seed/gen. Юбка и ресурсы не переносятся.
3. В редакторе Unity выберите **Kamen Serdtsa → Create offline prototype scene**, затем Play. Команда сначала спросит о сохранении текущей сцены, затем создаст сцену `Assets/Scenes/OfflinePrototype.unity` (объекты `Offline Reference` и `Live Link`) и заменит список сцен в Build Settings. Экран — только пример рельефа и одного склада; остальной мир автоматически не рисуется. После загрузки рельефа `TerrainPreview` подключает к главной камере `PrototypeCamera` (WASD/стрелки, Q/E, колесо, ПКМ — поворот, средняя кнопка или пробел+ЛКМ — панорама) и `PrototypeAudio` (только два исходных файла: музыка и падение дерева; звук стартует после первого нажатия/клика), строит коллайдеры чанков для лучей и публикует рельеф через свойство `Terrain`.

**Визуальные отличия прототипа:** временные освещение и шейдер Unity вместо оригинальных; отсутствуют вода, трава, небо оригинала, туман, юбка, сезонные эффекты и динамические объекты. Возможны отличия материалов, координат и цветов моделей — это требует сравнения в Unity. Цель 60 FPS пока не проверена.

## Интерфейс через Ultralight (пункт 5, каркас)

Подготовлен полный интеграционный каркас для прежнего HTML-интерфейса в Ultralight — но **не работающее подключение**: SDK Ultralight не скачивался (хост загрузки в этой среде недоступен), Unity и Windows не были доступны, поэтому interop не собран в Unity и не запущен ни разу. Сигнатуры C API выверены по открытым MIT-биндингам (UltralightSharp, UltralightNet) — цель: **стабильная линейка 1.4.x C API** (`Ultralight.dll` + `AppCore.dll`).

- `Assets/Scripts/UI/Ultralight/UltralightCApi.cs` — P/Invoke: строки UTF-8/UTF-16, `ulCreateRenderer`/`ulUpdate`/`ulRender`, legacy `ulCreateView(renderer, w, h, transparent, session, force_cpu)`, `ulViewEvaluateScript`, события (KeyEvent/MouseEvent/ScrollEvent через `ulCreate*`/`ulViewFire*`), колбэки вида (курсор, консоль, FailLoading, смена URL), CPU-поверхность (`ulBitmapSurfaceGetBitmap`, lock/raw pixels, dirty bounds) и `AppCore` (`ulEnablePlatformFileSystem/FontLoader`). Компилируется чисто на .NET Core 3.1 (без Unity) — проверено Roslyn.
- `Assets/Scripts/UI/Ultralight/UltralightUIView.cs` — Unity-хост одного вида: создание renderer/view, страница `file://…/StreamingAssets/Ultralight/hud.html`, запрет удалённых URL (см. смена URL → блокировка навигации), копирование BGRA-поверхности в `Texture2D` на полноэкранном RawImage, пересылка ввода мыши/колеса/клавиатуры, дренаж очереди сообщений страницы. Требует `Allow 'unsafe' code` (ставится сценой/меню сборки); DLL SDK лежат в `Assets/Plugins/Ultralight/` (входят в репозиторий, см. NOTICE.txt и troubleshooting).
- `Assets/Scripts/UI/BridgeProtocol.cs` — протокол «страница ↔ хост» **без внешних зависимостей**: строгий парсер (лимиты: 64 КБ сообщение, 64 сообщения за дренаж, ≤10000 units/≤10000 targets/≤800 queue, координаты ≤30000, `view.r` в 90..1200 как кламп сервера), команды `move/stop/gather/attack/home/guard/fish/pickup/drop/board/climb/crew/carriageMove/carriageStop/view/select/ready`, сериализация состояния в страницу. Протестирован в C# (PrototypeTests): все команды, 10 видов мусора, лимиты, эскейпы.
- `Assets/StreamingAssets/Ultralight/hud.html` — **собирается из оригинальных источников** командой `node tools/unity-prototype/make-hud-page.mjs` (требует извлечённую игру): разметка `#hud` из `public/index.html` дословно, четыре исходных стиля inline в исходном порядке, шрифты Manrope/Unbounded копируются рядом (`fonts/`, вне Git), `data.js` + `icons.js` инлайнятся как модуль. `tools/unity-prototype/hud-bridge.js` — порт статусных частей `hud.js`: `resBar` (buildRes/updateRes/resHelp, вспышки прироста), иконки `topRight` и вкладок, переключение вкладок, «Tab» скрытие панели, тосты, `netStat`, вкладка «Отряд» (карточки `ucard`, чипы отрядов, кнопки «Стоп/К базе/Готов к бою/Снять» через мост). Питается расширенным пушем: `me` (кошелёк/pop/targetsMax/отряды), `unitRows` (имя/hp/состояние выбранных своих юнитов), `squads`. Вкладки «База/Строительство/Крафт/Валюты» и модальные окна пока показывают честный заглушечный текст — их рендер завязан на серверные системы, которых в прототипе нет.
- Связка: `PrototypeLiveLink` получает команды страницы через `UltralightUIView.CommandReceived`, отбрасывает чужие/неизвестные id юнитов (страница — недоверенный ввод) и шлёт их через `UiCommandBridge`; раз в 0.5 с пушит состояние (`BridgeProtocol.StateJson`: сессия, статус, ошибка, юниты, выбранные id, FPS).
- Мир (`ReferenceWorld`): рельеф и деревья/руда/кусты из паков, **трава из настоящего `buildGrass`** (grass.kst: 27 цветовых корзин пучков + 5 точных цветов цветов-цветков, ~375 тыс. инстансов, детерминировано, seed 91731), вода (плоский прозрачный квад цветом `Lerp(shallow, deep, 0.45)` альфа 0.86), юбка дна, линейный туман 480..4800, полусвет/солнце по палитре, градиентный купол неба с солнечным ореолом. Остались приближениями: ветер и сезонная перекраска травы, облака/частицы/птицы, волновой шейдер воды, ACES-тонемаппинг.

**Что осталось до готовного UI:** положить SDK DLL, проверить в редакторе на Windows (создание, рендер в текстуру, ввод, шрифты woff2, file://, локальный storage сессии), затем перенести оставшиеся вкладки `hud.js` (база/стройка/крафт/рынок/чат) — они ждут соответствующих серверных систем в Unity. Поле ввода текста (полноценный text input) не реализовано — только коды клавиш прототипа; курсор всегда стрелка; hit-test occlusion нет (ввод идёт и в 3D, и в страницу).

## Мир и графика (движение к 1:1)

- `node tools/unity-prototype/export-models-pack.mjs <папка> [seed] [gen]` печёт **те же самые three.js-геометрии**, что рисует браузер: 4 дерева (дуб/сосна/берёза/древний исполин), валун, железо, золото, изумруд, алмаз, обсидиан, куст, ягоды, саженец — модели `models.js` с их вершинными цветами (`models.kst`), плюс все инстансы мира `World(seed, gen)` с точной формулой размещения `ResourceField.matrixFor` (y на земле −0.05, масштаб руды по остатку) в `resources.kst` (83 551 инстанс для seed 12345, gen 3). Файлы детерминированы (тест сравнивает SHA-256 двух запусков).
- `Assets/Scripts/World/ReferenceWorld.cs` строит в Unity те же меши и рисует их `Graphics.RenderMeshInstanced` батчами по 1023; шейдер `Kamen/VertexColorLambert` — вершинные цвета как `MeshLambertMaterial`. Окружение переносится точно: туман линейный 480..4800 цвета `PALETTE.fog`, Trilight-ambient (hemisphere 0xc8e2ff/0x86784f + ambient 0xbfd4ff·0.12), солнце `0xffe2b4` интенсивность 2.95 по направлению (−0.45, 0.62, 0.38) с тенями, юбка 6×WORLD_SIZE цвета 0x2f5f63 на y=−7. Парсер паков (`ReferenceWorldReader.cs`) без Unity-типов — покрыт C#-тестами (структура, границы, обрыв файлов).
- Компонент добавляется в сцену автоматически («Create offline prototype scene», объект «Reference World»), данные читает из `StreamingAssets/KamenPrototype/` (создаются `setup-windows.cmd` или экспортёром).
- Честные приближения: вода — плоский прозрачный quad с усреднённым цветом (оригинал — шейдер с картой глубины, волнами и пеной); трава/облака/пыльца/снег/аврора/птицы не перенесены; покачивание деревьев (windify) и per-instance яркостный тинт (0.88–1.12) не воспроизводятся; LOD high/low в экспорте есть, Unity всегда рисует high-вариант. Юниты по-прежнему капсулы-маркеры (модели юнитов — следующий шаг).

## Графика, FPS и сборка EXE (пункт 7, инструменты)

EXE в этой среде собрать нельзя (нет Unity Editor/Windows). Подготовлено всё остальное — замеры и сравнение запускаются на целевой машине:

- Сравнение поз камеры: `node tools/unity-prototype/make-shot-poses.mjs unity-prototype-output/shots [seed] [gen]` генерирует 12 детерминированных поз (`poses.json`: центр, дальняя, высокая, низкая, 4 квадранта, 4 случайных; `y = World.height` центра) и сниппет `browser-shots.generated.js` для DevTools-консоли браузера (замораживает камеру в позе, сохраняет `shot-<name>.png`). `poses.json` копируется в `Assets/StreamingAssets/KamenShots/`; компонент `ScreenshotProbe` ставит камеру Unity в ту же формулу позы (как `CameraRig` из `scene.js`) и снимает PNG с теми же именами.
- Сравнение PNG: `node tools/unity-prototype/compare-images.mjs reference.png unity.png [--out report.json]` — RMSE, средний/максимальный дельта, % отличных каналов, худшие 4 региона. Кодек PNG — свой, без зависимостей (`png.mjs`), покрыт тестами (roundtrip/фильтры/ошибки/метрики).
- FPS: `PerformanceProbe` проигрывает фикстуры камеры (тот же формат `make-camera-fixtures`) через `CameraRigState` с реальным `HeightAt`, пишет CSV кадров в `persistentDataPath`, оверлей по F9; `PrototypeBootstrap` ставит 60 FPS и vSync; `PerformanceProbe` считается по `Time.unscaledDeltaTime`.
- Сборка: меню **Kamen Serdtsa → Build Windows EXE (x86_64)** (`Assets/Editor/BuildAndProbesMenu.cs`) — Linear color space, unsafe-код, FullScreenWindow, сборка сцен в `builds/Windows/KamenSerdtsa.exe`. Меню также добавляют зонды в сцену.

Это не замер и не сборка: 60 FPS, картинка и EXE подтверждаются только на Windows с Unity Editor 2022.3.62f1 и целевым железом (GTX 660 Ti / i7-4770).

### Устранение проблем сборки (по реальному прогону на Windows, Unity 6000.0.43f1)

- `LICENSE SYSTEM NOT ACTIVE` / `Error Code 10 while verifying Licensing Client signature` — лицензия Unity не активирована. Один раз откройте Unity Hub → войдите в аккаунт (Personal бесплатно) → убедитесь, что в Preferences → Licenses есть активная лицензия → запустите `build-windows-exe.cmd` снова.
- `CS0227: Unsafe code may only appear if compiling with /unsafe` в `UltralightUIView.cs` — исправлено (блит поверхности переписан на `Marshal.Copy` + `LoadRawTextureData`, без `unsafe`): компиляция при batch-импорте идёт до того, как `-executeMethod` успевает включить «Allow 'unsafe' code». Обновите репозиторий.
- В том же прогоне были пойманы и исправлены остальные ошибки первой реальной сборки: колбэки `OnCursor/OnConsole/OnFail` не совпадали с делегатами 1.4 C API (не хватало первого параметра `IntPtr view`), `Input.*` в скриптах резолвился в namespace `KamenSerdtsa.Input` (заменено на `UnityEngine.Input.*`), `Marshal.Copy` не принимает `NativeArray<byte>` из `GetRawTextureData<T>()` (переход на `LoadRawTextureData(byte[])`), `RenderSettings` вызывался как экземпляр (статический доступ), у вызовов `bridge.Move` добален `stop.Token`, GLTFast вырезан из кода (ModelCatalog удалён, TerrainPreview без warehouse.glb).
- `CS0103: 'ImageConversion'` и следом `CS1061: Texture2D.EncodeToPNG` в `ScreenshotProbe.cs` — флаг `-nographics` у Unity в `build-windows-exe.cmd` исключал из ссылок компиляции опциональные графические модули (`ImageConversionModule`, `ScreenCaptureModule`), поэтому не резолвился ни статический, ни экземплярный PNG-энкодер. Исправлено дважды для надёжности: `-nographics` убран из батника (плеер строится и без графического контекста, а модули вернулись в ссылки) и PNG в зонде кодируется собственным энкодером на `GetPixels32` + `System.IO` (несжатые stored-блоки deflate; алгоритм проверен независимо — zlib распаковывает, adler32/CRC чанков сходятся). Файлы по-прежнему `shot-*.png` в `persistentDataPath`.
- «Серый мир» в собранном EXE (только рельеф, без деревьев/травы/воды/неба) — шейдер `Kamen/VertexColorLambert` лежал вне `Resources` и не использовался ни одной сценой, поэтому Unity **вырезал его из сборки**: `Shader.Find` в билде вернул null, `ReferenceWorld.Start` падал и не создавал ни инстансы мира, ни воду, ни юбку, ни туман. Все шейдеры прототипа теперь в `Assets/Resources/` (`VertexColorShader`, `KamenFoliage`, `KamenWater`, `KamenFlat`, `KamenSky`), материалы создаются до окружения, `ApplyEnvironment` в собственном try/catch. Заодно исправлен winding: `ReferenceWorld.BuildMesh` теперь переворачивает треугольники (three.js CCW против Unity CW), иначе модели рисовались бы с обратной стороны граней.
- DLL Ultralight (HUD) **уже в репозитории** (`Assets/Plugins/Ultralight/`: Ultralight.dll, UltralightCore.dll, WebCore.dll, AppCore.dll, ICU 63.2) — см. `NOTICE.txt` там же (происхождение, состав, проверка экспортов). Внешняя зависимость одна: Microsoft Visual C++ 2015-2022 Redistributable (x64) — если при запуске в логе `DllNotFoundException: Ultralight.dll`, поставьте https://aka.ms/vs/17/release/vc_redist.x64.exe. Все 57 точек входа `UltralightCApi.cs` сверены с экспортами этих DLL (для этого билда `ulSetLogger`→`ulPlatformSetLogger`, `ulRendererPurgeMemory`→`ulPurgeMemory`, правки внесены в interop).
- `CS0619: LightType.Area is obsolete` в `com.alexanderilchenko.gltfexport` — это сторонний пакет «GLTF Exporter», добавленный локально через Package Manager; его нет в репозитории и он не нужен (модели идут через свои `models.kst`/`resources.kst`). Удалите: Window → Package Manager → GLTF Exporter → Remove, или уберите его строку из `unity-client/Packages/manifest.json`.
- Редактор Unity 6000 (не 2022.3.62f1): `build-windows-exe.cmd` соберёт найденной версией и проект будет ею же обновлён (ProjectVersion.txt меняется локально, не коммитится). Для точного соответствия плану поставьте через Hub именно 2022.3.62f1.

## Живая сессия в прототипе

`Assets/Scripts/Prototype/PrototypeLiveLink.cs` подключает тестовую сцену к настоящему серверу. Это первая живая интеграция, но не игра: юниты рисуются капсулами (свои — зелёные, чужие — красные, выбранные — жёлтые), повозки — кубиками; постройки, ресурсы, модели GLB, HUD и вода не рисуются.

- Подключение: форма OnGUI в сцене (или поля компонента в инспекторе). Нужны адрес сервера (`http://host:port`) и **токен сессии** из браузера: `localStorage['rts_<wipe>_token']` той учётной записи. Поле `DeviceId` необязательно (в браузере это `DEV_KEY`). Флаг «Сохранить токен» пишет его в `persistentDataPath/KamenPrototypeTokens` через Windows DPAPI и привязывает к адресу сервера; на других платформах хранение отключено.
- Обработка: события сессии приходят на фоновом потоке и переносятся в главный поток Unity через очередь; каждый новый `init` полностью заменяет маркеры юнитов (`seed`, `gen`, количество юнитов/построек показываются в статусе), камера перескакивает к своей базе, если сервер прислал `players[].base`. Порт `netClock` из `entities.js` рассчитывает время рендера, позиции юнитов интерполируются `PositionBuffer` из бинарного пакета `s` (`UnitStateCodec`), включая высоту из состояния сервера или `HeightAt`. Обрабатываются `unit:add`/`unit:remove`, повозки из `s.c`, счётчик построек и событие `fx`/`fxs` типа `treeFall` (звук с исходным затуханием). Остальные события (ресурсы, чат, монумент, боссы, synthesized-звуки) игнорируются.
- Управление: ЛКМ — выбрать своего юнита (Shift — добавить/снять), клик по земле — снять выбор, Ctrl+A — выбрать всех своих, Escape — снять выбор, ПКМ по рельефу — `cmd:move` для выбранных (`deck:false`), X — `cmd:stop` (в оригинале «стоп» — кнопка HUD, поэтому привязка прототипная). Ошибки и тайм-ауты показываются в форме; после обрыва команда **не** повторяется (`CommandOutcomeUnknownException`).
- Обновления: при подключении компонент читает `/__client/manifest` и раскладывает файлы во временную папку через `ClientUpdateStager` (SHA-1/размер/пути). Активации и отката нет — только сообщение в статусе.

Это Unity-код (UnityEngine + Newtonsoft.Json, пакет `com.unity.nuget.newtonsoft-json` 3.2.1 добавлен в `Packages/manifest.json`); он не компилировался в этой среде — только синтаксическая проверка Roslyn без ссылок на Unity. Поведение в редакторе не проверено.

## Управление, команды и интерфейс

- `Assets/Scripts/Input/CameraRigState.cs` повторяет математику `CameraRig` из `public/js/scene.js` без зависимости от Unity; `PrototypeCamera.cs` — только офлайн-обёртка для тестовой сцены. Выбор кликом/рамкой, призраки построек, привязка к сетке и сенсорное управление пока не перенесены.
- `Assets/Scripts/Input/GameCommands.cs` — типизированные конструкторы части существующих серверных команд (`cmd:move`, `cmd:stop`, `cmd:home`, `cmd:guard`, `cmd:gather`, `cmd:attack`, `cmd:build`, `base:place`, `cmd:fish`, `cmd:pickup`, `cmd:drop`, `cmd:board`, `cmd:carriageMove`, `cmd:carriageStop`, `cmd:climb`, `cmd:crew`, `view`). Они не выбирают юнитов и не проверяют владение: сервер остаётся авторитетным. Команды не повторяются автоматически.
- `Assets/Scripts/UI/UiCommandBridge.cs` — узкая точка входа для будущего доверенного UI-хоста. Это **не** произвольный доступ к Socket.IO: хост должен отклонять недоверенный HTML/навигацию, ограничивать размер сообщений, обрабатывать на главном потоке Unity и явно обрабатывать тайм-ауты.
- `Assets/Scripts/Updates/ClientUpdateStager.cs` — только неактивная загрузка файлов из серверного `/__client/manifest` во временную папку с проверкой SHA-1/размера и безопасных путей. Он не аутентифицирует обновления и не активирует их; SHA-1 защищает от случайной порчи, а не от вредоносного сервера. Активация, откат и подпись манифеста ещё не реализованы.
- `Assets/Scripts/Audio/SoundAttenuation.cs` повторяет формулу `audio.att()` из веб-клиента. `PrototypeAudio.cs` играет только исходные `music.mp3` и `tree_fall.wav`; синтезированные Web Audio эффекты, процедурный fallback музыки, настройки громкости и привязка к серверным событиям ещё не перенесены.

## Сеть

В `Assets/Scripts/Network` подготовлены автономные C#-компоненты:

- `UnitStateCodec.cs` разбирает формат юнитов `s.b` и рассчитывает здоровье с учётом `maxHp` из метаданных.
- `PositionBuffer.cs` переносит `pushSnap` / `snapPos` веб-клиента, включая телепорт и ограниченную экстраполяцию.
- `SocketIoWebSocket.cs` — экспериментальный транспорт EIO4/Socket.IO для основного namespace: WebSocket-подключение, heartbeat, события и их подтверждения, входящие бинарные вложения. Содержимое событий передаётся вызывающему коду как JSON-строка; бинарные части доступны отдельно.
- `RecoveringSession.cs` — автоматическое переподключение по ранее полученному токену, ожидание нового `init`, возрастающая задержка повторных попыток, остановка при `kicked` и отклонённом токене, тайм-ауты подтверждений. Токен хранится только в памяти.
- `SessionJson.cs` читает только название события и результат авторизации; остальные данные игры требуется отдельно разобрать в Unity.
- `TokenStore.cs` и `WindowsDpapiProtector.cs` — отдельное необязательное хранилище токенов через Windows DPAPI для текущего пользователя, с привязкой к адресу сервера. Его ещё нужно подключить к реальному входу и выбору «запомнить меня». Пароли не сохраняются. DPAPI и права папки на Windows ещё не испытаны; следует хранить файлы в личной папке приложения, не в общей или публичной. Зашифрованный токен не защищён от кода, запущенного от того же пользователя.

На локальном настоящем сервере проверены регистрация, ошибка неверного пароля, вход, `init`, подтверждение команды, бинарный пакет `s`, обрыв, автоматический вход по токену и получение нового `init`, отмена, остановка после `kicked`, отклонённый токен и отсутствие повторной отправки команды после обрыва. Дополнительно проверены реальные команды `cmd:move`/`cmd:stop` через `UiCommandBridge` (сервер меняет задачу юнита), загрузка всех файлов из настоящего `/__client/manifest` в неактивный стейджинг и отклонение повреждённых/небезопасных путей. При отдельном длительном тесте соединение пережило heartbeat сервера.

## Важные ограничения

- Unity Editor здесь недоступен: компоненты **не собраны и не испытаны в Unity или IL2CPP**. Они проверены компиляцией и выполнением на .NET Core 3.1. Для отдельных тестовых программ нужен .NET SDK 8.
- Транспорт работает **только по WebSocket**, пока нет HTTP polling и автоматического переключения. Добавлены заголовки обхода страниц-предупреждений распространённых туннелей; их получение проверено локально, но через настоящие туннели подключение не проверено. Если туннель требует polling или дополнительной настройки, соединения может не быть.
- Автоматическое восстановление требует токен, уже полученный при входе/регистрации. `PrototypeLiveLink` принимает токен вручную (форма или инспектор) и по флагу сохраняет его через DPAPI на Windows; экран входа/регистрации, Google-вход и механизм резервных копий ещё не сделаны. Протокол Socket.IO connection-state-recovery не используется: после нового входа приходит полный `init`.
- Команды не ставятся в очередь и не повторяются автоматически. При тайм-ауте или разрыве `CommandOutcomeUnknownException` означает: сервер мог уже выполнить команду. Повторять её вслепую нельзя; нужно дождаться обновлённого состояния.
- События приходят на фоновых потоках: Unity-объекты можно менять только после переноса обработки в главный поток (`PrototypeLiveLink` делает это через очередь). При каждом новом `init` приложение обязано заменить старое состояние мира целиком. `Ready` означает, что `init` передан обработчику и авторизация подтверждена, но не что Unity уже обработала очередь и отрисовала мир. Вызывающий код отвечает за безопасную обработку исключений своих callbacks и остановку сессии.
- `EmitAsync` принимает **уже сериализованную** JSON-строку; не собирать её из пользовательского текста конкатенацией. `https`/`wss` используют стандартную проверку TLS; plain `http`/`ws` не шифруются.
- `HeightAt` не учитывает мосты и полы шахт, поэтому маркеры юнитов могут проваливаться у них; полная высота покрыта тестом на 508 точках, остальное — на сервере состояния. Результаты теста не доказывают FPS и совместимость выбранного окружения Unity.
- Ultralight: interop и хост написаны, но **SDK не скачивался** (недоступен из этой среды), и ничего не запускалось в Unity/Windows: DLL, лицензия, рендер в текстуру, ввод, шрифты и `file://` не проверены. Сигнатуры сверены с открытыми MIT-биндингами стабильного 1.4.x C API; следующая версия API (`next`) не поддерживается этим interop. Страница моста — прототип, не 1:1 `hud.js`; ввод текста и occlusion не реализованы. `UiCommandBridge` остаётся единственным маршрутом команд, страница — недоверенный ввод (валидация в `BridgeProtocol` + проверка id в `PrototypeLiveLink` + серверная валидация).
- Звук перенесён частично: два исходных файла, формула затухания и живое событие `treeFall` (`fx`/`fxs`) в `PrototypeLiveLink`. Синтезированные эффекты (chop, build, boom, achievement и остальные), процедурный fallback музыки и настройки громкости из `public/js/audio.js` ещё не перенесены.
- Автообновление перенесено частично: стейджинг файлов из манифеста проверяет SHA-1/размер/пути, но не активирует обновление и не защищает от вредоносного сервера. Подпись манифеста, атомарная активация и откат ещё не реализованы.

## Проверка данных

Нужны Node.js, зависимости проекта и .NET SDK 8. Из корня репозитория (на Windows укажите другой путь к временному файлу):

```sh
npm ci
node tools/unity-prototype/make-network-fixtures.mjs /tmp/ks-network-vectors.json
dotnet run --project unity-client/Tests/Network/NetworkTests.csproj -- /tmp/ks-network-vectors.json
```

Генератор использует настоящий `Game.encodeUnit` сервера и методы `Entities.pushSnap` / `snapPos` веб-клиента; C#-тест сравнивает результаты.

```sh
PATH_WORKER=0 node --test test/unity_terrain.test.js
node tools/unity-prototype/make-camera-fixtures.mjs /tmp/ks-camera-vectors.json
node tools/unity-prototype/make-terrain-height-fixtures.mjs /tmp/ks-terrain-height.json
dotnet run --project unity-client/Tests/Prototype/PrototypeTests.csproj -- unity-client/Assets/StreamingAssets/KamenPrototype/terrain.kst /tmp/ks-camera-vectors.json /tmp/ks-terrain-height.json
```

Тест рельефа сравнивает все данные с оригинальным кодом на трёх seed/gen, а C# тест проверяет полное чтение бинарного файла, ошибки формата, математику камеры по 240 кадрам из настоящего `CameraRig`, `HeightAt` по 508 точкам из настоящего `World.height`, сериализацию команд, формулу затухания звука и протокол моста Ultralight (все команды, лимиты, мусор, эскейпы). Хранилище токенов тестируется с поддельным шифрованием, **не DPAPI**.

```sh
PATH_WORKER=0 node --test test/unity_compare.test.js
node tools/unity-prototype/make-shot-poses.mjs unity-prototype-output/shots 12345 3
# на целевой машине: poses.json -> Assets/StreamingAssets/KamenShots/,
# браузер: вставить tools/unity-prototype/browser-shots.generated.js в консоль,
# Unity: ScreenshotProbe + PerformanceProbe, затем:
node tools/unity-prototype/compare-images.mjs shot-center.png shot-center.png --out report.json
```

Позы детерминированы: 12 точек от `World.height` центра позы, одинаковые имена для браузера и Unity. `compare-images` сообщает RMSE/среднее/максимальное отклонение и худшие регионы; несовпадение размеров — ошибка, отличия пикселей — данные для отчёта, не сбой.

## Проверка подключения к реальному серверу

```sh
node tools/unity-prototype/run-socket-integration.mjs
# Дополнительно ждать heartbeat ~27 секунд (macOS/Linux):
CHECK_HEARTBEAT=1 node tools/unity-prototype/run-socket-integration.mjs
```

Тест сам запускает сервер **только на 127.0.0.1**, на свободном порту, с временной папкой данных и `PATH_WORKER=0`, и останавливает его. Для проверки бинарного пакета временно включается опасный тестовый `DEV_HOOK`; никогда не использовать `local-test-server.mjs` в продакшене или с реальными данными. Во время теста создаётся временный аккаунт; он удаляется вместе с тестовыми данными.
