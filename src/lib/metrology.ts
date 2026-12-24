// Kalite kontrol görüşü: gri görüntü üstünde kenar, çember oturtma, Hough, yama belleği ve OCR.
// Hepsi kameranın gerçekten çizdiği görüntüde çalışır; parçanın bilgisi sahneden okunmaz.
export type Circle = { u: number; v: number; r: number };
export class Gray {
  readonly d: Float32Array;
  constructor(img: ImageData, readonly W = img.width, readonly H = img.height) {
    this.d = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) this.d[i] = 0.299 * img.data[i * 4] + 0.587 * img.data[i * 4 + 1] + 0.114 * img.data[i * 4 + 2];
  }
  at(u: number, v: number): number {
    const x = Math.max(0, Math.min(this.W - 1.001, u)), y = Math.max(0, Math.min(this.H - 1.001, v)), i = x | 0, j = y | 0, a = x - i, b = y - j, k = j * this.W + i;
    return (this.d[k] * (1 - a) + this.d[k + 1] * a) * (1 - b) + (this.d[k + this.W] * (1 - a) + this.d[k + this.W + 1] * a) * b;
  }
}

// parlak bölgeler (koyu zeminde metal): bağlı bileşen
export function brightBlobs(g: Gray, thr: number, minPx: number, roi?: Uint8Array): { minU: number; maxU: number; minV: number; maxV: number; n: number; edge: boolean }[] {
  const { W, H, d } = g, seen = new Uint8Array(W * H), out = [], st: number[] = [];
  for (let i0 = 0; i0 < W * H; i0++) {
    if (seen[i0] || d[i0] < thr || (roi && !roi[i0])) continue;
    let n = 0, minU = W, maxU = 0, minV = H, maxV = 0, edge = false;
    seen[i0] = 1;
    st.push(i0);
    while (st.length) {
      const i = st.pop()!, u = i % W, v = (i / W) | 0;
      n++;
      if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v;
      for (const j of [u ? i - 1 : -1, u < W - 1 ? i + 1 : -1, v ? i - W : -1, v < H - 1 ? i + W : -1]) {
        if (j < 0 || (roi && !roi[j])) { edge = true; continue; }
        if (!seen[j] && d[j] >= thr) { seen[j] = 1; st.push(j); }
      }
    }
    if (n >= minPx) out.push({ minU, maxU, minV, maxV, n, edge });
  }
  return out;
}

// merkezden dışa ışınlarda eşik geçişi (alt piksel) + çember oturtma (Kasa, aykırılar atılır)
export function fitCircle(g: Gray, c: Circle, thr: number, from: number, to: number): { c: Circle; pts: [number, number][] } | null {
  const pts: [number, number][] = [], s = Math.sign(to - from) * 0.5;
  for (let k = 0; k < 240; k++) {
    const a = (k / 240) * 2 * Math.PI, cu = Math.cos(a), sv = Math.sin(a);
    let prev = g.at(c.u + cu * from, c.v + sv * from);
    for (let r = from + s; s > 0 ? r <= to : r >= to; r += s) {
      const x = g.at(c.u + cu * r, c.v + sv * r);
      if (prev < thr !== x < thr) { const q = r - s + s * ((thr - prev) / (x - prev)); pts.push([c.u + cu * q, c.v + sv * q]); break; }
      prev = x;
    }
  }
  let use = pts, best: Circle | null = null;
  for (let it = 0; it < 4 && use.length > 20; it++) {
    let sx = 0, sy = 0;
    for (const [x, y] of use) { sx += x; sy += y; }
    const n = use.length, mx = sx / n, my = sy / n;
    let uu = 0, vv = 0, uv = 0, uz = 0, vz = 0;
    for (const [x, y] of use) { const a = x - mx, b = y - my, z = a * a + b * b; uu += a * a; vv += b * b; uv += a * b; uz += a * z; vz += b * z; }
    const det = 2 * (uu * vv - uv * uv), a = (uz * vv - vz * uv) / det, b = (vz * uu - uz * uv) / det;
    const f: Circle = (best = { u: mx + a, v: my + b, r: Math.sqrt(a * a + b * b + (uu + vv) / n) });
    const e = use.map(([x, y]) => Math.abs(Math.hypot(x - f.u, y - f.v) - f.r)), med = e.slice().sort((p, q) => p - q)[n >> 1];
    use = use.filter((_, i) => e[i] <= Math.max(0.35, med * 2.5));
  }
  return best && { c: best, pts: use };
}

// Hough: koyu deliğin kenarında gradyan dışa bakar; her kenar pikseli merkezine oy verir (yarıçap biliniyor)
export function hough(g: Gray, c: Circle, r0: number, r1: number, rh: number): (Circle & { score: number })[] {
  const { W, H, d } = g, acc = new Float32Array(W * H), R = r1 + rh + 3;
  for (let v = Math.max(1, (c.v - R) | 0); v < Math.min(H - 1, c.v + R); v++) for (let u = Math.max(1, (c.u - R) | 0); u < Math.min(W - 1, c.u + R); u++) {
    const i = v * W + u;
    const gx = d[i + 1 - W] + 2 * d[i + 1] + d[i + 1 + W] - d[i - 1 - W] - 2 * d[i - 1] - d[i - 1 + W];
    const gy = d[i + W - 1] + 2 * d[i + W] + d[i + W + 1] - d[i - W - 1] - 2 * d[i - W] - d[i - W + 1];
    const m = Math.hypot(gx, gy);
    if (m < 110) continue;
    const a = Math.round(u - (gx / m) * rh), b = Math.round(v - (gy / m) * rh), q = Math.hypot(a - c.u, b - c.v);
    if (q < r0 || q > r1 || a < 1 || b < 1 || a >= W - 1 || b >= H - 1) continue;
    acc[b * W + a]++;
  }
  const pk: (Circle & { score: number })[] = [];
  for (let v = 2; v < H - 2; v++) for (let u = 2; u < W - 2; u++) {
    if (!acc[v * W + u]) continue;
    let s = 0, su = 0, sv = 0;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const w = acc[(v + y) * W + u + x]; s += w; su += w * (u + x); sv += w * (v + y); }
    if (s > rh * 2.6) pk.push({ u: su / s, v: sv / s, r: rh, score: s / (4 * Math.PI * rh) });
  }
  const out: typeof pk = [];
  for (const p of pk.sort((a, b) => b.score - a.score)) if (out.every((q) => Math.hypot(q.u - p.u, q.v - p.v) > rh * 1.6)) out.push(p);
  return out;
}

// yazı plakasının açısı: çember boyunca koyu yayın ağırlık merkezi
export function plateAngle(g: Gray, c: Circle, r0: number, r1: number): number {
  const N = 360, m = new Float32Array(N);
  for (let k = 0; k < N; k++) { const a = (k / N) * 2 * Math.PI; for (let i = 0; i < 6; i++) { const r = r0 + ((r1 - r0) * i) / 5; m[k] += g.at(c.u + Math.cos(a) * r, c.v + Math.sin(a) * r) / 6; } }
  // en koyu 44 derecelik pencere, sonra içinde ağırlık merkezi
  let best = Infinity, k0 = 0;
  for (let k = 0; k < N; k++) { let s = 0; for (let j = -22; j <= 22; j++) s += m[(k + j + N) % N]; if (s < best) { best = s; k0 = k; } }
  const mean = m.reduce((a, b) => a + b, 0) / N;
  let w = 0, s = 0;
  for (let j = -34; j <= 34; j++) { const q = Math.max(0, mean * 0.8 - m[(k0 + j + N) % N]); w += q; s += q * j; }
  return ((k0 + (w ? s / w : 0)) / N) * 2 * Math.PI;
}

// ---------- OCR ----------
export const PLATE = { w: 17, h: 5, n: 7 }; // mm, karakter sayısı
const GX = 11, GY = 16;
export function drawPlate(cv: HTMLCanvasElement, text: string, worn = false): void {
  cv.width = 340; cv.height = 100;
  const q = cv.getContext("2d")!;
  q.fillStyle = "#101214";
  q.fillRect(0, 0, 340, 100);
  q.fillStyle = "#f4f6f7";
  q.font = "bold 82px Consolas, 'Courier New', monospace";
  q.textAlign = "center";
  q.textBaseline = "middle";
  [...text].forEach((ch, i) => q.fillText(ch, ((i + 0.5) * 340) / PLATE.n, 53));
  if (worn) for (let i = 0; i < 46; i++) { // aşınmış baskı
    q.fillStyle = i % 2 ? "#101214" : "#b9c0c4";
    q.save(); q.translate(110 + ((i * 73) % 210), (i * 37) % 100); q.rotate(i); q.fillRect(-14, -3, 28, 7); q.restore();
  }
}
let glyphs: Map<string, Float32Array> | null = null;
const norm = (a: Float32Array): Float32Array => {
  const m = a.reduce((s, x) => s + x, 0) / a.length;
  let e = 0;
  for (let i = 0; i < a.length; i++) { a[i] -= m; e += a[i] * a[i]; }
  e = Math.sqrt(e) || 1;
  for (let i = 0; i < a.length; i++) a[i] /= e;
  return a;
};
function templates(): Map<string, Float32Array> {
  if (glyphs) return glyphs;
  glyphs = new Map();
  const cv = document.createElement("canvas"), cw = 340 / PLATE.n;
  for (const ch of "0123456789ABCDEFGHJKLMNPRSTUVWXYZ-") {
    drawPlate(cv, "   " + ch);
    const d = cv.getContext("2d")!.getImageData(0, 0, 340, 100).data, t = new Float32Array(GX * GY);
    for (let y = 0; y < GY; y++) for (let x = 0; x < GX; x++) {
      let s = 0;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) s += d[(Math.floor(((y + (j + 0.5) / 4) / GY) * 100) * 340 + Math.floor(3 * cw + ((x + (i + 0.5) / 4) / GX) * cw)) * 4];
      t[y * GX + x] = s;
    }
    glyphs.set(ch, norm(t));
  }
  return glyphs;
}
export function ocr(g: Gray, c: Circle, ang: number, rS: number, px: number): { text: string; conf: number } {
  const T = templates(), cell = PLATE.w / PLATE.n;
  let best = { text: "", conf: -1 };
  for (const da of [-0.03, -0.015, 0, 0.015, 0.03]) for (const dr of [-0.3, 0, 0.3]) {
    const a = ang + da, dx = Math.cos(a), dy = Math.sin(a);
    let text = "", min = 1, sum = 0;
    for (let k = 0; k < PLATE.n; k++) {
      const s = new Float32Array(GX * GY);
      for (let y = 0; y < GY; y++) for (let x = 0; x < GX; x++) {
        const right = ((x + 0.5) / GX + k) * cell - PLATE.w / 2, down = rS + dr + ((y + 0.5) / GY - 0.5) * PLATE.h;
        s[y * GX + x] = g.at(c.u + (dx * down + dy * right) / px, c.v + (dy * down - dx * right) / px);
      }
      norm(s);
      let bc = "?", bs = -1;
      for (const [ch, t] of T) { let q = 0; for (let i = 0; i < t.length; i++) q += t[i] * s[i]; if (q > bs) { bs = q; bc = ch; } }
      text += bs < 0.6 ? "?" : bc;
      min = Math.min(min, bs);
      sum += bs;
    }
    const conf = 0.5 * min + (0.5 * sum) / PLATE.n;
    if (conf > best.conf) best = { text, conf };
  }
  return best;
}

// ---------- yama belleği (PatchCore fikri: normal yamaların belleği, en yakın komşuya uzaklık) ----------
export const PATCH = 8;
export type Patch = { u: number; v: number; m: number; s: number };
export function patches(g: Gray, keep: (u: number, v: number) => boolean): Map<number, Patch> {
  const out = new Map<number, Patch>(), P = PATCH;
  for (let j = 0; j < Math.floor(g.H / P); j++) for (let i = 0; i < Math.floor(g.W / P); i++) {
    if (![[0, 0], [P, 0], [0, P], [P, P], [P / 2, P / 2]].every(([x, y]) => keep(i * P + x, j * P + y))) continue;
    let s = 0, q = 0;
    for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const l = g.d[(j * P + y) * g.W + i * P + x]; s += l; q += l * l; }
    const m = s / (P * P);
    out.set(j * 1000 + i, { u: i * P, v: j * P, m, s: Math.sqrt(Math.max(0, q / (P * P) - m * m)) });
  }
  return out;
}
export class PatchBank {
  private mem = new Map<number, Patch[]>();
  thr = 6;
  constructor(sets: Map<number, Patch>[]) {
    for (const s of sets) for (const [k, p] of s) (this.mem.get(k) ?? this.mem.set(k, []).get(k)!).push(p);
    // eşik: normal örneklerin kendi aralarındaki en büyük uzaklık (birini dışarıda bırakarak)
    let m = 0;
    for (const s of sets) for (const [k, p] of s) { const e = this.dist(k, p, p); if (e < Infinity) m = Math.max(m, e); }
    this.thr = m * 1.5 + 2.5;
  }
  get size(): number { let n = 0; for (const a of this.mem.values()) n += a.length; return n; }
  dist(k: number, p: Patch, skip?: Patch): number {
    let b = Infinity;
    for (const dj of [-1000, 0, 1000]) for (const di of [-1, 0, 1]) for (const q of this.mem.get(k + dj + di) ?? []) if (q !== skip) b = Math.min(b, Math.abs(q.m - p.m) + 1.5 * Math.abs(q.s - p.s));
    return b;
  }
}
