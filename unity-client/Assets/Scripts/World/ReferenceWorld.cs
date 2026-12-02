// Renders the reference world 1:1 on top of the terrain mesh: the same baked
// three.js geometries (models.kst) and the same instance placement as
// scene.js ResourceField (resources.kst), the same palette for lights, fog,
// water and the ground skirt, and the same procedural grass (grass.kst from
// the real buildGrass, seed 91731). Wind sway, season tinting, clouds/pollen
// and the custom depth-based water shader are still approximations - see
// unity-client/README.md for the honest list.
//
// All shaders are loaded from Assets/Resources (Resources shaders are always
// included in builds): a runtime Shader.Find for a shader referenced by no
// scene material returns null in a built player, which used to crash Start
// and silently remove trees, grass, water, the skirt and fog (the "grey
// world" bug).
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using KamenSerdtsa.World;

namespace KamenSerdtsa.Prototype
{
    public class ReferenceWorld : MonoBehaviour
    {
        public string PackDirectory = "KamenPrototype";

        struct Batch
        {
            public Mesh Mesh;
            public Material Material;
            public Matrix4x4[] Matrices;
            public bool CastShadows;
        }

        readonly List<Batch> batches = new List<Batch>();
        Material vcMaterial;      // vertex-colour Lambert (trees, rocks, ore)
        Material foliageMaterial; // the same, but double-sided (grass blades)
        Material flatMaterial;    // solid-colour Lambert (ground skirt)
        GameObject skyDome;
        int modelCount, instanceCount, grassModelCount, grassInstanceCount;

        void Start()
        {
            var dir = System.IO.Path.Combine(Application.streamingAssetsPath, PackDirectory);
            var modelsPath = System.IO.Path.Combine(dir, "models.kst");
            var instancesPath = System.IO.Path.Combine(dir, "resources.kst");
            var grassPath = System.IO.Path.Combine(dir, "grass.kst");

            // Materials first (Resources shaders are always shipped in builds).
            var vcShader = LoadShader("VertexColorShader", "Kamen/VertexColorLambert", "Kamen/Prototype/Terrain");
            var foliageShader = LoadShader("KamenFoliage", "Kamen/VertexColorLambert", "Kamen/Prototype/Terrain");
            if (vcShader != null) vcMaterial = new Material(vcShader);
            if (foliageShader != null) foliageMaterial = new Material(foliageShader);
            if (vcShader == null || foliageShader == null)
                Debug.LogError("ReferenceWorld: шейдер цвета вершин не найден (ожидался Assets/Resources/VertexColorShader.shader) - деревья и трава не отрисуются.");

            // Environment next: even if the packs fail, the scene must keep
            // fog, sky, water and the skirt (they alone fix the "grey world").
            try { ApplyEnvironment(); }
            catch (System.Exception e) { Debug.LogError("ReferenceWorld: environment error: " + e); }

            if (!System.IO.File.Exists(modelsPath) || !System.IO.File.Exists(instancesPath))
            {
                Debug.LogError("ReferenceWorld: " + dir + " does not contain models.kst/resources.kst. Run tools/unity-prototype/export-models-pack.mjs first.");
                return;
            }
            if (!ReferenceWorldReader.TryLoad(modelsPath, instancesPath, out var pack, out var error))
            {
                Debug.LogError("ReferenceWorld: pack error: " + error);
                return;
            }
            if (vcMaterial == null) return;
            foreach (var model in pack.Models)
            {
                var mesh = BuildMesh(model, flipWinding: true);
                var matrices = new List<Matrix4x4>();
                foreach (var inst in pack.Instances)
                    if (NameOfKind(inst.Kind) == model.Name) matrices.Add(Matrix(inst));
                AddBatches(mesh, vcMaterial, matrices, castShadows: true);
            }
            modelCount = pack.Models.Count;
            instanceCount = pack.Instances.Count;

            if (System.IO.File.Exists(grassPath) && ReferenceWorldReader.TryLoadGrass(grassPath, out var grass, out error) && foliageMaterial != null)
            {
                // Instances are stored per dense model id (27 tuft buckets + 5 flower colours).
                var perModel = new List<Matrix4x4>[grass.Models.Count];
                foreach (var inst in grass.Instances)
                {
                    var list = perModel[inst.Kind] ?? (perModel[inst.Kind] = new List<Matrix4x4>());
                    list.Add(Matrix(inst));
                }
                for (int m = 0; m < grass.Models.Count; m++)
                    if (perModel[m] != null) AddBatches(BuildGrassMesh(grass.Models[m]), foliageMaterial, perModel[m], castShadows: false);
                grassModelCount = grass.Models.Count;
                grassInstanceCount = grass.Instances.Count;
            }
            else if (System.IO.File.Exists(grassPath))
            {
                Debug.LogError("ReferenceWorld: grass pack error: " + error);
            }
            else
            {
                Debug.LogWarning("ReferenceWorld: grass.kst not found (run tools/unity-prototype/export-grass.mjs) - rendering without grass.");
            }

            Debug.Log("ReferenceWorld: " + modelCount + " моделей, " + instanceCount + " инстансов мира, " + grassModelCount + " вариантов травы, " + grassInstanceCount + " пучков (seed " + pack.Seed + ", gen " + pack.Gen + "). Ветер, сезоны, облака и шейдер воды - приближения.");
        }

        static Shader LoadShader(string resource, params string[] findNames)
        {
            var shader = Resources.Load<Shader>(resource);
            if (shader != null) return shader;
            foreach (var name in findNames)
            {
                shader = Shader.Find(name);
                if (shader != null) return shader;
            }
            return null;
        }

        void AddBatches(Mesh mesh, Material material, List<Matrix4x4> matrices, bool castShadows)
        {
            for (int i = 0; i < matrices.Count; i += 1023)
            {
                var size = Mathf.Min(1023, matrices.Count - i);
                var slice = new Matrix4x4[size];
                matrices.CopyTo(i, slice, 0, size);
                batches.Add(new Batch { Mesh = mesh, Material = material, Matrices = slice, CastShadows = castShadows });
            }
        }

        static string NameOfKind(byte kind)
        {
            switch (kind)
            {
                case 0: return "tree-oak";
                case 1: return "tree-pine";
                case 2: return "tree-birch";
                case 3: return "tree-ancient";
                case 4: return "rock";
                case 5: return "iron";
                case 6: return "gold";
                case 7: return "bush";
                case 9: return "sapling";
                case 10: return "emerald";
                case 11: return "diamond";
                case 12: return "obsidian";
                case ReferenceWorldReader.BerryKind: return "berries";
                default: return null;
            }
        }

        static Matrix4x4 Matrix(ResourceInstance inst)
        {
            // three.js instance matrix: position (x, groundY, z),
            // rotation around +Y by rot radians, uniform scale.
            var rot = Quaternion.AngleAxis(inst.Rotation * Mathf.Rad2Deg, Vector3.up);
            return Matrix4x4.TRS(new Vector3(inst.X, inst.Y, inst.Z), rot, new Vector3(inst.Scale, inst.Scale, inst.Scale));
        }

        static Mesh BuildMesh(ModelData model, bool flipWinding)
        {
            var mesh = new Mesh { name = model.Name };
            var vertices = model.Position.Length / 3;
            var verts = new Vector3[vertices];
            var normals = new Vector3[vertices];
            var colors = new Color32[vertices];
            for (int i = 0; i < vertices; i++)
            {
                verts[i] = new Vector3(model.Position[i * 3], model.Position[i * 3 + 1], model.Position[i * 3 + 2]);
                normals[i] = new Vector3(model.Normal[i * 3], model.Normal[i * 3 + 1], model.Normal[i * 3 + 2]);
                colors[i] = new Color32(
                    ToByte(model.Color[i * 3]), ToByte(model.Color[i * 3 + 1]), ToByte(model.Color[i * 3 + 2]), 255);
            }
            mesh.vertices = verts;
            mesh.normals = normals;
            mesh.colors32 = colors;
            var triangles = new int[model.Index.Length];
            // three.js and Unity use opposite front-face winding (the terrain
            // reader already flips for the same reason).
            if (flipWinding)
            {
                for (int i = 0; i < triangles.Length; i += 3)
                { triangles[i] = (int)model.Index[i]; triangles[i + 1] = (int)model.Index[i + 2]; triangles[i + 2] = (int)model.Index[i + 1]; }
            }
            else
            {
                for (int i = 0; i < triangles.Length; i++) triangles[i] = (int)model.Index[i];
            }
            mesh.triangles = triangles;
            mesh.RecalculateBounds();
            return mesh;
        }

        static Mesh BuildGrassMesh(ModelData model)
        {
            // Non-indexed blades: emit flipped sequential triangles.
            var vertices = model.Position.Length / 3;
            var index = new uint[vertices];
            for (uint i = 0; i < vertices; i++) index[i] = i;
            var withIndex = new ModelData { Name = model.Name, Position = model.Position, Normal = model.Normal, Color = model.Color, Index = index };
            return BuildMesh(withIndex, flipWinding: true);
        }

        static byte ToByte(float v)
        {
            if (v <= 0f) return 0;
            if (v >= 1f) return 255;
            return (byte)Mathf.RoundToInt(v * 255f);
        }

        // Port of scene.js buildLights/buildWater/skirt + the sky gradient.
        void ApplyEnvironment()
        {
            // RenderSettings is a static class: access via the type name, not an
            // instance variable (CS0176).
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogStartDistance = 480f;
            RenderSettings.fogEndDistance = 4800f;
            RenderSettings.fogColor = FromHex(0xcbdde6); // PALETTE.fog

            // HemisphereLight(0xc8e2ff, 0x86784f, 1.0) + AmbientLight(0xbfd4ff, 0.12)
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = FromHex(0xc8e2ff);
            RenderSettings.ambientEquatorColor = Color.Lerp(FromHex(0xc8e2ff), FromHex(0x86784f), 0.5f) + FromHex(0xbfd4ff) * 0.12f;
            RenderSettings.ambientGroundColor = FromHex(0x86784f);

            // DirectionalLight(0xffe2b4, 2.95), direction (-0.45, 0.62, 0.38)
            var dir = new Vector3(-0.45f, 0.62f, 0.38f).normalized;
            var sunGo = new GameObject("Prototype Sun");
            var sun = sunGo.AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.color = FromHex(0xffe2b4);
            sun.intensity = 2.95f;
            sun.shadows = LightShadows.Soft;
            sunGo.transform.rotation = Quaternion.LookRotation(-dir, Vector3.up);
            sunGo.transform.SetParent(transform, true);

            var shader = Resources.Load<Shader>("KamenFlat");
            if (flatMaterial == null) flatMaterial = new Material(shader != null ? shader : Shader.Find("Standard"));
            if (shader != null) flatMaterial.color = FromHex(0x2f5f63);

            // skirt: PlaneGeometry(WORLD_SIZE*6) at (size/2, -7, size/2), 0x2f5f63
            const float worldSize = 2688f;
            MakePlane("Ground skirt", worldSize * 6f, new Vector3(worldSize / 2f, -7f, worldSize / 2f), flatMaterial);

            // water: flat transparent plane at y = -0.1 (the original is a
            // custom depth-texture shader with waves and foam; colour is the
            // same Lerp of PALETTE shallows/deep).
            var waterShader = Resources.Load<Shader>("KamenWater");
            var waterMaterial = new Material(waterShader != null ? waterShader : Shader.Find("Standard"));
            if (waterShader == null)
            {
                // Legacy fallback path (Standard): mirror the blend setup.
                waterMaterial.SetFloat("_Mode", 3f);
                waterMaterial.SetInt("_SrcBlend", (int)BlendMode.SrcAlpha);
                waterMaterial.SetInt("_DstBlend", (int)BlendMode.OneMinusSrcAlpha);
                waterMaterial.SetInt("_ZWrite", 0);
                waterMaterial.DisableKeyword("_ALPHATEST_ON");
                waterMaterial.EnableKeyword("_ALPHABLEND_ON");
                waterMaterial.DisableKeyword("_ALPHAPREMULTIPLY_ON");
                waterMaterial.renderQueue = 3000;
            }
            var shallow = FromHex(0x4fd6d2);
            var deep = FromHex(0x13608f);
            var waterColor = Color.Lerp(shallow, deep, 0.45f);
            waterMaterial.color = new Color(waterColor.r, waterColor.g, waterColor.b, 0.86f);
            MakePlane("Water", worldSize, new Vector3(worldSize / 2f, -0.1f, worldSize / 2f), waterMaterial);

            // sky: gradient dome (PALETTE.skyTop 0x4f95dc -> skyHorizon 0xcfe3ef,
            // fog colour below the horizon) with a simple sun glow.
            var skyShader = Resources.Load<Shader>("KamenSky");
            if (skyShader != null)
            {
                var dome = GameObject.CreatePrimitive(PrimitiveType.Sphere);
                UnityEngine.Object.Destroy(dome.GetComponent<Collider>());
                dome.name = "Sky dome";
                dome.transform.SetParent(transform, true);
                dome.transform.localScale = new Vector3(7000f, 7000f, 7000f); // radius 3500 < camera far 5000
                var skyMaterial = new Material(skyShader);
                skyMaterial.SetColor("_Top", FromHex(0x4f95dc));
                skyMaterial.SetColor("_Hor", FromHex(0xcfe3ef));
                skyMaterial.SetColor("_FogC", FromHex(0xcbdde6));
                skyMaterial.SetColor("_SunC", FromHex(0xffd9a0));
                skyMaterial.SetVector("_SunDir", dir);
                dome.GetComponent<MeshRenderer>().sharedMaterial = skyMaterial;
                skyDome = dome;
            }
        }

        GameObject MakePlane(string name, float size, Vector3 position, Material material)
        {
            var go = GameObject.CreatePrimitive(PrimitiveType.Quad);
            go.name = name;
            go.transform.position = position;
            go.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
            go.transform.localScale = new Vector3(size, size, 1f);
            go.GetComponent<Renderer>().sharedMaterial = material;
            go.GetComponent<Collider>().enabled = false;
            go.transform.SetParent(transform, true);
            return go;
        }

        static Color FromHex(int hex)
        {
            return new Color(((hex >> 16) & 255) / 255f, ((hex >> 8) & 255) / 255f, (hex & 255) / 255f);
        }

        void Update()
        {
            if (batches.Count == 0) return;
            foreach (var batch in batches)
            {
                var rp = new RenderParams(batch.Material)
                {
                    shadowCastingMode = batch.CastShadows ? ShadowCastingMode.On : ShadowCastingMode.Off,
                    receiveShadows = true,
                };
                Graphics.RenderMeshInstanced(rp, batch.Mesh, 0, batch.Matrices);
            }
            if (skyDome != null && Camera.main != null)
                skyDome.transform.position = Camera.main.transform.position;
        }
    }
}
