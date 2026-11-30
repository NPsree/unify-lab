
#version 440

// ============================================================
// INPUTS & OUTPUTS
// ============================================================

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;


// ============================================================
// UNIFORMS
// ============================================================

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;

    vec2 panelSize;
    float cornerRadius;
    float mu;
    float thickness;
    float blendWidth;
    float blurRadius;
    float b;
    float colours;
    float contrast;
    vec4 tintParams;
    vec4 sourceRect;
};

layout(binding = 1) uniform sampler2D source;


// ============================================================
// SETTINGS
// ============================================================

float B = b;

float smootherstep(float a, float b, float x) {
    float t = clamp((x - a) / (b - a), 0.0, 1.0);
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

// ============================================================
// POINT TO COLOUR
// ============================================================

vec4 p2c(vec2 point) {
    vec2 appUV = point / panelSize;
    vec2 appBackUV = sourceRect.xy + appUV * sourceRect.zw;
    return texture(source, appBackUV);
}

// vec4 p2c(vec2 point) {
//     vec2 appUV = point / panelSize;
//     vec2 appBackUV = sourceRect.xy + appUV * sourceRect.zw;

//     vec2 texel = sourceRect.zw / panelSize;

//     vec4 result = vec4(0.0);
//     float samples = 0.0;
//     int r = int(blurRadius);

//     for (int y = -r; y <= r; y++) {
//         for (int x = -r; x <= r; x++) {
//             vec2 offset = vec2(x, y) * texel;

//             result += texture(source, appBackUV + offset);
//             samples += 1.0;
//         }
//     }

//     return result / samples;
// }

// ============================================================
// WAVELENGTH TO RGB
// ============================================================

vec3 wavelengthToRGB(float nm) {
    if (nm < 380.0 || nm > 750.0)
        return vec3(0.0);

    if (nm < 440.0)
        return vec3((440.0 - nm) / 60.0, 0.0, 1.0);

    if (nm < 490.0)
        return vec3(0.0, (nm - 440.0) / 50.0, 1.0);

    if (nm < 510.0)
        return vec3(0.0, 1.0, (510.0 - nm) / 20.0);

    if (nm < 580.0)
        return vec3((nm - 510.0) / 70.0, 1.0, 0.0);

    if (nm < 645.0)
        return vec3(1.0, (645.0 - nm) / 65.0, 0.0);

    return vec3(1.0, 0.0, 0.0);
}

// ============================================================
// INDEX CALCULATION
// ============================================================

float mu_lambda(float mu, float B, float lambda) {
    return mu + (B * 1000000 / (lambda * lambda));
}


// ============================================================
// ROUNDED RECTANGLE GEOMETRY
// ============================================================

float roundedBoxDistance(vec2 point, vec2 size, float radius) {

    vec2 halfSize = size * 0.5;

    vec2 q = abs(point - halfSize)
           - (halfSize - vec2(radius));

    return length(max(q, vec2(0.0)))
         + min(max(q.x, q.y), 0.0)
         - radius;
}

// ============================================================
// APPARENT DISTANCE VECTOR CALCULATION
// ============================================================

vec3 apparentDistance(vec2 Dist, float Height, float Radius, float mu) {

    float distM = length(Dist);
    float theta = asin(distM / Radius);
    float y = Radius * cos(theta);
    float beta = asin(distM / (mu * Radius));
    float chord_length = 2 * Radius * cos(beta);
    float height_1 = (y + Height) - (chord_length * cos(theta - beta));
    float appDM;
    float distance;
    if (height_1 <= 0) {
        appDM = distM - ((y + Height) * tan(theta - beta));
        distance = (y + Height) / cos(theta - beta);
    }
    else {
        float dev_1 = chord_length * sin(theta - beta);
        float dev_2 = height_1 * tan(2 * (theta - beta));
        appDM = distM - (dev_1 + dev_2);
        distance = 2 * Radius * cos(beta);
    }
    return vec3(Dist * (appDM / distM), distance);

}

// ============================================================
// LENS EFFECT CALCULATOR
// ============================================================

vec4 lensEffect(vec2 point, vec2 size, float radius, float Height, float mu, float B) {
    
    vec2 halfSize = size * 0.5;
    vec2 innerHalfSize = halfSize - vec2(radius);
    vec2 relativePos = point - halfSize;
    vec2 absRelPos = abs(relativePos);
    vec2 maxE = max(absRelPos, innerHalfSize);
    vec2 distVec = maxE - innerHalfSize;
    vec2 direction = sign(relativePos);
    vec2 edgePoint = absRelPos - distVec;

    float step_size = (750.0 - 380.0) / (colours - 1);
    float lambda = 380.0;
    vec3 rgbSum = vec3(0.0);
    vec3 weightSum = vec3(0.0);
    float alphaSum = 0.0;
    for(int i = 0; i < colours; i++) {
        vec3 mask = wavelengthToRGB(lambda);
        float mu_a = mu_lambda(mu, B, lambda);
        float r = length(distVec);
        vec3 appDistSet = r > 0 ? apparentDistance(distVec, Height, radius, mu_a) : vec3(0.0, 0.0, radius + Height);
        vec2 appDist = appDistSet.xy;
        float distGlass = appDistSet.z;
        float w = smootherstep(0.0, blendWidth, r);
        vec2 blendedDist = mix(distVec, appDist, w);
        vec2 appRelPos = (edgePoint + blendedDist) * direction;
        vec2 appPos = halfSize + appRelPos;
        vec4 tex = p2c(appPos);

        // ============================================================
        // TINT ABSORPTION
        // ============================================================

        vec3 tint = clamp(tintParams.rgb, 0.0, 1.0);
        float absorptionStrength = max(tintParams.a, 0.0);

        // Calculate how strongly this wavelength is absorbed
        float maskSum = max(dot(mask, vec3(1.0)), 0.00001);
        float absorptionFactor = 1.0 - dot(tint, mask) / maskSum;
        float absorption = absorptionStrength * absorptionFactor;
        float pathLength = distGlass;

        // Path length at the centre of the glass
        float referencePath = radius + Height;

        // Exaggerate differences in path length
        float exaggeratedPath = max(0.0, referencePath + contrast * (pathLength - referencePath));
        float transmission = exp(-absorption * exaggeratedPath);

        // ============================================================
        // COLOUR SUMMATION
        // ============================================================

        rgbSum += tex.rgb * mask * transmission;
        weightSum += mask;
        alphaSum += tex.a;
        lambda += step_size;
    }

    vec3 rgb = rgbSum / max(weightSum, vec3(0.00001));
    float alpha = alphaSum / colours;

    return vec4(rgb, alpha);

}

// ============================================================
// MAIN FRAGMENT SHADER
// ============================================================

void main() {

    // --------------------------------------------------------
    // 1. Local coordinates
    // --------------------------------------------------------

    vec2 localUV = qt_TexCoord0;
    vec2 pixel = localUV * panelSize;


    // --------------------------------------------------------
    // 2. Rounded rectangle mask
    // --------------------------------------------------------

    float radius = min(
        cornerRadius,
        0.5 * min(panelSize.x, panelSize.y)
    );

    float distanceToEdge = roundedBoxDistance(
        pixel,
        panelSize,
        radius
    );

    // Anti-aliasing
    float aa = max(fwidth(distanceToEdge), 0.001);

    float mask = 1.0 - smoothstep(
        -aa,
        aa,
        distanceToEdge
    );

    // =======================================================
    // Apparent position calculation
    // =======================================================

    vec4 colour = lensEffect(pixel, 
                              panelSize, 
                              radius, 
                              thickness, 
                              mu,
                              B
    );

    fragColor = colour * mask * qt_Opacity;

}
