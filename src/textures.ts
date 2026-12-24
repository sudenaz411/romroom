import { CanvasTexture, ClampToEdgeWrapping, RepeatWrapping, SRGBColorSpace, type Texture } from "three";

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  return [c, c.getContext("2d")!];
}

function tex(c: HTMLCanvasElement, srgb: boolean): Texture {
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = SRGBColorSpace;
  return t;
}

// Mermer damarı: kırık çizgi gibi ilerleyen, ara ara dallanan yol
function vein(g: CanvasRenderingContext2D, r: () => number, x: number, y: number, len: number, width: number, depth = 0): void {
  let a = r() * Math.PI * 2;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, y);
  for (let i = 0; i < len; i++) {
    a += (r() - 0.5) * 0.6;
    x += Math.cos(a) * 6;
    y += Math.sin(a) * 6;
    g.lineTo(x, y);
    if (depth < 2 && r() < 0.04) {
      g.stroke();
      vein(g, r, x, y, len * 0.4, width * 0.6, depth + 1);
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x, y);
    }
  }
  g.stroke();
}

// 4 x 4 karo (1 m), aynı tohumla renk ve pürüzlülük haritası
export function floorTextures(): { map: Texture; roughnessMap: Texture; tiles: number } {
  const size = 1024, tiles = 4, cell = size / tiles, grout = 3;
  const [cc, cg] = canvas(size);
  const [rc, rg] = canvas(size);
  const r = rng(7);

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const x0 = tx * cell, y0 = ty * cell;
      const shade = 22 + r() * 10;
      cg.fillStyle = `rgb(${shade * 0.75},${shade * 1.05},${shade * 1.25})`;
      cg.fillRect(x0, y0, cell, cell);
      const rough = 55 + r() * 30;
      rg.fillStyle = `rgb(${rough},${rough},${rough})`;
      rg.fillRect(x0, y0, cell, cell);

      // bulutlu açık lekeler (yalnız renkte)
      cg.save();
      cg.beginPath();
      cg.rect(x0, y0, cell, cell);
      cg.clip();
      for (let i = 0; i < 6; i++) {
        const cx = x0 + r() * cell, cy = y0 + r() * cell, rad = 30 + r() * 90;
        const grad = cg.createRadialGradient(cx, cy, 0, cx, cy, rad);
        grad.addColorStop(0, "rgba(70,105,120,0.22)");
        grad.addColorStop(1, "rgba(70,105,120,0)");
        cg.fillStyle = grad;
        cg.fillRect(x0, y0, cell, cell);
      }
      cg.restore();

      // damarlar: önce bulanık geniş iz, sonra ince keskin çizgi; iki haritada aynı yol
      const seed = 1000 + ty * tiles + tx;
      for (const [g, soft, sharp] of [
        [cg, "rgba(95,135,150,0.16)", "rgba(120,160,175,0.32)"],
        [rg, "rgba(40,40,40,0.35)", "rgba(25,25,25,0.8)"],
      ] as const) {
        for (const [style, scale, blur] of [[soft, 4, 3], [sharp, 1, 0]] as const) {
          g.save();
          g.beginPath();
          g.rect(x0, y0, cell, cell);
          g.clip();
          g.filter = blur ? `blur(${blur}px)` : "none";
          g.strokeStyle = style;
          g.lineCap = g.lineJoin = "round";
          const vr = rng(seed);
          const n = 2 + Math.floor(vr() * 3);
          for (let i = 0; i < n; i++) vein(g, vr, x0 + vr() * cell, y0 + vr() * cell, 40 + vr() * 50, (0.8 + vr() * 1.6) * scale);
          g.restore();
        }
      }
    }
  }
  // derz
  for (const [g, style] of [[cg, "#0a1014"], [rg, "#e6e6e6"]] as const) {
    g.fillStyle = style;
    for (let i = 0; i <= tiles; i++) {
      g.fillRect(i * cell - grout / 2, 0, grout, size);
      g.fillRect(0, i * cell - grout / 2, size, grout);
    }
  }
  return { map: tex(cc, true), roughnessMap: tex(rc, false), tiles };
}

// İnce sıva gürültüsü
export function plasterTexture(seed: number): Texture {
  const size = 512;
  const [c, g] = canvas(size);
  const r = rng(seed);
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 200 + (r() - 0.5) * 40;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  for (let i = 0; i < 400; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? "255,255,255" : "0,0,0"},0.04)`;
    g.beginPath();
    g.arc(r() * size, r() * size, 4 + r() * 30, 0, Math.PI * 2);
    g.fill();
  }
  return tex(c, true);
}

// Duvarın altında ve üstünde neon şeridin bıraktığı ışık izi (yukarısı v=1)
export function wallGlowTexture(): Texture {
  const [c, g] = canvas(256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.18, "rgba(255,255,255,0.18)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.03)");
  grad.addColorStop(0.7, "rgba(255,255,255,0.08)");
  grad.addColorStop(0.92, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,1)");
  g.fillStyle = "#000";
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = tex(c, true);
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  return t;
}
