
#version 440

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;

    vec2 panelSize;

    float mu;
    float backgroundGap;

    float a;
    float g;
    float b;

    float c;
    float t;
    float d;
    float l;
    float f;

    int maxIterations;
    int solverMode;
    int debugMode;

    vec4 sourceRect;
};

layout(binding = 1) uniform sampler2D source;

float pow8(float x) {
    float x2 = x * x;
    float x4 = x2 * x2;
    return x4 * x4;
}

float shape(vec2 point) {
    vec2 p = point - panelSize * 0.5;

    float u = p.x / a;
    float v = p.y / g;

    float ct = cos(t);
    float st = sin(t);

    return f
         + d * (pow8(u) + pow8(v))
         + c * (u * ct + v * st)
         + l * (u*u*u*ct + v*v*v*st);
}

vec3 normal(vec2 point, float q) {
    vec2 p = point - panelSize * 0.5;

    float u = p.x / a;
    float v = p.y / g;

    float ct = cos(t);
    float st = sin(t);

    float u2 = u * u;
    float v2 = v * v;

    float u7 = u2 * u2 * u2 * u;
    float v7 = v2 * v2 * v2 * v;

    float z = b * sqrt(max(q, 0.0));

    // float qx = -0.5 * (z) * (c * ct + 8.0 * d * u7 + 3.0 * l * ct * u2) / a;

    // float qy = -0.5 * (z) * (c * st + 8.0 * d * v7 + 3.0 * l * st * v2) / g;

    // return normalize(vec3(qx, qy, q));

    float qx = (c * ct + 8.0 * d * u7 + 3.0 * l * ct * u2) / a;

    float qy = (c * st + 8.0 * d * v7 + 3.0 * l * st * v2) / g;

    return normalize(vec3(-b*b*qx, -b*b*qy, 2.0*z));

}


vec4 p2c(vec2 point) {
    vec2 uv = point / panelSize;
    vec2 backgroundUV = sourceRect.xy + uv * sourceRect.zw;

    return texture(source, backgroundUV);
}



void main() {
    vec2 pixel = qt_TexCoord0 * panelSize;

    float q = shape(pixel);

    float aa = max(fwidth(q), 0.000001);
    float mask = smoothstep(-aa, aa, q);

    if (q <= 0.0) {
        fragColor = vec4(0.0);
        return;
    }

    // Entry point on upper surface
    vec3 P0 = vec3(
        pixel - panelSize * 0.5,
        b * sqrt(q)
    );

    // First refraction
    vec3 I = vec3(0.0, 0.0, -1.0);
    vec3 N = normal(pixel, q);
    vec3 T = refract(I, N, 1.0 / mu);

    // Background plane
    float bgZ = -b - backgroundGap;

    // Distance along refracted ray
    float s = (bgZ - P0.z) / T.z;

    // Intersection with background plane
    vec3 Pbg = P0 + s * T;

    // Convert back to panel coordinates
    vec2 samplePoint = Pbg.xy + panelSize * 0.5;

    // Sample background
    vec4 colour = p2c(samplePoint);

    fragColor = colour * mask * qt_Opacity;
}
