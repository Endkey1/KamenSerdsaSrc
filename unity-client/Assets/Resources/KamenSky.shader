// Sky gradient dome approximating the browser sky shader (scene.js: PALETTE
// skyTop 0x4f95dc, skyHorizon 0xcfe3ef; below the horizon it fades to the fog
// colour 0xcbdde6; a soft sun glow at the light direction, 0xffd9a0).
// Rendered from inside an inverted sphere that follows the camera.
Shader "Kamen/Prototype/Sky"
{
    Properties
    {
        _Top ("Top", Color) = (0.31, 0.584, 0.863, 1)
        _Hor ("Horizon", Color) = (0.812, 0.89, 0.937, 1)
        _FogC ("Fog colour", Color) = (0.796, 0.867, 0.902, 1)
        _SunC ("Sun colour", Color) = (1, 0.851, 0.627, 1)
        _SunDir ("Sun direction", Vector) = (-0.45, 0.62, 0.38, 0)
    }
    SubShader
    {
        Tags { "RenderType" = "Background" "Queue" = "Background" }
        LOD 200
        Cull Front
        ZWrite Off

        CGPROGRAM
        #pragma surface surf Unlit nofog noshadow noambient novertexlights nolightmap nometa
        #pragma target 3.0

        float4 _Top, _Hor, _FogC, _SunC;
        float3 _SunDir;

        struct Input
        {
            float3 worldPos;
        };

        void surf(Input IN, inout SurfaceOutput o)
        {
            float3 dir = normalize(IN.worldPos - _WorldSpaceCameraPos);
            float up = dir.y;
            float3 col = lerp(_Hor.rgb, _Top.rgb, smoothstep(0.02, 0.5, up));
            col = lerp(_FogC.rgb, col, smoothstep(-0.08, 0.02, up));
            float d = max(dot(dir, normalize(_SunDir)), 0.0);
            col += _SunC.rgb * (pow(d, 900.0) * 1.4 + pow(d, 10.0) * 0.2);
            o.Albedo = col;
            o.Alpha = 1.0;
        }
        ENDCG
    }
    FallBack Off
}
