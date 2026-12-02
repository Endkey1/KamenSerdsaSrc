// Renders the reference world 1:1 on top of the terrain mesh: the same baked
// three.js geometries (models.kst) and the same instance placement as
// scene.js ResourceField (resources.kst), the same palette for lights, fog,
// water and the ground skirt. Static decorations (grass, clouds, pollen, snow,
// aurora, birds) and the custom water shader are still approximations - see
// unity-client/README.md for the honest list.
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
            public Matrix4x4[] Matrices;
        }

        readonly List<Batch> batches = new List<Batch>();
        Material vcMaterial;

        void Start()
        {
            var dir = System.IO.Path.Combine(Application.streamingAssetsPath, PackDirectory);
            var modelsPath = System.IO.Path.Combine(dir, "models.kst");
            var instancesPath = System.IO.Path.Combine(dir, "resources.kst");
            if (!System.IO.File.Exists(modelsPath) || !System.IO.File.Exists(instancesPath))
            {
                Debug.LogError("ReferenceWorld: " + dir + " does not contain models.kst/resources.kst. Run tools/unity-prototype/export-models-pack.mjs first.");
                enabled = false; return;
            }
            if (!ReferenceWorldReader.TryLoad(modelsPath, instancesPath, out var pack, out var error))
            {
                Debug.LogError("ReferenceWorld: pack error: " + error);
                enabled = false; return;
            }
            vcMaterial = new Material(Shader.Find("Kamen/VertexColorLambert"));
            foreach (var model in pack.Models)
            {
                var mesh = BuildMesh(model);
                var matrices = new List<Matrix4x4>();
                foreach (var inst in pack.Instances)
                    if (NameOfKind(inst.Kind) == model.Name) matrices.Add(Matrix(inst));
                for (int i = 0; i < matrices.Count; i += 1023)
                {
                    var size = Mathf.Min(1023, matrices.Count - i);
                    var slice = new Matrix4x4[size];
                    matrices.CopyTo(i, slice, 0, size);
                    batches.Add(new Batch { Mesh = mesh, Matrices = slice });
                }
            }
            ApplyEnvironment(pack);
            Debug.Log("ReferenceWorld: " + pack.Models.Count + " моделей, " + pack.Instances.Count + " инстансов (seed " + pack.Seed + ", gen " + pack.Gen + "). Декор (трава, облака, птицы) и шейдер воды - приближения.");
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
            // three.js instance matrix: position (x, groundY - 0.05, z),
            // rotation around +Y by r.rot radians, uniform scale.
            var rot = Quaternion.AngleAxis(inst.Rotation * Mathf.Rad2Deg, Vector3.up);
            return Matrix4x4.TRS(new Vector3(inst.X, inst.Y, inst.Z), rot, new Vector3(inst.Scale, inst.Scale, inst.Scale));
        }

        static Mesh BuildMesh(ModelData model)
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
            for (int i = 0; i < model.Index.Length; i++) triangles[i] = (int)model.Index[i];
            mesh.triangles = triangles;
            mesh.RecalculateBounds();
            return mesh;
        }

        static byte ToByte(float v)
        {
            if (v <= 0f) return 0;
            if (v >= 1f) return 255;
            return (byte)Mathf.RoundToInt(v * 255f);
        }

        // Port of scene.js buildLights/buildWater/skirt + fog/sky palette.
        void ApplyEnvironment(ModelPackData pack)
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
            var sunGo = new GameObject("Prototype Sun");
            var sun = sunGo.AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.color = FromHex(0xffe2b4);
            sun.intensity = 2.95f;
            sun.shadows = LightShadows.Soft;
            var dir = new Vector3(-0.45f, 0.62f, 0.38f).normalized;
            sunGo.transform.rotation = Quaternion.LookRotation(-dir, Vector3.up);
            sunGo.transform.SetParent(transform, true);

            // skirt: PlaneGeometry(WORLD_SIZE*6) at (size/2, -7, size/2), 0x2f5f63
            const float worldSize = 2688f;
            MakePlane("Ground skirt", worldSize * 6f, new Vector3(worldSize / 2f, -7f, worldSize / 2f), FromHex(0x2f5f63), false);
            // water approximation: flat transparent plane at y = -0.1 (the
            // original is a custom depth-texture shader with waves and foam).
            var shallow = FromHex(0x4fd6d2);
            var deep = FromHex(0x13608f);
            var waterColor = Color.Lerp(shallow, deep, 0.45f);
            MakePlane("Water", worldSize, new Vector3(worldSize / 2f, -0.1f, worldSize / 2f), new Color(waterColor.r, waterColor.g, waterColor.b, 0.86f), true);
        }

        GameObject MakePlane(string name, float size, Vector3 position, Color color, bool transparent)
        {
            var go = GameObject.CreatePrimitive(PrimitiveType.Quad);
            go.name = name;
            go.transform.position = position;
            go.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
            go.transform.localScale = new Vector3(size, size, 1f);
            var renderer = go.GetComponent<Renderer>();
            var shader = transparent ? Shader.Find("Standard") : vcMaterial != null ? vcMaterial.shader : Shader.Find("Standard");
            var material = new Material(shader);
            if (transparent) { material.SetFloat("_Mode", 3f); material.SetInt("_SrcBlend", (int)BlendMode.SrcAlpha); material.SetInt("_DstBlend", (int)BlendMode.OneMinusSrcAlpha); material.SetInt("_ZWrite", 0); material.DisableKeyword("_ALPHATEST_ON"); material.EnableKeyword("_ALPHABLEND_ON"); material.DisableKeyword("_ALPHAPREMULTIPLY_ON"); material.renderQueue = 3000; }
            material.color = color;
            renderer.sharedMaterial = material;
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
            var rp = new RenderParams(vcMaterial) { shadowCastingMode = ShadowCastingMode.On, receiveShadows = true };
            foreach (var batch in batches) Graphics.RenderMeshInstanced(rp, batch.Mesh, 0, batch.Matrices);
        }
    }
}
