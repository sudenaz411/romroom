import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path,
  PlaneGeometry, Quaternion, RepeatWrapping, Shape, SRGBColorSpace, TorusGeometry, Vector3, type Material,
} from "three";
import { std } from "../exhibits/common";

// Kütüphane hücresinin donanımı: masa, alüminyum profil çerçeve, koruma panelleri, tepe kamerası, ışıklar
// ve üç prosesin düzeneği (kasa ve kutular; gövde ve pim besleyici; test fikstürü ve cihaz).
// Ölçüler metre; hücre çerçevesi: masa ortası (0, 0, 0), robot tabanı (0, T, ROBOT_Z), çalışma yüzü +z.

export const T = 0.8; // masa üstü
export const ROBOT_Z = -0.34;
export const CAM = { x: 0, y: T + 0.95, z: 0.08, w: 0.6 }; // tepe kamerası; w: masada gördüğü genişlik
export const TABLE = { w: 1.4, d: 0.9 };
const POST = { x: 0.7, z: 0.45, top: T + 1.15 };

export const ALU = std(0xc3cbd1, 0.36, 0.85);
const DARK = std(0x1c2226, 0.55, 0.4);
const ORANGE = std(0xf07a1e, 0.45, 0.05);
const ORANGE_HEX = std(0xf07a1e, 0.45, 0.05, { flatShading: true });

// ---------- yardımcılar ----------
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// 40×40 alüminyum profil: dört yanda T kanalı, ortada delik (birim boy, z boyunca)
let profileGeo: ExtrudeGeometry | null = null;
function profile(): ExtrudeGeometry {
  if (profileGeo) return profileGeo;
  const s = 0.02, o = 0.0042, d = 0.006;
  const side: [number, number][] = [[-s, -s], [-o, -s], [-o, -s + d], [o, -s + d], [o, -s]];
  const pts: [number, number][] = [];
  for (let k = 0; k < 4; k++) for (const [x, y] of side) {
    let px = x, py = y;
    for (let r = 0; r < k; r++) [px, py] = [-py, px];
    pts.push([px, py]);
  }
  const sh = new Shape();
  pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  sh.closePath();
  const hole = new Path();
  hole.absarc(0, 0, 0.0035, 0, Math.PI * 2, true);
  sh.holes.push(hole);
  profileGeo = new ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false, curveSegments: 10 });
  profileGeo.translate(0, 0, -0.5);
  return profileGeo;
}
const Z = new Vector3(0, 0, 1);
export function bar(a: Vector3, b: Vector3, mat: Material = ALU): Mesh {
  const m = new Mesh(profile(), mat);
  const d = b.clone().sub(a);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.copy(new Quaternion().setFromUnitVectors(Z, d.clone().normalize()));
  m.scale.set(1, 1, d.length());
  m.castShadow = m.receiveShadow = true;
  return m;
}
export function box(w: number, h: number, d: number, mat: Material, x = 0, y = 0, z = 0): Mesh {
  const m = new Mesh(new BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}
function cyl(r: number, h: number, mat: Material, x = 0, y = 0, z = 0, seg = 32): Mesh {
  const m = new Mesh(new CylinderGeometry(r, r, h, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}
// açık kutu (taban + dört duvar), tabanı y=0
export function tray(w: number, d: number, h: number, t: number, mat: Material): Group {
  const g = new Group();
  g.add(box(w, t, d, mat, 0, t / 2, 0));
  g.add(box(w, h, t, mat, 0, h / 2, d / 2 - t / 2), box(w, h, t, mat, 0, h / 2, -d / 2 + t / 2));
  g.add(box(t, h, d - 2 * t, mat, w / 2 - t / 2, h / 2, 0), box(t, h, d - 2 * t, mat, -w / 2 + t / 2, h / 2, 0));
  // üst kenar dudağı
  const lip = std(0x000000, 0.6, 0);
  lip.color.copy((mat as MeshStandardMaterial).color).multiplyScalar(0.85);
  g.add(box(w + 0.006, 0.004, 0.008, lip, 0, h, d / 2 + 0.001), box(w + 0.006, 0.004, 0.008, lip, 0, h, -d / 2 - 0.001));
  return g;
}
export function label(lines: string[], bg: string, w: number, h: number, fg = "#ffffff"): Mesh {
  const tex = canvasTex(256, Math.round((256 * h) / w), (g) => {
    const W = g.canvas.width, H = g.canvas.height;
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    lines.forEach((s, i) => {
      g.font = `${i ? 500 : 700} ${i ? H * 0.22 : H * 0.42}px Inter, Segoe UI, sans-serif`;
      g.fillText(s, W / 2, H * (lines.length === 1 ? 0.52 : i ? 0.78 : 0.38));
    });
  });
  const m = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  return m;
}

// ---------- ortam ve hücre ----------
export type CellPost = { x: number; z: number; group: Group };
export type CellEnv = { posts: CellPost[]; group: Group; stack: { g: MeshStandardMaterial; y: MeshStandardMaterial; r: MeshStandardMaterial }; ring: MeshBasicMaterial };

const NEON = new MeshBasicMaterial({ color: 0x4fd8ea });
NEON.color.multiplyScalar(1.6);
// masa ve robot montaj plakası (odadaki hücrede de aynısı durur)
export function buildTable(G: Group): void {
  // masa: profil ayaklar, alt kuşak, delikli üst plaka, önde neon şerit
  const lx = TABLE.w / 2 - 0.04, lz = TABLE.d / 2 - 0.04;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    G.add(bar(new Vector3(sx * lx, 0.04, sz * lz), new Vector3(sx * lx, T - 0.012, sz * lz)));
    G.add(cyl(0.025, 0.012, DARK, sx * lx, 0.006, sz * lz), cyl(0.006, 0.03, std(0x8a9399, 0.3, 0.9), sx * lx, 0.025, sz * lz, 12));
  }
  for (const y of [0.14, T - 0.032]) {
    for (const sz of [-1, 1]) G.add(bar(new Vector3(-lx + 0.02, y, sz * lz), new Vector3(lx - 0.02, y, sz * lz)));
    for (const sx of [-1, 1]) G.add(bar(new Vector3(sx * lx, y, -lz + 0.02), new Vector3(sx * lx, y, lz - 0.02)));
  }
  const topTex = canvasTex(1024, 660, (g) => {
    g.fillStyle = "#3b4247";
    g.fillRect(0, 0, 1024, 660);
    // fırçalanmış yüzey
    for (let i = 0; i < 2400; i++) { const v = 52 + Math.random() * 14; g.fillStyle = `rgba(${v},${v + 4},${v + 7},0.25)`; g.fillRect(0, Math.random() * 660, 1024, 1); }
    // M6 delik ızgarası, 50 mm
    const px = 1024 / TABLE.w;
    for (let x = 0.05; x < TABLE.w; x += 0.05) for (let z = 0.05; z < TABLE.d; z += 0.05) {
      g.fillStyle = "#23282b";
      g.beginPath(); g.arc(x * px, z * px, 3.2, 0, 7); g.fill();
      g.fillStyle = "rgba(255,255,255,0.08)";
      g.beginPath(); g.arc(x * px - 0.6, z * px - 0.6, 3.2, Math.PI, 1.5 * Math.PI); g.fill();
    }
  });
  const top = new Mesh(new BoxGeometry(TABLE.w, 0.012, TABLE.d), [
    std(0x3b4247, 0.4, 0.75), std(0x3b4247, 0.4, 0.75),
    new MeshStandardMaterial({ map: topTex, roughness: 0.48, metalness: 0.6 }), std(0x3b4247, 0.4, 0.75),
    std(0x3b4247, 0.4, 0.75), std(0x3b4247, 0.4, 0.75),
  ]);
  top.position.y = T - 0.006;
  top.receiveShadow = true;
  top.castShadow = true;
  G.add(top);
  G.add(box(TABLE.w - 0.1, 0.006, 0.004, NEON, 0, T - 0.03, TABLE.d / 2 + 0.003));
  // masa altı: kontrol kutusu ve kapalı yan sac
  const skin = std(0x252c30, 0.55, 0.45);
  G.add(box(TABLE.w - 0.1, T - 0.2, 0.004, skin, 0, (T - 0.2) / 2 + 0.16, -lz));
  const ctrl = box(0.46, 0.42, 0.26, std(0x8c949a, 0.55, 0.25), 0.32, 0.36, -0.12);
  G.add(ctrl, box(0.36, 0.06, 0.005, std(0x2b6fb0, 0.4, 0.2), 0.32, 0.5, 0.012));
  G.add(box(0.03, 0.06, 0.005, std(0x111111, 0.4, 0.2), 0.15, 0.35, 0.012));
  // robot montaj plakası
  G.add(cyl(0.1, 0.014, std(0x222a2f, 0.45, 0.7), 0, T + 0.007, ROBOT_Z, 40));
}
// tepe kamerası: gövde, objektif, halka ışık (halkanın malzemesini döndürür)
export function buildCamera(G: Group): MeshBasicMaterial {
  G.add(box(0.05, 0.05, 0.075, std(0x15191c, 0.45, 0.35), CAM.x, CAM.y + 0.055, CAM.z));
  G.add(box(0.052, 0.012, 0.03, std(0x2b6fb0, 0.4, 0.3), CAM.x, CAM.y + 0.072, CAM.z + 0.02));
  G.add(cyl(0.016, 0.03, std(0x0a0c0e, 0.2, 0.6), CAM.x, CAM.y + 0.015, CAM.z, 24));
  const ring = new MeshBasicMaterial({ color: 0xffffff });
  const tor = new Mesh(new TorusGeometry(0.036, 0.006, 8, 36), ring);
  tor.rotation.x = Math.PI / 2;
  tor.position.set(CAM.x, CAM.y + 0.004, CAM.z);
  G.add(tor);
  return ring;
}
export function buildCellEnv(): CellEnv {
  const G = new Group();
  // zemin: koyu epoksi, hafif benekli
  const floorTex = canvasTex(512, 512, (g) => {
    g.fillStyle = "#2a3034";
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i++) {
      const v = 30 + Math.random() * 30;
      g.fillStyle = `rgba(${v},${v + 6},${v + 10},0.35)`;
      g.fillRect(Math.random() * 512, Math.random() * 512, 1.5, 1.5);
    }
  });
  floorTex.wrapS = floorTex.wrapT = RepeatWrapping;
  floorTex.repeat.set(8, 8);
  const floor = new Mesh(new PlaneGeometry(14, 14), new MeshStandardMaterial({ map: floorTex, roughness: 0.42, metalness: 0.1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  G.add(floor);
  // hücrenin çevresinde sarı-siyah güvenlik bandı
  const tape = canvasTex(256, 16, (g) => {
    g.fillStyle = "#e8b21c";
    g.fillRect(0, 0, 256, 16);
    g.fillStyle = "#15181a";
    for (let x = -16; x < 256; x += 32) { g.beginPath(); g.moveTo(x, 16); g.lineTo(x + 16, 0); g.lineTo(x + 32, 0); g.lineTo(x + 16, 16); g.fill(); }
  });
  tape.wrapS = RepeatWrapping;
  const tw = 0.06, ox = POST.x + 0.55, oz = POST.z + 0.55;
  for (const [w, x, z, rot] of [[2 * ox, 0, oz, 0], [2 * ox, 0, -oz, 0], [2 * oz, ox, 0, Math.PI / 2], [2 * oz, -ox, 0, Math.PI / 2]] as const) {
    const t = tape.clone();
    t.repeat.set(w / 0.5, 1);
    t.needsUpdate = true;
    const m = new Mesh(new PlaneGeometry(w, tw), new MeshStandardMaterial({ map: t, roughness: 0.7 }));
    m.rotation.set(-Math.PI / 2, 0, rot);
    m.position.set(x, 0.001, z);
    m.receiveShadow = true;
    G.add(m);
  }
  // arka plan: uzakta koyu duvar ve odadaki gibi ince neon şerit
  const wall = new Mesh(new PlaneGeometry(14, 5), std(0x10171b, 0.9, 0));
  wall.position.set(0, 2.5, -3.2);
  G.add(wall);
  const neon = new MeshBasicMaterial({ color: 0x4fd8ea });
  neon.color.multiplyScalar(1.6);
  G.add(box(14, 0.012, 0.01, neon, 0, 0.02, -3.18), box(14, 0.012, 0.01, neon, 0, 3.2, -3.18));

  buildTable(G);
  // koruma çerçevesi: dört dikme, üst kuşak, kamera köprüsü
  const posts: CellPost[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const p = new Group();
    p.add(bar(new Vector3(sx * POST.x, 0, sz * POST.z), new Vector3(sx * POST.x, POST.top, sz * POST.z)));
    G.add(p);
    posts.push({ x: sx * POST.x, z: sz * POST.z, group: p });
  }
  const ty = POST.top - 0.02;
  for (const sz of [-1, 1]) G.add(bar(new Vector3(-POST.x + 0.02, ty, sz * POST.z), new Vector3(POST.x - 0.02, ty, sz * POST.z)));
  for (const sx of [-1, 1]) G.add(bar(new Vector3(sx * POST.x, ty, -POST.z + 0.02), new Vector3(sx * POST.x, ty, POST.z - 0.02)));
  G.add(bar(new Vector3(-POST.x + 0.02, ty, CAM.z), new Vector3(POST.x - 0.02, ty, CAM.z)));
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
    // köşe bağlantı plakası
    G.add(box(0.07, 0.07, 0.006, std(0x2b3135, 0.5, 0.6), sx * (POST.x - 0.035), ty - 0.035, sz * (POST.z + 0.023)));
  }
  // polikarbon paneller: arka ve iki yan
  const pc = new MeshStandardMaterial({ color: 0xbfe2ee, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false });
  const ph = POST.top - T - 0.08;
  const back = new Mesh(new PlaneGeometry(2 * POST.x - 0.04, ph), pc);
  back.position.set(0, T + 0.02 + ph / 2, -POST.z);
  G.add(back);
  for (const sx of [-1, 1]) {
    const p = new Mesh(new PlaneGeometry(2 * POST.z - 0.04, ph), pc);
    p.rotation.y = Math.PI / 2;
    p.position.set(sx * POST.x, T + 0.02 + ph / 2, 0);
    G.add(p);
  }
  // önde ışık perdesi sütunları
  const curtain = std(0x15191b, 0.4, 0.4);
  const led = new MeshBasicMaterial({ color: 0xff3a2a });
  for (const sx of [-1, 1]) {
    const p = posts.find((q) => q.x * sx > 0 && q.z > 0)!.group; // direkle birlikte saydamlaşır
    p.add(box(0.03, 1.0, 0.03, curtain, sx * (POST.x - 0.05), T + 0.55, POST.z + 0.01));
    for (let k = 0; k < 14; k++) p.add(box(0.004, 0.004, 0.002, led, sx * (POST.x - 0.05) - sx * 0.016, T + 0.1 + k * 0.07, POST.z + 0.01));
  }
  // işık bandı: ön ve arka üst kuşakta LED (ışığı cell.ts'teki yarım küre ışığında; alan ışığı açılışı ve kareleri çok yavaşlatıyordu)
  const strip = new MeshBasicMaterial({ color: 0xffffff });
  strip.color.multiplyScalar(0.9);
  for (const sz of [-1, 1]) {
    G.add(box(1.2, 0.006, 0.03, strip, 0, ty - 0.024, sz * (POST.z - 0.035)));
  }
  // ışık kulesi (andon): ön sağ dikmenin üstünde
  const stack = {
    r: std(0x400806, 0.3, 0, { emissive: new Color(0xff2a1a), emissiveIntensity: 0.05 }),
    y: std(0x403006, 0.3, 0, { emissive: new Color(0xffb21a), emissiveIntensity: 0.05 }),
    g: std(0x064010, 0.3, 0, { emissive: new Color(0x2aff5a), emissiveIntensity: 0.05 }),
  };
  const sxp = POST.x, szp = POST.z;
  G.add(cyl(0.022, 0.03, DARK, sxp, POST.top + 0.015, szp));
  [stack.g, stack.y, stack.r].forEach((m, i) => G.add(cyl(0.022, 0.045, m, sxp, POST.top + 0.055 + i * 0.047, szp)));
  G.add(cyl(0.023, 0.012, DARK, sxp, POST.top + 0.2, szp));

  // tepe kamerası: köprüden aşağı inen braket, gövde, objektif, halka ışık
  G.add(bar(new Vector3(CAM.x, ty - 0.02, CAM.z), new Vector3(CAM.x, CAM.y + 0.08, CAM.z)));
  const ring = buildCamera(G);
  // kamera kablosu (köprü boyunca)
  G.add(cyl(0.004, 0.62, std(0x111111, 0.6, 0), CAM.x + 0.31, ty - 0.03, CAM.z - 0.022, 8).rotateZ(Math.PI / 2));
  return { group: G, stack, ring, posts };
}

// ---------- prosesler ----------
export type Product = { key: "A" | "B" | "C"; shape: "kup" | "silindir" | "altigen"; size: number; h: number; name: string };
export const PRODUCTS: Product[] = [
  { key: "A", shape: "kup", size: 0.034, h: 0.034, name: "Blok" },
  { key: "B", shape: "silindir", size: 0.04, h: 0.03, name: "Burç" },
  { key: "C", shape: "altigen", size: 0.038, h: 0.022, name: "Somun" },
];
export const SORT = {
  tote: { x: 0, z: 0.08, w: 0.4, d: 0.3, h: 0.05, t: 0.006 },
  bins: [{ x: 0.42, z: -0.14 }, { x: 0.42, z: 0.04 }, { x: 0.42, z: 0.22 }],
  bin: { w: 0.15, d: 0.16, h: 0.07 },
};
export function productMesh(p: Product): Group {
  const g = new Group();
  let m: Mesh;
  if (p.shape === "kup") m = new Mesh(new BoxGeometry(p.size, p.h, p.size), ORANGE);
  else if (p.shape === "silindir") m = new Mesh(new CylinderGeometry(p.size / 2, p.size / 2, p.h, 40), ORANGE);
  else { const r = p.size / Math.sqrt(3); m = new Mesh(new CylinderGeometry(r, r, p.h, 6), ORANGE_HEX); }
  m.position.y = p.h / 2;
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  if (p.shape !== "kup") {
    // ortadan geçen delik izi (burç ve somun): üstte koyu daire
    const hole = new Mesh(new CylinderGeometry(p.size * 0.22, p.size * 0.22, 0.0008, 24), std(0x1a1d1f, 0.6, 0.2));
    hole.position.y = p.h + 0.0004;
    g.add(hole);
  }
  return g;
}
export function sortingProps(): Group {
  const G = new Group();
  const S = SORT.tote;
  const tote = tray(S.w, S.d, S.h, S.t, std(0x6b7378, 0.72, 0.02));
  tote.position.set(S.x, T, S.z);
  G.add(tote);
  const binMat = std(0x2b5d9e, 0.55, 0.02);
  SORT.bins.forEach((b, i) => {
    const t = tray(SORT.bin.w, SORT.bin.d, SORT.bin.h, 0.005, binMat);
    t.position.set(b.x, T, b.z);
    const p = PRODUCTS[i];
    const lab = label([p.key, `${p.name} · ${({ kup: "küp", silindir: "silindir", altigen: "altıgen" })[p.shape]}`], "#f2f4f5", 0.09, 0.045, "#14324f");
    lab.position.set(b.x, T + SORT.bin.h * 0.55, b.z + SORT.bin.d / 2 + 0.003);
    G.add(t, lab);
  });
  return G;
}

// Montaj: mavi alüminyum gövde (iki kör delik, CAD: ±40 mm), dört pirinç pim besleyicide
export const ASM = {
  body: { l: 0.13, w: 0.06, h: 0.035, hole: 0.04, r: 0.0063, depth: 0.024 },
  pin: { r: 0.006, l: 0.04 },
  feeder: { x: -0.19, z: 0.08, h: 0.03, holes: [[-0.02, -0.04], [0.02, -0.04], [-0.02, 0.04], [0.02, 0.04]] as [number, number][], depth: 0.012 },
  zone: { x0: -0.06, x1: 0.22, z0: -0.03, z1: 0.2 }, // gövdenin konabileceği alan
  roi: { x0: -0.27, x1: 0.27, z0: -0.07, z1: 0.23 },
};
export function bodyMesh(): Group {
  const B = ASM.body;
  const sh = new Shape();
  sh.moveTo(-B.l / 2, -B.w / 2); sh.lineTo(B.l / 2, -B.w / 2); sh.lineTo(B.l / 2, B.w / 2); sh.lineTo(-B.l / 2, B.w / 2); sh.closePath();
  for (const s of [-1, 1]) { const h = new Path(); h.absarc(s * B.hole, 0, B.r, 0, Math.PI * 2, true); sh.holes.push(h); }
  const geo = new ExtrudeGeometry(sh, { depth: B.h - 0.0024, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 1, curveSegments: 28 });
  geo.rotateX(-Math.PI / 2); // ekstrüzyon yukarı (y)
  geo.translate(0, 0.0012, 0);
  const blue = std(0x2a64c8, 0.32, 0.55);
  const m = new Mesh(geo, blue);
  m.castShadow = m.receiveShadow = true;
  const g = new Group();
  g.add(m);
  // deliklerin dibi (kör delik): koyu disk
  for (const s of [-1, 1]) {
    const bot = new Mesh(new CylinderGeometry(B.r, B.r, 0.001, 24), std(0x0e1a2c, 0.6, 0.4));
    bot.position.set(s * B.hole, B.h - B.depth, 0);
    g.add(bot);
  }
  return g;
}
export function pinMesh(): Group {
  const P = ASM.pin;
  const brass = std(0xc9a04a, 0.32, 0.85);
  const g = new Group();
  const body = new Mesh(new CylinderGeometry(P.r, P.r, P.l - 0.003, 28), brass);
  body.position.y = (P.l - 0.003) / 2 + 0.0015;
  const tip = new Mesh(new CylinderGeometry(P.r - 0.0015, P.r, 0.0015, 28), brass); // alt pah
  tip.position.y = 0.00075;
  const head = new Mesh(new CylinderGeometry(P.r - 0.001, P.r, 0.0015, 28), brass); // üst pah
  head.position.y = P.l - 0.00075;
  for (const m of [body, tip, head]) { m.castShadow = true; g.add(m); }
  return g;
}
export function assemblyProps(): Group {
  const G = new Group();
  const F = ASM.feeder;
  const pom = std(0x2a2e31, 0.5, 0.05);
  const blk = box(0.085, F.h, 0.13, pom, F.x, T + F.h / 2, F.z);
  G.add(blk);
  for (const [dx, dz] of F.holes) {
    const ring = new Mesh(new CylinderGeometry(0.0075, 0.0075, 0.001, 24), std(0x0b0d0e, 0.7, 0));
    ring.position.set(F.x + dx, T + F.h + 0.0003, F.z + dz);
    G.add(ring);
  }
  G.add(label(["PİM Ø12"], "#2a2e31", 0.06, 0.016, "#cfd6da").translateX(F.x).translateY(T + F.h / 2).translateZ(F.z + 0.066));
  // kuvvet–tork sensörü bilgisi için masada küçük kalibrasyon bloğu (görsel)
  return G;
}

// Test: ürün (elektronik modül: yeşil gövde, bir ucunda beyaz konnektör), ESD altlık, fikstür, test cihazı, OK/NOK kutuları
export const TST = {
  mod: { l: 0.064, w: 0.042, h: 0.016 },
  mat: { x: 0, z: 0.08, w: 0.42, d: 0.3 },
  fix: { x: 0.4, z: 0.03, yaw: 0 }, // yuvanın uzun ekseni x, konnektör +x (yaylı pimler o uçta)
  ok: { x: -0.4, z: -0.1 }, nok: { x: -0.4, z: 0.13 },
  bin: { w: 0.15, d: 0.17, h: 0.07 },
  nest: 0.012, // yuva tabanının masadan yüksekliği (fikstür taban plakası)
};
export function moduleMesh(): Group {
  const M = TST.mod;
  const g = new Group();
  const body = box(M.l, M.h, M.w, std(0x1f9a5c, 0.42, 0.05), 0, M.h / 2, 0);
  g.add(body);
  // konnektör (+x ucu), led, etiket
  g.add(box(0.012, 0.007, 0.024, std(0xeeeeea, 0.4, 0.05), M.l / 2 - 0.009, M.h + 0.0035, 0));
  g.add(box(0.004, 0.002, 0.004, new MeshBasicMaterial({ color: 0xffd040 }), -M.l / 2 + 0.008, M.h + 0.001, M.w / 2 - 0.008));
  return g;
}
export type TestProps = { group: Group; clamp: Group; screen: CanvasTexture; scr: CanvasRenderingContext2D; lamp: MeshStandardMaterial; pogo: MeshBasicMaterial };
export function testingProps(): TestProps {
  const G = new Group();
  const A = TST.mat;
  G.add(box(A.w, 0.002, A.d, std(0x2e363b, 0.85, 0.0), A.x, T + 0.001, A.z));
  // fikstür: alüminyum taban, POM yuva (pahlı), yaylı pimler, kol kıskaç
  const F = TST.fix, M = TST.mod;
  const fx = new Group();
  fx.position.set(F.x, T, F.z);
  fx.rotation.y = F.yaw;
  fx.add(box(0.13, 0.012, 0.1, ALU, 0, 0.006, 0));
  const pom = std(0x15181a, 0.5, 0.05);
  const gap = 0.0015, wall = 0.008, wh = 0.012;
  // uzun duvarların ortasında parmak boşluğu (tutucu ürünü yuvaya bırakabilsin)
  const LW = M.l + 2 * gap + 2 * wall, seg = (LW - 0.032) / 2;
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) fx.add(box(seg, wh, wall, pom, sx * (LW / 2 - seg / 2), 0.012 + wh / 2, sz * (M.w / 2 + gap + wall / 2)));
  fx.add(box(wall, wh, M.w + 2 * gap, pom, -(M.l / 2 + gap + wall / 2), 0.012 + wh / 2, 0));
  fx.add(box(wall, wh, M.w + 2 * gap, pom, M.l / 2 + gap + wall / 2, 0.012 + wh / 2, 0));
  const pogo = new MeshBasicMaterial({ color: 0x553a10 });
  for (let k = 0; k < 4; k++) fx.add(box(0.002, 0.004, 0.002, pogo, M.l / 2 - 0.009, 0.014, -0.006 + k * 0.004));
  // kıskaç: arka kenarda menteşe, kol yuvanın üstüne iner
  const clamp = new Group();
  clamp.position.set(0, 0.04, -(M.w / 2 + 0.03));
  clamp.add(box(0.02, 0.012, 0.012, ALU, 0, 0, 0));
  const armM = std(0xd94a2a, 0.45, 0.2);
  const arm = box(0.014, 0.01, 0.06, armM, 0, 0.004, 0.03);
  const padM = box(0.03, 0.008, 0.012, pom, 0, -0.004, 0.056);
  clamp.add(arm, padM);
  clamp.rotation.x = -1.1; // açık
  fx.add(box(0.02, 0.03, 0.012, ALU, 0, 0.025, -(M.w / 2 + 0.03)), clamp);
  G.add(fx);
  // test cihazı: fikstürün arkasında, ekranlı
  const dev = new Group();
  dev.position.set(F.x + 0.02, T, F.z - 0.2);
  dev.add(box(0.2, 0.1, 0.13, std(0xcfd3d6, 0.5, 0.2), 0, 0.05, 0));
  dev.add(box(0.2, 0.012, 0.13, std(0x23292d, 0.5, 0.3), 0, 0.106, 0));
  const scrCv = document.createElement("canvas");
  scrCv.width = 256;
  scrCv.height = 128;
  const screen = new CanvasTexture(scrCv);
  screen.colorSpace = SRGBColorSpace;
  const sm = new MeshBasicMaterial({ map: screen });
  sm.color.multiplyScalar(0.85);
  const scrM = new Mesh(new PlaneGeometry(0.12, 0.06), sm);
  scrM.position.set(-0.02, 0.055, 0.0651);
  dev.add(scrM);
  const lamp = std(0x222222, 0.3, 0, { emissive: new Color(0x000000) });
  dev.add(cyl(0.007, 0.004, lamp, 0.07, 0.07, 0.066).rotateX(Math.PI / 2));
  dev.add(box(0.03, 0.008, 0.004, std(0x3b4248, 0.5, 0.3), 0.07, 0.035, 0.066));
  // kablo cihazdan fikstüre
  dev.add(cyl(0.003, 0.13, std(0x111111, 0.6, 0), -0.02, 0.006, 0.13, 8).rotateX(Math.PI / 2));
  G.add(dev);
  // OK / NOK kutuları
  for (const [b, txt, col] of [[TST.ok, "OK", "#1f9a4c"], [TST.nok, "NOK", "#c8322a"]] as const) {
    const t = tray(TST.bin.w, TST.bin.d, TST.bin.h, 0.005, std(col === "#1f9a4c" ? 0x2f7d4a : 0x9a3a30, 0.55, 0.02));
    t.position.set(b.x, T, b.z);
    const lab = label([txt], col, 0.08, 0.04);
    lab.position.set(b.x, T + TST.bin.h * 0.55, b.z + TST.bin.d / 2 + 0.003);
    G.add(t, lab);
  }
  return { group: G, clamp, screen, scr: scrCv.getContext("2d")!, lamp, pogo };
}
