// Preview-only: uses exported vertex colours. It does NOT reproduce the
// original three.js lighting, seasons, AO, fog or postprocessing.
Shader "Kamen/Prototype/Terrain" {
    SubShader {
        Tags { "RenderType"="Opaque" }
        CGPROGRAM
        #pragma surface surf Lambert vertex:vert
        #pragma target 3.0
        struct Input { float4 color : COLOR; };
        void vert(inout appdata_full v, out Input o) {
            UNITY_INITIALIZE_OUTPUT(Input, o);
            o.color = v.color;
        }
        void surf(Input i, inout SurfaceOutput o) {
            o.Albedo = i.color.rgb;
            o.Alpha = 1;
        }
        ENDCG
    }
    FallBack "Diffuse"
}
