import {
  BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3, type BufferGeometry,
} from "three";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { std } from "./common";
import { JointModule } from "./joint-module";
import { makePart, setJoint, type ArmJoint, type RobotModel } from "./robot";

// Stäubli TX2-60: ROS-Industrial staubli_experimental (Apache-2.0). Gövde staubli_tx2_60_support, bilek (link_5, link_6)
// URDF'in kendisinin de kullandığı staubli_tx60_support ağlarından. Ölçüler tx2_60_macro.xacro'dan (ROS: z yukarı, x ön).
const DIR = "models/staubli-tx2-60/source/meshes/";
const D2R = Math.PI / 180;
type JDef = { xyz: number[]; axis: number[]; lim: number[]; home: number; ratio: number; gravity: number;
  mod: { pos: number[]; axis: number[]; out: number[]; r: number; reducer: "harmonic" | "cycloid" } };
const J: JDef[] = [
  { xyz: [0, 0, 0.375], axis: [0, 0, 1], lim: [-180, 180], home: 0, ratio: 100, gravity: 0,
    mod: { pos: [0, 0, 0.27], axis: [0, 0, 1], out: [0.4, 0, 0], r: 0.07, reducer: "cycloid" } },
  { xyz: [0, 0, 0], axis: [0, 1, 0], lim: [-127.5, 127.5], home: 20, ratio: 100, gravity: 120,
    mod: { pos: [0, 0.055, 0], axis: [0, 1, 0], out: [0, -0.45, 0], r: 0.072, reducer: "cycloid" } },
  { xyz: [0, 0.02, 0.29], axis: [0, 1, 0], lim: [-152.5, 152.5], home: 95, ratio: 80, gravity: 80,
    mod: { pos: [0, 0.035, 0.29], axis: [0, -1, 0], out: [0, -0.38, 0], r: 0.06, reducer: "cycloid" } },
  { xyz: [0, 0, 0], axis: [0, 0, 1], lim: [-270, 270], home: 0, ratio: 60, gravity: 0,
    mod: { pos: [0, 0, 0.165], axis: [0, 0, 1], out: [0, -0.3, 0], r: 0.05, reducer: "harmonic" } },
  { xyz: [0, 0, 0.31], axis: [0, 1, 0], lim: [-121, 132.5], home: 45, ratio: 60, gravity: 4,
    mod: { pos: [0, 0.0, 0.31], axis: [0, 1, 0], out: [0, -0.22, 0], r: 0.03, reducer: "harmonic" } },
  { xyz: [0, 0, 0.07], axis: [0, 0, 1], lim: [-270, 270], home: 0, ratio: 50, gravity: 0,
    mod: { pos: [0, 0, 0.03], axis: [0, 0, 1], out: [0, -0.18, 0], r: 0.024, reducer: "harmonic" } },
];
const LINKS = ["base_link", "link_1", "link_2", "link_3", "link_4", "link_5", "link_6"];
// ayrılma yönleri ebeveyn çerçevesinde: eklem ekseni boyunca, gövdenin durduğu taraftan dışarı
const PARTS: { key: string; dir: number[]; d: number }[] = [
  { key: "taban", dir: [], d: 0 },
  { key: "omuz", dir: [0, 0, 1], d: 0.1 },
  { key: "kol", dir: [0, 1, 0], d: 0.12 },
  { key: "dirsek", dir: [0, 0, 1], d: 0.12 }, // kolun ucundan yukarı kalkar; modül yana (−y) çıkarken önünü kapatmasın
  { key: "onkol", dir: [0, 0, 1], d: 0.1 },
  { key: "bilek", dir: [0, 0, 1], d: 0.08 },
  { key: "flans", dir: [0, 0, 1], d: 0.06 },
];

export const STAUBLI_YELLOW = 0xf2a81d;

async function loadGeo(name: string): Promise<BufferGeometry> {
  // ağ hatasında birkaç kez dene (aynı anda çok dosya istenince tarayıcı ara sıra "Failed to fetch" veriyor)
  let g: BufferGeometry | null = null;
  for (let k = 0; !g; k++) {
    try { g = await new STLLoader().loadAsync(DIR + name + ".stl"); }
    catch (e) { if (k >= 3) throw e; await new Promise((r) => setTimeout(r, 400 * (k + 1))); }
  }
  return toCreasedNormals(g, (35 * Math.PI) / 180);
}

// Uç ekipmanı: hızlı takım değiştirici (robot tarafı + takım tarafı) ve pnömatik paralel tutucu. tool0 çerçevesinde, +z dışarı.
function tool(): { group: Group; changer: Object3D[]; body: Object3D[]; jaws: Object3D[]; jawL: Object3D; jawR: Object3D; toolSide: Group; bodyG: Group; jawG: Group } {
  const g = new Group();
  const dark = std(0x2b3036, 0.45, 0.6);
  const alu = std(0xb8c0c6, 0.35, 0.8);
  const blue = std(0x2c5fb0, 0.4, 0.5);
  const robotSide = new Group();
  const rs = new Mesh(new CylinderGeometry(0.034, 0.034, 0.018, 40).rotateX(Math.PI / 2), alu);
  rs.position.z = 0.009;
  const lock = new Mesh(new CylinderGeometry(0.016, 0.016, 0.01, 24).rotateX(Math.PI / 2), dark);
  lock.position.z = 0.022;
  robotSide.add(rs, lock);
  const toolSide = new Group();
  const ts = new Mesh(new CylinderGeometry(0.034, 0.034, 0.016, 40).rotateX(Math.PI / 2), dark);
  ts.position.z = 0.026;
  toolSide.add(ts);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const pin = new Mesh(new CylinderGeometry(0.003, 0.003, 0.012, 8).rotateX(Math.PI / 2), alu);
    pin.position.set(Math.cos(a) * 0.024, Math.sin(a) * 0.024, 0.036);
    toolSide.add(pin);
  }
  const bodyG = new Group();
  const body = new Mesh(new RoundedBoxGeometry(0.08, 0.05, 0.06, 2, 0.006), blue);
  body.position.z = 0.064;
  const cap = new Mesh(new BoxGeometry(0.09, 0.012, 0.05), alu);
  cap.position.z = 0.1;
  bodyG.add(body, cap);
  for (const s of [-1, 1]) {
    const port = new Mesh(new CylinderGeometry(0.004, 0.004, 0.01, 10), alu);
    port.rotation.z = Math.PI / 2;
    port.position.set(s * 0.044, 0.012, 0.06);
    bodyG.add(port);
  }
  const jawG = new Group();
  const mkJaw = (s: number) => {
    const j = new Group();
    const slide = new Mesh(new BoxGeometry(0.022, 0.03, 0.012), alu);
    slide.position.z = 0.112;
    const finger = new Mesh(new BoxGeometry(0.012, 0.022, 0.05), dark);
    finger.position.set(-s * 0.004, 0, 0.14);
    j.add(slide, finger);
    j.position.x = s * 0.02;
    jawG.add(j);
    return j;
  };
  const jawL = mkJaw(-1), jawR = mkJaw(1);
  // iç içe: takım tarafı ayrılınca tutucu ve parmaklar da onunla gider
  g.add(robotSide, toolSide);
  toolSide.add(bodyG);
  bodyG.add(jawG);
  return { group: g, changer: [robotSide, toolSide], body: [bodyG], jaws: [jawG], jawL, jawR, toolSide, bodyG, jawG };
}

export async function buildStaubli(scale: number): Promise<RobotModel> {
  const geos = await Promise.all(LINKS.map(loadGeo));
  const paint = (i: number) => (i >= 5 ? std(0x9a9da0, 0.35, 0.7) : std(STAUBLI_YELLOW, 0.38, 0.15));
  const root = new Group();
  root.scale.setScalar(scale);
  const ros = new Group(); // ROS (z yukarı, x ön) → three (y yukarı); robotun önü +z'ye bakar
  ros.rotation.set(-Math.PI / 2, 0, -Math.PI / 2, "YXZ");
  root.add(ros);
  const nodes: Object3D[] = [ros];
  const own: Mesh[] = [];
  for (let i = 0; i < LINKS.length; i++) {
    const mesh = new Mesh(geos[i], paint(i));
    mesh.castShadow = true;
    own.push(mesh);
    if (i === 0) { ros.add(mesh); continue; }
    const jd = J[i - 1];
    const n = new Group();
    n.name = `j${i}`;
    n.position.set(...(jd.xyz as [number, number, number]));
    nodes[i - 1].add(n);
    n.add(mesh);
    nodes.push(n);
  }
  const tool0 = new Group();
  nodes[6].add(tool0);
  const T = tool();
  tool0.add(T.group);

  const joints: ArmJoint[] = J.map((jd, i) => {
    const m = new JointModule(jd.mod.r, { reducer: jd.mod.reducer, driver: false });
    nodes[i].add(m.mount); // stator ebeveyne bağlı
    m.place(new Vector3(...jd.mod.pos), new Vector3(...jd.mod.axis), new Vector3(...jd.mod.out));
    return {
      key: `j${i + 1}`, node: nodes[i + 1], axis: new Vector3(...jd.axis), rest: new Quaternion(), home: jd.home * D2R,
      min: jd.lim[0] * D2R, max: jd.lim[1] * D2R, ratio: jd.ratio, gravity: jd.gravity, module: m, q: 0,
    };
  });
  for (const j of joints) setJoint(j, j.home);

  const parts = PARTS.map((p, i) => makePart(p.key, "link", i === 0 ? null : nodes[i], [own[i]], p.dir, p.d, i === 0 ? null : i - 1));
  parts.push(
    makePart("degistirici", "tool", T.toolSide, T.changer, [0, 0, 1], 0.05, null),
    makePart("tutucu", "tool", T.bodyG, T.body, [0, 0, 1], 0.1, null),
    makePart("parmak", "tool", T.jawG, T.jaws, [0, 0, 1], 0.14, null),
  );
  // takım değiştiricinin robot tarafı flanşla birlikte; ayrılınca takım tarafı ondan kopar
  parts[parts.length - 3].meshes = [];
  T.changer.forEach((o) => o.traverse((m) => { if ((m as Mesh).isMesh) parts[parts.length - 3].meshes.push(m as Mesh); }));

  // dozaj şırıngası: parmakların arasında tutulur; ucu tool0'dan 0.21 m ileride (iş noktası)
  const nozzle = new Group();
  const glassM = new MeshStandardMaterial({ color: 0xd8f1f6, roughness: 0.1, transparent: true, opacity: 0.45 });
  const body = new Mesh(new CylinderGeometry(0.011, 0.011, 0.07, 20).rotateX(Math.PI / 2), glassM);
  body.position.z = 0.14;
  const liquid = new Mesh(new CylinderGeometry(0.008, 0.008, 0.05, 16).rotateX(Math.PI / 2), new MeshStandardMaterial({ color: 0x2f8fff, emissive: 0x1a5fd0, emissiveIntensity: 0.6 }));
  liquid.position.z = 0.145;
  const needle = new Mesh(new CylinderGeometry(0.0025, 0.0015, 0.035, 10).rotateX(Math.PI / 2), std(0xc9ced2, 0.25, 0.9));
  needle.position.z = 0.192;
  nozzle.add(body, liquid, needle);
  nozzle.visible = false;
  T.bodyG.add(nozzle);

  let g = 0;
  const R: RobotModel = {
    kind: "staubli", root, parts, joints, tool0, tcp: new Vector3(0, 0, 0.21), scale, grip: 0, nozzle,
    tick: (dt) => {
      // pnömatik: hızlı vuruş
      g += (R.grip - g) * Math.min(1, dt * 14);
      const open = 1 - g;
      T.jawL.position.x = -0.012 - 0.012 * open;
      T.jawR.position.x = 0.012 + 0.012 * open;
    },
  };
  return R;
}

export type { MeshStandardMaterial };
