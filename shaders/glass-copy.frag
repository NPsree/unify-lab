#version 440

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    vec2 panelSize;
    vec4 sourceRect;
};

layout(binding = 1) uniform sampler2D source;

void main() {
    vec2 uv = sourceRect.xy + qt_TexCoord0 * sourceRect.zw;
    fragColor = texture(source, uv) * qt_Opacity;
}