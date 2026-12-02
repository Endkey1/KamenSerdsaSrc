using System;
using System.Collections;
using System.IO;
using UnityEngine;
using UnityEngine.Networking;
using KamenSerdtsa.Audio;

namespace KamenSerdtsa.Prototype
{
    // Partial prototype: only two original files. Synthesized Web Audio effects,
    // fallback music, UI settings and server events are not wired here.
    public sealed class PrototypeAudio : MonoBehaviour
    {
        AudioSource music, effects;
        AudioClip tree;
        public float MusicVolume = .45f, SfxVolume = .7f;
        bool started;
        void Awake()
        {
            music = gameObject.AddComponent<AudioSource>(); music.playOnAwake = false; music.loop = true; music.spatialBlend = 0;
            effects = gameObject.AddComponent<AudioSource>(); effects.playOnAwake = false; effects.spatialBlend = 0;
        }
        // Start on a user gesture, like audio.init() in the web client.
        public void Begin() { if (started) return; started = true; StartCoroutine(Load()); }
        IEnumerator Load()
        {
            var dir = Path.Combine(Application.streamingAssetsPath, "KamenSounds");
            using (var req = UnityWebRequestMultimedia.GetAudioClip(new Uri(Path.Combine(dir, "music.mp3")).AbsoluteUri, AudioType.MPEG))
            {
                yield return req.SendWebRequest();
                if (req.result == UnityWebRequest.Result.Success) { music.clip = DownloadHandlerAudioClip.GetContent(req); music.volume = Mathf.Clamp01(MusicVolume); music.Play(); }
                else Debug.LogWarning("Prototype music unavailable: " + req.error);
            }
            using (var req = UnityWebRequestMultimedia.GetAudioClip(new Uri(Path.Combine(dir, "tree_fall.wav")).AbsoluteUri, AudioType.WAV))
            {
                yield return req.SendWebRequest();
                if (req.result == UnityWebRequest.Result.Success) tree = DownloadHandlerAudioClip.GetContent(req);
                else Debug.LogWarning("Prototype tree sound unavailable: " + req.error);
            }
        }
        public void PlayTree(double listenerX, double listenerZ, double cameraDistance, double x, double z)
        {
            if (tree == null || SfxVolume <= 0) return;
            double a = SoundAttenuation.At(listenerX, listenerZ, cameraDistance, x, z);
            if (a < .03) return;
            effects.volume = Mathf.Clamp01(SfxVolume); effects.PlayOneShot(tree, (float)Math.Min(1, a * 1.4));
        }
        void OnDestroy() { if (music != null && music.clip != null) Destroy(music.clip); if (tree != null) Destroy(tree); }
    }
}
