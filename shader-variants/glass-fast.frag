#version 440

// Glass Lab — faster trig-free candidate.
// Keeps the same dispersion, refraction, and Beer–Lambert model.
// Compare against glass-optimized.frag before adopting.
// No new optical effects or precomputed textures are required.

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

// Preserve these names AND their order for your current shell.qml.
layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    vec2 panelSize;
    float cornerRadius;
    float mu;
    float thickness;
    float blendWidth;
    float blurRadius; // unused; kept for QML compatibility
    float b;
    float colours;
    float contrast;
    vec4 tintParams;
    vec4 sourceRect;
};
layout(binding = 1) uniform sampler2D source;

const float MIN_DENOM = 0.00001;
const float FIRST_WAVELENGTH = 380.0;
const float LAST_WAVELENGTH = 750.0;

float smootherstep01(float t) {
    t = clamp(t, 0.0, 1.0);
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

vec3 wavelengthToRGB(float nm) {
    if (nm < FIRST_WAVELENGTH || nm > LAST_WAVELENGTH) return vec3(0.0);
    if (nm < 440.0) return vec3((440.0 - nm) / 60.0, 0.0, 1.0);
    if (nm < 490.0) return vec3(0.0, (nm - 440.0) / 50.0, 1.0);
    if (nm < 510.0) return vec3(0.0, 1.0, (510.0 - nm) / 20.0);
    if (nm < 580.0) return vec3((nm - 510.0) / 70.0, 1.0, 0.0);
    if (nm < 645.0) return vec3(1.0, (645.0 - nm) / 65.0, 0.0);
    return vec3(1.0, 0.0, 0.0);
}

float roundedBoxDistance(vec2 point, vec2 size, float radius) {
    vec2 halfSize = size * 0.5;
    vec2 q = abs(point - halfSize) - (halfSize - vec2(radius));
    return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

// Precompute ray-independent data once per pixel.
// Returns xy = apparent radial position, z = path length through glass.
vec3 apparentDistance(
    vec2 radialDirection,
    float r,
    float sinTheta,
    float cosTheta,
    float axialLength,
    float radius,
    float muLambda
) {
    // Snell's law without asin/cos/sin/tan inside the spectral loop.
    // sin(beta) = r / (muLambda * radius)
    float sinBeta = clamp(r / (muLambda * radius), -1.0, 1.0);
    float cosBeta = sqrt(max(0.0, 1.0 - sinBeta * sinBeta));

    // Angle difference delta = theta - beta, using trig identities.
    float sinDelta = sinTheta * cosBeta - cosTheta * sinBeta;
    float cosDelta = cosTheta * cosBeta + sinTheta * sinBeta;

    float chordLength = 2.0 * radius * cosBeta;
    float remainingLength = axialLength - chordLength * cosDelta;
    float apparentRadius;
    float pathLength;

    if (remainingLength <= 0.0) {
        apparentRadius = r - axialLength * (sinDelta / cosDelta);
        pathLength = axialLength / cosDelta;
    } else {
        // tan(2*delta) = 2*sin(delta)*cos(delta) / cos(2*delta)
        float cosDoubleDelta = cosDelta * cosDelta - sinDelta * sinDelta;
        float tanDoubleDelta = 2.0 * sinDelta * cosDelta / cosDoubleDelta;
        apparentRadius = r - (
            chordLength * sinDelta + remainingLength * tanDoubleDelta
        );
        pathLength = chordLength;
    }

    return vec3(radialDirection * apparentRadius, pathLength);
}

float spectralTransmission(
    vec3 wavelengthMask,
    vec3 tint,
    float absorptionStrength,
    float pathLength
) {
    float sumMask = max(dot(wavelengthMask, vec3(1.0)), MIN_DENOM);
    float absorptionFactor = 1.0 - dot(tint, wavelengthMask) / sumMask;
    return exp(-absorptionStrength * absorptionFactor * pathLength);
}

vec4 lensEffect(vec2 point, float radius) {
    vec2 halfSize = panelSize * 0.5;
    vec2 innerHalfSize = halfSize - vec2(radius);
    vec2 relativePos = point - halfSize;
    vec2 absRelPos = abs(relativePos);
    vec2 distVec = max(absRelPos - innerHalfSize, vec2(0.0));
    vec2 direction = sign(relativePos);
    vec2 edgePoint = absRelPos - distVec;
    float r = length(distVec);

    int sampleCount = max(2, int(colours));
    float wavelengthStep = (LAST_WAVELENGTH - FIRST_WAVELENGTH) /
                           float(sampleCount - 1);
    float scaledB = b * 1000000.0;
    float referencePath = radius + thickness;
    vec3 tint = clamp(tintParams.rgb, 0.0, 1.0);
    float absorptionStrength = max(tintParams.a, 0.0);

    vec3 rgbSum = vec3(0.0);
    vec3 weightSum = vec3(0.0);
    float alphaSum = 0.0;

    // The undistorted centre uses exactly one texture lookup rather
    // than resampling the identical pixel for every wavelength.
    if (r <= 0.0) {
        vec2 uv = sourceRect.xy + (point / panelSize) * sourceRect.zw;
        vec4 tex = texture(source, uv);
        for (int i = 0; i < sampleCount; ++i) {
            float lambda = FIRST_WAVELENGTH + float(i) * wavelengthStep;
            vec3 mask = wavelengthToRGB(lambda);
            float transmission = spectralTransmission(
                mask, tint, absorptionStrength, referencePath
            );
            rgbSum += mask * transmission;
            weightSum += mask;
        }
        return vec4(
            tex.rgb * (rgbSum / max(weightSum, vec3(MIN_DENOM))),
            tex.a
        );
    }

    // These calculations are the same for every wavelength.
    float sinTheta = clamp(r / radius, 0.0, 1.0);
    float cosTheta = sqrt(max(0.0, 1.0 - sinTheta * sinTheta));
    float axialLength = radius * cosTheta + thickness;
    vec2 radialDirection = distVec / r;
    float blend = smootherstep01(r / max(blendWidth, MIN_DENOM));
    vec2 uvScale = sourceRect.zw / panelSize;

    for (int i = 0; i < sampleCount; ++i) {
        float lambda = FIRST_WAVELENGTH + float(i) * wavelengthStep;
        vec3 mask = wavelengthToRGB(lambda);
        float muLambda = mu + scaledB / (lambda * lambda);

        vec3 apparent = apparentDistance(
            radialDirection, r, sinTheta, cosTheta, axialLength, radius, muLambda
        );
        vec2 blendedDist = mix(distVec, apparent.xy, blend);
        vec2 apparentPosition = halfSize + (edgePoint + blendedDist) * direction;
        vec2 uv = sourceRect.xy + apparentPosition * uvScale;
        vec4 tex = texture(source, uv);

        float exaggeratedPath = max(
            0.0,
            referencePath + contrast * (apparent.z - referencePath)
        );
        float transmission = spectralTransmission(
            mask, tint, absorptionStrength, exaggeratedPath
        );

        rgbSum += tex.rgb * mask * transmission;
        weightSum += mask;
        alphaSum += tex.a;
    }

    return vec4(
        rgbSum / max(weightSum, vec3(MIN_DENOM)),
        alphaSum / float(sampleCount)
    );
}

void main() {
    vec2 point = qt_TexCoord0 * panelSize;
    float radius = clamp(cornerRadius, 0.0, 0.5 * min(panelSize.x, panelSize.y));
    float distanceToEdge = roundedBoxDistance(point, panelSize, radius);
    float aa = max(fwidth(distanceToEdge), 0.001);
    float mask = 1.0 - smoothstep(-aa, aa, distanceToEdge);

    // Outside pixels don't need any ray tracing or wavelength sampling.
    if (mask <= 0.0) {
        fragColor = vec4(0.0);
        return;
    }

    fragColor = lensEffect(point, radius) * mask * qt_Opacity;
}
