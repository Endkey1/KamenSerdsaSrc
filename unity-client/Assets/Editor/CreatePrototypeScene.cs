using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using KamenSerdtsa.Prototype;
using KamenSerdtsa.UI;
using KamenSerdtsa.World;

public static class CreatePrototypeScene
{
    [MenuItem("Kamen Serdtsa/Create offline prototype scene")]
    public static void Create()
    {
        if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
        // The reference exports three.js linear-space vertex colours.
        PlayerSettings.colorSpace = ColorSpace.Linear;
        PlayerSettings.allowUnsafeCode = true; // Ultralight bitmap blit uses pointers
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        var camera = new GameObject("Main Camera").AddComponent<Camera>();
        camera.tag = "MainCamera";
        camera.transform.position = new Vector3(1344, 180, 1190);
        camera.transform.LookAt(new Vector3(1344, 0, 1344));
        camera.farClipPlane = 5000;
        camera.clearFlags = CameraClearFlags.Skybox;
        camera.gameObject.AddComponent<PrototypeAudio>();
        camera.gameObject.AddComponent<PrototypeBootstrap>();
        new GameObject("Ultralight HUD").AddComponent<UltralightUIView>();
        var sun = new GameObject("Prototype Sun").AddComponent<Light>();
        sun.type = LightType.Directional;
        sun.transform.rotation = Quaternion.Euler(50, -35, 0);
        new GameObject("Offline Reference").AddComponent<TerrainPreview>();
        new GameObject("Reference World").AddComponent<ReferenceWorld>();
        new GameObject("Live Link").AddComponent<PrototypeLiveLink>();
        if (!AssetDatabase.IsValidFolder("Assets/Scenes")) AssetDatabase.CreateFolder("Assets", "Scenes");
        const string path = "Assets/Scenes/OfflinePrototype.unity";
        if (!EditorSceneManager.SaveScene(scene, path)) { Debug.LogError("Could not save prototype scene."); return; }
        EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(path, true) };
        Debug.Log("Offline prototype scene created. It is not the live game.");
    }
}
