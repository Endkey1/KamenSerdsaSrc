using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using UnityEngine;

namespace KamenSerdtsa.Prototype
{
    // Experimental catalog for the offline GLBs, not gameplay integration.
    // Call on the Unity main thread. Keep this object alive while instances exist.
    public sealed class ModelCatalog : MonoBehaviour
    {
        readonly Dictionary<string, GLTFast.GltfImport> imports = new Dictionary<string, GLTFast.GltfImport>();
        bool disposed;
        public async Task<GameObject> LoadAsync(string relativePath, Transform parent)
        {
            if (disposed) throw new ObjectDisposedException(nameof(ModelCatalog));
            if (string.IsNullOrEmpty(relativePath) || relativePath.IndexOf('\\') >= 0 || relativePath.StartsWith("/", StringComparison.Ordinal) || !relativePath.EndsWith(".glb", StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("Invalid catalog path.");
            foreach (var component in relativePath.Split('/')) if (component == ".." || component == "." || component.Length == 0 || component.IndexOf(':') >= 0) throw new ArgumentException("Invalid catalog path.");
            GLTFast.GltfImport model;
            if (!imports.TryGetValue(relativePath, out model))
            {
                string path = Path.Combine(Application.streamingAssetsPath, "KamenModels", relativePath);
                model = new GLTFast.GltfImport();
                bool ok;
                try { ok = await model.Load(new Uri(path).AbsoluteUri); }
                catch { model.Dispose(); throw; }
                if (disposed || !ok) { model.Dispose(); throw new InvalidOperationException("Model load failed or catalog was destroyed."); }
                GLTFast.GltfImport existing;
                if (imports.TryGetValue(relativePath, out existing)) { model.Dispose(); model = existing; }
                else imports.Add(relativePath, model);
            }
            var holder = new GameObject(Path.GetFileNameWithoutExtension(relativePath));
            holder.transform.SetParent(parent, false);
            try
            {
                if (!await model.InstantiateMainSceneAsync(holder.transform)) throw new InvalidOperationException("Model instantiation failed.");
                if (disposed) throw new ObjectDisposedException(nameof(ModelCatalog));
                return holder;
            }
            catch { if (holder != null) Destroy(holder); throw; }
        }
        void OnDestroy() { disposed = true; foreach (var model in imports.Values) model.Dispose(); imports.Clear(); }
    }
}
