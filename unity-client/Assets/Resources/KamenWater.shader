// Flat water approximation (scene.js buildWater colours): a transparent
// Lambert surface at y = -0.1 with the blended shallow/deep tint. The
// original uses a custom depth-texture shader with waves, sky reflection and
// foam - still an approximation, see README.
Shader "Kamen/Prototype/Water"
{
    Properties
    {
        _Color ("Water", Color) = (0.27, 0.56, 0.66, 0.86)
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "Queue" = "Transparent" "IgnoreProjector" = "True" }
        LOD 200
        ZWrite Off

        CGPROGRAM
        #pragma surface surf Lambert alpha:blend
        #pragma target 3.0

        float4 _Color;

        struct Input
        {
            float3 worldPos;
        };

        void surf(Input IN, inout SurfaceOutput o)
        {
            o.Albedo = _Color.rgb;
            o.Alpha = _Color.a;
        }
        ENDCG
    }
    FallBack Off
}
