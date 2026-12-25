/* ==========================================================================
   orbs.js · 共享 3D 小球层
   - WebGL 着色器小球：01 玻璃 / 02 哑光黑+朱红内核 / 04 液态极光 / 07 珍珠 / 09 等离子 / 10 日食金环
   - Canvas 2D 3D 小球：03 字符画 / 05 雷达全息 / 06 琥珀线框 / 08 霓虹原子
   - 对话页小头像：data-orb-mini="NN"，统一走 WebGL（03/05/06/08 用经纬线全息球 + 各版配色）
   - 通用效果：3D 环绕轨道 + 卫星、声波涟漪、语音呼吸、AI 浏览器弹窗时进入「忙碌」态、鼠标悬停倾斜、点击爆发
   - WebGL 不可用 / 上下文丢失时：保留原 CSS 小球作兜底
   ========================================================================== */
(function () {
  'use strict';

  var TAU = Math.PI * 2;
  var F = 4; // 2D 渲染器的透视焦距（单位：球半径）

  /* ------------------------------------------------------------------ 着色器 */
  var VERT = 'attribute vec2 a_pos;void main(){gl_Position=vec4(a_pos,0.0,1.0);}';

  var FRAG = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'uniform vec2 u_res;',
    'uniform float u_host;',
    'uniform float u_time;',
    'uniform float u_style;',
    'uniform float u_energy;',
    'uniform float u_voice;',
    'uniform float u_burst;',
    'uniform float u_mini;',
    'uniform float u_light;',
    'uniform vec2 u_tilt;',
    'uniform vec3 u_c1;',
    'uniform vec3 u_c2;',
    '#define PI 3.14159265',
    '#define TAU 6.2831853',
    'const float RS = 1.0;',   // 球半径（世界单位）
    'const float FOC = 3.18;', // 焦距：让球在屏幕上占宿主半径的 0.82
    'const float RP = 0.82;',  // 球的屏幕半径

    'float hash31(vec3 p3){ p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }',
    'float vnoise(vec3 x){',
    '  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);',
    '  float a = hash31(i);',
    '  float b = hash31(i + vec3(1.0, 0.0, 0.0));',
    '  float c = hash31(i + vec3(0.0, 1.0, 0.0));',
    '  float d = hash31(i + vec3(1.0, 1.0, 0.0));',
    '  float e = hash31(i + vec3(0.0, 0.0, 1.0));',
    '  float g = hash31(i + vec3(1.0, 0.0, 1.0));',
    '  float h = hash31(i + vec3(0.0, 1.0, 1.0));',
    '  float k = hash31(i + vec3(1.0, 1.0, 1.0));',
    '  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);',
    '}',
    'float fbm(vec3 p){',
    '  float s = 0.0; float a = 0.5;',
    '  for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }',
    '  return s;',
    '}',
    'mat2 rot(float a){ float c = cos(a); float s = sin(a); return mat2(c, -s, s, c); }',

    // 预乘 alpha 累加器
    'vec3 acc; float accA;',
    'void over(vec3 c, float a){ acc = acc * (1.0 - a) + c * a; accA = accA * (1.0 - a) + a; }',
    'void fx(vec3 c, float a){ if (u_light > 0.5) over(c, a); else acc += c * a; }',

    // 04 液态极光：带位移的球体 SDF
    'float map(vec3 q){',
    '  vec3 d = normalize(q);',
    '  float w = fbm(d * 1.15 + vec3(0.0, u_time * 0.22, u_time * 0.16));',
    '  float disp = (w - 0.5) * 0.36 + 0.05 * sin(d.y * 3.0 + u_time * 1.1) + 0.05 * u_voice * sin(d.x * 5.0 + u_time * 4.0);',
    '  return length(q) - (0.96 + disp);',
    '}',

    // 平面上的圆环：返回强度，front 标记是否在球前
    'float ring(vec3 ro, vec3 rd, vec3 n, float r0, float w, float ts, float dashes, float speed, float seed, float dust, out float front){',
    '  front = 1.0;',
    '  float dn = dot(rd, n);',
    '  if (abs(dn) < 0.0001) return 0.0;',
    '  float tp = -dot(ro, n) / dn;',
    '  if (tp < 0.0) return 0.0;',
    '  vec3 q = ro + tp * rd;',
    '  float d = abs(length(q) - r0);',
    '  vec3 u = normalize(cross(n, vec3(0.0, 1.0, 0.001)));',
    '  vec3 v = cross(n, u);',
    '  float ang = atan(dot(q, v), dot(q, u));',
    '  float m = 1.0;',
    '  if (dashes > 0.0) m = smoothstep(0.30, 0.42, abs(fract(ang / TAU * dashes + u_time * speed + seed) * 2.0 - 1.0));',
    '  if (dust > 0.0) m *= 0.25 + 0.75 * vnoise(vec3(cos(ang), sin(ang), seed) * 3.5 + u_time * 0.15);',
    '  if (ts > 0.0 && tp > ts) front = 0.0;',
    '  return ((1.0 - smoothstep(0.0, w, d)) + 0.32 * exp(-d * d / (w * w * 16.0))) * m;',
    '}',

    // 轨道上的小卫星
    'float sat(vec3 ro, vec3 rd, vec3 pos, float sz, float ts){',
    '  vec3 oc = pos - ro;',
    '  float tc = dot(oc, rd);',
    '  float d = length(oc - rd * tc);',
    '  if (ts > 0.0 && tc > ts) return 0.0;',
    '  return (1.0 - smoothstep(sz * 0.55, sz, d)) + 0.55 * exp(-d * d / (sz * sz * 7.0));',
    '}',

    'void main(){',
    '  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_host;',
    '  float t = u_time;',
    '  int style = int(u_style + 0.5);',
    '  vec3 ro = vec3(0.0, 0.0, 4.0);',
    '  vec3 rd = normalize(vec3(p, -FOC));',
    '  float sil = length(p);',
    '  float act = clamp(u_energy * 0.55 + u_voice * 0.55 + u_burst, 0.0, 1.5);',
    '  vec3 L = normalize(vec3(-0.45, 0.72, 0.62));',
    '  vec3 v = -rd;',

    // ---- 求交 ----
    '  float b = dot(ro, rd); float c = dot(ro, ro) - RS * RS; float h = b * b - c;',
    '  float ts = -1.0; vec3 n = vec3(0.0, 0.0, 1.0); vec3 sp = vec3(0.0); float edge = 1.0;',
    '  if (style == 2){',
    '    float bb = dot(ro, rd); float cc = dot(ro, ro) - 1.96; float hh = bb * bb - cc;',
    '    if (hh > 0.0){',
    '      float tt = -bb - sqrt(hh); bool hit = false; float dmin = 1.0;',
    '      for (int i = 0; i < 30; i++){',
    '        float d = map(ro + rd * tt);',
    '        dmin = min(dmin, d);',
    '        if (d < 0.002){ hit = true; break; }',
    '        tt += d * 0.75;',
    '        if (tt > 5.6) break;',
    '      }',
    '      if (hit || dmin < 0.014){',
    '        ts = tt; sp = ro + rd * ts; vec2 e = vec2(0.012, 0.0);',
    '        n = normalize(vec3(map(sp + e.xyy) - map(sp - e.xyy), map(sp + e.yxy) - map(sp - e.yxy), map(sp + e.yyx) - map(sp - e.yyx)));',
    '        if (!hit) edge = 1.0 - dmin / 0.014;',
    '      }',
    '    }',
    '  } else if (h > 0.0){',
    '    ts = -b - sqrt(h); sp = ro + rd * ts; n = normalize(sp);',
    '    edge = smoothstep(0.0, 0.024, h);',
    '  }',

    // ---- 球体着色 ----
    '  vec3 col = vec3(0.0); float alpha = 0.0;',
    '  vec3 ice = vec3(0.56, 0.83, 1.0);',
    '  vec3 red = vec3(1.0, 0.29, 0.11);',
    '  vec3 lime = vec3(0.78, 1.0, 0.30);',
    '  vec3 gold = vec3(0.79, 0.64, 0.36);',
    '  if (ts > 0.0){',
    '    float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);',
    '    float diff = clamp(dot(n, L), 0.0, 1.0);',
    '    float spec = pow(max(dot(reflect(-L, n), v), 0.0), 70.0);',
    '    alpha = 1.0;',
    '    if (style == 0){', // 01 黑曜玻璃：深色玻璃 + 冷光内核 + 菲涅尔边缘
    '      vec3 rr = refract(rd, n, 0.72);',
    '      float inner = fbm(rr * 2.1 + n * 1.4 + vec3(0.0, t * 0.16, 0.0));',
    '      float veins = smoothstep(0.48, 0.78, fbm(n * 3.0 + rr * 1.6 - vec3(t * 0.1)));',
    '      col = mix(vec3(0.015, 0.03, 0.055), vec3(0.07, 0.13, 0.23), inner);',
    '      float coreD = length(p - vec2(-0.06, 0.05));',
    '      col += ice * exp(-coreD * coreD / (0.06 + 0.05 * act)) * (0.75 + 0.5 * u_voice);',
    '      col += ice * veins * 0.22;',
    '      col += ice * fres * 1.15;',
    '      vec3 rf = reflect(rd, n);',
    '      float streak = smoothstep(0.52, 0.9, fbm(rf * vec3(1.1, 3.6, 1.1) + vec3(t * 0.22, 0.0, 0.0)));',
    '      col += vec3(0.88, 0.95, 1.0) * streak * 0.5;',
    '      col += vec3(1.0) * spec * 1.1;',
    '      col *= mix(0.5, 1.0, smoothstep(-1.0, 0.5, n.y));',
    '    } else if (style == 1){', // 02 瑞士白纸：哑光黑球 + 朱红内核
    '      float d2 = clamp(dot(n, L) * 0.5 + 0.5, 0.0, 1.0);',
    '      col = mix(vec3(0.02), vec3(0.115), d2 * d2);',
    '      float hair = 1.0 - smoothstep(0.0, 0.011, abs(sil - 0.58));',
    '      col = mix(col, vec3(1.0), hair * 0.24);',
    '      float cr = 0.15 + 0.05 * sin(t * 2.6) * (0.4 + 0.6 * u_voice) + 0.12 * u_burst;',
    '      float core = 1.0 - smoothstep(cr - 0.012, cr, sil);',
    '      col = mix(col, red, core);',
    '      col += red * exp(-sil * sil / (cr * cr * 5.0)) * 0.42 * (1.0 - core);',
    '    } else if (style == 2){', // 04 极光流体
    '      vec3 wq = n + 0.32 * vec3(fbm(n * 1.6 + vec3(t * 0.10, 0.0, 0.0)), fbm(n * 1.6 + vec3(7.3, -t * 0.12, 0.0)), fbm(n * 1.6 + vec3(3.1, 0.0, t * 0.08)));',
    '      float f1 = fbm(wq * 1.05 + vec3(0.0, t * 0.06, 0.0));',
    '      vec3 c = mix(vec3(0.10, 0.80, 0.92), vec3(0.47, 0.34, 1.0), smoothstep(0.32, 0.52, f1));',
    '      c = mix(c, vec3(0.95, 0.42, 0.70), smoothstep(0.48, 0.68, f1));',
    '      c = mix(c, vec3(0.98, 0.58, 0.26), smoothstep(0.64, 0.86, f1));',
    '      col = c * (0.42 + 0.58 * diff);',
    '      col += mix(c, vec3(1.0), 0.45) * fres * 0.9;',
    '      col += vec3(1.0) * pow(max(dot(n, normalize(vec3(-0.35, 0.55, 0.75))), 0.0), 24.0) * 0.28;',
    '      col += c * pow(max(dot(n, normalize(vec3(0.55, -0.55, 0.35))), 0.0), 3.0) * 0.35;',
    '      col += vec3(1.0) * spec * 1.1;',
    '      col = mix(col, col * 1.2 + 0.05, u_voice * 0.4);',
    '    } else if (style == 3){', // 07 北欧冷雾：珍珠
    '      col = mix(vec3(0.72, 0.79, 0.92), vec3(0.97, 0.98, 1.0), smoothstep(-0.7, 0.85, n.y));',
    '      vec3 irid = 0.5 + 0.5 * cos(TAU * (fres * 1.15 + vec3(0.0, 0.33, 0.67) + 0.18 * fbm(n * 2.0 + t * 0.12)));',
    '      col = mix(col, irid, 0.34 * smoothstep(0.05, 0.9, fres));',
    '      float coreD = length(p - vec2(-0.05, 0.06));',
    '      vec3 cc = mix(vec3(0.48, 0.66, 1.0), vec3(0.72, 0.64, 1.0), 0.5 + 0.5 * sin(t * 0.5));',
    '      cc = mix(cc, vec3(0.56, 0.89, 0.85), smoothstep(0.35, 0.75, fbm(n * 2.0 + t * 0.2)));',
    '      col = mix(col, cc, exp(-coreD * coreD / 0.17) * (0.72 + 0.25 * u_voice));',
    '      col = mix(col, vec3(0.60, 0.69, 0.86), fres * 0.55);', // 浅底上需要一圈冷灰边缘才立得住
    '      col *= mix(0.82, 1.0, smoothstep(-1.0, 0.4, n.y));',
    '      col += vec3(1.0) * spec * 0.85;',
    '      col += vec3(1.0) * pow(max(dot(n, normalize(vec3(-0.4, 0.6, 0.7))), 0.0), 14.0) * 0.35;',
    '    } else if (style == 4){', // 09 便当盒：荧光绿等离子
    '      vec3 q = n; q.xz = rot(t * 0.45) * q.xz;',
    '      float pl = fbm(q * 2.3 + vec3(0.0, t * 0.5, -t * 0.3));',
    '      float fil = pow(1.0 - abs(fbm(q * 4.2 + vec3(t * 0.8)) * 2.0 - 1.0), 5.0);',
    '      col = mix(vec3(0.015, 0.06, 0.01), vec3(0.22, 0.52, 0.07), pl);',
    '      col += lime * fil * (1.1 + 1.6 * act);',
    '      col += lime * fres * 1.25;',
    '      col += vec3(0.95, 1.0, 0.78) * exp(-sil * sil / 0.11) * (0.55 + 0.5 * act);',
    '      col += vec3(1.0) * spec * 0.9;',
    '      col *= 0.92 + 0.08 * sin(t * 23.0) * sin(t * 7.3);',
    '    } else if (style == 5){', // 10 墨金：日食
    '      float side = smoothstep(-0.25, 1.0, dot(n, normalize(vec3(0.78, 0.52, 0.18))));',
    '      col = vec3(0.014, 0.012, 0.010);',
    '      col += gold * fres * (0.18 + 1.35 * side);',
    '      col += vec3(1.0, 0.93, 0.77) * pow(fres, 5.0) * side * 1.4;',
    '    } else {', // 6 经纬线全息球（对话页小头像：03 / 05 / 06 / 08）
    '      vec3 q = n; q.xz = rot(t * 0.4 + u_tilt.x * 0.8) * q.xz; q.yz = rot(0.35 + u_tilt.y * 0.5) * q.yz;',
    '      float lat = asin(clamp(q.y, -1.0, 1.0));',
    '      float lon = atan(q.z, q.x);',
    '      float dl = abs(fract(lat / PI * 6.0) - 0.5);',
    '      float dm = abs(fract(lon / TAU * 12.0) - 0.5);',
    '      float lines = 1.0 - smoothstep(0.02, 0.075, min(dl, dm));',
    '      float scan = exp(-pow((lat - sin(t * 0.9) * 1.3) / 0.12, 2.0));',
    '      col = u_c1 * (0.10 + lines * 0.95 + scan * 0.5) + u_c2 * fres * 1.2 + vec3(1.0) * spec * 0.7;',
    '      alpha = clamp(0.32 + lines * 0.6 + fres * 0.7 + scan * 0.2, 0.0, 1.0);',
    '    }',
    '  }',

    // ---- 轨道 ----
    '  vec3 nA = normalize(vec3(0.18 + 0.16 * sin(t * 0.31) + u_tilt.x * 0.4, 1.0, 0.42 + 0.12 * cos(t * 0.27) + u_tilt.y * 0.4));',
    '  vec3 nB = normalize(vec3(-0.62 + u_tilt.x * 0.3, 0.78, -0.28 + u_tilt.y * 0.3));',
    '  vec3 nC = normalize(vec3(0.10 + 0.05 * sin(t * 0.2), 1.0, 0.24 + u_tilt.y * 0.3));',
    '  float fA; float fB; float fC;',
    '  float IA = ring(ro, rd, nA, 1.24, 0.014, ts, 0.0, 0.0, 0.0, 0.0, fA);',
    '  float IB = ring(ro, rd, nB, 1.42, 0.011, ts, 28.0, 0.04, 0.3, 0.0, fB);',
    '  float IC = ring(ro, rd, nC, 1.62, 0.075, ts, 0.0, 0.0, 0.7, 1.0, fC);',
    '  vec3 uA = normalize(cross(nA, vec3(0.0, 1.0, 0.001))); vec3 vA = cross(nA, uA);',
    '  vec3 uB = normalize(cross(nB, vec3(0.0, 1.0, 0.001))); vec3 vB = cross(nB, uB);',
    '  float aA = t * (0.55 + 0.6 * u_energy) + 1.0;',
    '  float aB = -t * (0.42 + 0.5 * u_energy) + 2.4;',
    '  float SA = sat(ro, rd, 1.24 * (cos(aA) * uA + sin(aA) * vA), 0.05, ts);',
    '  float SB = sat(ro, rd, 1.42 * (cos(aB) * uB + sin(aB) * vB), 0.042, ts);',
    '  float wA = 0.0; float wB = 0.0; float wC = 0.0; float wS = 0.0;',
    '  vec3 cA = ice; vec3 cB = ice; vec3 cS = ice; vec3 cR = ice; float wR = 0.8;',
    '  if (style == 0){ wA = 0.55; wB = 0.35; wS = 1.0; }',
    '  else if (style == 1){ wA = 0.9; wS = 1.0; cA = mix(vec3(0.07), vec3(1.0), 1.0 - smoothstep(RP - 0.02, RP + 0.02, sil)); cS = red; cR = red; wR = 0.55; }',
    '  else if (style == 2){ wA = 0.5; wB = 0.4; wS = 0.9; cA = vec3(0.13, 0.83, 0.93); cB = vec3(0.96, 0.45, 0.71); cS = vec3(1.0); cR = vec3(0.62, 0.5, 1.0); }',
    '  else if (style == 3){ wA = 0.55; wS = 0.9; cA = vec3(0.30, 0.42, 0.66); cS = vec3(0.30, 0.49, 1.0); cR = vec3(0.30, 0.45, 0.85); wR = 0.5; }',
    '  else if (style == 4){ wA = 0.6; wB = 0.45; wS = 1.0; cR = lime; }',
    '  else if (style == 5){ wC = 1.0; cR = gold; wR = 0.45; }',
    '  else { cR = u_c1; wR = 0.6; }',
    '  if (u_mini > 0.5){ wA = 0.0; wB = 0.0; wC = 0.0; wS = 0.0; wR = 0.0; }',

    // ---- 光晕 / 投影（在球体之下）----
    '  float hd = max(sil - RP, 0.0);',
    '  if (style == 0) fx(ice, exp(-hd * 3.2) * (0.20 + 0.22 * act));',
    '  else if (style == 1) over(vec3(0.07), exp(-(pow(p.x / 0.8, 2.0) + pow((p.y + 0.95) / 0.12, 2.0))) * 0.12);',
    '  else if (style == 2) fx(vec3(0.49, 0.36, 1.0), exp(-hd * 2.8) * (0.26 + 0.2 * act));',
    '  else if (style == 3) over(vec3(0.22, 0.32, 0.52), exp(-(pow(p.x / 0.85, 2.0) + pow((p.y + 0.98) / 0.16, 2.0))) * 0.30 + exp(-hd * 4.0) * 0.10);',
    '  else if (style == 4) fx(lime, exp(-hd * 3.0) * (0.22 + 0.25 * act));',
    '  else if (style == 5){',
    '    float side2 = smoothstep(-0.35, 1.0, dot(normalize(p + 0.0001), normalize(vec2(0.78, 0.52))));',
    '    float cor = exp(-pow((sil - RP) / 0.045, 2.0)) * (0.3 + 1.2 * side2) + exp(-hd * 3.6) * 0.2 * (0.4 + side2);',
    '    fx(gold, cor * (0.85 + 0.3 * act));',
    '  } else fx(u_c1, exp(-hd * 3.5) * 0.25);',

    // ---- 轨道后半 ----
    '  if (fA < 0.5) fx(cA, IA * wA);',
    '  if (fB < 0.5) fx(cB, IB * wB);',
    '  if (fC < 0.5) fx(gold, IC * wC);',

    // ---- 球体 ----
    '  if (ts > 0.0) over(col, alpha * edge);',

    // ---- 轨道前半 + 卫星 ----
    '  if (fA > 0.5) fx(cA, IA * wA);',
    '  if (fB > 0.5) fx(cB, IB * wB);',
    '  if (fC > 0.5) fx(gold, IC * wC);',
    '  fx(cS, SA * wS);',
    '  fx(cS, SB * wS * 0.8);',

    // ---- 声波涟漪 ----
    '  if (u_mini < 0.5){',
    '    for (int i = 0; i < 3; i++){',
    '      float ph = fract(t * 0.21 + float(i) / 3.0);',
    '      float rr = RP + 0.05 + ph * 0.44;',
    '      float w = 0.008 + ph * 0.014;',
    '      float I = (1.0 - smoothstep(0.0, w, abs(sil - rr))) * (1.0 - ph) * (1.0 - ph) * (0.35 + 0.65 * act);',
    '      fx(cR, I * wR);',
    '    }',
    '  }',

    '  gl_FragColor = vec4(acc, accA);',
    '}'
  ].join('\n');

  /* ------------------------------------------------------------------ WebGL */
  var UNIFORMS = ['u_res', 'u_host', 'u_time', 'u_style', 'u_energy', 'u_voice', 'u_burst', 'u_mini', 'u_light', 'u_tilt', 'u_c1', 'u_c2'];

  function createGL(canvas) {
    var opts = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' };
    var gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) return null;
    function compile(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error('[orb] 着色器编译失败：' + gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    }
    var vs = compile(gl.VERTEX_SHADER, VERT);
    var fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return null;
    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('[orb] 着色器链接失败：' + gl.getProgramInfoLog(prog));
      return null;
    }
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    var U = {};
    UNIFORMS.forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });
    return { gl: gl, U: U };
  }

  function drawGL(inst) {
    var g = inst.gl, gl = g.gl, U = g.U, c = inst.cfg.gl;
    gl.viewport(0, 0, inst.cw, inst.ch);
    gl.uniform2f(U.u_res, inst.cw, inst.ch);
    gl.uniform1f(U.u_host, inst.hostR * inst.dpr); // p 的单位 = 宿主半径；画布边缘 = scale 倍
    gl.uniform1f(U.u_time, inst.t);
    gl.uniform1f(U.u_style, c.style);
    gl.uniform1f(U.u_energy, inst.energy);
    gl.uniform1f(U.u_voice, inst.voice);
    gl.uniform1f(U.u_burst, inst.burst);
    gl.uniform1f(U.u_mini, inst.mini ? 1 : 0);
    gl.uniform1f(U.u_light, c.light ? 1 : 0);
    gl.uniform2f(U.u_tilt, inst.tilt.x, inst.tilt.y);
    gl.uniform3f(U.u_c1, c.c1 ? c.c1[0] : 1, c.c1 ? c.c1[1] : 1, c.c1 ? c.c1[2] : 1);
    gl.uniform3f(U.u_c2, c.c2 ? c.c2[0] : 1, c.c2 ? c.c2[1] : 1, c.c2 ? c.c2[2] : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ------------------------------------------------------------------ 2D 3D 工具 */
  function proj(x, y, z, yaw, pitch) {
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    var x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
    var y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    var k = F / (F - z2);
    return [x1 * k, -y2 * k, z2];
  }

  function sph(lat, lon, yaw, pitch) {
    var la = lat * Math.PI / 180, lo = lon * Math.PI / 180;
    return proj(Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo), yaw, pitch);
  }

  function globe(latStep, lonStep, yaw, pitch) {
    var out = [], lat, lon, pts, i;
    for (lat = -90 + latStep; lat <= 90 - latStep + 0.01; lat += latStep) {
      pts = [];
      for (lon = 0; lon <= 360; lon += 6) pts.push(sph(lat, lon, yaw, pitch));
      out.push({ pts: pts, lat: lat, lon: -1 });
    }
    for (lon = 0; lon < 360; lon += lonStep) {
      pts = [];
      for (lat = -90; lat <= 90; lat += 6) pts.push(sph(lat, lon, yaw, pitch));
      out.push({ pts: pts, lat: 999, lon: lon });
    }
    return out;
  }

  // 按 z 前后分两遍描线
  function strokeSegs(ctx, cx, cy, r, segs, front, test) {
    ctx.beginPath();
    for (var s = 0; s < segs.length; s++) {
      var sg = segs[s];
      if (test && !test(sg)) continue;
      var p = sg.pts;
      for (var i = 0; i < p.length - 1; i++) {
        var z = (p[i][2] + p[i + 1][2]) / 2;
        if ((z >= 0) !== front) continue;
        ctx.moveTo(cx + p[i][0] * r, cy + p[i][1] * r);
        ctx.lineTo(cx + p[i + 1][0] * r, cy + p[i + 1][1] * r);
      }
    }
    ctx.stroke();
  }

  // 以 n 为法线的圆环上的点（单位球半径的倍数）
  function ringPts(nx, ny, nz, rad, yaw, pitch, count) {
    var l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx /= l; ny /= l; nz /= l;
    var ux = ny, uy = -nx, uz = 0;
    var ul = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    var vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
    var pts = [];
    for (var i = 0; i <= count; i++) {
      var a = i / count * TAU, c = Math.cos(a) * rad, s = Math.sin(a) * rad;
      pts.push(proj(ux * c + vx * s, uy * c + vy * s, uz * c + vz * s, yaw, pitch));
    }
    return pts;
  }

  function ringPoint(nx, ny, nz, rad, ang, yaw, pitch) {
    var l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx /= l; ny /= l; nz /= l;
    var ux = ny, uy = -nx, uz = 0;
    var ul = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    var vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
    var c = Math.cos(ang) * rad, s = Math.sin(ang) * rad;
    return proj(ux * c + vx * s, uy * c + vy * s, uz * c + vz * s, yaw, pitch);
  }

  function ripples(ctx, cx, cy, r0, span, t, act, rgb, w) {
    ctx.lineWidth = w || 1.2;
    for (var i = 0; i < 3; i++) {
      var ph = (t * 0.24 + i / 3) % 1;
      var a = (1 - ph) * (1 - ph) * (0.28 + 0.55 * act);
      ctx.strokeStyle = 'rgba(' + rgb + ',' + a.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(cx, cy, r0 + ph * span, 0, TAU);
      ctx.stroke();
    }
  }

  /* ------------------------------------------------------------------ 03 字符画球 */
  var RAMP = ' .:-=+*#%@';
  function drawAscii(ctx, W, H, R, inst) {
    var t = inst.t, st = inst;
    var cw = W / 27, ch = cw * 1.667;
    var cols = 27, rows = Math.max(8, Math.floor(H / ch));
    var cx = W / 2, cy = H / 2, rs = R * 0.82;
    var yaw = t * 0.55 + st.tilt.x, pitch = 0.3 + st.tilt.y * 0.6;
    var cyaw = Math.cos(yaw), syaw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    var Lx = -0.45, Ly = 0.6, Lz = 0.66;
    var grid = new Array(rows * cols);
    var r, c, x, y, i;

    for (r = 0; r < rows; r++) {
      for (c = 0; c < cols; c++) {
        x = (c + 0.5) * cw - cx; y = (r + 0.5) * ch - cy;
        var nx = x / rs, ny = -y / rs, d2 = nx * nx + ny * ny;
        if (d2 >= 1) continue;
        var nz = Math.sqrt(1 - d2);
        var u = nx * cyaw + nz * syaw, w = -nx * syaw + nz * cyaw;
        var v = ny * cp - w * sp, w2 = ny * sp + w * cp;
        var lon = Math.atan2(w2, u), lat = Math.asin(v);
        var tex = 0.5 + 0.5 * Math.sin(lon * 3 + t * 0.6) * Math.cos(lat * 4 - t * 0.3);
        var lit = Math.max(0, nx * Lx + ny * Ly + nz * Lz);
        var rim = Math.pow(1 - nz, 2.0);
        var b = 0.16 + 0.6 * lit * (0.55 + 0.45 * tex) + 0.34 * rim * (0.35 + 0.65 * lit) + 0.1 * st.act;
        if (d2 < 0.08 + 0.04 * st.act) b += 0.2; // 语音内核
        var k = Math.max(1, Math.min(9, Math.floor(b * 9.99)));
        grid[r * cols + c] = { ch: RAMP.charAt(k), a: 0.4 + 0.6 * Math.min(1, b), p: 1 };
      }
    }

    // 涟漪：只画在球外，隔格取点
    for (i = 0; i < 2; i++) {
      var ph = (t * 0.24 + i / 2) % 1;
      var rr = rs * (1.03 + ph * 0.1);
      var ra = (1 - ph) * (1 - ph) * (0.4 + 0.5 * st.act);
      for (r = 0; r < rows; r++) {
        for (c = (r + i) % 2; c < cols; c += 2) {
          x = (c + 0.5) * cw - cx; y = (r + 0.5) * ch - cy;
          var d = Math.sqrt(x * x + y * y);
          if (d < rs || Math.abs(d - rr) > cw * 0.55) continue;
          grid[r * cols + c] = { ch: ':', a: ra, p: 0 };
        }
      }
    }

    // 轨道 + 卫星
    var OR = 1.14;
    for (i = 0; i < 140; i++) {
      var pt = ringPoint(0.2, 1, 0.42, OR, i / 140 * TAU, yaw * 0.3, pitch);
      var px = pt[0] * rs, py = pt[1] * rs;
      var gc = Math.floor((px + cx) / cw), gr = Math.floor((py + cy) / ch);
      if (gc < 0 || gc >= cols || gr < 0 || gr >= rows) continue;
      var inside = (px * px + py * py) < rs * rs;
      if (pt[2] < 0 && inside) continue;
      grid[gr * cols + gc] = { ch: pt[2] >= 0 ? ':' : '.', a: pt[2] >= 0 ? 0.75 : 0.4, p: 0 };
    }
    var ang = t * (0.6 + 0.6 * st.energy) + 1;
    for (i = 0; i < 7; i++) {
      var sp2 = ringPoint(0.2, 1, 0.42, OR, ang - i * 0.06, yaw * 0.3, pitch);
      var sx = sp2[0] * rs, sy = sp2[1] * rs;
      var sc = Math.floor((sx + cx) / cw), sr = Math.floor((sy + cy) / ch);
      if (sc < 0 || sc >= cols || sr < 0 || sr >= rows) continue;
      if (sp2[2] < 0 && (sx * sx + sy * sy) < rs * rs) continue;
      grid[sr * cols + sc] = { ch: 'O@o*+:.'.charAt(i), a: 1 - i * 0.11, p: 2 };
    }

    ctx.clearRect(0, 0, W, H);
    ctx.font = Math.round(ch) + 'px ' + inst.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = inst.fg;
    ctx.shadowColor = inst.fg;
    ctx.shadowBlur = 9;
    for (r = 0; r < rows; r++) {
      for (c = 0; c < cols; c++) {
        var cell = grid[r * cols + c];
        if (!cell) continue;
        ctx.globalAlpha = cell.a;
        ctx.fillText(cell.ch, (c + 0.5) * cw, (r + 0.5) * ch);
      }
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  /* ------------------------------------------------------------------ 05 雷达全息球 */
  var BLIPS = [[24, 40, 0.3], [-18, 120, 1.7], [52, 200, 2.9], [8, 265, 4.1], [-42, 320, 5.2], [36, 95, 0.9], [-6, 170, 3.3], [64, 310, 2.2]];
  function drawHolo(ctx, W, H, R, inst) {
    var t = inst.t, st = inst;
    var cx = W / 2, cy = H / 2, gr = R * 0.5;
    var yaw = t * 0.5 + st.tilt.x * 0.9, pitch = 0.35 + st.tilt.y * 0.5 + 0.08 * Math.sin(t * 0.4);
    var i;
    ctx.clearRect(0, 0, W, H);

    var g = ctx.createRadialGradient(cx - gr * 0.3, cy - gr * 0.35, gr * 0.1, cx, cy, gr);
    g.addColorStop(0, 'rgba(140,244,255,0.22)');
    g.addColorStop(0.7, 'rgba(34,211,238,0.07)');
    g.addColorStop(1, 'rgba(34,211,238,0.18)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, gr, 0, TAU); ctx.fill();

    var segs = globe(20, 20, yaw, pitch);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(34,211,238,0.17)';
    strokeSegs(ctx, cx, cy, gr, segs, false);
    ctx.strokeStyle = 'rgba(34,211,238,0.78)';
    strokeSegs(ctx, cx, cy, gr, segs, true);

    // 纬向扫描带 + 经向扫描
    var latS = Math.sin(t * 0.9) * 70, lonS = (t * 70) % 360;
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = 'rgba(200,252,255,0.95)';
    ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 12;
    strokeSegs(ctx, cx, cy, gr, segs, true, function (sg) { return sg.lat !== 999 && Math.abs(sg.lat - latS) < 11; });
    strokeSegs(ctx, cx, cy, gr, segs, true, function (sg) { return sg.lon >= 0 && Math.abs(((sg.lon - lonS + 540) % 360) - 180) < 11; });
    ctx.shadowBlur = 0;

    // 雷达扫掠扇面
    if (ctx.createConicGradient) {
      var cg = ctx.createConicGradient(t * 1.6, cx, cy);
      cg.addColorStop(0, 'rgba(34,211,238,0.40)');
      cg.addColorStop(0.2, 'rgba(34,211,238,0)');
      cg.addColorStop(1, 'rgba(34,211,238,0)');
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, gr, 0, TAU); ctx.clip();
      ctx.fillStyle = cg; ctx.fillRect(cx - gr, cy - gr, gr * 2, gr * 2);
      ctx.restore();
    }

    ctx.lineWidth = 1.3;
    ctx.strokeStyle = 'rgba(34,211,238,0.9)';
    ctx.beginPath(); ctx.arc(cx, cy, gr, 0, TAU); ctx.stroke();

    // 闪烁目标点
    for (i = 0; i < BLIPS.length; i++) {
      var b = BLIPS[i];
      var bp = sph(b[0], b[1], yaw, pitch);
      if (bp[2] < 0) continue;
      var ba = Math.pow(Math.max(0, Math.sin(t * 1.8 + b[2])), 4);
      var bx = cx + bp[0] * gr, by = cy + bp[1] * gr;
      ctx.fillStyle = 'rgba(251,191,36,' + (0.35 + 0.65 * ba).toFixed(3) + ')';
      ctx.shadowColor = '#fbbf24'; ctx.shadowBlur = 10 * ba;
      ctx.beginPath(); ctx.arc(bx, by, 2.2, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
      if (ba > 0.05) {
        ctx.strokeStyle = 'rgba(251,191,36,' + (ba * 0.7).toFixed(3) + ')';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(bx, by, 3 + (1 - ba) * 9, 0, TAU); ctx.stroke();
      }
    }

    // 轨道 + 卫星
    var rp = ringPts(0.2, 1, 0.45, 1.5, yaw * 0.3, pitch, 72);
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = 'rgba(34,211,238,0.22)';
    strokeSegs(ctx, cx, cy, gr, [{ pts: rp }], false);
    ctx.strokeStyle = 'rgba(34,211,238,0.7)';
    strokeSegs(ctx, cx, cy, gr, [{ pts: rp }], true);
    var sp = ringPoint(0.2, 1, 0.45, 1.5, t * (0.7 + 0.6 * st.energy) + 1, yaw * 0.3, pitch);
    ctx.fillStyle = '#e8fdff';
    ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(cx + sp[0] * gr, cy + sp[1] * gr, 3, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;

    ripples(ctx, cx, cy, gr * 1.06, gr * 0.9, t, st.act, '34,211,238', 1.2);
  }

  /* ------------------------------------------------------------------ 06 磷光线框球 */
  function drawWire(ctx, W, H, R, inst) {
    var t = inst.t, st = inst;
    var cx = W / 2, cy = H / 2, gr = R * 0.6;
    var yaw = t * 0.42 + st.tilt.x * 0.9, pitch = 0.3 + st.tilt.y * 0.5;
    var i;
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = 0.93 + 0.07 * Math.sin(t * 31);

    var g = ctx.createRadialGradient(cx, cy, gr * 0.1, cx, cy, gr);
    g.addColorStop(0, 'rgba(126,242,168,0.12)');
    g.addColorStop(1, 'rgba(126,242,168,0.03)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, gr, 0, TAU); ctx.fill();

    var segs = globe(15, 15, yaw, pitch);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(126,242,168,0.22)';
    strokeSegs(ctx, cx, cy, gr, segs, false);
    ctx.shadowColor = '#7ef2a8'; ctx.shadowBlur = 8;
    ctx.strokeStyle = 'rgba(126,242,168,0.88)';
    strokeSegs(ctx, cx, cy, gr, segs, true);

    // 内部反向旋转的小环
    var inner = ringPts(1, 0.15, 0.2, 0.46, -yaw * 1.6, pitch, 48);
    ctx.strokeStyle = 'rgba(63,189,118,0.9)';
    strokeSegs(ctx, cx, cy, gr, [{ pts: inner }], false);
    strokeSegs(ctx, cx, cy, gr, [{ pts: inner }], true);

    // 扫描线
    var sy = cy + Math.sin(t * 0.8) * gr * 0.92;
    var hw = Math.sqrt(Math.max(0, gr * gr - (sy - cy) * (sy - cy)));
    ctx.strokeStyle = 'rgba(224,255,236,0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(cx - hw, sy); ctx.lineTo(cx + hw, sy); ctx.stroke();
    ctx.shadowBlur = 0;

    // 外圈刻度盘
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.18);
    ctx.strokeStyle = 'rgba(126,242,168,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (i = 0; i < 72; i++) {
      var a = i / 72 * TAU, r1 = gr * 1.2, r2 = gr * (i % 6 === 0 ? 1.27 : 1.235);
      ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
    }
    ctx.stroke();
    ctx.restore();

    // 轨道 + 卫星
    var rp = ringPts(0.2, 1, 0.45, 1.42, yaw * 0.3, pitch, 72);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(126,242,168,0.2)';
    strokeSegs(ctx, cx, cy, gr, [{ pts: rp }], false);
    ctx.strokeStyle = 'rgba(126,242,168,0.65)';
    strokeSegs(ctx, cx, cy, gr, [{ pts: rp }], true);
    var sp = ringPoint(0.2, 1, 0.45, 1.42, t * (0.65 + 0.6 * st.energy) + 2, yaw * 0.3, pitch);
    ctx.fillStyle = '#e4fff0';
    ctx.shadowColor = '#7ef2a8'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(cx + sp[0] * gr, cy + sp[1] * gr, 3, 0, TAU); ctx.fill();

    // 发光内核
    var cr = gr * (0.14 + 0.05 * st.act);
    var cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr * 2.2);
    cg.addColorStop(0, 'rgba(236,255,244,1)');
    cg.addColorStop(0.4, 'rgba(126,242,168,0.9)');
    cg.addColorStop(1, 'rgba(126,242,168,0)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(cx, cy, cr * 2.2, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;

    ripples(ctx, cx, cy, gr * 1.08, gr * 0.5, t, st.act, '126,242,168', 1.2);
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ 08 霓虹原子 */
  var ORBITS = [
    { n: [0.38, 0.86, 0.35], col: [25, 240, 255], sp: 1.5, ph: 0 },
    { n: [-0.38, 0.86, 0.35], col: [255, 43, 214], sp: -1.2, ph: 2.1 },
    { n: [0.94, 0.05, 0.34], col: [25, 240, 255], sp: 1.05, ph: 4.2 }
  ];
  function drawAtom(ctx, W, H, R, inst) {
    var t = inst.t, st = inst;
    var cx = W / 2, cy = H / 2, nr = R * 0.3, or = R * 0.96;
    var yaw = st.tilt.x * 0.7, pitch = 0.12 + st.tilt.y * 0.5;
    var i, k;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';

    // 轨道线（后半）
    for (i = 0; i < ORBITS.length; i++) {
      var o = ORBITS[i];
      var pts = ringPts(o.n[0], o.n[1], o.n[2], or / nr, yaw, pitch, 90);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(' + o.col + ',0.22)';
      strokeSegs(ctx, cx, cy, nr, [{ pts: pts }], false);
      ctx.strokeStyle = 'rgba(' + o.col + ',0.75)';
      ctx.shadowColor = 'rgb(' + o.col + ')'; ctx.shadowBlur = 10;
      strokeSegs(ctx, cx, cy, nr, [{ pts: pts }], true);
    }

    // 原子核
    var pr = nr * (1 + 0.06 * Math.sin(t * 3) + 0.14 * st.act);
    var g = ctx.createRadialGradient(cx - pr * 0.3, cy - pr * 0.35, pr * 0.05, cx, cy, pr);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(25,240,255,0.95)');
    g.addColorStop(1, 'rgba(255,43,214,0.9)');
    ctx.shadowColor = '#19f0ff'; ctx.shadowBlur = 34;
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, pr, 0, TAU); ctx.fill();

    // 电子 + 拖尾
    for (i = 0; i < ORBITS.length; i++) {
      var ob = ORBITS[i];
      var dir = ob.sp > 0 ? 1 : -1;
      var a0 = t * ob.sp * (1 + 0.7 * st.energy) + ob.ph;
      for (k = 0; k < 40; k++) {
        var p = ringPoint(ob.n[0], ob.n[1], ob.n[2], or / nr, a0 - dir * k * 0.034, yaw, pitch);
        var px = cx + p[0] * nr, py = cy + p[1] * nr;
        var behind = p[2] < 0 && ((px - cx) * (px - cx) + (py - cy) * (py - cy)) < pr * pr;
        if (behind) continue;
        var f = 1 - k / 40;
        ctx.fillStyle = 'rgba(' + ob.col + ',' + (Math.pow(f, 2.2) * (k === 0 ? 1 : 0.85)).toFixed(3) + ')';
        ctx.shadowColor = 'rgb(' + ob.col + ')'; ctx.shadowBlur = k === 0 ? 18 : 6;
        ctx.beginPath(); ctx.arc(px, py, k === 0 ? 4 : 3.4 * f, 0, TAU); ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = 'source-over';
    ripples(ctx, cx, cy, pr * 1.3, R * 0.62, t, st.act, '25,240,255', 1.2);
  }

  /* ------------------------------------------------------------------ 配置 */
  var GL_STYLES = {
    '01': { style: 0 },
    '02': { style: 1, light: 1 },
    '04': { style: 2 },
    '07': { style: 3, light: 1 },
    '09': { style: 4 },
    '10': { style: 5 }
  };
  var C2D = {
    '03': { draw: drawAscii, scale: 1 },
    '05': { draw: drawHolo, scale: 1.8 },
    '06': { draw: drawWire, scale: 1.8 },
    '08': { draw: drawAtom, scale: 1.6 }
  };
  var MINI = {
    '01': { style: 0 },
    '02': { style: 1, light: 1 },
    '03': { style: 6, c1: [0.65, 0.94, 0.75], c2: [0.31, 0.6, 0.42] },
    '04': { style: 2 },
    '05': { style: 6, c1: [0.13, 0.83, 0.93], c2: [0.05, 0.35, 0.45] },
    '06': { style: 6, c1: [0.49, 0.95, 0.66], c2: [0.25, 0.74, 0.46] },
    '07': { style: 3, light: 1 },
    '08': { style: 6, c1: [0.1, 0.94, 1], c2: [1, 0.17, 0.84] },
    '09': { style: 4 },
    '10': { style: 5 }
  };

  /* ------------------------------------------------------------------ 实例 */
  var insts = [];

  function wrapLegacy(host) {
    [].forEach.call(host.childNodes, function (node) {
      if (node.nodeType === 3) {
        if (!node.textContent.trim()) return;
        var s = document.createElement('span');
        s.className = 'orb-legacy';
        host.insertBefore(s, node);
        s.appendChild(node);
      } else if (node.nodeType === 1 && !node.classList.contains('orb-fx') && !node.hasAttribute('data-orb-keep')) {
        node.classList.add('orb-legacy');
      }
    });
  }

  function resize(inst) {
    var w = inst.host.offsetWidth, h = inst.host.offsetHeight;
    if (!w || !h) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cw = Math.round(w * inst.scale * dpr), ch = Math.round(h * inst.scale * dpr);
    if (inst.cw === cw && inst.ch === ch) return;
    inst.cw = cw; inst.ch = ch; inst.dpr = dpr;
    inst.hw = w; inst.hh = h;
    inst.hostR = Math.min(w, h) / 2;
    inst.cv.width = cw; inst.cv.height = ch;
  }

  function setup(host, mini) {
    var id = host.getAttribute(mini ? 'data-orb-mini' : 'data-orb');
    var cfg = mini ? { gl: MINI[id] } : (GL_STYLES[id] ? { gl: GL_STYLES[id] } : { c2d: C2D[id] });
    if (!cfg || (!cfg.gl && !cfg.c2d)) return;
    /* 已经接管过就别重复接管：应用里页面是动态渲染的，会多次调用 init()。 */
    if (host.dataset.orbReady === '1') return;
    host.dataset.orbReady = '1';

    var fx = document.createElement('div');
    fx.className = 'orb-fx';
    var cv = document.createElement('canvas');
    cv.setAttribute('aria-hidden', 'true');
    fx.appendChild(cv);

    var inst = {
      host: host, fx: fx, cv: cv, id: id, cfg: cfg, mini: mini,
      scale: mini ? 1.3 : (cfg.c2d ? cfg.c2d.scale : 1.8),
      t: Math.random() * 20, energy: 0, voice: 0, burst: 0, act: 0,
      tilt: { x: 0, y: 0 }, tx: 0, ty: 0, visible: true, cw: 0, ch: 0, dpr: 1, hw: 0, hh: 0, hostR: 1
    };
    fx.style.width = (inst.scale * 100) + '%';
    fx.style.height = (inst.scale * 100) + '%';

    if (cfg.gl) {
      var g = createGL(cv);
      if (!g) return;
      inst.gl = g;
      cv.addEventListener('webglcontextlost', function (e) {
        e.preventDefault();
        host.classList.remove('orb-live');
        inst.dead = true;
      });
    } else {
      var ctx = cv.getContext('2d');
      if (!ctx) return;
      inst.ctx = ctx;
      var cs = getComputedStyle(host);
      inst.font = cs.fontFamily;
      inst.fg = cs.color;
    }

    if (!mini) wrapLegacy(host);
    host.appendChild(fx);
    host.classList.add('orb-live');
    resize(inst);

    if (!mini) {
      host.addEventListener('pointermove', function (e) {
        var r = host.getBoundingClientRect();
        inst.tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
        inst.ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
        // 画布整体跟着指针做 3D 倾斜，和着色器里的 u_tilt 叠加出视差
        fx.style.transform = 'translate(-50%,-50%) rotateX(' + (-inst.ty * 9).toFixed(2) +
          'deg) rotateY(' + (inst.tx * 9).toFixed(2) + 'deg)';
      });
      host.addEventListener('pointerleave', function () {
        inst.tx = 0; inst.ty = 0;
        fx.style.transform = 'translate(-50%,-50%)';
      });
      host.addEventListener('pointerdown', function () { inst.burst = 1; });
    }
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { inst.visible = en.isIntersecting; });
      }).observe(host);
    }
    if (window.ResizeObserver) new ResizeObserver(function () { resize(inst); }).observe(host);
    insts.push(inst);
  }

  function step(inst, dt) {
    var t = inst.t;
    var v = 0.5 + 0.5 * Math.sin(t * 2.3) * Math.sin(t * 0.83 + 1.1);
    inst.voice = v * v * (0.65 + 0.35 * Math.sin(t * 5.1));
    var busy = document.body && document.body.classList.contains('mk-live');
    inst.energy += ((busy ? 1 : 0) - inst.energy) * Math.min(1, dt * 3);
    inst.burst *= Math.exp(-dt * 2.4);
    inst.tilt.x += (inst.tx - inst.tilt.x) * Math.min(1, dt * 6);
    inst.tilt.y += (inst.ty - inst.tilt.y) * Math.min(1, dt * 6);
    inst.act = Math.min(1.5, inst.energy * 0.55 + inst.voice * 0.55 + inst.burst);
  }

  function render(inst) {
    if (inst.dead || !inst.visible || !inst.cw) return;
    if (inst.gl) {
      drawGL(inst);
    } else {
      // 画布 CSS 尺寸 = 宿主尺寸 × scale；小球半径仍按宿主半径算
      var ctx = inst.ctx, W = inst.hw * inst.scale, H = inst.hh * inst.scale;
      ctx.setTransform(inst.dpr, 0, 0, inst.dpr, 0, 0);
      inst.cfg.c2d.draw(ctx, W, H, inst.hostR, inst);
    }
  }

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    for (var i = insts.length - 1; i >= 0; i--) {
      var inst = insts[i];
      /* 页面重渲染后旧的小球容器已经不在文档里了，把实例收回来，别越堆越多。 */
      if (!inst.host.isConnected) { insts.splice(i, 1); continue; }
      step(inst, dt);
      insts[i].t += dt;
      render(insts[i]);
    }
    requestAnimationFrame(frame);
  }

  function init() {
    [].forEach.call(document.querySelectorAll('[data-orb]'), function (el) { setup(el, false); });
    [].forEach.call(document.querySelectorAll('[data-orb-mini]'), function (el) { setup(el, true); });
    window.addEventListener('resize', function () { insts.forEach(resize); });
    if (insts.length && !running) { running = true; requestAnimationFrame(frame); }
    window.__orbs = insts;
  }

  var running = false;

  /* 应用里页面会重新渲染，渲染完再调一次就能把新出现的小球接管过来。 */
  window.__orbInit = init;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
