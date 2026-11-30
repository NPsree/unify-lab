#version 440

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    vec2 panelSize;
    float offset;
};

layout(binding = 1) uniform sampler2D source;

void main() {
    vec2 uv = qt_TexCoord0;
    vec2 texel = 1.0 / panelSize;
    vec2 o = 0.5 * texel * offset;

    vec4 sum = vec4(0.0);

    sum += texture(source, uv + vec2(-o.x, -o.y));
    sum += texture(source, uv + vec2( o.x, -o.y));
    sum += texture(source, uv + vec2(-o.x,  o.y));
    sum += texture(source, uv + vec2( o.x,  o.y));

    sum += texture(source, uv + vec2(-2.0 * o.x, 0.0));
    sum += texture(source, uv + vec2( 2.0 * o.x, 0.0));
    sum += texture(source, uv + vec2(0.0, -2.0 * o.y));
    sum += texture(source, uv + vec2(0.0,  2.0 * o.y));

    fragColor = (sum / 8.0) * qt_Opacity;
}