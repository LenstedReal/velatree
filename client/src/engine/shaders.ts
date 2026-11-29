// GLSL ES 3.00 gölgelendiricileri: PBR-lite yüzey, gölge derinliği, prosedürel gökyüzü,
// GPU parçacıkları, bloom (çift Kawase) ve ACES ton eşleme ile birleşim.

export const MODE = {
  foliage: 1,
  twinkle: 2,
  hue: 4,
  instEmissive: 8,
  instBase: 16,
  sparkle: 32,
  glass: 64,
  additive: 128,
  flicker: 256,
  snow: 512,
  sheen: 1024,
  mirror: 2048,
  flame: 4096,
  distant: 8192,
  rigid: 16384, // yaprak gölgelemesi var, rüzgâr salınımı yok (ör. ağaç gövde konisi: u dikişte 0→4 sarar)
} as const;

const COMMON = /* glsl */ `
const float PI = 3.14159265359;
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 hueRotate(vec3 c, float a) { const vec3 k = vec3(0.57735); float ca = cos(a); return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca); }
`;

export const MESH_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aColor;
layout(location = 4) in vec4 aI0;
layout(location = 5) in vec4 aI1;
layout(location = 6) in vec4 aI2;
layout(location = 7) in vec4 aI3;
layout(location = 8) in vec4 aIColor;
uniform mat4 uViewProj;
uniform mat4 uLightViewProj;
uniform float uTime;
uniform float uWind;
uniform int uMode;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUV;
out vec4 vColor;
out vec4 vIColor;
out vec4 vShadow;
void main() {
  mat4 M = mat4(aI0, aI1, aI2, aI3);
  vec4 w = M * vec4(aPos, 1.0);
  if ((uMode & 1) != 0 && (uMode & 16384) == 0) {
    float h = clamp(w.y - 0.25, 0.0, 2.5);
    float sway = sin(uTime * 1.3 + w.x * 1.7 + w.z * 1.3) * 0.006 + sin(uTime * 2.9 + w.y * 3.1) * 0.0025;
    w.xz += vec2(sway, sway * 0.7) * uWind * (0.3 + h * 0.5) * aUV.x;
  }
  vWorld = w.xyz;
  vNormal = mat3(M) * aNormal;
  vUV = aUV;
  vColor = aColor;
  vIColor = aIColor;
  vShadow = uLightViewProj * vec4(vWorld + normalize(vNormal) * 0.015, 1.0);
  gl_Position = uViewProj * w;
}`;

export const MESH_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DShadow;
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUV;
in vec4 vColor;
in vec4 vIColor;
in vec4 vShadow;
uniform sampler2D uBaseTex;
uniform sampler2D uEmTex;
uniform sampler2D uEnv;
uniform sampler2DShadow uShadow;
uniform vec4 uBase;
uniform vec3 uEmissive;
uniform float uMetal;
uniform float uRough;
uniform float uEmStrength;
uniform float uCutoff;
uniform vec2 uTexSize;
uniform vec3 uCam;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFillDir;
uniform vec3 uFillColor;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform int uPointCount;
uniform vec4 uPointPos[12];
uniform vec3 uPointColor[12];
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogGround;
uniform float uEnvIntensity;
uniform float uEnvMaxLod;
uniform float uTime;
uniform int uMode;
uniform float uFlicker;
uniform float uShadowOn;
uniform float uShadowTexel;
uniform vec3 uHighlight;
uniform float uOpacity;
uniform float uSheen;
uniform float uExposure;
uniform float uDirect;
out vec4 fragColor;
${COMMON}
vec3 envSample(vec3 dir, float lod) {
  vec2 uv = vec2(atan(dir.z, dir.x) / (2.0 * PI) + 0.5, acos(clamp(dir.y, -1.0, 1.0)) / PI);
  return textureLod(uEnv, uv, lod).rgb;
}
float D_GGX(float NoH, float a) { float a2 = a * a; float f = (NoH * a2 - NoH) * NoH + 1.0; return a2 / (PI * f * f + 1e-7); }
float V_Smith(float NoV, float NoL, float a) { float gv = NoL * (NoV * (1.0 - a) + a); float gl = NoV * (NoL * (1.0 - a) + a); return 0.5 / (gv + gl + 1e-5); }
vec3 F_Schlick(vec3 f0, float VoH) { return f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0); }
vec3 envBRDF(vec3 f0, float r, float NoV) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 q = r * c0 + c1;
  float a004 = min(q.x * q.x, exp2(-9.28 * NoV)) * q.x + q.y;
  vec2 AB = vec2(-1.04, 1.04) * a004 + q.zw;
  return f0 * AB.x + AB.y;
}
vec3 shade(vec3 n, vec3 v, vec3 l, vec3 radiance, vec3 albedo, vec3 f0, float rough, float metal, bool foliage) {
  float NoL = dot(n, l);
  if (foliage) {
    float wrap = max((NoL + 0.6) / 1.6, 0.0);
    float trans = pow(max(dot(-l, v), 0.0), 3.0) * 0.45;
    return radiance * albedo * (wrap * 0.8 + trans);
  }
  NoL = max(NoL, 0.0);
  if (NoL <= 0.0) return vec3(0.0);
  vec3 h = normalize(v + l);
  float NoV = max(dot(n, v), 1e-4);
  float NoH = max(dot(n, h), 0.0);
  float VoH = max(dot(v, h), 0.0);
  float a = max(rough * rough, 0.002);
  vec3 F = F_Schlick(f0, VoH);
  vec3 spec = D_GGX(NoH, a) * V_Smith(NoV, NoL, a) * F;
  vec3 diff = (1.0 - F) * (1.0 - metal) * albedo / PI;
  return (diff + spec) * radiance * NoL * PI;
}
float shadowAt() {
  if (uShadowOn < 0.5) return 1.0;
  vec3 p = vShadow.xyz / vShadow.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float s = 0.0;
  float t = uShadowTexel;
  s += texture(uShadow, vec3(p.xy, p.z - 0.0015));
  s += texture(uShadow, vec3(p.xy + vec2(-t, -t) * 1.5, p.z - 0.0015));
  s += texture(uShadow, vec3(p.xy + vec2(t, -t) * 1.5, p.z - 0.0015));
  s += texture(uShadow, vec3(p.xy + vec2(-t, t) * 1.5, p.z - 0.0015));
  s += texture(uShadow, vec3(p.xy + vec2(t, t) * 1.5, p.z - 0.0015));
  return s / 5.0;
}
vec3 aces(vec3 x) { const float a = 2.51; const float b = 0.03; const float c = 2.43; const float d = 0.59; const float e = 0.14; return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0); }
void main() {
  vec4 tex = texture(uBaseTex, vUV);
  vec4 base = uBase * tex * vec4(vColor.rgb, 1.0);
  bool foliage = (uMode & 1) != 0;
  if ((uMode & 16) != 0) base.rgb *= vIColor.rgb;
  float alpha = base.a * uOpacity;
#ifdef ALPHA_MASK
  vec2 dx = dFdx(vUV * uTexSize), dy = dFdy(vUV * uTexSize);
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  float a2 = tex.a * (1.0 + lod * 0.3);
  if (a2 < uCutoff) discard;
  alpha = 1.0 * uOpacity;
#endif
  vec3 n = normalize(vNormal);
  vec3 v = normalize(uCam - vWorld);
  if (!foliage && !gl_FrontFacing) n = -n;
  vec3 albedo = base.rgb;
  float metal = uMetal;
  float rough = clamp(uRough, 0.03, 1.0);
  vec3 f0 = mix(vec3(0.04), albedo, metal);
  float sh = shadowAt();
  vec3 color = shade(n, v, uSunDir, uSunColor * sh, albedo, f0, rough, metal, foliage);
  color += shade(n, v, uFillDir, uFillColor, albedo, f0, rough, metal, foliage);
  for (int i = 0; i < 12; i++) {
    if (i >= uPointCount) break;
    vec3 d = uPointPos[i].xyz - vWorld;
    float dist = length(d);
    float range = uPointPos[i].w;
    float att = pow(clamp(1.0 - pow(dist / range, 4.0), 0.0, 1.0), 2.0) / (dist * dist + 0.25);
    if (att > 0.0) color += shade(n, v, d / max(dist, 1e-4), uPointColor[i] * att, albedo, f0, rough, metal, foliage);
  }
  float NoV = max(dot(n, v), 1e-4);
  vec3 hemi = mix(uHemiGround, uHemiSky, n.y * 0.5 + 0.5);
  float ao = foliage ? 1.0 : 0.85 + 0.15 * clamp(n.y + 0.5, 0.0, 1.0);
  color += hemi * albedo * (1.0 - metal) * ao;
  vec3 r = reflect(-v, n);
  float envLod = rough * uEnvMaxLod;
  float mirror = (uMode & 2048) != 0 ? 1.6 : 1.0;
  vec3 spec = envSample(r, envLod) * envBRDF(f0, rough, NoV) * uEnvIntensity * mirror;
  color += foliage ? spec * 0.25 : spec;
  if ((uMode & 1024) != 0) color += pow(1.0 - NoV, 3.0) * albedo * (hemi + uSunColor * 0.25) * uSheen * 1.4;
  if ((uMode & 512) != 0) {
    float g = hash13(floor(vWorld * 70.0));
    float glint = step(0.985, g) * pow(max(dot(r, uSunDir), 0.0), 6.0);
    float glint2 = step(0.992, hash13(floor(vWorld * 120.0) + 7.0)) * (0.5 + 0.5 * sin(uTime * 2.0 + g * 40.0));
    color += (uSunColor * glint * 3.0 + hemi * glint2 * 1.5);
  }
  vec3 emissive = uEmissive * uEmStrength * texture(uEmTex, vUV).rgb;
  if ((uMode & 8) != 0) {
    vec3 c = vIColor.rgb;
    float ph = vIColor.a * 6.2831;
    if ((uMode & 4) != 0) c = max(hueRotate(c, uTime * 0.35 + ph), 0.0);
    float tw = (uMode & 2) != 0 ? 0.45 + 0.55 * smoothstep(-0.4, 1.0, sin(uTime * 1.6 + ph * 3.0)) * (0.85 + 0.15 * sin(uTime * 7.0 + ph * 11.0)) : 1.0;
    emissive = c * uEmStrength * tw;
    color = color * 0.25 + c * 0.05;
  }
  if ((uMode & 32) != 0) {
    float s = pow(max(0.0, sin(dot(vWorld, vec3(91.7, 47.3, 13.1)) + uTime * 2.4 + dot(n, v) * 18.0)), 40.0);
    emissive += albedo * s * 2.5;
  }
  if ((uMode & 256) != 0) emissive *= uFlicker;
  emissive += uHighlight * (0.55 + 0.45 * sin(uTime * 5.0));
  color += emissive;
  if ((uMode & 64) != 0) {
    float fr = pow(1.0 - NoV, 4.0);
    alpha = clamp(mix(alpha, 1.0, fr * 0.85) + length(emissive) * 0.05, 0.0, 1.0);
  }
  float dist = length(vWorld - uCam);
  float fog = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
  if (uFogGround > 0.0) fog = clamp(fog + uFogGround * exp(-max(vWorld.y + 0.3, 0.0) * 2.5) * smoothstep(3.0, 20.0, dist) * 0.55, 0.0, 1.0);
  if ((uMode & 8192) != 0) fog = mix(fog, 1.0, 0.35);
  if ((uMode & 128) != 0) color *= 1.0 - fog;
  else color = mix(color, uFogColor, fog);
  if (uDirect > 0.5) {
    color = aces(color * uExposure);
    color = pow(color, vec3(1.0 / 2.2));
  }
  fragColor = vec4(color, alpha);
}`;

export const DEPTH_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUV;
layout(location = 4) in vec4 aI0;
layout(location = 5) in vec4 aI1;
layout(location = 6) in vec4 aI2;
layout(location = 7) in vec4 aI3;
uniform mat4 uLightViewProj;
out vec2 vUV;
void main() {
  mat4 M = mat4(aI0, aI1, aI2, aI3);
  vUV = aUV;
  gl_Position = uLightViewProj * (M * vec4(aPos, 1.0));
}`;

export const DEPTH_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vUV;
uniform sampler2D uBaseTex;
uniform float uCutoff;
out vec4 fragColor;
void main() {
  if (uCutoff > 0.0 && texture(uBaseTex, vUV).a < uCutoff) discard;
  fragColor = vec4(1.0);
}`;

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
out vec2 vUV;
out vec2 vNdc;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUV = p;
  vNdc = p * 2.0 - 1.0;
  gl_Position = vec4(vNdc, 1.0, 1.0);
}`;

export const SKY_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vNdc;
uniform mat4 uInvViewProj;
uniform vec3 uCam;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyLow;
uniform vec3 uGlow;
uniform vec3 uMoonDir;
uniform float uMoonSize;
uniform vec3 uSunDisc;
uniform float uSunOn;
uniform float uTime;
uniform float uStars;
uniform float uAurora;
uniform float uStreaks;
uniform float uPastel;
uniform vec3 uFogColor;
uniform float uExposure;
uniform float uDirect;
out vec4 fragColor;
${COMMON}
float vnoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i), b = hash12(i + vec2(1, 0)), c = hash12(i + vec2(0, 1)), d = hash12(i + vec2(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec4 p = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(p.xyz / p.w - uCam);
  float y = dir.y;
  vec3 col = y > 0.0 ? mix(uSkyMid, uSkyTop, pow(clamp(y, 0.0, 1.0), 0.55)) : mix(uSkyMid, uSkyLow, clamp(-y * 4.0, 0.0, 1.0));
  col += uGlow * exp(-abs(y) * 9.0) * 0.35;
  if (uStars > 0.0 && y > -0.02) {
    vec3 g = dir * 210.0;
    vec3 cell = floor(g);
    float h = hash13(cell);
    if (h > 0.972) {
      vec3 c = cell + 0.5 + (vec3(hash13(cell + 1.3), hash13(cell + 2.1), hash13(cell + 3.7)) - 0.5) * 0.5;
      float d = length(g - c);
      float tw = 0.65 + 0.35 * sin(uTime * (1.0 + h * 3.0) + h * 80.0);
      float star = smoothstep(0.42, 0.0, d) * tw * smoothstep(-0.02, 0.2, y);
      vec3 sc = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), hash13(cell + 9.0));
      col += sc * star * uStars * (0.6 + 2.2 * pow(hash13(cell + 5.0), 6.0));
    }
  }
  if (uMoonSize > 0.0) {
    float md = dot(dir, normalize(uMoonDir));
    float disc = smoothstep(1.0 - 0.00045 * uMoonSize, 1.0 - 0.00032 * uMoonSize, md);
    float crater = 0.85 + 0.15 * vnoise(dir.xy * 900.0);
    col = mix(col, vec3(1.0, 0.98, 0.92) * 2.6 * crater, disc);
    col += vec3(0.55, 0.65, 0.85) * pow(max(md, 0.0), 600.0) * 0.9 + vec3(0.25, 0.32, 0.45) * pow(max(md, 0.0), 40.0) * 0.18;
  }
  if (uSunOn > 0.0) {
    float sd = max(dot(dir, normalize(uSunDisc)), 0.0);
    col += vec3(1.0, 0.72, 0.36) * pow(sd, 900.0) * 30.0 + vec3(1.0, 0.55, 0.25) * pow(sd, 12.0) * 0.6 + vec3(1.0, 0.45, 0.2) * pow(sd, 3.0) * 0.25;
  }
  if (uAurora > 0.0 && y > 0.02) {
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 18; i++) {
      float fi = float(i);
      float hgt = 0.8 + fi * 0.06;
      vec2 q = dir.xz / max(y, 0.04) * hgt;
      float t = uTime * 0.035;
      float band = fbm(vec2(q.x * 0.35 + t, q.y * 0.08 - t * 0.5) + fi * 0.03);
      float curtain = smoothstep(0.42, 0.75, band) * smoothstep(0.02, 0.2, y) * (1.0 - smoothstep(0.5, 0.95, y));
      vec3 ac = mix(vec3(0.18, 1.0, 0.62), vec3(0.62, 0.42, 1.0), fi / 18.0);
      acc += ac * curtain * (1.0 - fi / 20.0) * 0.07;
    }
    col += acc * uAurora * (0.8 + 0.2 * sin(uTime * 0.3));
  }
  if (uStreaks > 0.0 && y > 0.1) {
    float period = 6.5;
    float k = floor(uTime / period);
    float ph = fract(uTime / period) / 0.13;
    if (ph < 1.0) {
      vec3 s0 = normalize(vec3(hash12(vec2(k, 1.0)) - 0.5, 0.45 + 0.35 * hash12(vec2(k, 2.0)), hash12(vec2(k, 3.0)) - 0.5));
      vec3 s1 = normalize(s0 + vec3(0.18, -0.12, 0.1) * (hash12(vec2(k, 4.0)) > 0.5 ? 1.0 : -1.0));
      vec3 head = normalize(mix(s0, s1, ph));
      vec3 axis = normalize(cross(s0, s1));
      float off = abs(dot(dir, axis));
      float along = dot(dir - head, normalize(s1 - s0));
      float tail = smoothstep(-0.12, 0.0, along) * (1.0 - smoothstep(0.0, 0.004, along));
      col += vec3(0.85, 0.95, 1.0) * smoothstep(0.0018, 0.0, off) * tail * (1.0 - ph) * 2.5 * uStreaks;
    }
  }
  if (uPastel > 0.0) {
    float sp = step(0.994, hash13(floor(dir * 260.0))) * (0.5 + 0.5 * sin(uTime * 3.0 + hash13(floor(dir * 260.0)) * 50.0));
    col += vec3(1.0, 0.8, 0.95) * sp * smoothstep(0.0, 0.3, y) * uPastel;
  }
  col = mix(col, uFogColor, exp(-max(y + 0.02, 0.0) * 7.0) * 0.75);
  if (uDirect > 0.5) col = pow(aces(col * uExposure), vec3(1.0 / 2.2));
  fragColor = vec4(col, 1.0);
}`;

export const PARTICLE_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 aSeed;
uniform mat4 uViewProj;
uniform vec3 uCam;
uniform float uTime;
uniform int uType;
uniform vec3 uCenter;
uniform vec3 uVolume;
uniform float uSize;
uniform float uPointScale;
uniform float uSpeed;
uniform vec3 uColA;
uniform vec3 uColB;
uniform vec3 uColC;
uniform vec4 uEmit[8];
uniform int uEmitCount;
out vec4 vCol;
flat out int vType;
${COMMON}
void main() {
  vec3 p = vec3(0.0);
  float size = uSize;
  vec4 col = vec4(1.0);
  float t = uTime;
  if (uType == 0 || uType == 1) {
    float fall = t * uSpeed * (0.55 + 0.45 * aSeed.w);
    p = vec3((aSeed.x - 0.5) * uVolume.x, mod(aSeed.y * uVolume.y - fall, uVolume.y), (aSeed.z - 0.5) * uVolume.z);
    p.x += sin(t * 0.6 + aSeed.w * 31.0) * 0.35;
    p.z += cos(t * 0.5 + aSeed.x * 23.0) * 0.35;
    p += uCenter - vec3(0.0, 0.5, 0.0);
    size *= 0.45 + aSeed.w;
    col = vec4(uColA, 0.9);
  } else if (uType == 2) {
    float a = aSeed.x * 6.2831 + t * 0.02 * (aSeed.w - 0.5);
    float r = 2.8 + aSeed.y * 5.0;
    p = uCenter + vec3(cos(a) * r, 0.2 + aSeed.z * 3.4 + sin(t * 0.3 + aSeed.w * 9.0) * 0.15, sin(a) * r);
    size *= 0.5 + aSeed.w;
    vec3 c = aSeed.z < 0.33 ? uColA : (aSeed.z < 0.66 ? uColB : uColC);
    col = vec4(c, 0.16 + 0.1 * sin(t * 0.7 + aSeed.x * 20.0));
  } else if (uType == 3) {
    int e = int(floor(aSeed.x * float(uEmitCount)));
    vec4 em = uEmit[e];
    float life = fract(t * (0.35 + aSeed.w * 0.3) + aSeed.y);
    p = em.xyz + vec3((aSeed.z - 0.5) * em.w, life * (1.3 + aSeed.w), (aSeed.w - 0.5) * em.w * 0.5);
    p.x += sin(t * 3.0 + aSeed.y * 30.0) * 0.06 * life;
    size *= (1.0 - life) * (0.6 + aSeed.z);
    col = vec4(mix(uColA, uColB, life), (1.0 - life) * (0.7 + 0.3 * sin(t * 20.0 + aSeed.x * 40.0)));
  } else if (uType == 4) {
    int e = int(floor(aSeed.x * float(uEmitCount)));
    vec4 em = uEmit[e];
    float life = fract(t * 0.08 * (0.8 + aSeed.w * 0.4) + aSeed.y);
    p = em.xyz + vec3(sin(aSeed.z * 6.28 + t * 0.3) * life * 0.9 + life * life * 1.4, life * 4.5, cos(aSeed.z * 6.28) * life * 0.6);
    size *= 0.4 + life * 2.6;
    col = vec4(uColA, sin(life * 3.14159) * 0.22);
  } else if (uType == 5) {
    float y = 0.35 + aSeed.y * 1.95;
    float rr = 0.95 * (1.0 - y / 2.45) + 0.08 + aSeed.z * 0.18;
    float a = aSeed.x * 6.2831 + t * 0.05;
    p = vec3(cos(a) * rr, y + sin(t * 0.5 + aSeed.w * 10.0) * 0.03, sin(a) * rr);
    float tw = pow(max(0.0, sin(t * (1.5 + aSeed.w * 2.5) + aSeed.x * 40.0)), 12.0);
    size *= 0.6 + aSeed.w * 0.6;
    col = vec4(mix(uColA, uColB, aSeed.z), tw);
  } else if (uType == 6) {
    float a = aSeed.x * 6.2831 + t * 0.012 * (aSeed.w - 0.5);
    float r = 3.0 + aSeed.y * 12.0;
    p = vec3(cos(a) * r, 0.05 + aSeed.z * 0.5, sin(a) * r);
    size *= 0.6 + aSeed.w * 0.8;
    col = vec4(uColA, 0.05 + 0.04 * aSeed.w);
  }
  vec4 clip = uViewProj * vec4(p, 1.0);
  gl_Position = clip;
  gl_PointSize = clamp(size * uPointScale / max(clip.w, 0.05), 0.0, 256.0);
  vCol = col;
  vType = uType;
}`;

export const PARTICLE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec4 vCol;
flat in int vType;
out vec4 fragColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float a;
  if (vType == 2) a = smoothstep(1.0, 0.86, d) * (0.75 + 0.25 * smoothstep(0.6, 0.95, d));
  else if (vType == 4 || vType == 6) a = pow(1.0 - d, 1.6);
  else if (vType == 5) a = pow(1.0 - d, 3.0) + smoothstep(0.08, 0.0, abs(c.x)) * (1.0 - d) + smoothstep(0.08, 0.0, abs(c.y)) * (1.0 - d);
  else a = smoothstep(1.0, 0.25, d);
  fragColor = vec4(vCol.rgb, vCol.a * a);
}`;

export const BLOOM_DOWN_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uPrefilter;
out vec4 fragColor;
vec3 pre(vec3 c) {
  if (uPrefilter < 0.5) return c;
  float br = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.5;
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  float w = max(soft, br - uThreshold) / max(br, 1e-4);
  return min(c * w, vec3(64.0));
}
void main() {
  vec3 s = pre(texture(uSrc, vUV).rgb) * 4.0;
  s += pre(texture(uSrc, vUV + uTexel * vec2(-1.0, -1.0)).rgb);
  s += pre(texture(uSrc, vUV + uTexel * vec2(1.0, -1.0)).rgb);
  s += pre(texture(uSrc, vUV + uTexel * vec2(-1.0, 1.0)).rgb);
  s += pre(texture(uSrc, vUV + uTexel * vec2(1.0, 1.0)).rgb);
  fragColor = vec4(s / 8.0, 1.0);
}`;

export const BLOOM_UP_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
out vec4 fragColor;
void main() {
  vec3 s = texture(uSrc, vUV + uTexel * vec2(-2.0, 0.0)).rgb;
  s += texture(uSrc, vUV + uTexel * vec2(-1.0, 1.0)).rgb * 2.0;
  s += texture(uSrc, vUV + uTexel * vec2(0.0, 2.0)).rgb;
  s += texture(uSrc, vUV + uTexel * vec2(1.0, 1.0)).rgb * 2.0;
  s += texture(uSrc, vUV + uTexel * vec2(2.0, 0.0)).rgb;
  s += texture(uSrc, vUV + uTexel * vec2(1.0, -1.0)).rgb * 2.0;
  s += texture(uSrc, vUV + uTexel * vec2(0.0, -2.0)).rgb;
  s += texture(uSrc, vUV + uTexel * vec2(-1.0, -1.0)).rgb * 2.0;
  fragColor = vec4(s / 12.0, 1.0);
}`;

export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vUV;
uniform sampler2D uHdr;
uniform sampler2D uBloom;
uniform float uBloomStrength;
uniform float uExposure;
uniform float uVignette;
uniform float uTime;
uniform float uFade;
out vec4 fragColor;
${COMMON}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 c = texture(uHdr, vUV).rgb;
  c += texture(uBloom, vUV).rgb * uBloomStrength;
  c = aces(c * uExposure);
  vec2 q = vUV - 0.5;
  c *= 1.0 - dot(q, q) * uVignette;
  c = pow(c, vec3(1.0 / 2.2));
  c += (hash12(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) / 255.0;
  fragColor = vec4(c * uFade, 1.0);
}`;
