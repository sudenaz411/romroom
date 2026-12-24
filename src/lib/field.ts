import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Raycaster, SphereGeometry, SRGBColorSpace, TubeGeometry, Vector2, Vector3,
  type Sprite,
} from "three";
import { EQ_KEYS, EQS, FIELD_NOTE, GRIPS, KINDS, STEPS, type Eq, type Grip, type Kind } from "../content-field";
import { rng } from "../ai/arm";
import { std } from "../exhibits/common";
import type { LibCell } from "./cell";
import { Demo, PRE, type Res } from "./demo";
import { ALU, box, CAM, label, T, tray } from "./props";

// Saha ekipmanları: sensör → I/O kutusu → switch → PLC → robot → tutucu → geri bildirim zinciri.
// Kablolar sahnede gerçek yollarından geçer; sinyal noktaları o yolların üstünde yürür (send()).
const BELT = { x0: 0.075, x1: 0.66, z: 0.16, w: 0.1, y: T + 0.05 };
const STOP = 0.111, BEAM = 0.1; // parçanın durduğu yer, ışık demeti
const P = { r: 0.017, h: 0.045, grip: 0.03 };
const BIN = { x: -0.2, z: 0.2, w: 0.2, d: 0.17 };
const PZ = -0.36; // pano üstündeki kabloların derinliği
type Node = Eq | "robot" | "valve";
type Wire = { a: Node; b: Node; kind: Kind; pts: Vector3[]; arm: boolean; mat: MeshStandardMaterial | null; only?: Grip };
type Part = { o: Mesh; state: "belt" | "held" | "bin" };
const v = (x: number, y: number, z: number) => new Vector3(x, T + y, z);

// köşeleri yuvarlatılmış yol
function rounded(p: Vector3[], r = 0.022): Vector3[] {
  const out = [p[0]];
  for (let i = 1; i < p.length - 1; i++) for (const q of [p[i - 1], p[i + 1]]) {
    const d = q.clone().sub(p[i]), L = d.length();
    out.push(p[i].clone().addScaledVector(d, Math.min(r, L * 0.4) / L));
  }
  out.push(p[p.length - 1]);
  return out;
}

export class FieldDemo extends Demo {
  readonly proc = "field" as const;
  sel: Eq | null = null;
  hover: Eq | null = null;
  grip: Grip = "elektrikli";
  stepMode = false;
  waiting = false; // adım adım kipinde "Sonraki adım" bekleniyor
  step = -1;
  private go = false;
  private wires: Wire[] = [];
  private proxies = new Map<Eq, Mesh>();
  private frames: Record<"sel" | "hot", LineSegments>;
  private tagsOf = new Map<Eq, Sprite>();
  private hot: Node | null = null;
  private dots: Mesh[] = [];
  private flow: { w: Wire; rev: boolean; k: number; T: number } | null = null;
  private parts: Part[] = [];
  private cur: Part | null = null;
  private moving = false; // bant
  private count = 0;
  private wired = true;
  private slip = false;
  private token = 0; // tek cihaz gösterimi: yenisi başlayınca eskisi bırakılır
  private beam: Mesh;
  private stripes: Mesh[] = [];
  private led: Record<"sensor" | "di" | "do" | "di2" | "run" | "conv" | "valve", MeshStandardMaterial>;
  private ports: MeshStandardMaterial[] = [];
  private portT = 0;
  private pneu = new Group();
  private jaws: Mesh[] = [];
  private pneuBits = new Group();
  private jack: Mesh;
  private scr: CanvasRenderingContext2D;
  private tex: CanvasTexture;
  private drawn = "";
  private hmi = { txt: "Hazır", bad: false, grip: "boş" };

  constructor(c: LibCell) {
    super(c);
    const G = this.group;
    const dark = std(0x1b2024, 0.55, 0.4), light = std(0xc9d0d4, 0.5, 0.15), steel = std(0x9aa4ab, 0.35, 0.8), gray = std(0x59636a, 0.5, 0.3);
    const lamp = (col: number) => std(0x15201a, 0.4, 0, { emissive: new Color(col), emissiveIntensity: 0 });
    const cyl = (r: number, h: number, m: MeshStandardMaterial, x: number, y: number, z: number, seg = 24) => { const q = new Mesh(new CylinderGeometry(r, r, h, seg), m); q.position.set(x, y, z); q.castShadow = q.receiveShadow = true; return q; };
    this.led = { sensor: lamp(0xffb21a), di: lamp(0x2aff7a), do: lamp(0xffb21a), di2: lamp(0x2aff7a), run: lamp(0x2aff7a), conv: lamp(0xff5fd8), valve: lamp(0xffb21a) };

    // pano: montaj sacı, DIN rayı, kablo kanalı
    G.add(box(0.48, 0.32, 0.006, std(0x7f898f, 0.55, 0.35), -0.44, T + 0.2, -0.405), box(0.46, 0.035, 0.008, steel, -0.44, T + 0.2, -0.398));
    for (const x of [-0.66, -0.22]) G.add(box(0.02, 0.05, 0.03, gray, x, T + 0.025, -0.4));
    // PLC: işlemci ve iki modül
    G.add(box(0.05, 0.11, 0.05, gray, -0.605, T + 0.2, -0.37), box(0.034, 0.11, 0.046, light, -0.562, T + 0.2, -0.372), box(0.034, 0.11, 0.046, light, -0.527, T + 0.2, -0.372));
    const pl = label(["PLC"], "#14324f", 0.042, 0.022);
    pl.position.set(-0.605, T + 0.215, -0.3445);
    this.led.run.name = "run";
    G.add(pl, box(0.007, 0.007, 0.003, this.led.run, -0.62, T + 0.242, -0.344));
    for (const x of [-0.562, -0.527]) for (let i = 0; i < 6; i++) G.add(box(0.02, 0.008, 0.004, dark, x, T + 0.165 + i * 0.012, -0.348));
    // Ethernet anahtarı: port sırası ve ledler
    G.add(box(0.055, 0.13, 0.05, std(0x2f3a40, 0.4, 0.5), -0.42, T + 0.2, -0.37));
    for (let i = 0; i < 6; i++) {
      const y = T + 0.156 + i * 0.017, m = lamp(0x2aff7a);
      this.ports.push(m);
      G.add(box(0.016, 0.012, 0.004, std(0x0a0c0e, 0.5, 0.2), -0.412, y, -0.344), box(0.005, 0.005, 0.003, m, -0.433, y, -0.344));
    }
    // seri–Ethernet dönüştürücü: üstte RJ45, altta seri klemens
    G.add(box(0.042, 0.1, 0.045, std(0x3c4a52, 0.45, 0.4), -0.27, T + 0.2, -0.372), box(0.016, 0.012, 0.004, dark, -0.27, T + 0.228, -0.3485), box(0.03, 0.014, 0.008, std(0x2f8a4c, 0.6, 0), -0.27, T + 0.163, -0.348), box(0.006, 0.006, 0.003, this.led.conv, -0.27, T + 0.2, -0.348));

    // uzak I/O kutusu: eğik ayakta, sekiz yuvarlak konnektör
    const io = new Group();
    io.position.copy(v(0.5, 0.05, -0.24));
    io.rotation.x = 0.7;
    io.add(box(0.13, 0.03, 0.075, std(0xd8a21c, 0.45, 0.1)));
    for (let i = 0; i < 8; i++) {
      const x = -0.045 + (i % 4) * 0.03, z = i < 4 ? -0.016 : 0.018;
      io.add(cyl(0.0075, 0.012, dark, x, 0.02, z), box(0.005, 0.003, 0.005, i === 0 ? this.led.di : i === 1 ? this.led.di2 : i === 4 ? this.led.do : std(0x15201a, 0.4, 0), x + 0.011, 0.0165, z));
    }
    G.add(io, box(0.1, 0.045, 0.02, gray, 0.5, T + 0.0225, -0.255));

    // bant
    const L = BELT.x1 - BELT.x0, bx = (BELT.x0 + BELT.x1) / 2;
    G.add(box(L, 0.014, BELT.w, std(0x15181a, 0.85, 0.05), bx, BELT.y - 0.007, BELT.z));
    for (const s of [-1, 1]) G.add(box(L, 0.026, 0.008, ALU, bx, BELT.y - 0.015, BELT.z + s * (BELT.w / 2 + 0.004)));
    for (const x of [0.12, 0.6]) for (const s of [-1, 1]) G.add(box(0.02, 0.026, 0.012, ALU, x + 0.03, T + 0.013, BELT.z + s * 0.045));
    G.add(box(0.008, 0.024, BELT.w, steel, BELT.x0 + 0.004, BELT.y + 0.006, BELT.z)); // durdurma sacı
    for (let i = 0; i < 9; i++) { const m = box(0.003, 0.0006, BELT.w - 0.008, std(0x3a4146, 0.8, 0), 0, BELT.y + 0.0002, BELT.z); m.castShadow = false; this.stripes.push(m); G.add(m); }
    // sensör, karşısında reflektör, aradaki ışık demeti
    G.add(box(0.014, 0.075, 0.006, steel, BEAM, T + 0.04, BELT.z + 0.083), box(0.018, 0.034, 0.022, std(0x1f5fa8, 0.4, 0.1), BEAM, T + 0.075, BELT.z + 0.073), box(0.007, 0.004, 0.007, this.led.sensor, BEAM, T + 0.094, BELT.z + 0.073));
    G.add(box(0.014, 0.07, 0.005, steel, BEAM, T + 0.035, BELT.z - 0.077), box(0.022, 0.026, 0.004, std(0xb8322a, 0.25, 0.3), BEAM, T + 0.073, BELT.z - 0.073));
    const bm = new MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.8 });
    this.beam = new Mesh(new CylinderGeometry(0.0013, 0.0013, 1, 8), bm);
    this.beam.rotation.x = Math.PI / 2;
    this.marks.add(this.beam);
    // kutu
    const tr = tray(BIN.w, BIN.d, 0.03, 0.005, std(0x2f7d4a, 0.6, 0.02));
    tr.position.set(BIN.x, T, BIN.z);
    G.add(tr);

    // HMI: ayaklı dokunmatik panel
    const cv = document.createElement("canvas");
    cv.width = 480; cv.height = 300;
    this.scr = cv.getContext("2d")!;
    this.tex = new CanvasTexture(cv);
    this.tex.colorSpace = SRGBColorSpace;
    this.tex.anisotropy = 8;
    const hm = new Group();
    hm.position.copy(v(-0.53, 0.115, 0.2));
    hm.rotation.set(-0.35, 0.18, 0, "YXZ");
    const sm = new Mesh(new PlaneGeometry(0.208, 0.13), new MeshBasicMaterial({ map: this.tex }));
    sm.position.z = 0.0115;
    hm.add(box(0.225, 0.148, 0.022, dark), sm);
    G.add(hm, cyl(0.011, 0.09, steel, -0.53, T + 0.045, 0.185), cyl(0.045, 0.008, dark, -0.53, T + 0.004, 0.185));

    // pnömatik: vana adası ve kendi kabloları
    this.pneuBits.add(box(0.09, 0.03, 0.045, light, 0.3, T + 0.015, -0.32), box(0.02, 0.028, 0.04, dark, 0.28, T + 0.044, -0.32), box(0.02, 0.028, 0.04, dark, 0.305, T + 0.044, -0.32), box(0.006, 0.004, 0.006, this.led.valve, 0.28, T + 0.06, -0.31));
    const vl = label(["VANA"], "#14324f", 0.05, 0.016);
    vl.position.set(0.3, T + 0.015, -0.2965);
    this.pneuBits.add(vl);
    G.add(this.pneuBits);

    // kablolar
    this.wire("sensor", "io", "v24", [v(BEAM, 0.06, 0.245), v(BEAM, 0.007, 0.245), v(BEAM, 0.007, 0.05), v(0.44, 0.007, 0.05), v(0.44, 0.007, -0.16), v(0.455, 0.06, -0.215)]);
    this.wire("io", "switch", "eth", [v(0.56, 0.05, -0.25), v(0.59, 0.007, -0.3), v(0.59, 0.007, -0.425), v(-0.17, 0.007, -0.425), v(-0.17, 0.035, PZ), v(-0.397, 0.035, PZ), v(-0.397, 0.15, PZ + 0.02)]);
    this.wire("switch", "plc", "eth", [v(-0.43, 0.15, PZ + 0.02), v(-0.43, 0.095, PZ), v(-0.6, 0.095, PZ), v(-0.6, 0.15, PZ + 0.01)]);
    this.wire("switch", "conv", "eth", [v(-0.404, 0.15, PZ + 0.02), v(-0.404, 0.11, PZ), v(-0.33, 0.11, PZ), v(-0.33, 0.265, PZ), v(-0.27, 0.265, PZ), v(-0.27, 0.23, PZ + 0.012)]);
    this.wire("switch", "robot", "eth", [v(-0.41, 0.15, PZ + 0.02), v(-0.41, 0.065, PZ), v(-0.15, 0.065, PZ), v(-0.12, 0.012, PZ), v(-0.06, 0.03, -0.34)]);
    this.wire("switch", "hmi", "eth", [v(-0.437, 0.15, PZ + 0.02), v(-0.437, 0.055, PZ), v(-0.665, 0.055, PZ), v(-0.665, 0.007, -0.32), v(-0.665, 0.007, 0.13), v(-0.53, 0.007, 0.13), v(-0.53, 0.09, 0.18)]);
    this.wire("switch", "camera", "eth", [v(-0.42, 0.265, PZ), v(-0.42, 0.33, PZ), v(-0.665, 0.33, -0.4), v(-0.665, 1.09, -0.42), v(-0.665, 1.09, 0.05), v(0, 1.09, 0.05), v(0, 1.02, 0.035)]);
    this.wire("conv", "grip", "rs", [v(-0.27, 0.16, PZ + 0.02), v(-0.27, 0.05, PZ), v(-0.13, 0.05, PZ), v(-0.1, 0.012, -0.3), v(-0.06, 0.03, -0.3)], true, "elektrikli");
    this.wire("io", "valve", "v24", [v(0.455, 0.05, -0.26), v(0.42, 0.007, -0.3), v(0.345, 0.012, -0.32)], false, "pnomatik");
    this.wire("valve", "grip", "air", [v(0.255, 0.03, -0.32), v(0.2, 0.01, -0.34), v(0.06, 0.03, -0.34)], true, "pnomatik");
    this.wire("io", "grip", "v24", [v(0.485, 0.04, -0.2), v(0.4, 0.007, -0.24), v(0.14, 0.007, -0.26), v(0.05, 0.03, -0.3)], true, "pnomatik");
    this.jack = box(0.012, 0.02, 0.012, std(0xffb52e, 0.5, 0), 0, 0, 0);
    G.add(this.jack);

    // sinyal noktaları
    const s = new SphereGeometry(0.0085, 14, 10);
    for (let i = 0; i < 5; i++) { const m = new Mesh(s, new MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true })); m.renderOrder = 36; m.visible = false; this.dots.push(m); this.marks.add(m); }

    // tıklama kutuları (görünmez) ve çerçeveler
    const px = (k: Eq, w: number, h: number, d: number, p: Vector3) => { const m = new Mesh(new BoxGeometry(w, h, d)); m.visible = false; m.position.copy(p); m.userData.eq = k; this.proxies.set(k, m); this.marks.add(m); };
    px("sensor", 0.05, 0.1, 0.05, v(BEAM, 0.055, BELT.z + 0.075));
    px("io", 0.15, 0.09, 0.09, v(0.5, 0.05, -0.24));
    px("switch", 0.07, 0.145, 0.07, v(-0.42, 0.2, -0.37));
    px("plc", 0.14, 0.13, 0.07, v(-0.57, 0.2, -0.37));
    px("conv", 0.06, 0.115, 0.07, v(-0.27, 0.2, -0.37));
    px("camera", 0.1, 0.13, 0.12, new Vector3(CAM.x, CAM.y + 0.045, CAM.z));
    px("hmi", 0.24, 0.17, 0.09, v(-0.53, 0.115, 0.2));
    px("grip", 0.16, 0.17, 0.09, new Vector3());
    const eg = new EdgesGeometry(new BoxGeometry(1, 1, 1)) as BufferGeometry;
    const mk = (col: number) => { const l = new LineSegments(eg, new LineBasicMaterial({ color: col, depthTest: false, transparent: true })); l.matrixAutoUpdate = false; l.renderOrder = 33; l.visible = false; this.marks.add(l); return l; };
    this.frames = { sel: mk(0xffd48a), hot: mk(0x7fffb0) };
  }

  private wire(a: Node, b: Node, kind: Kind, p: Vector3[], arm = false, only?: Grip): void {
    const pts = rounded(p);
    const base = { v24: 0x8a6a22, eth: 0x1f7f5a, rs: 0x7a3f70, air: 0x3f78b8 }[kind];
    const mat = std(base, 0.6, 0, { emissive: new Color(KINDS[kind][0]), emissiveIntensity: 0 });
    const curve = new CatmullRomCurve3(pts, false, "centripetal");
    const m = new Mesh(new TubeGeometry(curve, pts.length * 7, kind === "air" ? 0.0036 : 0.0028, 7), mat);
    m.castShadow = true;
    (only === "pnomatik" ? this.pneuBits : this.group).add(m);
    this.wires.push({ a, b, kind, pts: curve.getPoints(pts.length * 7), arm, mat, only });
  }

  // odadaki hücreye konacak görüntünün kökleri: düzenek ve bantta bekleyen bir parça (kamera kablosu odada ayrı çizilir)
  still(): Group {
    this.spawn(STOP);
    this.update(0); // HMI yazısı, bant çizgileri ve fiş yerine otursun
    const cam = this.wires.find((w) => w.b === "camera")!;
    const g = this.group.clone(true);
    const i = this.group.children.findIndex((o) => o instanceof Mesh && o.material === cam.mat);
    g.children[i].removeFromParent();
    return g;
  }
  // robot yüklendikten sonra bir kez: pnömatik tutucu, elektriklinin yerine geçer
  private built = false;
  private build(): void {
    if (this.built) return;
    this.built = true;
    const R = this.c.robot, z = R.tcp.z, ax = this.arm.closeDir;
    const g = this.pneu, body = std(0xb9c2c8, 0.35, 0.6), dark = std(0x23292d, 0.5, 0.4);
    g.rotation.z = Math.atan2(ax.y, ax.x); // yerel x = parmakların kapanma ekseni
    const flange = new Mesh(new CylinderGeometry(0.034, 0.034, 0.02, 32), dark);
    flange.rotation.x = Math.PI / 2;
    flange.position.z = 0.012;
    g.add(flange, box(0.09, 0.052, z - 0.075, body, 0, 0, 0.02 + (z - 0.075) / 2), box(0.1, 0.03, 0.012, dark, 0, 0, z - 0.052));
    for (const s of [-1, 1]) {
      const j = new Mesh(new BoxGeometry(0.012, 0.022, 0.054), dark);
      j.castShadow = true;
      this.jaws.push(j);
      g.add(j);
      const f = new Mesh(new CylinderGeometry(0.005, 0.005, 0.02, 12), std(0x2b6fb0, 0.4, 0.1)); // hava rakoru
      f.position.set(s * 0.02, 0.034, 0.05);
      g.add(f);
    }
    g.add(box(0.01, 0.006, 0.03, std(0xffb52e, 0.5, 0), 0.03, -0.029, z - 0.09)); // silindir sensörü
    g.visible = false;
    R.tool0.add(g);
  }
  private applyGrip(on: boolean): void {
    if (!this.c.robot) return;
    this.build();
    const pn = on && this.grip === "pnomatik";
    this.pneu.visible = this.pneuBits.visible = pn;
    for (const p of this.c.robot.parts) if (p.kind === "tool") for (const m of p.meshes) m.visible = !pn;
  }

  override clearPos(): Vector3 { return v(0.42, 0.36, -0.1); } // kameranın görüşünün dışında
  clear(): void {
    this.token++;
    for (const p of this.parts) p.o.removeFromParent();
    this.parts = [];
    this.cur = null;
    this.flow = null;
    this.hot = null;
    this.untag();
    this.unline("t");
    this.sel = this.hover = null;
    this.applyGrip(false);
  }
  reset(seed: number): void {
    const keep = this.sel;
    this.clear();
    this.sel = keep;
    this.rnd = rng(seed * 13 + 1);
    this.count = 0;
    this.step = -1;
    this.moving = this.waiting = this.slip = false;
    this.wired = true;
    this.hmi = { txt: "Hazır", bad: false, grip: "boş" };
    this.applyGrip(true);
    this.c.vision.setRoi([[0.085, 0.115], [0.27, 0.115], [0.27, 0.205], [0.085, 0.205]].map(([x, z]) => new Vector3(x, BELT.y, z)));
    this.c.now = "Bir cihaza tıkla ya da ▶ ile sinyalin yolunu izle.";
    // tıklanabilir cihazların adları
    const lift: Partial<Record<Eq, number>> = { switch: 0.15, hmi: 0.115, io: 0.085, camera: -0.1, sensor: -0.075 };
    for (const k of EQ_KEYS) {
      if (k === "grip") continue;
      const p = this.proxies.get(k)!.position.clone();
      p.y += lift[k] ?? 0.105;
      this.tagsOf.set(k, this.tag(`eq-${k}`, EQS[k].tag, p, "#4fd8ea"));
    }
    this.tagsOf.set("grip", this.tag("eq-grip", EQS.grip.tag, new Vector3(), "#4fd8ea"));
  }
  async exec(): Promise<Res> { return "ok"; } // beceri akışı yok, run() kullanılır
  summary(): string { return ""; }
  stats(): string { return ""; }
  panel(): string { return ""; }
  focus(): void { if (this.c.follow || !this.c.running) this.c.flyCam(v(0.22, 0.84, 2.0), v(-0.02, 0.42, -0.05)); }
  get info() {
    const k = this.sel;
    return k && (k === "grip" ? { ...EQS.grip, ...GRIPS[this.grip] } : k === "conv" && this.grip === "pnomatik" ? { ...EQS.conv, here: "Şu an boşta: pnömatik tutucu seri hat kullanmaz. Elektrikli tutucuyu takınca çalışır." } : EQS[k]);
  }
  get camOn(): boolean { return this.sel === "camera" || this.step === 5; }

  act(k: string): string {
    if (k === "grip") {
      if (this.c.running) return "Tutucu, çevrim durunca değiştirilebilir.";
      this.grip = this.grip === "elektrikli" ? "pnomatik" : "elektrikli";
      this.applyGrip(true);
      this.select("grip");
      return `${GRIPS[this.grip].name} takıldı.`;
    }
    if (k === "wire") {
      this.wired = !this.wired;
      return this.wired ? "Sensör kablosu takıldı." : "Sensör kablosu çıkık: parça gelse de sinyal I/O kutusuna ulaşmaz.";
    }
    if (k === "slip") { this.slip = true; return "Sonraki kavramada parça kayacak; “kavradım” bilgisi gelmeyecek."; }
    return "";
  }

  // ---------- tıklama ----------
  private ray = new Raycaster();
  pick(ndc: Vector2): Eq | null {
    this.ray.setFromCamera(ndc, this.c.camera);
    for (const [k, s] of this.tagsOf) if (this.ray.intersectObject(s, false).length) return k; // ad etiketi de tıklanır
    const h = this.ray.intersectObjects([...this.proxies.values()], false)[0];
    return h ? (h.object.userData.eq as Eq) : null;
  }
  select(k: Eq | null): void {
    this.sel = k;
    if (!k) { this.c.follow = true; this.focus(); return; }
    const p = this.proxies.get(k)!.getWorldPosition(new Vector3());
    const off: Record<Eq, [number, number, number]> = {
      sensor: [0.28, 0.26, 0.5], io: [0.02, 0.4, 0.55], switch: [0.12, 0.2, 0.75], plc: [0.16, 0.2, 0.75], conv: [0.1, 0.2, 0.75],
      camera: [0.35, 0.05, 0.85], grip: [0.3, 0.2, 0.75], hmi: [0.12, 0.2, 0.6],
    };
    this.c.follow = false;
    this.c.flyCam(p.clone().add(new Vector3(...off[k])), p.clone().add(new Vector3(0, k === "camera" ? -0.12 : 0, 0)));
    if (!this.c.running) this.show(k).catch(console.error);
  }
  // seçilen cihazın işi, hücrenin üstünde kısa gösterim
  private async show(k: Eq): Promise<void> {
    const my = ++this.token, on = () => my === this.token && !this.c.running;
    this.flow = null;
    this.lights();
    await this.sleep(0.9);
    const S = async (...a: Parameters<FieldDemo["send"]>) => { if (on()) await this.send(...a); };
    if (!on()) return;
    switch (k) {
      case "sensor": {
        const p = this.spawn(0.24);
        await this.belt(p, on);
        if (!on()) return;
        this.led.sensor.emissiveIntensity = 2.4;
        await this.sleep(0.5);
        await S(["sensor", "io"]);
        if (on()) { await this.sleep(0.8); if (on()) { this.kill(p); this.lights(); } }
        return;
      }
      case "io": await S(["sensor", "io"]); if (on()) this.led.di.emissiveIntensity = 2.4; await S(["io", "switch"]); break;
      case "switch": for (const d of ["plc", "hmi", "robot", "camera"] as const) await S([d === "plc" ? "io" : "plc", "switch", d]); break;
      case "plc": await S(["io", "switch", "plc"]); await this.sleep(0.4); await S(["plc", "switch", "robot"]); break;
      case "camera": {
        const p = this.spawn(STOP + 0.02);
        await this.sleep(0.5);
        if (!on()) return;
        const t = this.look();
        await this.sleep(0.8);
        if (t) await S(["camera", "switch", "robot"]);
        await this.sleep(1.5);
        if (on()) { this.kill(p); this.unline("t"); }
        return;
      }
      case "conv":
        if (this.grip === "pnomatik") break; // seri konuşan cihaz takılı değil
        await S(["switch", "conv"]); await S(["conv", "grip"]); await S(["grip", "conv"]); await S(["conv", "switch"]);
        break;
      case "grip":
        await this.command(on);
        if (!on()) return;
        await this.arm.grip(0.034, 0.7);
        await this.report(on);
        await this.sleep(0.5);
        if (on()) await this.arm.grip(this.arm.maxOpen, 0.5);
        break;
      case "hmi": await S(["plc", "switch", "hmi"]); break;
    }
    if (on()) this.lights();
  }
  private lights(): void { for (const m of Object.values(this.led)) m.emissiveIntensity = 0; }

  // ---------- sinyal ----------
  private async send(path: Node[], ok: () => boolean = () => true): Promise<void> {
    for (let i = 1; i < path.length && !this.stop && ok(); i++) {
      const [a, b] = [path[i - 1], path[i]];
      const w = this.wires.find((q) => (!q.only || q.only === this.grip) && ((q.a === a && q.b === b) || (q.a === b && q.b === a)));
      if (!w) throw new Error(`kablo yok: ${a}-${b}`);
      const f = (this.flow = { w, rev: w.a !== a, k: 0, T: Math.min(1.7, 0.7 + this.route(w).length * 0.012) });
      this.hot = a;
      await this.arm.until(() => f.k >= 1 || this.flow !== f || this.stop);
      if (this.flow === f) this.flow = null;
      this.hot = b;
      if (a === "switch" || b === "switch") this.portT = 0.5;
      await this.sleep(0.15);
    }
  }
  private route(w: Wire): Vector3[] {
    if (!w.arm) return w.pts;
    const R = this.c.robot, at = (o: { getWorldPosition(p: Vector3): Vector3 }) => o.getWorldPosition(new Vector3());
    return [...w.pts, ...R.joints.map((j) => at(j.node)), at(R.tool0), this.arm.tcp().lerp(at(R.tool0), 0.5)];
  }
  // kapan komutu ve kavrama cevabı: tutucu türüne göre ayrı yoldan
  private async command(ok?: () => boolean): Promise<void> {
    if (this.grip === "elektrikli") { this.led.conv.emissiveIntensity = 2; await this.send(["plc", "switch", "conv", "grip"], ok); }
    else { await this.send(["plc", "switch", "io"], ok); this.led.do.emissiveIntensity = 2.4; await this.send(["io", "valve"], ok); this.led.valve.emissiveIntensity = 2.4; await this.send(["valve", "grip"], ok); }
  }
  private async report(ok?: () => boolean): Promise<void> {
    if (this.grip === "elektrikli") await this.send(["grip", "conv", "switch", "plc"], ok);
    else { await this.send(["grip", "io"], ok); this.led.di2.emissiveIntensity = 2.4; await this.send(["io", "switch", "plc"], ok); }
  }

  // ---------- bant ve parça ----------
  private spawn(x: number): Part {
    const o = new Mesh(new CylinderGeometry(P.r, P.r, P.h, 36).translate(0, P.h / 2, 0), std(0xf07a1e, 0.45, 0.05));
    o.castShadow = o.receiveShadow = true;
    o.position.set(x, BELT.y, BELT.z + (this.rnd() - 0.5) * 0.02);
    this.group.add(o);
    const p: Part = { o, state: "belt" };
    this.parts.push(p);
    return p;
  }
  private kill(p: Part): void { p.o.removeFromParent(); this.parts = this.parts.filter((q) => q !== p); }
  private async belt(p: Part, ok: () => boolean = () => true): Promise<void> {
    this.cur = p;
    this.moving = true;
    await this.arm.until(() => p.o.position.x <= STOP || this.stop || !ok());
    this.moving = false;
  }
  private look(): Vector3 | null {
    const V = this.c.vision;
    this.c.flash = 1;
    V.capture([this.c.overlay]);
    const b = V.segment(200, [10, 45]).sort((a, q) => q.maxU - q.minU - (a.maxU - a.minU))[0];
    if (!b) return null;
    const d = V.analyze(b), t = V.toWorld(d.u, d.v, BELT.y + P.h);
    this.circle("t", t.clone().setY(t.y + 0.002), P.r + 0.004, "#7fffb0");
    return t;
  }

  // ---------- çevrim ----------
  next(): void { this.go = true; }
  private async at(i: number, text: string): Promise<boolean> {
    if (i > 0 && this.stepMode && !this.stop) {
      this.go = false;
      this.waiting = true;
      await this.arm.until(() => this.go || !this.stepMode || this.stop);
      this.waiting = false;
    }
    if (this.stop) return false;
    this.step = i;
    this.say(text);
    await this.sleep(0.5);
    return !this.stop;
  }
  async run(): Promise<void> {
    this.token++;
    this.flow = null;
    for (const p of [...this.parts]) this.kill(p);
    this.unline("t");
    this.sel = null;
    this.count = 0;
    this.focus();
    this.lights();
    await Promise.all([this.arm.grip(this.arm.maxOpen, 0.3), this.arm.moveJ(this.c.qClear)]);
    let ok = true; // arızada HMI ve açıklama ekranda kalır
    for (let n = 0; n < Math.min(3, this.c.limit) && ok && !this.stop; n++) ok = await this.cycle(n);
    if (this.stop && this.cur?.state === "held") { this.c.robot.tool0.remove(this.cur.o); this.kill(this.cur); await this.arm.grip(this.arm.maxOpen, 0.3); }
    if (this.stop) await this.arm.moveJ(this.c.qClear);
    this.lights();
    this.unline("t");
    this.flow = null;
    this.hot = null;
    this.step = -1;
    this.waiting = this.moving = false;
    if (!ok && !this.stop) return;
    this.hmi = { txt: this.stop ? "Durduruldu" : "Hazır", bad: false, grip: "boş" };
    this.say(this.stop ? "Durduruldu." : `${this.count} parça kutuda. Bir cihaza tıkla ya da yeniden çalıştır.`);
  }
  private async cycle(n: number): Promise<boolean> {
    const L = this.led, el = this.grip === "elektrikli";
    this.hot = null;
    this.hmi = { txt: "Parça bekleniyor", bad: false, grip: "boş" };
    if (!(await this.at(0, "Bant parçayı getiriyor."))) return false;
    const p = this.spawn(BELT.x1 - 0.03);
    await this.belt(p);
    this.hot = "sensor";
    L.sensor.emissiveIntensity = 2.4;
    if (!(await this.at(1, "Parça ışık demetini kesti: sensörün çıkışı 24 V oldu."))) return false;
    await this.sleep(0.8);
    if (!(await this.at(2, "24 V sinyali kablodan I/O kutusunun 1 numaralı girişine gidiyor."))) return false;
    if (!this.wired) {
      this.hot = "io";
      this.hmi = { txt: "Sinyal yok: sensör?", bad: true, grip: "boş" };
      this.c.andonFail = 2;
      this.say("Sensör parçayı görüyor ama I/O girişi yanmıyor: kablo çıkık. PLC bir şey bilmediği için robot başlamıyor. Kabloyu tak.");
      await this.arm.until(() => this.wired || this.stop);
      if (this.stop) return false;
      this.say("Kablo takıldı, sinyal yola çıktı.");
    }
    await this.send(["sensor", "io"]);
    L.di.emissiveIntensity = 2.4;
    if (!(await this.at(3, "I/O kutusu sinyali ağ mesajına çevirdi; mesaj switch üzerinden PLC'ye gidiyor."))) return false;
    await this.send(["io", "switch", "plc"]);
    L.run.emissiveIntensity = 2.4;
    if (!(await this.at(4, "PLC: parça var, robot hazır, tutucu boş. Robota “çevrimi başlat” diyor."))) return false;
    this.hmi = { txt: "Robot çalışıyor", bad: false, grip: "boş" };
    await this.send(["plc", "switch", "robot"]);

    for (let tries = 0; ; tries++) {
      if (!(await this.at(5, "PLC kamerayı tetikliyor. Kamera parçayı görüntüden buluyor."))) return false;
      await this.send(["plc", "switch", "camera"]);
      const t = this.look();
      if (!t) { this.hmi = { txt: "Parça bulunamadı", bad: true, grip: "boş" }; this.say("Kamera parçayı bulamadı: çevrim durdu."); return false; }
      this.say(`Kamera parçayı buldu: x ${(t.x * 1000).toFixed(0)}, z ${(t.z * 1000).toFixed(0)} mm. Konum robota gidiyor.`);
      await this.send(["camera", "switch", "robot"]);
      if (this.stop) return false;
      const g = t.clone().setY(BELT.y + P.grip), A = this.arm;
      const up = A.withWrist(A.ik("ust", g.clone().setY(g.y + 0.13), A.q), Math.PI / 2), dn = A.withWrist(A.ik("in", g, up), Math.PI / 2);
      await Promise.all([A.grip(0.034 + PRE, 0.3), A.moveJ(up)]);
      if (this.slip) { this.slip = false; p.o.position.x += 0.07; }
      await A.moveJ(dn, 0.8);
      this.hot = "grip";
      if (!(await this.at(6, el ? "“Kapan” komutu switch'ten dönüştürücüye, oradan RS-485 ile tutucuya gidiyor." : "“Kapan” komutu I/O kutusuna gidiyor; vana açılıyor, hava tutucuyu kapatıyor."))) return false;
      await this.command();
      const hit = p.o.getWorldPosition(new Vector3()).setY(g.y).distanceTo(A.tcp()) < 0.012;
      this.c.robot.grip = A.gripFor(hit ? P.r * 2 : 0.002);
      await this.sleep(0.6);
      if (hit) { this.c.robot.tool0.attach(p.o); p.state = "held"; }
      if (!(await this.at(7, hit ? (el ? "Tutucu parçada durdu: “kavradım, 34 mm” cevabı PLC'ye dönüyor." : "Silindirdeki sensör “kavradım” sinyalini I/O kutusu üzerinden PLC'ye gönderiyor.") : el ? "Tutucu boş kapandı: “parça yok” bilgisi PLC'ye dönüyor." : "Tutucu boş kapandı: silindirdeki sensörden sinyal gelmiyor."))) return false;
      if (hit || el) await this.report();
      if (hit) { this.hmi = { txt: "Parça kavrandı", bad: false, grip: "dolu" }; await A.moveJ(up, 1); break; }
      this.hmi = { txt: "Kavrama yok", bad: true, grip: "boş" };
      this.c.andonFail = 2;
      this.say(tries ? "İkinci kavrama da boş: PLC çevrimi durdurdu." : "Kavrama onayı yok. PLC robotu ilerletmiyor, kameraya yeniden baktırıyor.");
      this.lights();
      L.di.emissiveIntensity = L.run.emissiveIntensity = 2.4;
      await Promise.all([A.grip(A.maxOpen, 0.3), A.moveJ(up, 1)]);
      await A.moveJ(this.c.qClear);
      await this.sleep(1);
      if (tries || this.stop) return false;
    }
    this.unline("t");
    L.sensor.emissiveIntensity = L.di.emissiveIntensity = 0;
    if (!(await this.at(8, "PLC kavramayı onayladı. Robot parçayı kutuya koyuyor."))) return false;
    this.hot = "robot";
    await this.put(p.o, new Vector3(BIN.x + (n - 1) * 0.055, T + 0.005 + P.grip, BIN.z), 0.14, Math.PI / 2);
    p.state = "bin";
    this.c.path.visible = false;
    this.cur = null;
    this.hmi.grip = "boş";
    L.conv.emissiveIntensity = L.do.emissiveIntensity = L.di2.emissiveIntensity = L.valve.emissiveIntensity = 0;
    await this.home();
    if (!(await this.at(9, "PLC sayacı artırdı; yeni durum operatör ekranında."))) return false;
    await this.send(["plc", "switch", "hmi"]);
    this.count++;
    this.hmi = { txt: "Parça tamam", bad: false, grip: "boş" };
    await this.sleep(1.6);
    L.run.emissiveIntensity = 0;
    return !this.stop;
  }

  // ---------- kare ----------
  private m4 = new Vector3();
  override update(dt: number): void {
    if (this.moving) {
      if (this.cur && this.cur.state === "belt") this.cur.o.position.x = Math.max(STOP, this.cur.o.position.x - 0.16 * dt);
    }
    const L = BELT.x1 - BELT.x0 - 0.02;
    if (this.moving) this.off = (this.off + 0.16 * dt) % (L / 9);
    this.stripes.forEach((m, i) => (m.position.x = BELT.x1 - 0.01 - ((i * L) / 9 + this.off)));
    // ışık demeti: parça kesince orada biter
    const cut = this.parts.find((p) => p.state === "belt" && Math.abs(p.o.position.x - BEAM) < P.r);
    const z0 = BELT.z + 0.062, z1 = cut ? cut.o.position.z + P.r * 0.8 : BELT.z - 0.071;
    this.beam.position.set(BEAM, T + 0.078, (z0 + z1) / 2);
    this.beam.scale.y = z0 - z1;
    // çıkarılan sensör fişi
    this.jack.position.copy(this.wired ? v(0.455, 0.075, -0.215) : v(0.4, 0.012, -0.12));
    this.jack.rotation.set(this.wired ? 0.7 : 1.5, 0, this.wired ? 0 : 0.5);
    // sinyal
    const f = this.flow;
    for (const w of this.wires) if (w.mat) w.mat.emissiveIntensity = f?.w === w ? 0.9 : 0;
    this.dots.forEach((d) => (d.visible = false));
    if (f) {
      f.k = Math.min(1, f.k + dt / f.T);
      const pts = this.route(f.w), len = [0];
      for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
      const all = len[len.length - 1], col = KINDS[f.w.kind][0];
      this.dots.forEach((d, i) => {
        const e = f.k * (all + 0.12) - i * 0.03;
        if (e < 0 || e > all) return;
        const s = f.rev ? all - e : e;
        let j = 1;
        while (j < len.length - 1 && len[j] < s) j++;
        d.position.lerpVectors(pts[j - 1], pts[j], (s - len[j - 1]) / (len[j] - len[j - 1] || 1));
        d.scale.setScalar(1 - i * 0.12);
        (d.material as MeshBasicMaterial).color.set(col);
        d.visible = true;
      });
    }
    this.portT = Math.max(0, this.portT - dt);
    this.ports.forEach((m, i) => (m.emissiveIntensity = this.portT > 0 && Math.sin(this.c.t * 40 + i * 2) > 0 ? 2.4 : 0.7));
    // tutucu kutusu ve etiketi kolla birlikte gider
    const gp = this.proxies.get("grip")!, t0 = this.c.robot.tool0;
    t0.getWorldQuaternion(gp.quaternion);
    gp.rotateZ(Math.atan2(this.arm.closeDir.y, this.arm.closeDir.x));
    gp.position.copy(t0.getWorldPosition(this.m4)).lerp(this.arm.tcp(), 0.52);
    this.tagsOf.get("grip")?.position.copy(gp.position).add(this.m4.set(0.13, 0.03, 0));
    for (const [k, s] of this.tagsOf) s.material.color.setScalar(this.hover === k || this.sel === k || this.hot === k ? 1 : 0.72);
    const fr = (l: LineSegments, k: Node | null) => {
      const m = k && this.proxies.get(k as Eq);
      l.visible = !!m;
      if (!m) return;
      m.updateMatrixWorld();
      const q = (m.geometry as BoxGeometry).parameters;
      l.matrix.copy(m.matrixWorld).scale(this.m4.set(q.width, q.height, q.depth));
    };
    fr(this.frames.sel, this.hover ?? this.sel);
    fr(this.frames.hot, this.hot);
    // pnömatik çeneler
    if (this.pneu.visible) { const w = this.arm.opening() / 2 + 0.006, z = this.c.robot.tcp.z; this.jaws.forEach((j, i) => j.position.set((i ? 1 : -1) * Math.min(w, 0.044), 0, z - 0.022)); }
    this.drawHmi();
  }
  private off = 0;
  private drawHmi(): void {
    const H = this.hmi, sens = this.led.di.emissiveIntensity > 0;
    const key = [H.txt, H.bad, H.grip, this.count, sens].join();
    if (key === this.drawn) return;
    this.drawn = key;
    const g = this.scr;
    g.fillStyle = "#0d1a22";
    g.fillRect(0, 0, 480, 300);
    g.fillStyle = H.bad ? "#a32c20" : "#1b6b45";
    g.fillRect(0, 0, 480, 84);
    g.fillStyle = "#ffffff";
    g.font = "700 40px Inter, Segoe UI, sans-serif";
    g.fillText(H.txt, 20, 56);
    g.font = "500 28px Inter, Segoe UI, sans-serif";
    ([["Parça sensörü", sens ? "VAR" : "yok", sens], ["Tutucu", H.grip, H.grip === "dolu"], ["Sayaç", String(this.count), true]] as const).forEach(([a, b, on], i) => {
      g.fillStyle = "#9db8c2";
      g.fillText(a, 20, 130 + i * 44);
      g.fillStyle = on ? "#7fffb0" : "#6f8b95";
      g.fillText(b, 260, 130 + i * 44);
    });
    for (const [x, c, s] of [[20, "#2f9a62", "BAŞLAT"], [250, "#8c2f28", "DURDUR"]] as const) { g.fillStyle = c; g.fillRect(x, 240, 210, 46); g.fillStyle = "#fff"; g.font = "700 26px Inter, Segoe UI, sans-serif"; g.fillText(s, x + 50, 272); }
    this.tex.needsUpdate = true;
  }
  static readonly steps = STEPS;
  static readonly note = FIELD_NOTE;
}
