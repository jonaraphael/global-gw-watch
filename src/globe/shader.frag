#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform usampler2D uCoverage;
uniform sampler2D uLand;
uniform vec2 uViewport;
uniform float uRadius;
uniform vec2 uCenter;
uniform uint uMask;
uniform uint uPreview;
uniform bool uSingle;
uniform bool uUnwatched;
out vec4 pixel;

const float PI = 3.141592653589793;
const vec3 ocean = vec3(12, 20, 36) / 255.0;
const vec3 land = vec3(26, 39, 64) / 255.0;
const vec3 ramp[6] = vec3[6](
  vec3(104, 145, 225), vec3(125, 166, 238), vec3(146, 184, 248),
  vec3(169, 201, 255), vec3(192, 218, 255), vec3(228, 237, 255)
);

uint popcount(uint bits) {
  bits -= (bits >> 1u) & 0x55555555u;
  bits = (bits & 0x33333333u) + ((bits >> 2u) & 0x33333333u);
  return (((bits + (bits >> 4u)) & 0x0f0f0f0fu) * 0x01010101u) >> 24u;
}

void main() {
  vec2 p = (gl_FragCoord.xy - uViewport * 0.5) / uRadius;
  float distance2 = dot(p, p);
  if (distance2 >= 1.0) {
    pixel = vec4(0.0);
    return;
  }
  float z = sqrt(1.0 - distance2);
  float s = sin(uCenter.y), c = cos(uCenter.y);
  float lat = asin(clamp(p.y * c + z * s, -1.0, 1.0));
  float lon = mod(uCenter.x + atan(p.x, z * c - p.y * s) + PI, 2.0 * PI) - PI;
  vec2 cell = vec2((lon + PI) / (2.0 * PI), (PI * 0.5 - lat) / PI);
  ivec2 index = clamp(ivec2(floor(cell * vec2(1440, 720))), ivec2(0), ivec2(1439, 719));
  uint bits = texelFetch(uCoverage, index, 0).r;
  vec3 color = mix(ocean, land, texelFetch(uLand, index, 0).r);
  uint count = popcount(bits & uMask);
  if (uUnwatched) {
    if (count == 0u) color = mix(color, vec3(255, 180, 84) / 255.0, 0.66);
  } else if (count > 0u) {
    color = ramp[min(count, 6u) - 1u] / 255.0;
  }
  float shaded = 0.74 + 0.26 * clamp(dot(vec3(p, z), normalize(vec3(-0.35, 0.55, 1.0))), 0.0, 1.0);
  vec3 rim = vec3(0.24, 0.46, 0.67) * pow(1.0 - z, 3.0) * 0.45;
  color = color * shaded + rim;
  if (uSingle && count > 0u) color = vec3(100, 237, 255) / 255.0;
  if ((bits & uPreview) != 0u) color = vec3(250, 143, 212) / 255.0;
  pixel = vec4(color, clamp((1.0 - sqrt(distance2)) * uRadius, 0.0, 1.0));
}
