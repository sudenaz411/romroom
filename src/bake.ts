// Odanın sabit ışığı bir kez hesaplanıp ışık haritasına yazılır; ekran kartı her karede 12 spot + 8 neon şeridi hesaplamaz.
// Birimler three.js ile aynı: burada bulunan ışınım, lightMap olarak doğrudan kullanılır.
import { ClampToEdgeWrapping, Color, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, Vector3 } from "three";
import { CEILING, COLORS, LAMPS, ROOM } from "./config";

const { width: W, depth: D, height: H } = ROOM;
export const SPOT = { power: 22, angle: 0.8, y: H - CEILING.beamDepth - LAMPS.drop - 0.27 };

// Eşyaların (robotlar, kabinler, istasyon, kiosk) üstüne düşen lambalar canlı kalır, ötekiler haritaya işlenir
const live = (x: number, z: number) => z === LAMPS.zs[0] || (x !== 0 && z === LAMPS.zs[2]);
const ALL = LAMPS.xs.flatMap((x) => LAMPS.zs.map((z) => ({ x, z })));
export const LIVE_LAMPS = ALL.filter((l) => live(l.x, l.z));
const BAKED = ALL.filter((l) => !live(l.x, l.z));

const neon = new Color(COLORS.neon), warm = new Color(COLORS.lampLight);
// neon şeritleri: duvar dibindeki zemine, tepedeki tavana doğru ışır
type Strip = { c: Vector3; u: Vector3; n: Vector3; len: number; gain: number };
const STRIPS: Strip[] = [[0, -D / 2, 0, 1, W], [0, D / 2, 0, -1, W], [-W / 2, 0, 1, 0, D], [W / 2, 0, -1, 0, D]].flatMap(([x, z, nx, nz, len]) => {
  const u = new Vector3(nz, 0, -nx), cx = x + nx * 0.05, cz = z + nz * 0.05;
  const mk = (y: number, tx: number, ty: number, gain: number): Strip => {
    const c = new Vector3(cx, y, cz);
    return { c, u, n: new Vector3(x + nx * tx, ty, z + nz * tx).sub(c).normalize(), len: len - 0.1, gain };
  };
  return [mk(0.08, 2, 0, 2.5), mk(H - CEILING.stripDrop, 1.5, H, 2)];
});

const N = 48;
function irradiance(p: Vector3, n: Vector3, out: Color): Color {
  let s = 0;
  const c0 = Math.cos(SPOT.angle);
  for (const l of BAKED) {
    const dx = l.x - p.x, dy = SPOT.y - p.y, dz = l.z - p.z, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2);
    const cs = dy / d, cn = (dx * n.x + dy * n.y + dz * n.z) / d;
    if (cs <= c0 || cn <= 0) continue;
    const t = (cs - c0) / (1 - c0);
    s += (SPOT.power * t * t * (3 - 2 * t) * cn) / d2;
  }
  let e = 0;
  for (const S of STRIPS) {
    const dA = (S.len / N) * 0.06;
    for (let i = 0; i < N; i++) {
      const k = ((i + 0.5) / N - 0.5) * S.len;
      const dx = S.c.x + S.u.x * k - p.x, dy = S.c.y - p.y, dz = S.c.z + S.u.z * k - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const a = dx * n.x + dy * n.y + dz * n.z, b = -(dx * S.n.x + dy * S.n.y + dz * S.n.z);
      if (a > 0 && b > 0) e += (S.gain * dA * a * b) / (d2 * Math.max(d2, 0.02));
    }
  }
  return out.setRGB(warm.r * s + neon.r * e, warm.g * s + neon.g * e, warm.b * s + neon.b * e);
}

// at(u, v): dokudaki noktanın odadaki yeri ve yüz yönü
export function bake(w: number, h: number, at: (u: number, v: number, p: Vector3, n: Vector3) => void): DataTexture {
  const data = new Uint16Array(w * h * 4), p = new Vector3(), n = new Vector3(), c = new Color(), one = DataUtils.toHalfFloat(1);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    at((i + 0.5) / w, (j + 0.5) / h, p, n);
    irradiance(p, n, c);
    data.set([DataUtils.toHalfFloat(c.r), DataUtils.toHalfFloat(c.g), DataUtils.toHalfFloat(c.b), one], (j * w + i) * 4);
  }
  const t = new DataTexture(data, w, h, RGBAFormat, HalfFloatType);
  t.magFilter = t.minFilter = LinearFilter;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}
