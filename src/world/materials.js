// Look of the paper city. One rule carries the honesty of the whole app:
//   solid ink = the map knows it,  dots = the map does not know it.

import * as THREE from 'three';

THREE.ColorManagement.enabled = false;

export const INK = {
  paper: '#fbfaf6', sky: '#dfe7f1', rule: '#bcd0ea', ink: '#1d3fa8', pencil: '#85858c', red: '#d42f2c',
  lit: '#ffffff', shade: '#cfd0d4', road: '#e6e5e2', lane: '#efeeea', kerb: '#b3b2b1', paint: '#ffffff',
  green: '#dcead0', wood: '#cde0bd', water: '#cbddf0', open: '#f0ead6',
  mark: '#ffe03a', markShade: '#e9b913', leaf: '#b7d29c', leafShade: '#82a667',
};
const rgb = (h) => new THREE.Color(h);

export const shared = {
  uPaper: { value: rgb(INK.paper) }, uFogNear: { value: 60 }, uFogFar: { value: 520 },
  uPx: { value: 1 }, uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0.62, 0.55, 0.56).normalize() },
  uFocus: { value: new THREE.Vector3(0, 0, 900) }, // x, z, radius of the part of the city that stands up
};

const FOG = /* glsl */`
  uniform vec3 uPaper; uniform float uFogNear, uFogFar;
  float grain() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5; }
  vec3 fog(vec3 c, float d) { float f = smoothstep(uFogNear, uFogFar, d); return mix(c, uPaper, f * (2.0 - f)) + grain() * 0.012; }
`;

// Pencil shading: slanted strokes on walls that face away from the sun.
const HATCH = /* glsl */`
  float stroke(vec2 p, float cell) { float q = (p.x + p.y * 0.62) / cell; float id = floor(q); float wob = fract(sin(id * 12.9898) * 43758.5453); return smoothstep(0.5, 0.08, abs(fract(q) - 0.5)) * (0.55 + 0.45 * wob); }
  float hatch(vec2 p, float px) {
    float f = max(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))) * px;
    float l = log2(max(f, 1e-3)), b = floor(l), t = l - b, c = exp2(b);
    return mix(stroke(p, c), stroke(p, c * 2.0), t);
  }
`;

// Pop-up book: buildings and trees stand up only near the reader.
const RISE = /* glsl */`
  uniform vec3 uFocus;
  float rise(vec2 p) { float t = clamp((uFocus.z - distance(p, uFocus.xy)) / (50.0 + uFocus.z * 0.3), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
`;

// Dots that stay fixed on the wall and keep about the same size on screen.
const DOTS = /* glsl */`
  float dot1(vec2 q) { q = mat2(0.7071, -0.7071, 0.7071, 0.7071) * q; q = fract(q) - 0.5; return length(q) * 1.4142; }
  float dots(vec2 p, float px) {
    vec2 f = vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))) * px;
    vec2 l = log2(max(f, vec2(1e-3))), b = floor(l), t = smoothstep(0.35, 0.65, l - b), c = exp2(b);
    float a = mix(dot1(p / c), dot1(p / vec2(c.x * 2.0, c.y)), t.x);
    float d = mix(dot1(p / vec2(c.x, c.y * 2.0)), dot1(p / (c * 2.0)), t.x);
    return mix(a, d, t.y);
  }
`;

// Walls. The first floor of any building is certain. Above that, a wall with no
// mapped height fades out in dots. Mapped floors get a line each.
export function wallMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      ...shared, uLit: { value: rgb(INK.lit) }, uShade: { value: rgb(INK.shade) }, uInk: { value: rgb(INK.pencil) },
      uMark: { value: rgb(INK.mark) }, uMarkShade: { value: rgb(INK.markShade) },
    },
    vertexShader: /* glsl */`
      attribute vec4 aWall; // metres along wall, wall length, top (0 = unknown), flags
      uniform vec3 uSun;
      varying vec4 vWall; varying float vH, vDist, vSun; varying vec3 vN; ${RISE}
      void main() {
        vWall = aWall; vH = position.y; vN = normal; vSun = dot(normal, uSun);
        vec4 m = modelViewMatrix * vec4(position.x, position.y * rise(position.xz), position.z, 1.0); vDist = length(m.xyz);
        gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uLit, uShade, uInk, uMark, uMarkShade; uniform float uPx;
      varying vec4 vWall; varying float vH, vDist, vSun; varying vec3 vN;
      ${FOG}${DOTS}${HATCH}
      void main() {
        float flags = floor(vWall.w + 0.5);
        bool mark = flags >= 8.0; if (mark) flags -= 8.0;
        bool floors = flags >= 4.0; if (floors) flags -= 4.0;
        bool edgeR = flags >= 2.0; if (edgeR) flags -= 2.0;
        bool edgeL = flags >= 1.0;
        bool roof = vN.y > 0.5;
        float top = vWall.z, tone = clamp(vSun * 0.62 + 0.52, 0.0, 1.0);
        vec3 c = mark ? mix(uMarkShade, uMark, tone) : mix(uShade, uLit, tone);
        if (top <= 0.0) {
          float keep = roof ? 0.42 : 1.0 - smoothstep(3.2, 9.6, vH);
          if (keep < 0.995 && dots(roof ? vWall.xy : vec2(vWall.x, vH), 5.0 * uPx) > keep * 1.02) discard;
        }
        float w = 0.55 * uPx, line = 0.0;
        if (!roof) {
          float du = max(fwidth(vWall.x), 1e-4), dv = max(fwidth(vH), 1e-4);
          float e = 1e3;
          if (edgeL) e = min(e, vWall.x / du);
          if (edgeR) e = min(e, (vWall.y - vWall.x) / du);
          line = (1.0 - smoothstep(w, w + 1.0, e)) * smoothstep(0.0, 6.0, vWall.y / du);
          if (top > 0.0) line = max(line, 1.0 - smoothstep(w, w + 1.0, (top - vH) / dv));
          if (floors) {
            float g = abs(fract(vH / 3.2 + 0.5) - 0.5) * 3.2 / dv;
            line = max(line, 0.38 * (1.0 - smoothstep(w, w + 1.0, g)) * smoothstep(3.0, 9.0, 3.2 / dv) * step(1.0, vH));
          }
          c *= 1.0 - 0.10 * exp(-vH * 0.9);
          c = mix(c, mark ? uMarkShade * 0.8 : uInk, hatch(vec2(vWall.x, vH), 5.5 * uPx) * (1.0 - tone) * 0.30);
        } else c = mark ? mix(c, uLit, 0.2) : mix(uShade, uLit, 0.45);
        c = mix(c, mark ? uMarkShade * 0.62 : uInk, line * 0.85);
        gl_FragColor = vec4(fog(c, vDist), 1.0);
      }`,
  });
}

// Flat paint on the ground. Painted in order, first to last, with no depth.
export function flat(color, order, extra = {}) {
  const m = new THREE.ShaderMaterial({
    depthTest: extra.depth || false, depthWrite: extra.depth || false, side: THREE.DoubleSide,
    transparent: Boolean(extra.dash || extra.alpha),
    polygonOffset: Boolean(extra.depth), polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: { ...shared, uColor: { value: rgb(color) }, uAlpha: { value: extra.alpha || 1 }, uInk: { value: rgb(extra.ink || INK.pencil) } },
    defines: { ...(extra.dash ? { DASH: extra.dash } : {}), ...(extra.hatch ? { HATCH: extra.hatch } : {}) },
    vertexShader: /* glsl */`
      varying float vDist, vS; varying vec2 vXZ;
      #ifdef DASH
        attribute float aS;
      #endif
      void main() {
        #ifdef DASH
          vS = aS;
        #endif
        vXZ = position.xz;
        vec4 m = modelViewMatrix * vec4(position, 1.0); vDist = length(m.xyz); gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor, uInk; uniform float uAlpha, uPx; varying float vDist, vS; varying vec2 vXZ; ${FOG}
      void main() {
        vec3 c = uColor; float a = uAlpha;
        #ifdef DASH
          float g = fract(vS / 9.0); a *= smoothstep(0.0, 0.02, g) * (1.0 - smoothstep(0.32, 0.34, g)) * (1.0 - smoothstep(60.0, 190.0, vDist));
        #endif
        #ifdef HATCH
          float h = (vXZ.x + vXZ.y) / float(HATCH), w = fwidth(h);
          float k = 1.0 - smoothstep(0.6, 1.4, abs(fract(h) - 0.5) / max(w, 1e-4) / uPx);
          c = mix(c, uInk, k * 0.35 * (1.0 - smoothstep(0.12, 0.35, w)));
        #endif
        gl_FragColor = vec4(fog(c, vDist), a);
      }`,
  });
  m.userData.order = order;
  return m;
}

// A line on the road. style 0 = pen (ink or red), 1 = highlighter.
// uFrom..uTo is the part that is already written. Far lines are drawn wider so
// that the route stays visible from the air.
export function penMaterial(color = INK.ink, style = 0) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide,
    uniforms: { ...shared, uColor: { value: rgb(color) }, uFrom: { value: 0 }, uTo: { value: 1e9 }, uAlpha: { value: 1 }, uMin: { value: style ? 0.0085 : 0.0042 } },
    defines: style ? { HIGHLIGHT: 1 } : {},
    vertexShader: /* glsl */`
      attribute vec4 aPen; // metres along, side, out x, out z
      uniform float uMin; varying float vS, vSide, vDist;
      void main() {
        vS = aPen.x; vSide = aPen.y;
        float d = length((modelViewMatrix * vec4(position, 1.0)).xyz);
        vec3 p = position + vec3(aPen.z, 0.0, aPen.w) * max(0.0, min(d, 1200.0) * uMin - 0.9);
        vec4 m = modelViewMatrix * vec4(p, 1.0); vDist = length(m.xyz); gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uFrom, uTo, uAlpha; varying float vS, vSide, vDist; ${FOG}
      float wob(float s) { return sin(s * 0.31) * 0.6 + sin(s * 0.83 + 1.7) * 0.4; }
      void main() {
        if (vS < uFrom || vS > uTo) discard;
        float e = abs(vSide), aa = fwidth(e) * 1.3, near = smoothstep(3.0, 8.0, vDist);
        #ifdef HIGHLIGHT
          float a = (1.0 - smoothstep(0.98 - aa, 0.98, e)) * uAlpha * 0.86 * near;
          float streak = 0.5 + 0.5 * sin(vSide * 9.0 + sin(vS * 0.05) * 2.0);
          gl_FragColor = vec4(uColor * (0.955 + 0.045 * streak - 0.07 * smoothstep(0.80, 0.97, e)), a);
        #else
          float w = 0.92 + 0.05 * wob(vS);
          float a = uAlpha * (1.0 - smoothstep(w - aa, w, e)) * smoothstep(uFrom, uFrom + 4.0, vS) * near;
          float pool = smoothstep(0.35, 0.9, e) * 0.14 + smoothstep(9.0, 0.0, uTo - vS) * 0.22;
          vec3 c = uColor * (1.05 - pool);
          gl_FragColor = vec4(mix(fog(c, vDist), c, 0.7), a);
        #endif
      }`,
  });
}

export function treeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uLit: { value: rgb(INK.leaf) }, uShade: { value: rgb(INK.leafShade) } },
    vertexShader: /* glsl */`
      uniform vec3 uSun; varying float vSun, vDist; varying vec3 vP; ${RISE}
      void main() {
        vec4 w = instanceMatrix * vec4(position, 1.0); vP = w.xyz; w.y *= rise(w.xz);
        vSun = dot(normalize(mat3(instanceMatrix) * normal), uSun);
        vec4 m = modelViewMatrix * w; vDist = length(m.xyz); gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uLit, uShade; varying float vSun, vDist; varying vec3 vP; ${FOG}
      void main() { gl_FragColor = vec4(fog(mix(uShade, uLit, smoothstep(-0.35, 0.55, vSun)), vDist), 1.0); }`,
  });
}

export function solidMaterial(color) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared, uColor: { value: rgb(color) } },
    vertexShader: /* glsl */`
      uniform vec3 uSun; varying float vDist, vSun; ${RISE}
      void main() {
        #ifdef USE_INSTANCING
          vec4 w = instanceMatrix * vec4(position, 1.0); w.y *= rise(w.xz);
        #else
          vec4 w = vec4(position, 1.0);
        #endif
        vec4 m = modelViewMatrix * w; vSun = dot(normal, uSun); vDist = length(m.xyz); gl_Position = projectionMatrix * m; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; varying float vDist, vSun; ${FOG}
      void main() { gl_FragColor = vec4(fog(uColor * (0.84 + 0.16 * clamp(vSun + 0.4, 0.0, 1.0)), vDist), 1.0); }`,
  });
}

// Something that must exist (a flyover needs pillars) but whose position is
// not on the map: drawn in dots only.
export function guessMaterial(color) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared, uColor: { value: rgb(color) } },
    vertexShader: /* glsl */`
      varying float vDist; varying vec2 vUv2;
      void main() { vUv2 = vec2(uv.x * 4.0, position.y); vec4 m = modelViewMatrix * vec4(position, 1.0); vDist = length(m.xyz); gl_Position = projectionMatrix * m; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uPx; varying float vDist; varying vec2 vUv2; ${FOG}${DOTS}
      void main() { if (dots(vUv2, 5.0 * uPx) > 0.5) discard; gl_FragColor = vec4(fog(uColor, vDist), 1.0); }`,
  });
}

// The sky is the ruled page of a school notebook.
export function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false,
    uniforms: { uPaper: shared.uPaper, uSky: { value: rgb(INK.sky) }, uRule: { value: rgb(INK.rule) } },
    vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      uniform vec3 uPaper, uSky, uRule; varying vec3 vP;
      float grain() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5; }
      void main() {
        float h = normalize(vP).y, r = asin(clamp(h, -1.0, 1.0)) * 57.29578 / 4.4, w = fwidth(r);
        vec3 c = mix(uPaper, uSky, smoothstep(0.0, 0.7, h));
        float line = 1.0 - smoothstep(0.5, 1.3, abs(fract(r + 0.5) - 0.5) / w);
        c = mix(c, uRule, line * smoothstep(0.03, 0.12, h) * 0.62);
        gl_FragColor = vec4(c + grain() * 0.015, 1.0);
      }`,
  });
}
