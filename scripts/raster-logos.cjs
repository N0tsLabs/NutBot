'use strict';
/**
 * 品牌标记栅格化：把两套标记（磷光终端 / 北欧冷雾）画成各平台要的 PNG 与 ICO。
 *
 *   node scripts/raster-logos.cjs
 *
 * 纯 Node 实现，不依赖 Chromium，输出确定可复现。
 * 图形源头是 src/web/logo-phosphor.svg 与 src/web/logo-frost.svg：
 * 改完 SVG 跑一次这个脚本，栅格副本（favicon / app icon / 托盘 / .ico）就同步好了。
 * 软件内品牌位用的是内联 SVG（要动画），不受这个脚本影响。
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'src', 'web');
const ASSETS = path.join(ROOT, 'assets');
const SS = 4; // 超采样倍数

/* ------------------------------- 颜色 ------------------------------- */
function hex(h, alpha = 1) {
  const s = h.replace('#', '');
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, alpha];
}
function mix(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
    a[3] + (b[3] - a[3]) * t,
  ];
}

const PHOSPHOR = {
  stem: hex('#7ef2a8'),
  diag: hex('#c6ffdb'),
  bgTop: hex('#0b1a10'),
  bgBottom: hex('#030704'),
  hair: hex('#7ef2a8', 0.2),
};
const FROST = {
  stem: hex('#2b3a4d'),
  diag: hex('#4c7dff'),
  bgTop: hex('#ffffff'),
  bgBottom: hex('#dde7f4'),
  hair: hex('#4c7dff', 0.24),
};

/* ------------------------------ 画布 ------------------------------ */
// 缓冲按预乘 alpha 存，超采样降采样时才是正确的。
class Raster {
  constructor(size) {
    this.size = size;
    this.W = size * SS;
    this.H = size * SS;
    this.buf = new Float32Array(this.W * this.H * 4);
  }
  blend(sx, sy, c) {
    if (sx < 0 || sy < 0 || sx >= this.W || sy >= this.H) return;
    const a = c[3];
    if (a <= 0) return;
    const i = (sy * this.W + sx) * 4;
    const b = this.buf;
    const da = b[i + 3];
    b[i] = c[0] * a + b[i] * (1 - a);
    b[i + 1] = c[1] * a + b[i + 1] * (1 - a);
    b[i + 2] = c[2] * a + b[i + 2] * (1 - a);
    b[i + 3] = a + da * (1 - a);
  }
}

// 形状都在 128 的 viewBox 坐标系里描述，fill() 负责超采样。
function fill(raster, bbox, inside, color) {
  const k = (raster.size / 128) * SS;
  const x0 = Math.max(0, Math.floor(bbox[0] * k));
  const x1 = Math.min(raster.W - 1, Math.ceil(bbox[2] * k));
  const y0 = Math.max(0, Math.floor(bbox[1] * k));
  const y1 = Math.min(raster.H - 1, Math.ceil(bbox[3] * k));
  for (let sy = y0; sy <= y1; sy++) {
    const v = (sy + 0.5) / k;
    for (let sx = x0; sx <= x1; sx++) {
      const u = (sx + 0.5) / k;
      if (!inside(u, v)) continue;
      const c = typeof color === 'function' ? color(u, v) : color;
      if (!c) continue;
      raster.blend(sx, sy, c);
    }
  }
}

function rect(raster, x, y, w, h, color) {
  fill(
    raster,
    [x, y, x + w, y + h],
    (u, v) => u >= x && u < x + w && v >= y && v < y + h,
    color,
  );
}

function roundRect(raster, x, y, w, h, r, color) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const inside = (u, v) => {
    const qx = Math.abs(u - cx) - (w / 2 - r);
    const qy = Math.abs(v - cy) - (h / 2 - r);
    if (qx <= 0 && qy <= 0) return true;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) <= r;
  };
  fill(raster, [x, y, x + w, y + h], inside, color);
}

function strokeRoundRect(raster, x, y, w, h, r, width, color) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const outer = (u, v) => {
    const qx = Math.abs(u - cx) - (w / 2 - r);
    const qy = Math.abs(v - cy) - (h / 2 - r);
    if (qx <= 0 && qy <= 0) return true;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) <= r;
  };
  const inner = (u, v) => {
    const iw = w - width * 2;
    const ih = h - width * 2;
    const ir = Math.max(0, r - width);
    const qx = Math.abs(u - cx) - (iw / 2 - ir);
    const qy = Math.abs(v - cy) - (ih / 2 - ir);
    if (qx <= 0 && qy <= 0) return true;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) <= ir;
  };
  fill(raster, [x, y, x + w, y + h], (u, v) => outer(u, v) && !inner(u, v), color);
}

function circle(raster, cx, cy, r, color) {
  fill(
    raster,
    [cx - r, cy - r, cx + r, cy + r],
    (u, v) => (u - cx) ** 2 + (v - cy) ** 2 <= r * r,
    color,
  );
}

function polygon(raster, pts, color) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const inside = (u, v) => {
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  fill(raster, [minX, minY, maxX, maxY], inside, color);
}

/* ------------------------------ 标记 ------------------------------ */
// 把 128 空间里的点按 (scale, tx, ty) 变换。
function xf(pt, s, tx, ty) {
  return [pt[0] * s + tx, pt[1] * s + ty];
}

/**
 * 画品牌标记。
 * variant: 'dot'   点阵版（和 SVG 一致）
 *          'solid' 简化版（小尺寸用，两竖加一条粗斜画）
 */
function drawMark(raster, variant, palette, s, tx, ty) {
  if (variant === 'solid') {
    rect(raster, tx + 16 * s, ty + 16 * s, 16 * s, 96 * s, palette.stem);
    rect(raster, tx + 96 * s, ty + 16 * s, 16 * s, 96 * s, palette.stem);
    // 斜画：左上 -> 右下
    const ax = 32;
    const ay = 16;
    const bx = 96;
    const by = 112;
    const half = 11;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    const px = (-dy / len) * half;
    const py = (dx / len) * half;
    polygon(
      raster,
      [
        xf([ax + px, ay + py], s, tx, ty),
        xf([ax - px, ay - py], s, tx, ty),
        xf([bx - px, by - py], s, tx, ty),
        xf([bx + px, by + py], s, tx, ty),
      ],
      palette.diag,
    );
    return;
  }
  for (let i = 0; i < 6; i++) {
    const y = 16 + i * 16;
    rect(raster, tx + 16 * s, ty + y * s, 16 * s, 16 * s, palette.stem);
    rect(raster, tx + 96 * s, ty + y * s, 16 * s, 16 * s, palette.stem);
  }
  const diag = [
    [32, 32],
    [48, 48],
    [64, 64],
    [80, 80],
  ];
  for (const [x, y] of diag) rect(raster, tx + x * s, ty + y * s, 16 * s, 16 * s, palette.diag);
}

/** 冷雾版：斜画是四颗圆点，和暗色版区分。 */
function drawMarkFrost(raster, palette, s, tx, ty) {
  for (let i = 0; i < 6; i++) {
    const y = 16 + i * 16;
    rect(raster, tx + 16 * s, ty + y * s, 16 * s, 16 * s, palette.stem);
    rect(raster, tx + 96 * s, ty + y * s, 16 * s, 16 * s, palette.stem);
  }
  for (const [cx, cy] of [
    [40, 40],
    [56, 56],
    [72, 72],
    [88, 88],
  ]) {
    circle(raster, tx + cx * s, ty + cy * s, 8 * s, palette.diag);
  }
}

/* ---------------------------- 组合版式 ---------------------------- */
function tile(raster, palette, variant) {
  // 浏览器标签页那种圆角小牌：深色底 + 细描边 + 缩到 0.8 的标记
  const grad = (u, v) => mix(palette.bgTop, palette.bgBottom, Math.min(1, Math.max(0, (u + v) / 256)));
  roundRect(raster, 4, 4, 120, 120, 28, grad);
  strokeRoundRect(raster, 9, 9, 110, 110, 24, 2, palette.hair);
  if (variant === 'frost') drawMarkFrost(raster, palette, 0.8, 12.8, 12.8);
  else drawMark(raster, variant, palette, 0.8, 12.8, 12.8);
}

function appIcon(raster, palette, variant, opts = {}) {
  const { radius = 28, square = false, markScale = 0.72, hairline = true } = opts;
  const grad = (u, v) => mix(palette.bgTop, palette.bgBottom, Math.min(1, Math.max(0, (u + v) / 256)));
  if (square) rect(raster, 0, 0, 128, 128, grad);
  else roundRect(raster, 0, 0, 128, 128, radius, grad);
  if (hairline) {
    if (square) {
      strokeRoundRect(raster, 3, 3, 122, 122, 24, 2, palette.hair);
    } else {
      strokeRoundRect(raster, 4, 4, 120, 120, radius - 4, 2, palette.hair);
    }
  }
  const off = (128 - 128 * markScale) / 2;
  if (variant === 'frost') drawMarkFrost(raster, palette, markScale, off, off);
  else drawMark(raster, variant, palette, markScale, off, off);
}

function trayIcon(raster, palette, variant) {
  const s = 0.92;
  const off = (128 - 128 * s) / 2;
  if (variant === 'frost') drawMarkFrost(raster, palette, s, off, off);
  else drawMark(raster, variant, palette, s, off, off);
}

/* ------------------------------ PNG ------------------------------ */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePNG(rgba, width, height) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function toRGBA(raster) {
  const { size, W, buf } = raster;
  const out = Buffer.alloc(size * size * 4);
  const inv = 1 / (SS * SS);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let j = 0; j < SS; j++) {
        for (let i = 0; i < SS; i++) {
          const idx = ((y * SS + j) * W + (x * SS + i)) * 4;
          r += buf[idx];
          g += buf[idx + 1];
          b += buf[idx + 2];
          a += buf[idx + 3];
        }
      }
      const o = (y * size + x) * 4;
      const alpha = Math.min(1, a * inv);
      out[o] = Math.round(Math.min(1, alpha > 0 ? r / a : 0) * 255);
      out[o + 1] = Math.round(Math.min(1, alpha > 0 ? g / a : 0) * 255);
      out[o + 2] = Math.round(Math.min(1, alpha > 0 ? b / a : 0) * 255);
      out[o + 3] = Math.round(alpha * 255);
    }
  }
  return out;
}

function render(size, painter) {
  const raster = new Raster(size);
  painter(raster);
  return encodePNG(toRGBA(raster), size, size);
}

/* ------------------------------ ICO ------------------------------ */
function buildICO(images) {
  const count = images.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const entries = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;
  images.forEach((img, i) => {
    const base = i * 16;
    entries[base] = img.size >= 256 ? 0 : img.size;
    entries[base + 1] = img.size >= 256 ? 0 : img.size;
    entries[base + 2] = 0;
    entries[base + 3] = 0;
    entries.writeUInt16LE(1, base + 4);
    entries.writeUInt16LE(32, base + 6);
    entries.writeUInt32LE(img.data.length, base + 8);
    entries.writeUInt32LE(offset, base + 12);
    offset += img.data.length;
  });
  return Buffer.concat([header, entries, ...images.map((i) => i.data)]);
}

/* ------------------------------ 输出 ------------------------------ */
const out = [];
function save(file, buf) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  out.push(`${path.relative(ROOT, file).replace(/\\/g, '/')}  ${buf.length} bytes`);
}

function makeTile(size, palette, variant) {
  return render(size, (r) => tile(r, palette, variant === 'frost' ? 'frost' : 'dot'));
}

const T = 'dot';
// 磷光终端（暗色）
save(path.join(WEB, 'favicon-16.png'), makeTile(16, PHOSPHOR, T));
save(path.join(WEB, 'favicon-32.png'), makeTile(32, PHOSPHOR, T));
save(path.join(WEB, 'favicon.png'), makeTile(64, PHOSPHOR, T));
// 北欧冷雾（浅色）
save(path.join(WEB, 'favicon-frost-16.png'), makeTile(16, FROST, 'frost'));
save(path.join(WEB, 'favicon-frost-32.png'), makeTile(32, FROST, 'frost'));
save(path.join(WEB, 'favicon-frost.png'), makeTile(64, FROST, 'frost'));

// 应用图标
save(path.join(WEB, 'icon-192.png'), render(192, (r) => appIcon(r, PHOSPHOR, T)));
save(path.join(WEB, 'icon-512.png'), render(512, (r) => appIcon(r, PHOSPHOR, T)));
save(path.join(WEB, 'icon.png'), render(512, (r) => appIcon(r, PHOSPHOR, T)));
save(path.join(ASSETS, 'icon.png'), render(512, (r) => appIcon(r, PHOSPHOR, T)));
// iOS 自己切圆角，所以给满幅方图
save(path.join(WEB, 'apple-touch-icon.png'), render(180, (r) => appIcon(r, PHOSPHOR, T, { square: true, markScale: 0.66 })));
// maskable：内容缩到安全区（直径 80% 的圆）里
save(path.join(WEB, 'maskable-512.png'), render(512, (r) => appIcon(r, PHOSPHOR, T, { square: true, markScale: 0.62, hairline: false })));

// 托盘：透明底，只留标记
save(path.join(ASSETS, 'tray.png'), render(16, (r) => trayIcon(r, PHOSPHOR, 'solid')));
save(path.join(ASSETS, 'tray@2x.png'), render(32, (r) => trayIcon(r, PHOSPHOR, 'solid')));

// ICO：多尺寸
const icoSizes = [16, 32, 48, 64, 128, 256];
const icoImages = icoSizes.map((size) => ({ size, data: render(size, (r) => appIcon(r, PHOSPHOR, T)) }));
save(path.join(ASSETS, 'icon.ico'), buildICO(icoImages));

console.log(out.join('\n'));
