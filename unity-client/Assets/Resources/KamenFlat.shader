// Solid-colour Lambert surface (the ground skirt plane at y = -7, 0x2f5f63).
Shader "Kamen/Prototype/Flat"
{
    Properties
    {
        _Color ("Tint", Color) = (1, 1, 1, 1)
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" }
        LOD 200

        CGPROGRAM
        #pragma surface surf Lambert
        #pragma target 3.0

        float4 _Color;

        struct Input
        {
            float3 worldPos;
        };

        void surf(Input IN, inout SurfaceOutput o)
        {
            o.Albedo = _Color.rgb;
            o.Alpha = 1.0;
        }
        ENDCG
    }
    FallBack Diffuse
}
