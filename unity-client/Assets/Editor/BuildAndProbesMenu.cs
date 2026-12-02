using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using KamenSerdtsa.Prototype;

public static class BuildAndProbesMenu
{
    [MenuItem("Kamen Serdtsa/Build Windows EXE (x86_64)", priority = 20)]
    public static void BuildWindows()
    {
        if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
        // The reference web client renders in linear space; keep the target the same.
        PlayerSettings.colorSpace = ColorSpace.Linear;
        PlayerSettings.allowUnsafeCode = true; // Ultralight bitmap blit uses pointers
        PlayerSettings.fullScreenMode = FullScreenMode.FullScreenWindow;
        PlayerSettings.runInBackground = true;
        PlayerSettings.companyName = "Kamen Serdtsa";
        PlayerSettings.productName = "KamenSerdtsa";
        var scenes = new System.Collections.Generic.List<string>();
        foreach (var scene in EditorBuildSettings.scenes) if (scene.enabled) scenes.Add(scene.path);
        if (scenes.Count == 0) { Debug.LogError("Нет сцен в Build Settings. Сначала создайте прототип-сцену."); return; }
        var options = new BuildPlayerOptions
        {
            scenes = scenes.ToArray(),
            locationPathName = "builds/Windows/KamenSerdtsa.exe",
            target = BuildTarget.StandaloneWindows64,
            options = BuildOptions.None,
        };
        BuildReport report = BuildPipeline.BuildPlayer(options);
        if (report.summary.result == BuildResult.Succeeded)
            Debug.Log("Сборка готова: " + report.summary.outputPath + ", " + (report.summary.totalSize / (1024 * 1024)) + " МБ. Это не релиз: сервер запускается отдельно, data/ и backup-key.txt в EXE не входят.");
        else
            Debug.LogError("Сборка не удалась: " + report.summary.result + ", предупреждений: " + report.summary.totalWarnings);
    }

    // One-stop entry for batch builds (build-windows-exe.cmd): create the
    // offline prototype scene automatically when Build Settings has no scene.
    public static void BuildWindowsAuto()
    {
        var hasScene = false;
        foreach (var scene in EditorBuildSettings.scenes) if (scene.enabled && System.IO.File.Exists(scene.path)) hasScene = true;
        if (!hasScene) CreatePrototypeScene.Create();
        BuildWindows();
    }

    [MenuItem("Kamen Serdtsa/Add performance probe to scene", priority = 30)]
    public static void AddPerformanceProbe()
    {
        var camera = Camera.main != null ? Camera.main.gameObject : new GameObject("Main Camera");
        Undo.AddComponent<PerformanceProbe>(camera);
        Debug.Log("PerformanceProbe добавлен. Положите camera-frames.json в Assets/StreamingAssets/KamenShots/ и нажмите Play.");
    }

    [MenuItem("Kamen Serdtsa/Add screenshot probe to scene", priority = 31)]
    public static void AddScreenshotProbe()
    {
        var camera = Camera.main != null ? Camera.main.gameObject : new GameObject("Main Camera");
        Undo.AddComponent<ScreenshotProbe>(camera);
        Debug.Log("ScreenshotProbe добавлен. Положите poses.json в Assets/StreamingAssets/KamenShots/ и нажмите Play.");
    }
}
