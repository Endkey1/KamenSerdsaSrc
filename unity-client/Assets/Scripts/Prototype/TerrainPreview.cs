using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using KamenSerdtsa.World;

namespace KamenSerdtsa.Prototype
{
    // Offline reference preview, not connected to live server/world.
    public sealed class TerrainPreview : MonoBehaviour
    {
        readonly List<Mesh> meshes = new List<Mesh>();
        public TerrainReference Terrain { get; private set; }
        Material material;
        bool destroyed;
        string status = "Загрузка тестового рельефа...";
        async void Start()
        {
            try
            {
                string dir = Path.Combine(Application.streamingAssetsPath, "KamenPrototype");
                TerrainReference terrain;
                using (var stream = File.OpenRead(Path.Combine(dir, "terrain.kst"))) terrain = TerrainReference.Read(stream);
                Terrain = terrain;
                var cameraObject = GameObject.FindWithTag("MainCamera");
                if (cameraObject != null)
                {
                    if (cameraObject.GetComponent<PrototypeAudio>() == null) cameraObject.AddComponent<PrototypeAudio>();
                    var prototypeCamera = cameraObject.GetComponent<PrototypeCamera>() ?? cameraObject.AddComponent<PrototypeCamera>();
                    prototypeCamera.Initialize(terrain);
                }
                var shader = Resources.Load<Shader>("KamenTerrainPrototype");
                if (shader == null) throw new InvalidOperationException("Prototype terrain shader is missing.");
                material = new Material(shader);
                foreach (var chunk in terrain.Chunks)
                {
                    int count = chunk.Positions.Length / 3;
                    var vertices = new Vector3[count]; var normals = new Vector3[count]; var colors = new Color[count];
                    for (int i = 0; i < count; i++)
                    {
                        int p = i * 3;
                        vertices[i] = new Vector3(chunk.Positions[p], chunk.Positions[p + 1], chunk.Positions[p + 2]);
                        normals[i] = new Vector3(chunk.Normals[p], chunk.Normals[p + 1], chunk.Normals[p + 2]);
                        colors[i] = new Color(chunk.Colors[p], chunk.Colors[p + 1], chunk.Colors[p + 2], 1);
                    }
                    var triangles = new int[chunk.Indices.Length];
                    // three.js and Unity use opposite front-face winding.
                    for (int i = 0; i < triangles.Length; i += 3)
                    { triangles[i] = chunk.Indices[i]; triangles[i + 1] = chunk.Indices[i + 2]; triangles[i + 2] = chunk.Indices[i + 1]; }
                    var mesh = new Mesh { name = "ReferenceTerrainChunk" };
                    mesh.vertices = vertices; mesh.normals = normals; mesh.colors = colors; mesh.triangles = triangles; mesh.RecalculateBounds();
                    meshes.Add(mesh);
                    var child = new GameObject("TerrainChunk"); child.transform.SetParent(transform, false);
                    child.AddComponent<MeshFilter>().sharedMesh = mesh;
                    child.AddComponent<MeshRenderer>().sharedMaterial = material;
                    // Ground raycasting for the live link (selection and move orders).
                    child.AddComponent<MeshCollider>().sharedMesh = mesh;
                }
                // Use the actual vertex at the map centre for the model's elevation.
                float cx = terrain.WorldSize / 2f, cz = cx, height = 0;
                foreach (var chunk in terrain.Chunks)
                {
                    for (int i = 0; i < chunk.Positions.Length; i += 3)
                        if (chunk.Positions[i] == cx && chunk.Positions[i + 2] == cz) height = chunk.Positions[i + 1];
                }
                // Модель склада (warehouse.glb) больше не грузится: пакет glTFast
                // убран из манифеста, постройки приходят через models.kst/resources.kst.
                if (!destroyed) status = "Рельеф, деревья, руда, кусты, трава, вода, небо и два исходных звука загружены (Reference World). Ещё не перенесены: ветер и сезоны, облака/частицы, ACES-тонемаппинг, модели юнитов/построек, вкладки HUD (Ultralight).";
            }
            catch (Exception e) { if (!destroyed) { status = "Ошибка тестовой сцены. См. Console и README."; Debug.LogException(e); } }
        }
        void OnGUI() { GUI.Label(new Rect(12, 12, Screen.width - 24, 50), status); }
        void OnDestroy()
        {
            destroyed = true;
            foreach (var mesh in meshes) if (mesh != null) Destroy(mesh);
            if (material != null) Destroy(material);
        }
    }
}
