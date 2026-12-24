import {
  CanvasTexture, PlaneGeometry, SRGBColorSpace, BoxGeometry, BufferGeometry, CylinderGeometry, Group, Line, LineBasicMaterial, LineLoop, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, PointLight, TorusGeometry, Vector3, type Object3D, type Scene, type WebGLRenderer,
} from "three";
import { COLORS } from "../config";
import { AI_STEPS } from "../content";
import { buildCobot } from "../exhibits/cobot";
import { std } from "../exhibits/common";
import { setJoint, type RobotModel } from "../exhibits/robot";
import { Arm, D2, rng, wrapHalf } from "./arm";
import { IMG_H, IMG_W, SHAPE_NAME, shapeOf, Vision, type Blob, type Shape, type ShapeDesc } from "./vision";
export { SHAPE_NAME };

// Fiziksel yapay zekâ istasyonu: masada her turda bir parça rastgele yerde, rastgele biçim ve boyutta belirir.
// Robot onu kamerayla bulur, biçimini tanır, kavramayı seçer, hareketini planlar, tutucuyu ayarlayıp alır ve kenardaki kutuya koyar.
// Parçanın yeri ve biçimi programa verilmez: robot yalnız kameranın çizdiği görüntüden çıkarır.

export type Grasp = { a: number; w: number; ok: boolean; why: string; score: number };
export type Found = {
  blob: Blob; desc: ShapeDesc; shape: Shape;
  size: string; // ekranda: ölçüler (mm)
  p: Vector3; // dünya
  local: Vector3; // masa çerçevesinde (mm göstermek için)
  ang: number; // ana eksen / yüz normali (dünya yatay açı)
  grasps: Grasp[]; best: Grasp | null; open: number;
  picked: boolean;
};
type Part = { shape: Shape; obj: Group; appear: number; state: "masa" | "tutuldu" | "dusuyor" | "kutu"; vy: number; floor: number };

const T = 0.75; // masa üstü
const SCALE = 0.75; // küçük kol (UR5e modeli, %75)
const ZONE = { x: 0, z: 0.1, w: 0.36, d: 0.22 }; // çalışma alanı (kameranın ilgi bölgesi), yerel
const CAM_H = 0.75; // kamera masadan yüksekliği
const BIN = { x: 0.37, z: -0.1, w: 0.17, d: 0.17, h: 0.05 };
const ROBOT = { x: 0, z: -0.24, yaw: -1.88 }; // yaw: ev duruşunda takım yerel +z'ye (masanın önüne) baksın
const PLANE = T + 0.03; // görüntüden masaya çevirirken kullanılan düzlem (parçaların ortalama üst yüzü)
const MAX_OPEN = 0.085 * SCALE;
const PRE = 0.016; // ön açma payı: parmaklar parçadan bu kadar geniş açılır
export class AIStation {
  readonly group = new Group();
  readonly overlay = new Group(); // tespit çizgisi, parmak izleri, yol: kamera görüntüsüne girmez
  // yatayda masada 42 cm görür
  readonly cam = new PerspectiveCamera(2 * Math.atan((0.21 / CAM_H) * (IMG_H / IMG_W)) * (180 / Math.PI), IMG_W / IMG_H, 0.05, 5);
  robot!: RobotModel;
  vision!: Vision;
  found: Found | null = null;
  step = -1;
  done: boolean[] = AI_STEPS.map(() => false);
  now = "";
  round = 0;
  rounds = 4; // turda 2
  speed = 1;
  private quit = false;
  running = false;
  picked = 0;
  live = false; // arayüz açık: kamera canlı çizilsin
  flash = 0;
  t = 0;
  readonly view: { pos: Vector3; target: Vector3 }; // yakın görünüm (dünya)
  readonly front: Vector3; // önünde durulacak nokta
  readonly foot: { x: number; z: number; rotY: number; w: number; d: number };
  private parts: Part[] = [];
  arm!: Arm;
  private seed = 11;
  private qClear: number[] = [];
  private camT = 0;
  private outline: LineLoop;
  private pads: Mesh[];
  private path: Line;
  private pathFade = 0;
  private ring: MeshBasicMaterial;
  private light: PointLight;
  private shapeMat = std(0xf07a1e, 0.45, 0.05);
  private hexMat = std(0xf07a1e, 0.45, 0.05, { flatShading: true });

  constructor(x: number, z: number, yaw: number, private renderer: WebGLRenderer, private scene: Scene) {
    const G = this.group;
    G.position.set(x, 0, z);
    G.rotation.y = yaw;
    // masa
    const top = new Mesh(new BoxGeometry(1.1, 0.04, 0.72), std(0x1b2429, 0.5, 0.45));
    top.position.y = T - 0.02;
    top.receiveShadow = true;
    G.add(top);
    const legM = std(0x2a343a, 0.5, 0.6);
    for (const [lx, lz] of [[-0.5, -0.31], [0.5, -0.31], [-0.5, 0.31], [0.5, 0.31]]) {
      const l = new Mesh(new BoxGeometry(0.04, T - 0.04, 0.04), legM);
      l.position.set(lx, (T - 0.04) / 2, lz);
      G.add(l);
    }
    const edge = new Mesh(new BoxGeometry(1.1, 0.006, 0.006), new MeshBasicMaterial({ color: COLORS.neon }));
    edge.material.color.multiplyScalar(0.9);
    edge.position.set(0, T - 0.03, 0.363);
    G.add(edge);
    // çalışma alanı: koyu mat, köşelerinde ince işaret (ilgi bölgesinin dışında)
    const mat = new Mesh(new BoxGeometry(ZONE.w + 0.05, 0.003, ZONE.d + 0.05), std(0x272d31, 0.8, 0.05));
    mat.position.set(ZONE.x, T + 0.0015, ZONE.z);
    G.add(mat);
    const markM = new MeshBasicMaterial({ color: COLORS.neon });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const cx = ZONE.x + sx * (ZONE.w / 2 + 0.02), cz = ZONE.z + sz * (ZONE.d / 2 + 0.02);
      const a = new Mesh(new BoxGeometry(0.03, 0.002, 0.004), markM);
      a.position.set(cx - sx * 0.013, T + 0.004, cz);
      const b = new Mesh(new BoxGeometry(0.004, 0.002, 0.03), markM);
      b.position.set(cx, T + 0.004, cz - sz * 0.013);
      G.add(a, b);
    }
    // masanın arkasında, duvarda asılı tabela: bu robotun farkı uzaktan da okunsun
    G.add(sign());
    // kenardaki kutu
    const binM = std(0x3a4a52, 0.6, 0.3);
    const floor = new Mesh(new BoxGeometry(BIN.w, 0.006, BIN.d), binM);
    floor.position.set(BIN.x, T + 0.003, BIN.z);
    G.add(floor);
    for (const [w, d, ox, oz] of [[BIN.w, 0.006, 0, BIN.d / 2], [BIN.w, 0.006, 0, -BIN.d / 2], [0.006, BIN.d, BIN.w / 2, 0], [0.006, BIN.d, -BIN.w / 2, 0]]) {
      const wall = new Mesh(new BoxGeometry(w, BIN.h, d), binM);
      wall.position.set(BIN.x + ox, T + BIN.h / 2, BIN.z + oz);
      G.add(wall);
    }
    // kamera direği, kamera gövdesi, halka ışık
    const steel = std(0x9aa4aa, 0.35, 0.8);
    const post = new Mesh(new CylinderGeometry(0.016, 0.02, CAM_H + 0.06, 16), steel);
    post.position.set(-0.5, T + (CAM_H + 0.06) / 2, ZONE.z);
    const arm = new Mesh(new BoxGeometry(0.5, 0.022, 0.022), steel);
    arm.position.set(-0.25, T + CAM_H + 0.05, ZONE.z);
    const body = new Mesh(new BoxGeometry(0.06, 0.05, 0.075), std(0x15191c, 0.5, 0.3));
    body.position.set(0, T + CAM_H + 0.03, ZONE.z);
    const lens = new Mesh(new CylinderGeometry(0.014, 0.016, 0.02, 20), std(0x0a0c0e, 0.2, 0.6));
    lens.position.set(0, T + CAM_H - 0.002, ZONE.z);
    this.ring = new MeshBasicMaterial({ color: 0xffffff });
    const ring = new Mesh(new TorusGeometry(0.034, 0.005, 8, 32), this.ring);
    ring.rotation.x = D2;
    ring.position.set(0, T + CAM_H - 0.008, ZONE.z);
    this.light = new PointLight(0xffffff, 0.6, 2.0, 2);
    this.light.position.set(0, T + CAM_H - 0.02, ZONE.z);
    G.add(post, arm, body, lens, ring, this.light);
    // kamera aşağı bakar; görüntünün üstü robota (yerel -z), sağı yerel +x
    this.cam.position.set(0, T + CAM_H, ZONE.z);
    this.cam.rotation.set(-D2, 0, 0);
    G.add(this.cam);

    // katman: tespit çizgisi, parmak izleri, planlanan yol
    const lineM = new LineBasicMaterial({ color: 0x7fffb0, transparent: true, depthTest: false });
    this.outline = new LineLoop(new BufferGeometry(), lineM);
    this.outline.renderOrder = 30;
    const padM = new MeshBasicMaterial({ color: 0x7fffb0, transparent: true, opacity: 0.75, depthTest: false });
    this.pads = [0, 1].map(() => { const m = new Mesh(new BoxGeometry(0.008, 0.016, 0.02), padM); m.renderOrder = 31; return m; });
    this.path = new Line(new BufferGeometry(), new LineBasicMaterial({ color: 0x4fd8ea, transparent: true, depthTest: false }));
    this.path.renderOrder = 30;
    this.overlay.add(this.outline, ...this.pads, this.path);
    this.overlay.visible = false;
    G.add(this.overlay);

    G.updateMatrixWorld(true);
    const W = (lx: number, ly: number, lz: number) => G.localToWorld(new Vector3(lx, ly, lz));
    this.view = { pos: W(0.36, T + 0.36, 0.56), target: W(0.08, T + 0.07, -0.02) };
    this.front = W(0, 1.6, 1.25);
    const fc = W(0, 0, -0.02);
    this.foot = { x: fc.x, z: fc.z, rotY: yaw, w: 1.12, d: 0.78 };
  }

  async load(): Promise<void> {
    const R = (this.robot = await buildCobot(SCALE));
    for (const j of R.joints) j.module.mount.visible = false;
    const plate = new Mesh(new CylinderGeometry(0.075, 0.08, 0.012, 32), std(0x1a2328, 0.45, 0.6));
    plate.position.set(ROBOT.x, T + 0.006, ROBOT.z);
    this.group.add(plate);
    R.root.position.set(ROBOT.x, T + 0.012, ROBOT.z);
    R.root.rotation.y = ROBOT.yaw;
    this.group.add(R.root);
    this.group.updateMatrixWorld(true);
    this.vision = new Vision(this.renderer, this.scene, this.cam, () => this.group.localToWorld(new Vector3(0, PLANE, 0)).y);
    this.vision.setRoi([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => this.L(ZONE.x + (sx * ZONE.w) / 2, T, ZONE.z + (sz * ZONE.d) / 2)));
    this.arm = new Arm(R, "istasyon");
    const home = R.joints.map((j) => j.home);
    this.qClear = this.arm.ik("bekleme", this.L(BIN.x, T + 0.24, BIN.z), home);
    R.joints.forEach((j, i) => setJoint(j, this.qClear[i]));
    R.root.updateMatrixWorld(true);
  }

  private L(x: number, y: number, z: number): Vector3 { return this.group.localToWorld(new Vector3(x, y, z)); }

  private mark(i: number, text: string): void {
    for (let k = 0; k < i; k++) this.done[k] = true;
    this.step = i;
    this.now = text;
  }

  // ---------- program ----------
  start(): void {
    if (this.running || !this.robot) return;
    this.running = true;
    this.quit = false;
    this.run().catch((e) => { console.error(e); this.running = false; });
  }

  private async run(): Promise<void> {
    const rnd = rng(this.seed++);
    for (const p of this.parts) this.group.remove(p.obj);
    this.parts = [];
    this.picked = 0;
    const order: Shape[] = ["kup", "silindir", "cubuk", "altigen"];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    await this.arm.moveJ(this.qClear);
    for (this.round = 1; this.round <= this.rounds && !this.quit; this.round++) {
      this.done.fill(false);
      this.found = null;
      this.overlay.visible = false;
      this.step = -1;
      this.now = "Masaya yeni parça geliyor…";
      this.spawn(order[this.round - 1], rnd);
      await this.arm.sleep(1.0);
      let ok = false;
      for (let tries = 0; tries < 3 && !ok && !this.quit; tries++) ok = await this.cycle();
      if (ok) this.picked++;
      else {
        // alınamayan parça kaldırılır, sonraki tura geçilir
        const p = this.parts.find((q) => q.state === "masa");
        if (p) { this.group.remove(p.obj); this.parts.splice(this.parts.indexOf(p), 1); }
      }
    }
    this.round = this.rounds;
    this.done.fill(true);
    this.step = -1;
    this.found = null;
    this.overlay.visible = false;
    this.now = `Tamamlandı: ${this.picked}/${this.rounds} parça bulundu, tanındı ve kutuya kondu. E ile yeniden.`;
    this.running = false;
  }

  // biçim ve boyut rastgele; yer ve yön çalışma alanında rastgele (kenarlardan payla)
  private spawn(shape: Shape, rnd: () => number): void {
    const r = (a: number, b: number) => a + (b - a) * rnd();
    let geo: BufferGeometry, h: number, half: number;
    let mat: MeshStandardMaterial = this.shapeMat;
    if (shape === "kup") { const s = r(0.028, 0.04); h = s; half = s * 0.71; geo = new BoxGeometry(s, s, s); }
    else if (shape === "silindir") { const d = r(0.032, 0.046); h = r(0.026, 0.04); half = d / 2; geo = new CylinderGeometry(d / 2, d / 2, h, 40); }
    else if (shape === "cubuk") { const l = r(0.062, 0.082), w = r(0.018, 0.026); h = 0.02; half = l / 2; geo = new BoxGeometry(l, h, w); }
    else { const f = r(0.034, 0.046); h = r(0.018, 0.026); half = f / Math.sqrt(3); geo = new CylinderGeometry(half, half, h, 6); mat = this.hexMat; }
    const m = new Mesh(geo, mat);
    m.position.y = h / 2;
    m.castShadow = true;
    const obj = new Group();
    obj.add(m);
    const mx = ZONE.w / 2 - half - 0.012, mz = ZONE.d / 2 - half - 0.012;
    obj.position.set(ZONE.x + r(-mx, mx), T, ZONE.z + r(-mz, mz));
    obj.rotation.y = r(0, Math.PI);
    obj.scale.setScalar(0.001);
    this.group.add(obj);
    this.parts.push({ shape, obj, appear: 0, state: "masa", vy: 0, floor: T });
  }

  // bir algıla → karar ver → al → bırak döngüsü; parça alınamazsa false
  private async cycle(): Promise<boolean> {
    const V = this.vision;
    this.mark(0, "Tetik: robot görüş alanının dışında, kamera çekim yapıyor.");
    this.flash = 1;
    V.capture([this.overlay]);
    await this.arm.sleep(0.55);
    const blobs = V.segment(40).filter((b) => !b.edge);
    this.mark(1, `${blobs.length} bölge bulundu (renkli pikseller, ${blobs.reduce((s, b) => s + b.n, 0)} piksel).`);
    if (!blobs.length) { this.now = "Masada parça görünmüyor."; await this.arm.sleep(0.6); return false; }
    const b = blobs.sort((x, y) => y.n - x.n)[0];
    const desc = V.analyze(b);
    const f = this.interpret(b, desc);
    this.found = f;
    this.overlay.visible = true;
    this.drawOutline(f);
    await this.arm.sleep(0.7);
    this.mark(2, `Biçim: ${SHAPE_NAME[f.shape]} (uzama ${desc.elong.toFixed(2)}, 4 köşe ${(desc.a4 * 100).toFixed(1)}, 6 köşe ${(desc.a6 * 100).toFixed(1)}).`);
    await this.arm.sleep(0.9);
    this.mark(3, `Merkez x ${(f.local.x * 1000).toFixed(0)} mm, y ${(f.local.z * 1000).toFixed(0)} mm · açı ${this.deg(f.ang)}°.`);
    await this.arm.sleep(0.8);

    // kavrama adayları ve seçim (bilek dönüşü için doğal parmak yönü: yukarıdaki duruşun ters kinematiği)
    const qAbove0 = this.arm.ik("ust", f.p.clone().setY(this.L(0, T + 0.11, 0).y), this.qClear);
    const a0 = this.arm.closeAngle(qAbove0);
    this.choose(f, a0);
    this.mark(4, f.best
      ? `${f.grasps.filter((g) => g.ok).length}/${f.grasps.length} aday uygun · seçilen: ${(f.best.w * 1000).toFixed(0)} mm genişlik, bilek ${this.deg(wrapHalf(f.best.a - a0))}°.`
      : "Uygun kavrama yok.");
    this.placePads(f);
    await this.arm.sleep(1.0);
    if (!f.best) return false;

    // hareket planı: yaklaşma → iniş → (kavra) → kalkış → kutunun üstü
    const yTop = this.L(0, T + 0.11, 0).y, yGrip = this.L(0, T + 0.006 + 0.012 * SCALE, 0).y;
    const qAbove = this.arm.withWrist(qAbove0, f.best.a);
    const qDown = this.arm.withWrist(this.arm.ik("in", f.p.clone().setY(yGrip), qAbove), f.best.a);
    const q0 = this.robot.joints.map((j) => j.q);
    this.drawPath([q0, qAbove, qDown, qAbove, this.qClear]);
    this.mark(5, `5 ara nokta, ${this.pathLen.toFixed(2)} m yol; her eklem aynı anda varır. Ulaşılabilir, çarpışmasız.`);
    await this.arm.sleep(1.0);

    f.open = f.best.w + PRE;
    this.mark(6, `Parmaklar ${(f.open * 1000).toFixed(0)} mm açılıyor, bilek ${this.deg(wrapHalf(f.best.a - a0))}° dönüyor.`);
    await Promise.all([this.arm.grip(f.open, 0.3), this.arm.moveJ(qAbove)]);
    await this.arm.moveJ(qDown, 0.9);
    this.robot.grip = this.arm.gripFor(f.best.w - 0.002);
    await this.arm.sleep(0.5);
    // fiziksel temas: parmakların arasında parça var mı (en yakın parça, 1.5 cm içinde)
    const tcp = this.robot.tcp.clone().applyMatrix4(this.robot.tool0.matrixWorld);
    const part = this.parts.find((p) => p.state === "masa" && p.obj.getWorldPosition(new Vector3()).setY(tcp.y).distanceTo(tcp) < 0.015);
    if (!part) {
      this.robot.grip = this.arm.gripFor(0.002);
      await this.arm.sleep(0.4);
      this.mark(7, `Parmaklar ${(this.arm.opening() * 1000).toFixed(0)} mm'ye kadar kapandı: parça yok, kavrama başarısız. Yeniden bakılıyor.`);
      await Promise.all([this.arm.grip(MAX_OPEN, 0.3), this.arm.moveJ(qAbove)]);
      await this.arm.moveJ(this.qClear);
      return false;
    }
    this.mark(7, `Parmaklar ${(this.arm.opening() * 1000).toFixed(0)} mm'de durdu (beklenen ${(f.best.w * 1000).toFixed(0)} mm): parça kavrandı.`);
    this.robot.tool0.attach(part.obj);
    part.state = "tutuldu";
    f.picked = true;
    this.pads.forEach((m) => (m.visible = false));
    this.outline.visible = false;
    await this.arm.moveJ(qAbove, 1.0);
    await this.arm.moveJ(this.qClear);
    this.group.attach(part.obj);
    part.state = "dusuyor";
    part.vy = 0;
    part.floor = T + 0.006;
    await this.arm.grip(MAX_OPEN, 0.4);
    this.now = `${SHAPE_NAME[f.shape]} kutuya bırakıldı (${this.round}/${this.rounds}).`;
    this.done.fill(true);
    this.step = -1;
    await this.arm.sleep(0.8);
    return true;
  }

  private deg(a: number): string { return ((a * 180) / Math.PI).toFixed(0); }
  private worldAngle(b: { u: number; v: number }, imgAng: number): number {
    const p = this.vision.toWorld(b.u, b.v), q = this.vision.toWorld(b.u + Math.cos(imgAng) * 10, b.v + Math.sin(imgAng) * 10);
    return Math.atan2(q.x - p.x, q.z - p.z);
  }

  // betimleyicilerden biçim, ölçü ve yön
  private interpret(b: Blob, d: ShapeDesc): Found {
    const shape = shapeOf(d);
    const V = this.vision;
    const p = V.toWorld(d.u, d.v);
    const pxs = V.toWorld(d.u + 1, d.v).distanceTo(p);
    const area = d.n * pxs * pxs;
    let ang: number, size: string;
    if (shape === "cubuk") {
      ang = this.worldAngle(d, d.ang); // uzun eksen
      size = `${(b.L1 * 1000).toFixed(0)} × ${(b.L2 * 1000).toFixed(0)} mm`;
    } else if (shape === "kup") {
      ang = this.worldAngle(d, d.ph4 + Math.PI / 4); // yüz normali (köşe + 45°)
      size = `kenar ${(Math.sqrt(area) * 1000).toFixed(0)} mm`;
    } else if (shape === "altigen") {
      ang = this.worldAngle(d, d.ph6 + Math.PI / 6); // düz yüz normali (köşe + 30°)
      size = `karşılıklı yüzler ${(Math.sqrt(area / 0.866) * 1000).toFixed(0)} mm`;
    } else {
      ang = 0;
      size = `çap ${(2 * Math.sqrt(area / Math.PI) * 1000).toFixed(0)} mm`;
    }
    const local = this.group.worldToLocal(p.clone());
    local.x -= ZONE.x;
    local.z -= ZONE.z;
    const f: Found = { blob: b, desc: d, shape, size, p, local, ang, grasps: [], best: null, open: 0, picked: false };
    (f as Found & { area: number; L: [number, number] }).area = area;
    (f as Found & { L: [number, number] }).L = [b.L1, b.L2];
    return f;
  }

  // biçime göre aday kavramalar (a: parmakların kapanma ekseni, dünya yatay açısı)
  private choose(f: Found, a0: number): void {
    const area = (f as Found & { area: number }).area;
    const C: Grasp[] = [];
    const add = (a: number, w: number, why = "") => {
      let ok = !why;
      if (ok && w + PRE > MAX_OPEN) { ok = false; why = "açıklık yetmez"; }
      const score = ok ? 1 - (0.6 * Math.abs(wrapHalf(a - a0))) / D2 - 0.2 * (w / MAX_OPEN) : 0;
      C.push({ a, w, ok, why, score });
    };
    if (f.shape === "kup") {
      const s = Math.sqrt(area);
      add(f.ang, s); add(f.ang + D2, s);
      add(f.ang + Math.PI / 4, s * Math.SQRT2, "köşeden: kayar"); add(f.ang - Math.PI / 4, s * Math.SQRT2, "köşeden: kayar");
    } else if (f.shape === "altigen") {
      const w = Math.sqrt(area / 0.866);
      for (let k = 0; k < 3; k++) add(f.ang + (k * Math.PI) / 3, w);
      for (let k = 0; k < 3; k++) add(f.ang + Math.PI / 6 + (k * Math.PI) / 3, w / 0.866, "köşeden: kayar");
    } else if (f.shape === "silindir") {
      const w = 2 * Math.sqrt(area / Math.PI);
      for (let k = 0; k < 6; k++) add(a0 + (k * Math.PI) / 6, w);
    } else {
      const [L1, L2] = (f as Found & { L: [number, number] }).L;
      add(f.ang + D2, L2); // uzun eksene dik: kısa kenardan
      add(f.ang, L1);
    }
    f.grasps = C;
    f.best = C.filter((g) => g.ok).sort((x, y) => y.score - x.score)[0] ?? null;
  }

  // ---------- katman çizimleri ----------
  private toLocalPts(pts: Vector3[]): Vector3[] { return pts.map((p) => this.group.worldToLocal(p.clone())); }
  private drawOutline(f: Found): void {
    const area = (f as Found & { area: number }).area;
    const c = this.group.worldToLocal(f.p.clone()).setY(T + 0.003);
    const la = f.ang - this.group.rotation.y; // yerel açı
    const pts: Vector3[] = [];
    const at = (r: number, a: number) => new Vector3(c.x + Math.sin(a) * r, c.y, c.z + Math.cos(a) * r);
    if (f.shape === "silindir") { const r = Math.sqrt(area / Math.PI); for (let k = 0; k < 40; k++) pts.push(at(r, (k / 40) * 2 * Math.PI)); }
    else if (f.shape === "altigen") { const r = Math.sqrt(area / 0.866) / Math.sqrt(3); for (let k = 0; k < 6; k++) pts.push(at(r, la + Math.PI / 6 + (k * Math.PI) / 3)); }
    else {
      const [L1, L2] = f.shape === "kup" ? [Math.sqrt(area), Math.sqrt(area)] : (f as Found & { L: [number, number] }).L;
      const ax = new Vector3(Math.sin(la), 0, Math.cos(la)), ay = new Vector3(ax.z, 0, -ax.x);
      for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) pts.push(c.clone().addScaledVector(ax, (sx * L1) / 2).addScaledVector(ay, (sy * L2) / 2));
    }
    this.outline.geometry.dispose();
    this.outline.geometry = new BufferGeometry().setFromPoints(pts);
    this.outline.visible = true;
  }
  private placePads(f: Found): void {
    if (!f.best) { this.pads.forEach((m) => (m.visible = false)); return; }
    const c = this.group.worldToLocal(f.p.clone()).setY(T + 0.012);
    const la = f.best.a - this.group.rotation.y;
    const ax = new Vector3(Math.sin(la), 0, Math.cos(la));
    this.pads.forEach((m, i) => {
      m.position.copy(c).addScaledVector(ax, (i ? 1 : -1) * ((f.best!.w + PRE) / 2 + 0.004));
      m.rotation.y = la;
      m.visible = true;
    });
  }
  pathLen = 0;
  private drawPath(qs: number[][]): void {
    const pts = this.arm.path(qs);
    this.pathLen = pts.reduce((s, p, i) => (i ? s + p.distanceTo(pts[i - 1]) : 0), 0);
    this.path.geometry.dispose();
    this.path.geometry = new BufferGeometry().setFromPoints(this.toLocalPts(pts));
    this.path.visible = true;
    this.pathFade = 1;
  }

  // ---------- kare ----------
  // yarıda bırak: içindeki parça bitene kadar çizmeden hızlıca ilerlet
  async drain(): Promise<void> {
    this.quit = true;
    for (let i = 0; this.running && i < 3000; i++) { this.update(1 / 25); for (let k = 0; k < 4; k++) await null; }
  }
  update(dt: number): void {
    if (!this.robot) return;
    this.t += dt;
    this.arm.update(dt);
    for (const p of this.parts) {
      if (p.appear < 1) {
        p.appear = Math.min(1, p.appear + dt / 0.45);
        const e = p.appear;
        p.obj.scale.setScalar(Math.max(0.001, e));
        p.obj.position.y = T + 0.05 * (1 - e) * (1 - e);
      }
      if (p.state === "dusuyor") {
        p.vy -= 9.8 * dt;
        p.obj.position.y += p.vy * dt;
        if (p.obj.position.y <= p.floor) { p.obj.position.y = p.floor; p.state = "kutu"; }
      }
    }
    if (this.pathFade > 0 && !this.arm.moving && this.step === -1) this.pathFade = Math.max(0, this.pathFade - dt / 1.2);
    (this.path.material as LineBasicMaterial).opacity = 0.35 + 0.6 * this.pathFade;
    if (this.step === -1 && this.pathFade <= 0) this.path.visible = false;
    this.flash = Math.max(0, this.flash - dt * 3);
    this.ring.color.setScalar(1 + this.flash * 2);
    // canlı görüntü: arayüz açıkken ve çekim adımı dışında 7 kare/s
    this.camT += dt;
    if (this.live && this.camT > 0.14 && this.step !== 0) { this.camT = 0; this.vision.capture(this.hideList()); }
  }
  private hideList(): Object3D[] { return [this.overlay]; }

  // görüntü koordinatlarında çizim için
  toPixel(p: Vector3): [number, number] { return this.vision.toPixel(p); }
}

function sign(): Mesh {
  const cv = document.createElement("canvas");
  cv.width = 1280;
  cv.height = 300;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#07212b";
  g.fillRect(0, 0, 1280, 300);
  g.fillStyle = "#4fd8ea";
  g.fillRect(0, 0, 1280, 6);
  g.textAlign = "center";
  g.fillStyle = "#f2fbff";
  g.font = "700 76px Inter, Segoe UI, sans-serif";
  g.fillText("Parçaya uyum sağlayan robot", 640, 125);
  g.fillStyle = "#a9d5df";
  g.font = "500 46px Inter, Segoe UI, sans-serif";
  g.fillText("Parçanın yeri ve şekli değişse de bulur, tutuşunu ayarlar", 640, 215);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  const m = new Mesh(new PlaneGeometry(1.7, 0.4), new MeshBasicMaterial({ map: t }));
  m.position.set(0, 2.15, -0.78);
  return m;
}
