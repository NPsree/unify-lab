
#version 440

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;

    vec2 panelSize;

    float edgeBlend;

    // Refraction Parameters
    float mu;
    float backgroundGap;
    float dispersion;
    float disp_power;
    int colours;
    float blurStrength;
    float blurPower;
    float blurScale;

    // Lens Profile Parameters
    float n_x;
    float n_y;
    float n_z;
    float a;
    float g;
    float b;

    // Lens Deformation Parameters
    float c;
    float t;
    float d;
    float l;
    float f;

    // Lens Ripple Parameters
    float amplitude;
    float amp_w;
    float amp_d;
    float v_wave;
    float rate_exp;
    float c_w;
    float c_d;
    float d_w;
    float d_d;
    float n_r;
    float c_o;
    float c_f;
    float x_r;
    float y_r;
    // float t_t;
    float t_d;
    float t_w;
    float clockTime;
    float timeScale;
    float t_i;
    float t_m;
    float t_e;
    // x, y, pressedAt, releasedAt
    vec4 ripple0;
    vec4 ripple1;
    vec4 ripple2;
    vec4 ripple3;

    // Intersection Solver
    int maxIterations;
    int solverMode;
    int debugMode;

    // Mapping Coordinate Conversion
    vec4 sourceRect;

    // Tint Parameters
    vec4 tintParams;

    // Ambience
    float environmentStrength;

    // Metallic Optical Parameters
    float metalMu;
    float metalDispersion;
    vec3 metalReflectance;

};

layout(binding = 1) uniform sampler2D source;
layout(binding = 2) uniform sampler2D blur1;
layout(binding = 3) uniform sampler2D blur2;
layout(binding = 4) uniform sampler2D blur3;
layout(binding = 5) uniform sampler2D blur4;
layout(binding = 6) uniform sampler2D environmentMap;

#define p_r vec2(x_r, y_r)

struct Function {
    float value;
    vec2 gradient;
};

// ========================================================================
// HELPERS
// ========================================================================

vec3 srgbToLinear(vec3 c) {
    return mix(
        c / 12.92,
        pow((c + 0.055) / 1.055, vec3(2.4)),
        step(vec3(0.04045), c)
    );
}

vec3 linearToSrgb(vec3 c) {
    c = max(c, vec3(0.0));

    return mix(
        12.92 * c,
        1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055,
        step(vec3(0.0031308), c)
    );
}

float powInt(float x, uint n) {
    float result = 1.0;
    float base = x;

    while (n > 0u) {
        if ((n & 1u) != 0u)
            result *= base;

        base *= base;
        n >>= 1u;
    }

    return result;
}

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

float metal_F0_lambda(float lambda) {
    if (lambda < 550.0) {
        float t = clamp((lambda - 460.0) / 90.0, 0.0, 1.0);
        return mix(metalReflectance.b, metalReflectance.g, t);
    }
    float t = clamp((lambda - 550.0) / 60.0, 0.0, 1.0);
    return mix(metalReflectance.g, metalReflectance.r, t);
}

float kappa_lambda(float lambda, float mu_a) {
    float F0 = clamp(metal_F0_lambda(lambda), 0.0, 0.9999);
    float p = mu_a + 1.0;
    float k2 = 4.0 * mu_a / (1.0 - F0) - p * p;
    return sqrt(max(k2, 0.0));
}

vec4 p2c(vec2 point) {
    vec2 uv = point / panelSize;
    vec2 backgroundUV = sourceRect.xy + uv * sourceRect.zw;

    return texture(source, backgroundUV);
}

vec4 p2cBlur(vec2 point, float pathLength) {

    // ========================================================
    // PATH-DEPENDENT BLUR
    // ========================================================

    float referenceLength = 2.0 * b;

    float ratio = max(
        pathLength / max(referenceLength, 0.001),
        0.0
    );

    float sigma = blurStrength * pow(ratio, blurPower);

    // Maximum supported standard deviation: 8 pixels
    sigma = clamp(sigma, 0.0, 8.0);

    if (sigma < 0.01)
        return p2c(point);

    // ========================================================
    // GAUSSIAN KERNEL
    // ========================================================

    // Truncate the Gaussian at 3 standard deviations
    int radius = int(ceil(3.0 * sigma));

    float sigma2 = sigma * sigma;

    vec2 uv = point / panelSize;
    vec2 backgroundUV = sourceRect.xy + uv * sourceRect.zw;

    vec2 texel = sourceRect.zw / panelSize;

    vec4 colour = vec4(0.0);
    float weightSum = 0.0;

    for (int y = -radius; y <= radius; y++) {
        for (int x = -radius; x <= radius; x++) {

            vec2 offset = vec2(float(x), float(y));

            float distance2 = dot(offset, offset);

            // Gaussian weighting
            float weight = exp(
                -distance2 / (2.0 * sigma2)
            );

            vec2 sampleUV = backgroundUV + offset * texel;

            colour += texture(source, sampleUV) * weight;

            weightSum += weight;
        }
    }

    return colour / weightSum;
}

vec4 p2cKawase(vec2 point, float blurRadius) {
    vec2 uv = point / panelSize;
    vec2 bgUV = sourceRect.xy + uv * sourceRect.zw;
    vec2 texel = sourceRect.zw / panelSize;

    vec2 o = texel * blurRadius;

    vec4 sum = vec4(0.0);

    sum += texture(source, bgUV + vec2(-o.x, -o.y));
    sum += texture(source, bgUV + vec2( o.x, -o.y));
    sum += texture(source, bgUV + vec2(-o.x,  o.y));
    sum += texture(source, bgUV + vec2( o.x,  o.y));

    sum += texture(source, bgUV + vec2(-2.0 * o.x, 0.0));
    sum += texture(source, bgUV + vec2( 2.0 * o.x, 0.0));
    sum += texture(source, bgUV + vec2(0.0, -2.0 * o.y));
    sum += texture(source, bgUV + vec2(0.0,  2.0 * o.y));

    return sum / 8.0;
}

vec4 sampleTex(sampler2D tex, vec2 point) {
    vec2 uv = point / panelSize;
    vec2 backgroundUV = sourceRect.xy + uv * sourceRect.zw;

    return texture(tex, backgroundUV);
}

vec4 sampleBlurred(vec2 point, float blurLevel) {
    float t = clamp(blurLevel, 0.0, 4.0);

    if (t < 1.0) {
        return mix(
            sampleTex(source, point),
            sampleTex(blur1, point),
            t
        );
    }
    else if (t < 2.0) {
        return mix(
            sampleTex(blur1, point),
            sampleTex(blur2, point),
            t - 1.0
        );
    }
    else if (t < 3.0) {
        return mix(
            sampleTex(blur2, point),
            sampleTex(blur3, point),
            t - 2.0
        );
    }
    else {
        return mix(
            sampleTex(blur3, point),
            sampleTex(blur4, point),
            t - 3.0
        );
    }
}

float blurFromPath(float pathLength) {
    float referenceLength = max(2.0 * b, 0.001);

    float ratio = max(pathLength / referenceLength, 0.0);

    float level = blurStrength * pow(ratio, blurPower);

    return clamp(level, 0.0, 4.0);
}

float mu_lambda(float lambda) {
    return mu + (dispersion * 1000000 / (lambda * lambda));
}

float metal_mu_lambda(float lambda) {
    return max(metalMu + metalDispersion * 1000000.0 * (1.0 / (lambda * lambda) - 1.0 / (550.0 * 550.0)), 0.001);
}

float fresnelExact(float cosI, float mu_a, float k) {

    cosI = clamp(cosI, 0.0, 1.0);

    if (mu_a == 1.0 && k == 0.0)
        return 0.0;

    if (cosI <= 0.0)
        return 1.0;

    float cos2 = cosI * cosI;
    float sin2 = 1.0 - cos2;

    float mu2 = mu_a * mu_a;
    float k2 = k * k;

    float q = mu2 - k2 - sin2;

    float ab2 = sqrt(q * q + 4.0 * mu2 * k2);

    float a = sqrt(max(0.5 * (ab2 + q), 0.0));

    // Perpendicular polarization
    float s1 = ab2 + cos2;
    float s2 = 2.0 * a * cosI;

    float Rs = (s1 - s2) / (s1 + s2);

    // Parallel polarization
    float p1 = ab2 * cos2 + sin2 * sin2;
    float p2 = s2 * sin2;

    float Rp = Rs * (p1 - p2) / (p1 + p2);

    return clamp(0.5 * (Rs + Rp), 0.0, 1.0);
}

float metal_fresnel_lambda(float cosI, float lambda) {

    float mu_a = metal_mu_lambda(lambda);
    float k_a  = kappa_lambda(lambda, mu_a);

    return fresnelExact(cosI, mu_a, k_a);
}

vec3 metal_fresnel(float cosI) {

    return vec3(
        metal_fresnel_lambda(cosI, 610.0),
        metal_fresnel_lambda(cosI, 550.0),
        metal_fresnel_lambda(cosI, 460.0)
    );
}

float transmission(float pathLength, vec3 spectralMask) {

    vec3 tint = clamp(tintParams.rgb, 0.0, 1.0);
    float strength = max(tintParams.a, 0.0);

    float maskSum = max(
        dot(spectralMask, vec3(1.0)),
        0.00001
    );

    float absorptionFactor =
        1.0 - dot(tint, spectralMask) / maskSum;

    float absorption = strength * absorptionFactor;

    return exp(-absorption * pow(pathLength, disp_power));
}

vec4 getRippleEvent(int i) {
    if (i == 0) return ripple0;
    if (i == 1) return ripple1;
    if (i == 2) return ripple2;
    return ripple3;
}

vec2 rippleTimes(vec4 eventData) {
    float pressedAt   = eventData.z;
    float releasedAt  = eventData.w;
    float rate        = max(timeScale, 0.0001);
    float age         = max(clockTime - pressedAt, 0.0);
    float td          = clamp(t_i + age * rate, t_i, t_m);
    float peakAt      = pressedAt + max(t_m - t_i, 0.0) / rate;
    float tw          = 0.0;
    if (releasedAt   >= 0.0) {
        float waveStart = max(peakAt, releasedAt);
        tw              = max((clockTime - waveStart) * rate, 0.0);
    }

    return vec2(td, tw);
}

// vec3 sampleEnvironment(vec3 direction) {
//     direction = normalize(direction);

//     vec2 uv = vec2(
//         0.5 + atan(direction.x, direction.z)
//               * 0.15915494309,

//         0.5 + asin(clamp(direction.y, -1.0, 1.0))
//               * 0.31830988618
//     );

//     return texture(environmentMap, uv).rgb;
// }

// vec3 sampleEnvironment(vec3 direction, float rough) {

//     direction = normalize(direction);

//     vec2 uv = vec2(
//         0.5 + atan(direction.x, direction.z)
//               * 0.15915494309,

//         0.5 + asin(clamp(direction.y, -1.0, 1.0))
//               * 0.31830988618
//     );

//     rough = clamp(rough, 0.0, 1.0);

//     float lod = rough * 8.0;

//     return textureLod(environmentMap, uv, lod).rgb;
// }

vec3 sampleEnvironment(vec3 direction) {

    direction = normalize(direction);

    vec2 uv = vec2(
        0.5 + atan(direction.x, direction.z)
              * 0.15915494309,

        0.5 + asin(clamp(direction.y, -1.0, 1.0))
              * 0.31830988618
    );

    vec2 dx = dFdx(uv);
    vec2 dy = dFdy(uv);

    // Correct horizontal wrapping discontinuity
    dx.x -= round(dx.x);
    dy.x -= round(dy.x);

    return textureGrad(
        environmentMap,
        uv,
        dx,
        dy
    ).rgb;
}

// ========================================================================
// GLASS CALCULUS
// ========================================================================

// Function drop(vec2 point) {
//     float dx    = point.x - x_r;
//     float dy    = point.y - y_r;
//     // JELLY
//     // float value = 1.0 * amp_d * sin(6 * t_t * t_t) * exp(-(c_d * 0.1 * ((dx * dx) + (dy * dy)) + 0.1 * d_d * t_t * t_t));
//     float value = 1.0 * amp_d * exp(-(c_d * ((dx * dx) + (dy * dy)) + d_d * t_w * t_w));
//     float delx  = -2.0 * c_d * value * dx;
//     float dely  = -2.0 * c_d * value * dy;
//     return Function(value, vec2(delx, dely));
// }

Function drop(vec2 point, vec2 origin, float tw) {
    vec2 delta  = point - origin;
    // JELLY
    // float value = 1.0 * amp_d * sin(6 * t_t * t_t) * exp(-(c_d * 0.1 * ((dx * dx) + (dy * dy)) + 0.1 * d_d * t_t * t_t));
    float value = 1.0 * amp_d * exp(-(c_d * dot(delta, delta) + d_d * tw * tw));
    vec2 gradient = -2.0 * c_d * value * delta;
    return Function(value, gradient);
}

// Function wave(vec2 point) {
//     if (t_w <= 0.0)
//         return Function(0.0, vec2(0.0));
//     float dx       = point.x - x_r;
//     float dy       = point.y - y_r;
//     float dl       = length(vec2(dx, dy));
//     float exp_part = dl - v_wave * pow(t_w, rate_exp);
//     float onset    = 1.0 - exp(-8.0 * t_w);
//     float value    = amp_w * onset * exp(-(c_w * (exp_part * exp_part) + d_w * t_w));
//     float delx     = -2.0 * c_w * value * exp_part * dx / dl;
//     float dely     = -2.0 * c_w * value * exp_part * dy / dl;
//     return Function(value, vec2(delx, dely));
// }

Function wave(vec2 point, vec2 origin, float tw) {
    if (tw <= 0.0)
        return Function(0.0, vec2(0.0));
    vec2 delta     = point - origin;
    float dl       = length(delta);
    float exp_part = dl - v_wave * pow(tw, rate_exp);
    float onset    = 1.0 - exp(-8.0 * tw);
    float value    = amp_w * onset * exp(-(c_w * (exp_part * exp_part) + d_w * tw));
    vec2 gradient  = -2.0 * c_w * value * exp_part * delta / max(dl, 0.0001);
    return Function(value, gradient);
}

// Function ripple(vec2 point) {
//     Function wave_out = wave(point);
//     Function drop_out = drop(point);
//     float super       = wave_out.value + drop_out.value;
//     float super_exp1  = powInt(super, uint(n_r - 1));
//     float super_exp   = super_exp1 * super;
//     float time_factor = 1 - exp(-2.0 * t_d);
//     float value       = amplitude * time_factor * super_exp;
//     float del_common  = amplitude * time_factor * n_r * super_exp1;
//     float delx        = del_common * ((wave_out.gradient).x + (drop_out.gradient).x);
//     float dely        = del_common * ((wave_out.gradient).y + (drop_out.gradient).y);
//     return Function(value, vec2(delx, dely));
// }

Function rippleEvent(vec2 point, vec4 eventData) {
    if (eventData.z < 0.0)
        return Function(0.0, vec2(0.0));
    vec2 times        = rippleTimes(eventData);
    float td          = times.x;
    float tw          = times.y;
    if (tw >= t_e)
        return Function(0.0, vec2(0.0));
    vec2 origin       = eventData.xy;
    Function W        = wave(point, origin, tw);
    Function D        = drop(point, origin, tw);
    float super       = W.value + D.value;
    float super_exp1  = powInt(super, uint(n_r - 1));
    float super_exp   = super_exp1 * super;
    float time_factor = 1 - exp(-2.0 * td);
    float value       = amplitude * time_factor * super_exp;
    vec2 gradient     = amplitude * time_factor * n_r * super_exp1 * (W.gradient + D.gradient);
    return Function(value, gradient);
}

Function ripple(vec2 point) {
    float value    = 0.0;
    vec2 gradient  = vec2(0.0);
    for (int i = 0; i < 4; i++) {
        Function R = rippleEvent(point, getRippleEvent(i));
        value     += R.value;
        gradient  += R.gradient;
    }
    return Function(value, gradient);
}

Function shape(vec2 point) {
    float u     = point.x / a;
    float v     = point.y / g;
    float ct    = cos(t);
    float st    = sin(t);
    float u_nx1 = powInt(u, uint(n_x - 1));
    float v_ny1 = powInt(v, uint(n_y - 1));
    float u2    = u * u;
    float v2    = v * v;
    float value = (d * ((u_nx1 * u) + (v_ny1 * v))) + (l * ((ct * u2 * u) + (st * v2 * v))) + (c * ((ct * u) + (st * v))) + f;
    float delx  = ((n_x * d * u_nx1) + (3 * l * ct * u2) + (c * ct)) / a;
    float dely  = ((n_y * d * v_ny1) + (3 * l * st * v2) + (c * st)) / g;    
    return Function(value, vec2(delx, dely));
}

Function field(vec2 point) {
    Function Q    = shape(point);
    Function R    = ripple(point);
    float value   = Q.value + c_f * n_z * R.value;
    vec2 gradient = Q.gradient + c_f * n_z * R.gradient;
    return Function(value, gradient);
}

Function height(vec2 point) {
    Function Q      = shape(point);
    Function R      = ripple(point);
    float F_value   = Q.value + c_f * n_z * R.value;
    vec2 F_gradient = Q.gradient + c_f * n_z * R.gradient;
    float F_root    = pow(F_value, (1 / n_z));
    float value     = b * (F_root + (c_o * R.value));
    vec2 gradient   = b * (((F_root * F_gradient) / (n_z * F_value)) + (c_o * R.gradient));
    return Function(value, gradient);
}

// =========================================================================
// MAIN FUNCTIONS
// =========================================================================

void render_col() {
    vec2 pixel = qt_TexCoord0 * panelSize;

    vec2 p = pixel - panelSize * 0.5;

    // float q = shape(pixel);
    Function F = field(p);
    Function H = height(p);
    Function R = ripple(p / a);
    float z0 = H.value;
    // vec2 g = H.gradient;
    float q = F.value;

    float aa = max(fwidth(q), 0.000001);
    float mask = smoothstep(-aa, aa, q);

    if (q <= 0.0) {
        fragColor = vec4(0.0);
        return;
    }

    // Entry point on upper surface
    // vec3 P0 = vec3(pixel - panelSize * 0.5, b * sqrt(q));
    vec3 P0 = vec3(p, z0);

    // First refraction
    vec3 I = vec3(0.0, 0.0, -1.0);
    // vec3 N = normal(pixel, q);
    vec3 N = normalize(vec3(-1.0 * H.gradient, 1.0));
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

    // fragColor = vec4(vec3(mask, 0.0, 0.0), mask * qt_Opacity);

    // fragColor = vec4(
    //     vec3(clamp(R.value * 0.5 + 0.5, 0.0, 1.0)),
    //     1.0
    // ) * mask * qt_Opacity;
}

void render_norm() {
    vec2 pixel = qt_TexCoord0 * panelSize;
    vec2 p = pixel - panelSize * 0.5;

    Function F = field(p);

    float q = F.value;

    float aa = max(fwidth(q), 0.000001);
    float mask = smoothstep(-aa, aa, q);

    if (q <= 0.0) {
        fragColor = vec4(0.0);
        return;
    }

    Function H = height(p);

    // Outward-facing upper surface normal
    vec3 N = normalize(vec3(
        -H.gradient,
        1.0
    ));

    // Convert normal from [-1, 1] to [0, 1]
    vec3 colour = N * 0.5 + 0.5;

    fragColor = vec4(colour, 1.0) * mask * qt_Opacity;
}

void render_disp() {
    vec2 pixel = qt_TexCoord0 * panelSize;

    vec2 p = pixel - panelSize * 0.5;

    // float q = shape(pixel);
    Function F = field(p);
    Function H = height(p);
    Function R = ripple(p / a);
    float z0 = H.value;
    // vec2 g = H.gradient;
    float q = F.value;

    float aa = max(fwidth(q), 0.000001);
    float mask = smoothstep(-aa, aa, q);

    if (q <= 0.0) {
        fragColor = vec4(0.0);
        return;
    }

    // Entry point on upper surface
    // vec3 P0 = vec3(pixel - panelSize * 0.5, b * sqrt(q));
    vec3 P0 = vec3(p, z0);

    // First refraction
    vec3 I = vec3(0.0, 0.0, -1.0);
    // vec3 N = normal(pixel, q);
    vec3 N = normalize(vec3(-1.0 * H.gradient, 1.0));

    // ============================================================
    // CHROMATIC ABERRATION
    // ============================================================

    int samples = max(colours, 2);

    float step_size = (750.0 - 380.0) / float(samples - 1);

    vec3 rgbSum = vec3(0.0);
    vec3 weightSum = vec3(0.0);
    float alphaSum = 0.0;

    // Background plane
    float bgZ = -b - backgroundGap;

    for (int i = 0; i < samples; i++) {

        float lambda = 380.0 + float(i) * step_size;

        // Spectral weighting
        vec3 spectralMask = wavelengthToRGB(lambda);

        // Refractive index for this wavelength
        float mu_a = mu_lambda(lambda);

        // Refraction through the same surface normal
        vec3 T = refract(I, N, 1.0 / mu_a);

        // Ray intersection with background plane
        float s = (bgZ - P0.z) / T.z;

        vec3 Pbg = P0 + s * T;

        // Convert to panel coordinates
        vec2 samplePoint = Pbg.xy + panelSize * 0.5;

        // Sample background
        vec4 tex = p2c(samplePoint);

        // Accumulate spectral contributions
        rgbSum += tex.rgb * spectralMask;
        weightSum += spectralMask;
        alphaSum += tex.a;
    }

    // Normalize the accumulated colour
    vec3 rgb = rgbSum / max(weightSum, vec3(0.00001));
    float alpha = alphaSum / float(samples);

    fragColor = vec4(rgb, alpha) * mask * qt_Opacity;

}

void render_abs() {
    vec2 pixel = qt_TexCoord0 * panelSize;

    vec2 p = pixel - panelSize * 0.5;

    Function F = field(p);
    Function H = height(p);
    Function R = ripple(p / a);

    float z0 = H.value;
    float q = F.value;

    float aa = max(fwidth(q), 0.000001);
    float mask = smoothstep(-aa, aa, q);

    if (q <= 0.0) {
        fragColor = vec4(0.0);
        return;
    }

    // Entry point on upper surface
    vec3 P0 = vec3(p, z0);

    // First refraction
    vec3 I = vec3(0.0, 0.0, -1.0);
    vec3 N = normalize(vec3(-H.gradient, 1.0));

    // ============================================================
    // CHROMATIC ABERRATION
    // ============================================================

    int samples = max(colours, 2);

    float step_size = (750.0 - 380.0) / float(samples - 1);

    vec3 rgbSum = vec3(0.0);
    vec3 weightSum = vec3(0.0);
    float alphaSum = 0.0;

    // Background plane
    float bgZ = -b - backgroundGap;

    // Lower glass plane
    float exitZ = -b;

    for (int i = 0; i < samples; i++) {

        float lambda = 380.0 + float(i) * step_size;

        // Spectral weighting
        vec3 spectralMask = wavelengthToRGB(lambda);

        // Refractive index for this wavelength
        float mu_a = mu_lambda(lambda);

        // Refraction
        vec3 T = refract(I, N, 1.0 / mu_a);

        // ========================================================
        // GLASS EXIT INTERSECTION
        // ========================================================

        // A non-downward ray cannot reach the lower plane
        if (T.z >= -0.00001) {
            continue;
        }

        float sExit = (exitZ - P0.z) / T.z;

        vec3 PExit = P0 + sExit * T;

        // Approximate distance inside the glass
        float pathLength = sExit > 0.0
                         ? length(PExit - P0)
                         : 0.0;

        // ========================================================
        // BACKGROUND INTERSECTION
        // ========================================================

        float sBg = (bgZ - P0.z) / T.z;

        vec3 Pbg = P0 + sBg * T;

        vec2 samplePoint = Pbg.xy + panelSize * 0.5;

        vec4 tex = p2c(samplePoint);

        // ========================================================
        // BEER-LAMBERT ABSORPTION
        // ========================================================

        float trans = transmission(
            pathLength,
            spectralMask
        );

        // ========================================================
        // COLOUR SUMMATION
        // ========================================================

        rgbSum += tex.rgb * spectralMask * trans;
        weightSum += spectralMask;
        alphaSum += tex.a;
    }

    vec3 rgb = rgbSum / max(weightSum, vec3(0.00001));
    float alpha = alphaSum / float(samples);

    fragColor = vec4(rgb, alpha) * mask * qt_Opacity;
}

void render_blur() {
    vec2 pixel = qt_TexCoord0 * panelSize;

    vec2 p = pixel - panelSize * 0.5;

    Function F = field(p);
    float q = F.value;

    // float aa = max(fwidth(q), 0.000001);
    // float mask = smoothstep(-aa, aa, q);

    // if (q <= aa) {
    //     fragColor = vec4(0.0);
    //     return;
    // }

    if (q <= 0.0) {
        fragColor = vec4(0.0);
        return;
    }

    Function H = height(p);

    float z0 = H.value;

    // Approximate signed distance to the boundary, in pixels
    float edgeDistance = q / max(length(F.gradient), 0.00001);

    // Blend refraction into the background over edgeBlend pixels
    float edgeBlend = smoothstep(0.0, edgeBlend, edgeDistance);

    // Entry point on upper surface
    vec3 P0 = vec3(p, z0);

    // First refraction
    vec3 I = vec3(0.0, 0.0, -1.0);
    vec3 N = normalize(vec3(-H.gradient, 1.0));

    // ============================================================
    // CHROMATIC ABERRATION
    // ============================================================

    int samples = max(colours, 2);

    float step_size = (750.0 - 380.0) / float(samples - 1);

    vec3 rgbSum = vec3(0.0);
    vec3 weightSum = vec3(0.0);
    float alphaSum = 0.0;

    // Background plane
    float bgZ = -b - backgroundGap;

    // Lower glass plane
    float exitZ = -b;

    for (int i = 0; i < samples; i++) {

        float lambda = 380.0 + float(i) * step_size;

        // Spectral weighting
        vec3 spectralMask = wavelengthToRGB(lambda);

        // Refractive index for this wavelength
        float mu_a = mu_lambda(lambda);

        // Refraction
        vec3 T = refract(I, N, 1.0 / mu_a);

        // ========================================================
        // GLASS EXIT INTERSECTION
        // ========================================================

        // A non-downward ray cannot reach the lower plane
        if (T.z >= -0.00001) {
            continue;
        }

        float sExit = (exitZ - P0.z) / T.z;

        vec3 PExit = P0 + sExit * T;

        // Approximate distance inside the glass
        float pathLength = sExit > 0.0
                         ? length(PExit - P0)
                         : 0.0;

        // ========================================================
        // BACKGROUND INTERSECTION
        // ========================================================

        float sBg = (bgZ - P0.z) / T.z;

        vec3 Pbg = P0 + sBg * T;

        vec2 samplePoint = Pbg.xy + panelSize * 0.5;

        // vec4 tex = p2cBlur(samplePoint, pathLength);

        // float blurRadius = blurScale * pow(pathLength / max(2.0 * b, 0.001), blurPower);
        // vec4 tex = p2cKawase(samplePoint, blurRadius);

        // float pathLength = length(Pbg - P0);
        float blurLevel = blurFromPath(pathLength);
        vec4 tex = sampleBlurred(samplePoint, blurLevel);

        // ========================================================
        // BEER-LAMBERT ABSORPTION
        // ========================================================

        float trans = transmission(
            pathLength,
            spectralMask
        );

        // ========================================================
        // COLOUR SUMMATION
        // ========================================================

        rgbSum += tex.rgb * spectralMask * trans;
        weightSum += spectralMask;
        alphaSum += tex.a;
    }

    vec3 rgb = rgbSum / max(weightSum, vec3(0.00001));
    float alpha = alphaSum / float(samples);

    // ============================================================
    // Environment Rflection
    // ============================================================

    vec3 R = reflect(I, N);
    vec3 reflection = environmentStrength * sampleEnvironment(R);
    float F0 = (mu - 1.0) / (mu + 1.0);

    // Fresnel Calculation
    F0 *= F0;
    float cosTheta = clamp(dot(-I, N), 0.0, 1.0);
    float F_C = F0 + (1.0 - F0) * pow(1.0 - cosTheta, 5.0);
    vec3 colour = mix(rgb, reflection, F_C);


    // Original background at this pixel, without refraction
    vec3 background = p2c(pixel).rgb;

    // Gradually introduce the glass effect
    vec3 finalColor = mix(background, colour, edgeBlend);

    fragColor = vec4(finalColor, 1.0) * qt_Opacity;


    // fragColor = vec4(colour, alpha) * mask * qt_Opacity;
}

void render_metal() {

    vec2 pixel = qt_TexCoord0 * panelSize;
    vec2 p = pixel - panelSize * 0.5;

    Function F = field(p);

    float q = F.value;

    // float aa = max(fwidth(q), 0.000001);
    // float mask = smoothstep(-aa, aa, q);

    if (q <= 0) {
        fragColor = vec4(0.0);
        return;
    }

        // Approximate signed distance to the boundary, in pixels
    float edgeDistance = q / max(length(F.gradient), 0.00001);

    // Blend refraction into the background over edgeBlend pixels
    float edgeBlend = smoothstep(0.0, edgeBlend, edgeDistance);


    // Surface geometry
    Function H = height(p);

    vec3 I = vec3(0.0, 0.0, -1.0);
    vec3 N = normalize(vec3(-H.gradient, 1.0));

    // Reflection direction
    vec3 R = reflect(I, N);

    // Angle of incidence
    float cosI = clamp(dot(-I, N), 0.0, 1.0);

    // Environment reflection
    vec3 reflection = srgbToLinear(sampleEnvironment(R));

    vec3 F_C = metal_fresnel(cosI);

    vec3 colour = reflection * F_C;

    colour = linearToSrgb(colour);

    // Original background at this pixel, without refraction
    vec3 background = p2c(pixel).rgb;

    // Gradually introduce the glass effect
    vec3 finalColor = mix(background, colour, edgeBlend);

    fragColor = vec4(finalColor, 1.0) * qt_Opacity;


    // fragColor = vec4(colour, 1.0) * mask * qt_Opacity;

    // // Spectral sampling
    // int samples = max(colours, 2);

    // float step_size = 370.0 / float(samples - 1);

    // vec3 rgbSum = vec3(0.0);
    // vec3 weightSum = vec3(0.0);

    // for (int i = 0; i < samples; i++) {

    //     float lambda = 380.0 + float(i) * step_size;

    //     vec3 spectralMask = wavelengthToRGB(lambda);

    //     // Complex refractive index
    //     float mu_a = metal_mu_lambda(lambda);
    //     float k_a = kappa_lambda(lambda, mu_a);

    //     // Exact conductor Fresnel
    //     float F_C = fresnelExact(cosI, mu_a, k_a);

    //     // Accumulate wavelength-dependent reflectance
    //     rgbSum += F_C * spectralMask;
    //     weightSum += spectralMask;
    // }

    // // Effective RGB reflectance
    // vec3 reflectance = rgbSum / max(
    //     weightSum,
    //     vec3(0.00001)
    // );

    // // Apply reflectance in linear colour space
    // vec3 colour = reflection * reflectance;

    // colour = linearToSrgb(colour);

    // fragColor = vec4(colour, 1.0) * mask * qt_Opacity;
}

// =========================================================================
// MODE PICKER
// =========================================================================

void main() {
    switch(debugMode){
        case 0:
            render_col();
            break;

        case 1:
            render_norm();
            break;

        case 2:
            render_disp();
            break;

        case 3:
            render_abs();
            break;

        case 4:
            render_blur();
            break;

        case 5:
            render_metal();
            break;
    }
}