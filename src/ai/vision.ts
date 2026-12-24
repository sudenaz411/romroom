import { PerspectiveCamera, Vector3, WebGLRenderTarget, type Object3D, type Scene, type WebGLRenderer } from "three";

// Makine görüşü: istasyon kamerasının gördüğü sahne gerçekten çizilir, pikseller okunur ve işlenir.
// Parçaların yeri sahneden okunmaz; robot hedefini yalnız bu görüntüden çıkarır.
export const IMG_W = 400, IMG_H = 300; // varsayılan çözünürlük

export type Blob = {
  id: number; // etiket
  n: number; // piksel sayısı
  u: number; v: number; // ağırlık merkezi (piksel; v yukarıdan aşağı)
  ang: number; // büyük eksenin görüntüdeki açısı
  minU: number; maxU: number; minV: number; maxV: number;
  hue: number; // ortalama renk tonu (derece)
  edge: boolean; // ilgi bölgesinin kenarına değiyor (parça tam görünmüyor)
  p: Vector3; // masadaki merkez (dünya)
  dir: Vector3; // büyük eksen yönü (dünya, yatay birim)
  L1: number; L2: number; // büyük ve küçük boy (m, momentlerden)
  area: number; // m²
  round: boolean; // yuvarlak (silindir) mi
};
// Kontur analizi sonucu (üst yüz): radyal profilin 4. ve 6. Fourier bileşeni köşe sayısını, fazı köşe yönünü verir
export type ShapeDesc = {
  u: number; v: number; ang: number; elong: number; n: number;
  a4: number; ph4: number; a6: number; ph6: number; // genlik (ortalama yarıçapa oranla) ve köşe açısı (görüntü, rad)
};

export class Vision {
  readonly W: number;
  readonly H: number;
  readonly img: ImageData;
  readonly roi: Uint8Array;
  roiPx: [number, number][] = [];
  frame = 0;
  private rt: WebGLRenderTarget;
  private lab: Int32Array;
  private val: Float32Array;
  private raw: Uint8Array;
  private lut = new Uint8Array(256);
  private _a = new Vector3();
  private _b = new Vector3();

  constructor(private renderer: WebGLRenderer, private scene: Scene, readonly cam: PerspectiveCamera, readonly planeY: () => number, w = IMG_W, h = IMG_H) {
    this.W = w;
    this.H = h;
    this.img = new ImageData(w, h);
    this.roi = new Uint8Array(w * h);
    this.rt = new WebGLRenderTarget(w, h);
    this.lab = new Int32Array(w * h);
    this.val = new Float32Array(w * h);
    this.raw = new Uint8Array(w * h * 4);
    // çizim hedefi doğrusal renk verir: sRGB'ye çevir
    for (let i = 0; i < 256; i++) {
      const l = i / 255;
      this.lut[i] = Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055));
    }
  }

  // İlgi bölgesi: dünya çokgeni (masa düzleminde) görüntüye izdüşürülür
  setRoi(poly: Vector3[]): void {
    const px = (this.roiPx = poly.map((p) => this.toPixel(p)));
    this.roi.fill(0);
    for (let v = 0; v < this.H; v++) for (let u = 0; u < this.W; u++) {
      let inside = false;
      for (let i = 0, j = px.length - 1; i < px.length; j = i++) {
        const [ui, vi] = px[i], [uj, vj] = px[j];
        if ((vi > v) !== (vj > v) && u < ((uj - ui) * (v - vi)) / (vj - vi) + ui) inside = !inside;
      }
      if (inside) this.roi[v * this.W + u] = 1;
    }
  }

  capture(hide: Object3D[]): void {
    const vis = hide.map((o) => o.visible);
    for (const o of hide) o.visible = false;
    const r = this.renderer, prev = r.getRenderTarget(), tm = r.toneMapping;
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.cam);
    r.readRenderTargetPixels(this.rt, 0, 0, this.W, this.H, this.raw);
    r.setRenderTarget(prev);
    r.toneMapping = tm;
    hide.forEach((o, i) => (o.visible = vis[i]));
    const d = this.img.data, s = this.raw, L = this.lut;
    for (let v = 0; v < this.H; v++) {
      const src = (this.H - 1 - v) * this.W * 4, dst = v * this.W * 4; // GL alttan başlar
      for (let k = 0; k < this.W * 4; k += 4) {
        d[dst + k] = L[s[src + k]];
        d[dst + k + 1] = L[s[src + k + 1]];
        d[dst + k + 2] = L[s[src + k + 2]];
        d[dst + k + 3] = 255;
      }
    }
    this.frame++;
  }

  // Bölütleme: HSV eşikleme (doygun renkli pikseller) + bağlı bileşen etiketleme + görüntü momentleri
  // hueRange verilirse yalnız o renk aralığındaki pikseller (ör. mavi gövde ile pirinç pim ayrı bölütlensin)
  segment(minPx = 25, hueRange?: [number, number]): Blob[] {
    const W = this.W, H = this.H, d = this.img.data, roi = this.roi;
    const fg = new Uint8Array(W * H), hue = new Float32Array(W * H), val = this.val;
    val.fill(0);
    for (let i = 0; i < W * H; i++) {
      if (!roi[i]) continue;
      const r = d[i * 4] / 255, g = d[i * 4 + 1] / 255, b = d[i * 4 + 2] / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
      if (mx < 0.16 || c / (mx || 1) < 0.35) continue;
      let h = mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
      h *= 60;
      if (h < 0) h += 360;
      if (hueRange && (h < hueRange[0] || h > hueRange[1])) continue;
      fg[i] = 1;
      val[i] = mx;
      hue[i] = h;
    }
    const lab = this.lab;
    lab.fill(0);
    const out: Blob[] = [];
    const stack: number[] = [];
    let next = 0;
    for (let i0 = 0; i0 < W * H; i0++) {
      if (!fg[i0] || lab[i0]) continue;
      next++;
      lab[i0] = next;
      stack.push(i0);
      let n = 0, su = 0, sv = 0, suu = 0, svv = 0, suv = 0, hc = 0, hs = 0, edge = false;
      let minU = W, maxU = 0, minV = H, maxV = 0;
      while (stack.length) {
        const i = stack.pop()!;
        const u = i % W, v = (i / W) | 0;
        n++; su += u; sv += v; suu += u * u; svv += v * v; suv += u * v;
        const a = (hue[i] * Math.PI) / 180;
        hc += Math.cos(a); hs += Math.sin(a);
        if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v;
        const nb = [u > 0 ? i - 1 : -1, u < W - 1 ? i + 1 : -1, v > 0 ? i - W : -1, v < H - 1 ? i + W : -1];
        for (const j of nb) {
          if (j < 0 || !roi[j]) { edge = true; continue; }
          if (fg[j] && !lab[j]) { lab[j] = next; stack.push(j); }
        }
      }
      if (n < minPx) continue;
      const mu = su / n, mv = sv / n;
      const c20 = suu / n - mu * mu, c02 = svv / n - mv * mv, c11 = suv / n - mu * mv;
      const ang = 0.5 * Math.atan2(2 * c11, c20 - c02);
      const t = Math.sqrt(((c20 - c02) / 2) ** 2 + c11 * c11);
      const l1 = Math.sqrt(12 * Math.max(0, (c20 + c02) / 2 + t)), l2 = Math.sqrt(12 * Math.max(0, (c20 + c02) / 2 - t));
      const p = this.toWorld(mu, mv);
      const q = this.toWorld(mu + Math.cos(ang) * 10, mv + Math.sin(ang) * 10);
      const dir = q.sub(p).setY(0).normalize();
      const pxs = this.toWorld(mu + 1, mv).distanceTo(p); // bir pikselin masadaki boyu
      const area = n * pxs * pxs;
      const round = l1 / Math.max(1e-3, l2) < 1.18;
      let hdeg = (Math.atan2(hs, hc) * 180) / Math.PI;
      if (hdeg < 0) hdeg += 360;
      out.push({
        id: next, n, u: mu, v: mv, ang, minU, maxU, minV, maxV, hue: hdeg, edge, p, dir,
        // yuvarlakta çap alandan (moment boyu çapı %13 küçük verir)
        L1: round ? 2 * Math.sqrt(area / Math.PI) : l1 * pxs, L2: round ? 2 * Math.sqrt(area / Math.PI) : l2 * pxs, area, round,
      });
    }
    return out;
  }

  // Kontur analizi: parçanın yalnız en parlak (üst, ışığa bakan) yüzü alınır; yan yüzler perspektifle biçimi bozar.
  // Üst yüzün sınır pikselleri merkezden açıya göre 48 dilime ayrılır, her dilimde en uzak nokta yarıçaptır.
  analyze(b: Blob): ShapeDesc {
    const W = this.W, lab = this.lab, val = this.val;
    let vmax = 0;
    for (let v = b.minV; v <= b.maxV; v++) for (let u = b.minU; u <= b.maxU; u++) { const i = v * W + u; if (lab[i] === b.id && val[i] > vmax) vmax = val[i]; }
    const top = (u: number, v: number) => { const i = v * W + u; return lab[i] === b.id && val[i] >= vmax * 0.7; };
    let n = 0, su = 0, sv = 0, suu = 0, svv = 0, suv = 0;
    for (let v = b.minV; v <= b.maxV; v++) for (let u = b.minU; u <= b.maxU; u++) if (top(u, v)) { n++; su += u; sv += v; suu += u * u; svv += v * v; suv += u * v; }
    const mu = su / n, mv = sv / n;
    const c20 = suu / n - mu * mu, c02 = svv / n - mv * mv, c11 = suv / n - mu * mv;
    const ang = 0.5 * Math.atan2(2 * c11, c20 - c02);
    const t = Math.sqrt(((c20 - c02) / 2) ** 2 + c11 * c11);
    const elong = Math.sqrt(((c20 + c02) / 2 + t) / Math.max(1e-6, (c20 + c02) / 2 - t));
    const NB = 48, rad = new Float32Array(NB);
    for (let v = b.minV; v <= b.maxV; v++) for (let u = b.minU; u <= b.maxU; u++) {
      if (!top(u, v)) continue;
      if (top(u - 1, v) && top(u + 1, v) && top(u, v - 1) && top(u, v + 1)) continue; // iç piksel
      const du = u - mu, dv = v - mv, r = Math.hypot(du, dv) + 0.5;
      const k = Math.floor(((Math.atan2(dv, du) + Math.PI) / (2 * Math.PI)) * NB) % NB;
      if (r > rad[k]) rad[k] = r;
    }
    // boş dilimleri komşudan doldur
    for (let k = 0; k < NB; k++) if (!rad[k]) rad[k] = (rad[(k + NB - 1) % NB] + rad[(k + 1) % NB]) / 2 || 1;
    let s0 = 0, c4 = 0, s4 = 0, c6 = 0, s6 = 0;
    for (let k = 0; k < NB; k++) {
      const a = ((k + 0.5) / NB) * 2 * Math.PI - Math.PI, r = rad[k];
      s0 += r; c4 += r * Math.cos(4 * a); s4 += r * Math.sin(4 * a); c6 += r * Math.cos(6 * a); s6 += r * Math.sin(6 * a);
    }
    return { u: mu, v: mv, ang, elong, n, a4: Math.hypot(c4, s4) / s0, ph4: Math.atan2(s4, c4) / 4, a6: Math.hypot(c6, s6) / s0, ph6: Math.atan2(s6, c6) / 6 };
  }

  // Yönlü sınır kutusu (üst yüz): pikseller büyük eksene izdüşürülür, uçların ortası merkezdir (iç boşluk ve
  // üstteki parçalar merkezi kaydırmaz). İki yarıdaki piksel sayısı farkı yönü verir (ör. konnektör ucu boşluk bırakır).
  obb(b: Blob, ang: number): { u: number; v: number; l1: number; l2: number; nPos: number; nNeg: number } {
    const W = this.W, lab = this.lab, val = this.val;
    let vmax = 0;
    for (let v = b.minV; v <= b.maxV; v++) for (let u = b.minU; u <= b.maxU; u++) { const i = v * W + u; if (lab[i] === b.id && val[i] > vmax) vmax = val[i]; }
    const c = Math.cos(ang), s = Math.sin(ang);
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    const pts: number[] = [];
    for (let v = b.minV; v <= b.maxV; v++) for (let u = b.minU; u <= b.maxU; u++) {
      const i = v * W + u;
      if (lab[i] !== b.id || val[i] < vmax * 0.7) continue;
      const pa = u * c + v * s, pb = -u * s + v * c;
      pts.push(pa);
      if (pa < a0) a0 = pa; if (pa > a1) a1 = pa; if (pb < b0) b0 = pb; if (pb > b1) b1 = pb;
    }
    const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
    let nPos = 0, nNeg = 0;
    for (const pa of pts) (pa > am ? nPos++ : nNeg++);
    return { u: am * c - bm * s, v: am * s + bm * c, l1: a1 - a0 + 1, l2: b1 - b0 + 1, nPos, nNeg };
  }

  // piksel → masa düzlemi (ışın–düzlem kesişimi; kamera iç ve dış parametreleri = kalibrasyon)
  toWorld(u: number, v: number, y = this.planeY()): Vector3 {
    const o = this.cam.getWorldPosition(this._a);
    const p = this._b.set((u / this.W) * 2 - 1, 1 - (v / this.H) * 2, 0.5).unproject(this.cam);
    const dir = p.sub(o).normalize();
    return o.clone().addScaledVector(dir, (y - o.y) / dir.y);
  }
  toPixel(p: Vector3): [number, number] {
    const n = p.clone().project(this.cam);
    return [((n.x + 1) / 2) * this.W, ((1 - n.y) / 2) * this.H];
  }

  // parçanın küçük resmi (kütüphane kartı için)
  crop(b: Blob, size = 56): HTMLCanvasElement {
    const cv = document.createElement("canvas");
    cv.width = cv.height = size;
    const src = document.createElement("canvas");
    src.width = this.W;
    src.height = this.H;
    src.getContext("2d")!.putImageData(this.img, 0, 0);
    const half = Math.max(b.maxU - b.minU, b.maxV - b.minV) / 2 + 5;
    cv.getContext("2d")!.drawImage(src, b.u - half, b.v - half, half * 2, half * 2, 0, 0, size, size);
    return cv;
  }
}

// Biçim kararı (kural tabanlı): uzunsa çubuk; 4. bileşen baskınsa küp, 6. bileşen belirginse altıgen, ikisi de zayıfsa silindir
export type Shape = 'kup' | 'silindir' | 'cubuk' | 'altigen';
export const SHAPE_NAME: Record<Shape, string> = { kup: 'Küp', silindir: 'Silindir', cubuk: 'Çubuk', altigen: 'Altıgen' };
export function shapeOf(d: ShapeDesc): Shape {
  if (d.elong > 1.7) return 'cubuk';
  if (d.a4 > 0.03 && d.a4 > d.a6 * 1.6) return 'kup';
  if (d.a6 > 0.012) return 'altigen';
  return 'silindir';
}
