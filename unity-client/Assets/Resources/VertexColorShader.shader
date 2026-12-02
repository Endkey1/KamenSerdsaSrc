// Vertex-colored lambert surface, matching the browser's MeshLambertMaterial
// with vertexColors: true. Fog is applied by Unity automatically for surface
// shaders (RenderSettings fog mirrors scene.js: linear 480..4800, 0xcbdde6).
Shader "Kamen/VertexColorLambert"
{
    Properties
    {
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" }
        LOD 200

        CGPROGRAM
        #pragma surface surf Lambert vertex:vert
        #pragma target 3.0

        struct Input
        {
            float4 vertColor : COLOR;
        };

        void vert(inout appdata_full v, out Input o)
        {
            UNITY_INITIALIZE_OUTPUT(Input, o);
            o.vertColor = v.color;
        }

        void surf(Input IN, inout SurfaceOutput o)
        {
            o.Albedo = IN.vertColor.rgb;
            o.Alpha = 1.0;
        }
        ENDCG
    }
    FallBack "Diffuse"
}
