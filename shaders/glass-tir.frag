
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

float surfaceQ(vec2 xy) {
    float u = xy.x / a;
    float v = xy.y / g;

    float ct = cos(t);
    float st = sin(t);

    return f
         + d * (pow8(u) + pow8(v))
         + c * (u * ct + v * st)
         + l * (u * u * u * ct + v * v * v * st);
}

vec2 surfaceQGrad(vec2 xy) {
    float u = xy.x / a;
    float v = xy.y / g;

    float ct = cos(t);
    float st = sin(t);

    float u2 = u * u;
    float v2 = v * v;

    float u7 = u2 * u2 * u2 * u;
    float v7 = v2 * v2 * v2 * v;

    float Qx = (c * ct + 8.0 * d * u7 + 3.0 * l * ct * u2) / a;
    float Qy = (c * st + 8.0 * d * v7 + 3.0 * l * st * v2) / g;

    return vec2(Qx, Qy);
}

float surfaceF(vec3 p) {
    return p.z * p.z - b * b * surfaceQ(p.xy);
}

vec3 normalFromPoint(vec3 p) {
    vec2 grad = surfaceQGrad(p.xy);

    return normalize(vec3(
        -b * b * grad.x,
        -b * b * grad.y,
        2.0 * p.z
    ));
}

vec4 p2c(vec2 panelPoint) {
    vec2 uv = panelPoint / panelSize;
    vec2 srcUV = sourceRect.xy + uv * sourceRect.zw;
    return texture(source, srcUV);
}


vec4 sampleEnvironment(vec3 direction) {
    vec3 dir = normalize(direction);

    float longitude = atan(dir.y, dir.x);
    float latitude = asin(clamp(dir.z, -1.0, 1.0));

    vec2 uv = vec2(
        0.5 + longitude / (2.0 * 3.14159265),
        0.5 - latitude / 3.14159265
    );

    return texture(source, uv);
}


bool findExitIntersection(vec3 P0, vec3 dir, out float sHit, out vec3 PHit) {
    const float ENTRY_EPS = 0.25;
    const int BRACKET_STEPS = 32;
    const int MAX_BISECT = 24;

    // Large enough search distance for now
    float sMax = length(panelSize) + 4.0 * b;

    float sPrev = ENTRY_EPS;
    float fPrev = surfaceF(P0 + sPrev * dir);

    bool found = false;
    float sA = sPrev;
    float sB = sPrev;

    // Find first sign change: inside (negative) -> outside (positive)
    for (int i = 1; i <= BRACKET_STEPS; i++) {
        float s = mix(ENTRY_EPS, sMax, float(i) / float(BRACKET_STEPS));
        float f = surfaceF(P0 + s * dir);

        if (fPrev <= 0.0 && f >= 0.0) {
            sA = sPrev;
            sB = s;
            found = true;
            break;
        }

        sPrev = s;
        fPrev = f;
    }

    if (!found) {
        return false;
    }

    // Refine with bisection
    float fa = surfaceF(P0 + sA * dir);
    float fb = surfaceF(P0 + sB * dir);

    for (int i = 0; i < MAX_BISECT; i++) {
        if (i >= maxIterations)
            break;

        float sM = 0.5 * (sA + sB);
        float fM = surfaceF(P0 + sM * dir);

        if (fM <= 0.0) {
            sA = sM;
            fa = fM;
        } else {
            sB = sM;
            fb = fM;
        }
    }

    sHit = 0.5 * (sA + sB);
    PHit = P0 + sHit * dir;
    return true;
}

void main() {
    vec2 pixel = qt_TexCoord0 * panelSize;
    vec2 xy = pixel - panelSize * 0.5;

    float q = surfaceQ(xy);

    float aa = max(fwidth(q), 0.000001);
    float mask = smoothstep(-aa, aa, q);

    if (q <= 0.0) {
        fragColor = vec4(0.0);
        return;
    }

    // Top-surface entry point
    float z0 = b * sqrt(max(q, 0.0));
    vec3 P0 = vec3(xy, z0);

    // First refraction: air -> glass
    vec3 I = vec3(0.0, 0.0, -1.0);
    vec3 N0 = normalFromPoint(P0);
    vec3 T1 = refract(I, N0, 1.0 / mu);

    if (length(T1) < 1e-6) {
        fragColor = vec4(1.0, 0.0, 1.0, 1.0) * mask * qt_Opacity;
        return;
    }


    const int MAX_BOUNCES = 46;

    vec3 rayOrigin = P0;
    vec3 rayDirection = T1;

    vec3 exitPoint = vec3(0.0);
    vec3 exitDirection = vec3(0.0);

    bool escaped = false;
    bool failed = false;

    for (int bounce = 0; bounce < MAX_BOUNCES; bounce++) {

        // Find the next intersection
        float sHit;
        vec3 hitPoint;

        if (!findExitIntersection(
            rayOrigin,
            rayDirection,
            sHit,
            hitPoint
        )) {
            failed = true;
            break;
        }

        // Outward normal at intersection
        vec3 N = normalFromPoint(hitPoint);

        // Attempt to exit: glass -> air
        vec3 T = refract(rayDirection, -N, mu);

        if (dot(T, T) > 1e-10) {
            // Successful transmission
            exitPoint = hitPoint;
            exitDirection = T;
            escaped = true;
            break;
        }

        // Total internal reflection
        rayDirection = reflect(rayDirection, N);

        // Continue tracing from the reflection point
        rayOrigin = hitPoint;
    }

    if (!escaped) {
        // Cyan = no intersection found
        // Magenta = exceeded bounce limit
        vec3 debugColour = failed
            ? vec3(0.0, 1.0, 1.0)
            : vec3(1.0, 0.0, 1.0);

        fragColor = vec4(debugColour, 1.0)
                * mask * qt_Opacity;
        return;
    }

    // Background plane below the glass

    float bgZ = -b - backgroundGap;

    vec4 colour;

    if (abs(exitDirection.z) < 1e-6) {
        // Ray travels nearly parallel to the background
        colour = sampleEnvironment(exitDirection);
    }
    else {
        float sBg = (bgZ - exitPoint.z) / exitDirection.z;

        if (sBg > 0.0) {
            // Ray reaches the background plane
            vec3 Pbg = exitPoint + sBg * exitDirection;

            vec2 samplePoint = Pbg.xy + panelSize * 0.5;

            colour = p2c(samplePoint);
        }
        else {
            // Ray escapes away from the background
            colour = sampleEnvironment(exitDirection);
        }
    }

    fragColor = colour * mask * qt_Opacity;
}