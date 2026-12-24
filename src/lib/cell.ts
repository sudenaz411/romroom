import {
  ACESFilmicToneMapping, BoxGeometry, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, Group, HalfFloatType, HemisphereLight,
  Line, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera, PMREMGenerator, PointLight, Scene,
  Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { AutoRes } from "../autores";
import { UI } from "../ui-state";
import { LIB_ERR, LIB_PROCS, LIB_SKILLS, type LibProc, type LibSkill } from "../content";
import { buildCobot } from "../exhibits/cobot";
import { setJoint, solveIK, type RobotModel } from "../exhibits/robot";
import { Arm, D2, rng, wrapHalf, wrapPi } from "../ai/arm";
import { SHAPE_NAME, shapeOf, Vision, type Blob, type Shape, type ShapeDesc } from "../ai/vision";
import { isExt, type ExtProc } from "../content-lib";
import { validateExt, type Demo, type Res } from "./demo";
import { FieldDemo } from "./field";
import { LearningDemo } from "./learning";
import { QualityDemo } from "./quality";
import { still } from "./still";
import { TendingDemo } from "./tending";
import {
  ASM, CAM, PRODUCTS, ROBOT_Z, SORT, T, TST, assemblyProps, bodyMesh, buildCamera, buildCellEnv, buildTable, moduleMesh, pinMesh, productMesh, sortingProps, testingProps,
  type CellEnv, type Product, type TestProps,
} from "./props";

// Kütüphane hücresi: ayrı bir çizici ve sahne. Ortak beceriler (Recognize, Locate, Pick, Align, Insert, Place, Test, Sort)
// burada gerçekten çalışır: kamera görüntüsü çizilip işlenir, robot hedefini yalnız görüntüden çıkarır.
// Müşterinin seçip sıraladığı iş akışı döngü hâlinde, kaynak boşalana kadar çalışır; her döngüde yeniden algılanır.

export const IMG_W = 640, IMG_H = 480;
const PRE = 0.016; // parmak ön açma payı
const CAPTURE_R = 0.0011; // pimin pahla deliğe girebildiği en büyük eksen kaçıklığı (açıklık 0.3 mm + pah)

export type Grasp = { a: number; w: number; ok: boolean; why: string; score: number };
export type Det = {
  kind: "product" | "pin" | "body" | "module" | "unknown";
  label: string; color: string;
  blob: Blob; desc: ShapeDesc; ob?: ReturnType<Vision["obb"]>;
  prod?: Product; score?: number; shape?: Shape;
  p?: Vector3; ang?: number; dims?: [number, number]; topY?: number;
  conn?: number; // konnektör yönü (dünya yatay açı)
  holes?: { p: Vector3; filled: boolean }[];
  inBody?: boolean;
  grasps?: Grasp[]; best?: Grasp | null;
};
type Obj = { kind: "product" | "pin" | "body" | "module"; obj: Group; prod?: Product; state: "src" | "held" | "done" | "falling" | "fixture"; vy: number; floor: number; defect?: boolean; home?: Vector3; reversed?: boolean };
type Mark = { p: Vector3; r?: number; rect?: [number, number, number]; color: string };
type Ctx = {
  rec: boolean; loc: boolean;
  held: Obj | null; heldDet: Det | null; aPick: number; botOff: number; pinOff: Vector3 | null;
  from: { qAbove: number[]; qDown: number[] } | null;
  dest: "hole" | "fixture" | "bin" | null; destQ: number[] | null; destDown: number[] | null; hole: number;
  inFix: Obj | null; result: boolean | null;
};
export type ForcePt = { t: number; fz: number; r: number };
export type Validation = { step: (string | null)[]; general: string[] };

// ---------- doğrulama: becerilerin ön koşulları ve hücrenin donanımı ----------
export function validate(proc: LibProc, flow: LibSkill[]): Validation {
  if (proc === "field") return { step: [], general: [] };
  if (isExt(proc)) return validateExt(proc, flow);
  const holes = proc === "assembly", fixture = proc === "testing", tester = proc === "testing", bins = proc !== "assembly";
  const step: (string | null)[] = flow.map(() => null);
  const general: string[] = [];
  if (!flow.length) return { step, general: [LIB_ERR.empty] };
  let rec = false, loc = false, held = false, dest: string | null = null, inFix = false, tested = false, moves = false;
  flow.forEach((s, i) => {
    const err = (e: string) => { if (!step[i]) step[i] = e; };
    switch (s) {
      case "recognize": rec = true; loc = false; break;
      case "locate": if (!rec) err(LIB_ERR.locate); loc = true; break;
      case "pick": if (!loc) err(LIB_ERR.pick); if (held) err(LIB_ERR.pickHeld); held = true; dest = null; moves = true; break;
      case "align":
        if (!holes && !fixture) err(LIB_ERR.alignNo);
        if (!held) err(LIB_ERR.align);
        dest = holes ? "hole" : fixture ? "fixture" : null; break;
      case "insert":
        if (!holes) err(LIB_ERR.insertNo);
        else if (dest !== "hole" || !held) err(LIB_ERR.insert);
        held = false; dest = null; break;
      case "place":
        if (!held || !dest || dest === "hole") err(LIB_ERR.place);
        if (dest === "fixture") inFix = true;
        held = false; dest = null; break;
      case "test": if (!tester) err(LIB_ERR.testNo); else if (!inFix) err(LIB_ERR.test); tested = true; break;
      case "sort":
        if (!bins) err(LIB_ERR.sortNo);
        if (!rec && !tested) err(LIB_ERR.sort);
        if (!held) { if (inFix) { inFix = false; held = true; } else err(LIB_ERR.sortNone); }
        dest = "bin";
        if (i === flow.length - 1) held = false;
        moves = true; break;
      default: err("Bu hücrede bu becerinin donanımı yok.");
    }
  });
  if (!moves) general.push("Akışta parçayı hareket ettiren beceri (Pick) yok.");
  if (held) general.push(LIB_ERR.endHeld);
  if (inFix) general.push(LIB_ERR.endFix);
  return { step, general };
}
export const valid = (v: Validation) => !v.general.length && v.step.every((e) => !e);

export class LibCell {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(38, 1, 0.02, 30);
  readonly controls: OrbitControls;
  private composer: EffectComposer;
  readonly group = new Group();
  readonly overlay = new Group();
  readonly vcam = new PerspectiveCamera(2 * Math.atan((CAM.w / 2 / (CAM.y - T)) * (IMG_H / IMG_W)) * (180 / Math.PI), IMG_W / IMG_H, 0.05, 3);
  vision!: Vision;
  robot!: RobotModel;
  arm!: Arm;
  env: CellEnv;
  loaded = false;

  proc: LibProc = "sorting";
  flow: LibSkill[] = LIB_PROCS.sorting.flow.slice();
  running = false;
  stopReq = false;
  active = -1; // çalışan beceri (akıştaki sıra)
  skill: LibSkill | null = null;
  now = "";
  cycle = 0;
  stats = { done: 0, ok: 0, nok: 0, fail: 0 };
  dets: Det[] = [];
  stage = 0; // 0 yok, 1 tanındı, 2 konumlandı, 3 kavrama
  target: Det | null = null;
  force: ForcePt[] = [];
  forcePhase = "";
  flash = 0;
  follow = true;
  t = 0;
  algos: string[] = []; // şu an çalışan algoritmalar (content-lib ALGOS)
  private demos: Record<ExtProc, Demo> & { field: FieldDemo };
  private home0: number[] = [];
  private props: { sorting: Group; assembly: Group; testing: TestProps };
  private objs: Obj[] = [];
  private body: Obj | null = null;
  private seed = 5;
  qClear: number[] = [];
  private pending: string[] = [];
  private nudgeNext = false;
  private failNext = false;
  andonFail = 0;
  limit = 99; // en çok döngü (turda 1)
  private clampK = 0; private clampOn = false;
  private testK = -1; private testRes: { pass: boolean; i: number; v: number } | null = null;
  private camT = 0;
  private tween: { p0: Vector3; p1: Vector3; t0: Vector3; t1: Vector3; k: number } | null = null;
  private lines: LineSegments;
  path: Line;
  private pads: Mesh[];
  private ringLight: PointLight;
  private res = new AutoRes(Math.min(window.devicePixelRatio, 1.5), 0.7, () => this.resize());
  private lastT = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const r = (this.renderer = new WebGLRenderer({ canvas, antialias: false })); // kenar yumuşatma composer'da
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    const S = this.scene;
    S.background = new Color(0x0b1014);
    S.environment = new PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    S.environmentIntensity = 0.4;
    S.add(new HemisphereLight(0xcfe0e8, 0x1d2428, 0.55));
    const key = new DirectionalLight(0xffffff, 1.7);
    key.position.set(1.4, T + 2.6, 1.9);
    key.target.position.set(0, T, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -1.2, right: 1.2, top: 1.2, bottom: -1.2, near: 0.5, far: 6 });
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 3;
    const fill = new DirectionalLight(0xd4e6ff, 0.45); // tepedeki LED şeritlerin yerine: neredeyse dik iner
    fill.position.set(-0.8, T + 2.6, -0.5);
    S.add(key, key.target, fill);
    this.env = buildCellEnv();
    this.group.add(this.env.group);
    this.ringLight = new PointLight(0xffffff, 0.7, 2.2, 2);
    this.ringLight.position.set(CAM.x, CAM.y - 0.02, CAM.z);
    this.group.add(this.ringLight);
    this.props = { sorting: sortingProps(), assembly: assemblyProps(), testing: testingProps() };
    this.group.add(this.props.sorting, this.props.assembly, this.props.testing.group);
    this.demos = { quality: new QualityDemo(this), learning: new LearningDemo(this), tending: new TendingDemo(this), field: new FieldDemo(this) };
    for (const d of Object.values(this.demos)) { this.group.add(d.group); this.overlay.add(d.marks); }
    S.add(this.group);
    // tepe kamerası aşağı bakar; görüntünün üstü robota (-z)
    this.vcam.position.set(CAM.x, CAM.y, CAM.z);
    this.vcam.rotation.set(-D2, 0, 0);
    S.add(this.vcam);
    // katman: tespitler, parmak izleri, planlanan yol (kamera görüntüsüne girmez)
    this.lines = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }));
    this.lines.renderOrder = 30;
    this.path = new Line(new BufferGeometry(), new LineBasicMaterial({ color: 0x4fd8ea, depthTest: false, transparent: true, opacity: 0.85 }));
    this.path.renderOrder = 30;
    const padM = new MeshBasicMaterial({ color: 0x7fffb0, transparent: true, opacity: 0.75, depthTest: false });
    this.pads = [0, 1].map(() => { const m = new Mesh(new BoxGeometry(0.008, 0.02, 0.022), padM); m.renderOrder = 31; m.visible = false; return m; });
    this.overlay.add(this.lines, this.path, ...this.pads);
    S.add(this.overlay);

    this.camera.position.set(0.42, T + 0.88, 2.0);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0.02, T + 0.2, -0.02);
    this.controls.enableDamping = true;
    this.controls.minDistance = 0.25;
    this.controls.maxDistance = 4;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.addEventListener("start", () => { this.follow = false; this.tween = null; });
    this.composer = new EffectComposer(r, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(S, this.camera));
    this.composer.addPass(new UnrealBloomPass(new Vector2(1, 1), 0.35, 0.3, 0.92));
    this.composer.addPass(new OutputPass());
  }

  get demo(): Demo | null { return isExt(this.proc) || this.proc === "field" ? this.demos[this.proc] : null; }
  get field(): FieldDemo | null { return this.proc === "field" ? this.demos.field : null; }
  get camView(): Vision { return this.demo?.cam ?? this.vision; }

  async load(): Promise<void> {
    const R = (this.robot = await buildCobot(1));
    for (const j of R.joints) j.module.mount.visible = false;
    R.root.position.set(0, T + 0.014, ROBOT_Z);
    R.root.rotation.y = -1.88; // ev duruşunda takım +z'ye (masanın önüne) baksın
    this.group.add(R.root);
    this.scene.updateMatrixWorld(true);
    this.vision = new Vision(this.renderer, this.scene, this.vcam, () => T, IMG_W, IMG_H);
    this.arm = new Arm(R, "kutuphane");
    this.qClear = this.arm.ik("bekleme", new Vector3(0.3, T + 0.36, -0.12), R.joints.map((j) => j.home));
    this.home0 = this.qClear;
    this.setQ(this.qClear);
    this.setProc("sorting");
    // altı prosesin gölgelendiricileri baştan, arka planda derlenir; sekme değişince beklenmez
    const r = this.renderer;
    r.setRenderTarget(this.composer.renderTarget1);
    const done = r.compileAsync(this.scene, this.camera);
    r.setRenderTarget(null);
    await done;
    this.loaded = true;
  }

  // saha ekipmanları görüntüsü: masa, robot, cihazlar; hareketsiz tek model (odadaki hücre için)
  fieldStill(): Group {
    this.setProc("field");
    const extra = new Group();
    buildTable(extra);
    buildCamera(extra);
    this.group.updateMatrixWorld(true);
    const out = still([extra, this.demos.field.still(), this.robot.root]);
    this.setProc("sorting");
    return out;
  }

  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setPixelRatio(this.res.ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.res.ratio);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setQ(q: number[]): void {
    this.robot.joints.forEach((j, i) => setJoint(j, q[i]));
    this.robot.root.updateMatrixWorld(true);
  }

  // ---------- proses seçimi ve düzenek ----------
  setProc(p: LibProc): void {
    if (!this.arm) return; // hücre daha yüklenmedi
    this.stop();
    this.proc = p;
    this.flow = LIB_PROCS[p].flow.slice();
    this.props.sorting.visible = p === "sorting";
    this.props.assembly.visible = p === "assembly";
    this.props.testing.group.visible = p === "testing";
    for (const [k, d] of Object.entries(this.demos)) { d.clear(); d.group.visible = d.marks.visible = k === p; }
    this.ringLight.position.x = CAM.x;
    (this.demos.tending as TendingDemo).work.intensity = p === "tending" ? 0.035 : 0;
    if (this.demo) {
      const mid = this.arm.ik("orta", new Vector3(0, T + 0.4, 0.1), this.home0);
      this.qClear = this.arm.ik("bekleme", this.demo.clearPos(), this.demo.clearPos().x > 0 ? this.home0 : mid);
      this.setQ(this.qClear);
      this.resetScene();
      this.viewDefault();
      return;
    }
    this.qClear = this.home0;
    const roi = p === "sorting"
      ? (() => { const s = SORT.tote, hx = s.w / 2 - s.t - 0.004, hz = s.d / 2 - s.t - 0.004; return [[s.x - hx, s.z - hz], [s.x + hx, s.z - hz], [s.x + hx, s.z + hz], [s.x - hx, s.z + hz]]; })()
      : p === "assembly"
        ? [[ASM.roi.x0, ASM.roi.z0], [ASM.roi.x1, ASM.roi.z0], [ASM.roi.x1, ASM.roi.z1], [ASM.roi.x0, ASM.roi.z1]]
        : (() => { const m = TST.mat, hx = m.w / 2 - 0.008, hz = m.d / 2 - 0.008; return [[m.x - hx, m.z - hz], [m.x + hx, m.z - hz], [m.x + hx, m.z + hz], [m.x - hx, m.z + hz]]; })();
    if (this.vision) this.vision.setRoi(roi.map(([x, z]) => new Vector3(x, T, z)));
    this.resetScene();
    this.viewDefault();
  }

  resetScene(): void {
    for (const o of this.objs) o.obj.removeFromParent();
    this.objs = [];
    this.body = null;
    this.dets = [];
    this.stage = 0;
    this.target = null;
    this.force = [];
    this.stats = { done: 0, ok: 0, nok: 0, fail: 0 };
    this.clearOverlay();
    this.algos = [];
    if (this.demo) {
      this.demo.dirty = false;
      this.setQ(this.qClear);
      this.robot.grip = this.arm.gripFor(this.arm.maxOpen);
      this.now = "Hazır. ▶ Çalıştır ile akış başlar.";
      this.demo.reset(this.seed++);
      return;
    }
    const rnd = rng(this.seed++);
    if (this.proc === "sorting") this.fillTote(rnd);
    else if (this.proc === "assembly") {
      const b: Obj = { kind: "body", obj: bodyMesh(), state: "src", vy: 0, floor: T };
      this.group.add(b.obj);
      this.objs.push(b);
      this.body = b;
      this.placeBody(rnd);
      ASM.feeder.holes.forEach(([dx, dz]) => {
        const o: Obj = { kind: "pin", obj: pinMesh(), state: "src", vy: 0, floor: T };
        o.obj.position.set(ASM.feeder.x + dx, T + ASM.feeder.h - ASM.feeder.depth, ASM.feeder.z + dz);
        o.home = o.obj.position.clone();
        this.group.add(o.obj);
        this.objs.push(o);
      });
    } else {
      const n = 3, bad = Math.floor(rnd() * n);
      for (let i = 0; i < n; i++) {
        const o: Obj = { kind: "module", obj: moduleMesh(), state: "src", vy: 0, floor: T + 0.002, defect: i === bad };
        this.group.add(o.obj);
        this.objs.push(o);
      }
      this.scatter(this.objs.filter((o) => o.kind === "module"), rnd, TST.mat, 0.02, T + 0.002);
      this.drawScreen("idle");
    }
    this.now = "Hazır. ▶ Çalıştır ile akış başlar.";
  }
  private fillTote(rnd: () => number): void {
    for (const o of this.objs.filter((q) => q.kind === "product")) o.obj.removeFromParent();
    this.objs = this.objs.filter((q) => q.kind !== "product");
    const list: Obj[] = [];
    for (const p of PRODUCTS) for (let k = 0; k < 2; k++) list.push({ kind: "product", obj: productMesh(p), prod: p, state: "src", vy: 0, floor: T });
    for (const o of list) { this.group.add(o.obj); this.objs.push(o); }
    this.scatter(list, rnd, { x: SORT.tote.x, z: SORT.tote.z, w: SORT.tote.w - 2 * SORT.tote.t, d: SORT.tote.d - 2 * SORT.tote.t }, 0.035, T + SORT.tote.t);
  }
  private radius(o: Obj): number {
    if (o.kind === "product") return o.prod!.shape === "kup" ? o.prod!.size * 0.71 : o.prod!.shape === "altigen" ? o.prod!.size / Math.sqrt(3) : o.prod!.size / 2;
    if (o.kind === "module") return Math.hypot(TST.mod.l, TST.mod.w) / 2;
    return 0.01;
  }
  // alan içinde çakışmasız rastgele yer ve yön
  private scatter(list: Obj[], rnd: () => number, A: { x: number; z: number; w: number; d: number }, margin: number, y: number): void {
    const placed: { x: number; z: number; r: number }[] = [];
    for (const o of list) {
      const r = this.radius(o);
      let x = A.x, z = A.z;
      for (let it = 0; it < 400; it++) {
        x = A.x + (rnd() - 0.5) * (A.w - 2 * (r + margin));
        z = A.z + (rnd() - 0.5) * (A.d - 2 * (r + margin));
        const gap = it < 200 ? 0.022 : 0.012;
        if (placed.every((q) => Math.hypot(q.x - x, q.z - z) > q.r + r + gap)) break;
      }
      placed.push({ x, z, r });
      o.obj.position.set(x, y, z);
      o.obj.rotation.set(0, rnd() * Math.PI * 2, 0);
      o.floor = y;
    }
  }
  private placeBody(rnd: () => number): void {
    const Z = ASM.zone, B = ASM.body;
    const b = this.body!;
    b.obj.position.set(Z.x0 + rnd() * (Z.x1 - Z.x0), T, Z.z0 + rnd() * (Z.z1 - Z.z0));
    b.obj.rotation.y = rnd() * Math.PI;
    // alan dışına taşmasın
    const ax = Math.abs(Math.cos(b.obj.rotation.y)) * B.l / 2 + Math.abs(Math.sin(b.obj.rotation.y)) * B.w / 2;
    const az = Math.abs(Math.sin(b.obj.rotation.y)) * B.l / 2 + Math.abs(Math.cos(b.obj.rotation.y)) * B.w / 2;
    b.obj.position.x = Math.min(ASM.roi.x1 - ax - 0.012, Math.max(-0.1 + ax, b.obj.position.x));
    b.obj.position.z = Math.min(ASM.roi.z1 - az - 0.012, Math.max(ASM.roi.z0 + az + 0.012, b.obj.position.z));
  }

  // ---------- müdahaleler: kullanıcı ortamı değiştirir, robot yeniden algılar ----------
  act(key: string): string {
    if (this.demo) return this.demo.act(key);
    const held = this.objs.some((o) => o.state === "held") || this.objs.some((o) => o.state === "fixture" && this.running);
    if (key === "fail") { this.failNext = true; return "Sonraki test edilen ürün sınırı aşacak."; }
    if (key === "nudge") {
      if (this.running) { this.nudgeNext = true; return "Gövde, sonraki çekimden hemen sonra 2.5 mm kayacak. Robot bunu görmez; kuvvetle bulacak."; }
      this.nudgeBody();
      return "Gövde 2.5 mm kaydırıldı.";
    }
    if (held && this.running) { this.pending.push(key); return "Robot elindeki parçayı bırakınca uygulanacak."; }
    this.applyAct(key);
    return key === "move" ? "Gövde yeni yerine kondu. Robot bir sonraki çekimde yeni konumu bulacak." : "Parçalar karıştırıldı. Robot bir sonraki çekimde yeniden algılayacak.";
  }
  private applyAct(key: string): void {
    const rnd = rng(this.seed++ * 7 + 3);
    if (key === "move" && this.body) this.placeBody(rnd);
    if (key === "shuffle") {
      const src = this.objs.filter((o) => o.state === "src");
      if (this.proc === "sorting") this.scatter(src, rnd, { x: SORT.tote.x, z: SORT.tote.z, w: SORT.tote.w - 2 * SORT.tote.t, d: SORT.tote.d - 2 * SORT.tote.t }, 0.035, T + SORT.tote.t);
      else this.scatter(src, rnd, TST.mat, 0.02, T + 0.002);
    }
    if (key === "refill") {
      for (const o of this.objs.filter((q) => q.kind === "product" && q.state !== "held")) o.obj.removeFromParent();
      this.objs = this.objs.filter((q) => !(q.kind === "product" && q.state !== "held"));
      this.fillTote(rnd);
    }
    this.dets = [];
    this.stage = 0;
    this.clearOverlay();
  }
  private nudgeBody(): void {
    const a = Math.random() * Math.PI * 2;
    this.body!.obj.position.x += Math.cos(a) * 0.0025;
    this.body!.obj.position.z += Math.sin(a) * 0.0025;
  }

  // ---------- çalıştırma ----------
  start(): void {
    if (this.running || !this.loaded) return;
    const v = validate(this.proc, this.flow);
    if (!valid(v)) { this.now = "Akışta hata var: önce düzelt."; return; }
    this.running = true;
    this.stopReq = false;
    this.follow = true;
    (this.demo?.run ? this.demo.run() : this.demo ? this.runDemo(this.demo) : this.run()).catch((e) => { console.error(e); this.now = `Hata: ${e}`; }).finally(() => {
      this.running = false;
      this.active = -1;
      this.skill = null;
      this.algos = [];
    });
  }
  stop(): void { if (this.running) this.stopReq = true; }

  // Proses modülünün akışı: aynı döngü, beceriler modülden gelir
  private async runDemo(d: Demo): Promise<void> {
    if (d.dirty) this.resetScene();
    d.dirty = true;
    this.stats = { done: 0, ok: 0, nok: 0, fail: 0 };
    await this.arm.moveJ(this.qClear);
    await d.prepare();
    let row = 0, res: Res = "ok";
    for (this.cycle = 1; this.cycle <= Math.min(d.cycles, this.limit) && !this.stopReq; this.cycle++) {
      await d.cycleStart();
      res = "ok";
      for (let i = 0; i < this.flow.length && !this.stopReq; i++) {
        this.active = i;
        this.skill = this.flow[i];
        res = await d.exec(this.flow[i], i === this.flow.length - 1);
        if (res !== "ok") break;
      }
      if (res === "end" || this.stopReq) break;
      if (res === "fail") {
        this.stats.fail++;
        this.andonFail = 2.5;
        await d.recover();
        if (++row >= 3) { this.now += " Üç deneme üst üste başarısız: güvenli duruş."; break; }
      } else { this.stats.done++; row = 0; }
    }
    this.active = -1;
    this.skill = null;
    this.algos = [];
    if (this.stopReq) this.now = "Durduruldu. Yeniden çalıştırınca hücre sıfırlanır.";
    else { d.dirty = res !== "ok" && d.dirty; if (res === "ok") this.now = d.summary(); }
    await this.arm.moveJ(this.qClear);
    this.path.visible = false;
  }

  private async run(): Promise<void> {
    const left = () => this.objs.filter((o) => o.state === "src" && o.kind !== "body").length;
    if (this.proc === "sorting" && !left()) this.fillTote(rng(this.seed++));
    if ((this.proc === "testing" && !left()) || (this.proc === "assembly" && (!left() || this.holesFilled() === 2))) this.resetScene();
    this.stats = { done: 0, ok: 0, nok: 0, fail: 0 };
    await this.arm.moveJ(this.qClear);
    for (this.cycle = 1; this.cycle <= Math.min(12, this.limit) && !this.stopReq; this.cycle++) {
      for (const k of this.pending.splice(0)) this.applyAct(k);
      const c: Ctx = { rec: false, loc: false, held: null, heldDet: null, aPick: 0, botOff: 0, pinOff: null, from: null, dest: null, destQ: null, destDown: null, hole: -1, inFix: null, result: null };
      let res: "ok" | "fail" | "end" = "ok";
      for (let i = 0; i < this.flow.length && !this.stopReq; i++) {
        this.active = i;
        this.skill = this.flow[i];
        res = await this.exec(this.flow[i], c, i === this.flow.length - 1);
        if (res !== "ok") break;
      }
      if (res === "end") break;
      if (res === "fail") { this.stats.fail++; this.andonFail = 2.5; await this.recover(c); }
      else this.stats.done++;
    }
    this.active = -1;
    this.skill = null;
    await this.arm.moveJ(this.qClear);
    this.clearOverlay();
    this.dets = [];
    this.stage = 0;
    this.now = this.stopReq ? "Durduruldu." : this.summary();
  }
  private summary(): string {
    const s = this.stats;
    if (this.proc === "sorting") return `Bitti: ${s.done} parça tanındı ve kutusuna ayrıldı${s.fail ? `, ${s.fail} deneme yinelendi` : ""}.`;
    if (this.proc === "assembly") return `Bitti: ${this.holesFilled()} pim takıldı${s.fail ? `, ${s.fail} deneme yinelendi` : ""}. Gövdeyi taşıyıp yeniden çalıştırabilirsin.`;
    if (!this.flow.includes("test")) return `Bitti: ${s.done} ürün fikstürden geçirildi; akışta test olmadığı için hepsi OK kutusuna kondu.`;
    return `Bitti: ${s.done} ürün test edildi · OK ${s.ok} · NOK ${s.nok}.`;
  }
  private async recover(c: Ctx): Promise<void> {
    if (c.held && c.from) {
      this.now += " Parça yerine bırakılıyor.";
      await this.arm.moveJ(c.from.qAbove);
      await this.arm.moveJ(c.from.qDown, 0.8);
      this.release(c.held, "src");
      await this.arm.grip(this.arm.maxOpen, 0.3);
      await this.arm.moveJ(c.from.qAbove);
      c.held = null;
    }
    await this.arm.moveJ(this.qClear);
  }

  private async exec(s: LibSkill, c: Ctx, last: boolean): Promise<"ok" | "fail" | "end"> {
    switch (s) {
      case "recognize": return this.recognize(c);
      case "locate": return this.locate(c);
      case "pick": return this.pick(c);
      case "align": return this.align(c);
      case "insert": return this.insert(c);
      case "place": return this.place(c);
      case "test": return this.test(c);
      case "sort": return this.sort(c, last);
      default: return "fail";
    }
  }

  // ---------- Recognize ----------
  private async recognize(c: Ctx): Promise<"ok" | "end"> {
    this.now = "Robot görüş alanının dışına çekiliyor, kamera çekim yapıyor.";
    if (this.qDist(this.arm.q, this.qClear) > 0.02) await this.arm.moveJ(this.qClear);
    if (this.proc === "sorting") this.view("default");
    this.dets = [];
    this.stage = 0;
    this.clearOverlay();
    await this.arm.sleep(0.3);
    this.flash = 1;
    this.vision.capture([this.overlay]);
    const V = this.vision;
    const dets: Det[] = [];
    if (this.proc === "sorting") {
      for (const b of V.segment(80, [5, 60]).filter((b) => !b.edge)) {
        const d = V.analyze(b), shape = shapeOf(d);
        const prod = PRODUCTS.find((p) => p.shape === shape);
        const y = T + SORT.tote.t + (prod?.h ?? 0.03);
        const area = d.n * this.pxSize(d.u, d.v, y) ** 2;
        const size = shape === "kup" ? Math.sqrt(area) : shape === "altigen" ? Math.sqrt(area / 0.866) : 2 * Math.sqrt(area / Math.PI);
        const score = prod ? Math.max(0, 1 - Math.abs(size - prod.size) / prod.size) : 0;
        const ok = prod && score > 0.75;
        dets.push({
          kind: ok ? "product" : "unknown", blob: b, desc: d, shape, prod: ok ? prod : undefined, score, topY: y,
          label: ok ? `${prod!.key} · ${SHAPE_NAME[shape]} %${Math.round(score * 100)}` : `? ${SHAPE_NAME[shape]}`,
          color: ok ? ["#ffb35a", "#7fe0ff", "#c9a2ff"][PRODUCTS.indexOf(prod!)] : "#ff7a7a",
          dims: [size, size],
        });
      }
    } else if (this.proc === "assembly") {
      for (const b of V.segment(400, [195, 250]).filter((b) => !b.edge)) {
        const d = V.analyze(b);
        if (d.elong < 1.5) continue;
        dets.push({ kind: "body", blob: b, desc: d, label: "Gövde", color: "#7fb6ff", topY: T + ASM.body.h });
      }
      for (const b of V.segment(30, [25, 70]).filter((b) => !b.edge)) {
        const d = V.analyze(b);
        if (d.elong > 1.6) continue;
        dets.push({ kind: "pin", blob: b, desc: d, label: "Pim", color: "#ffd86a" });
      }
    } else {
      for (const b of V.segment(400, [90, 180]).filter((b) => !b.edge)) {
        const d = V.analyze(b);
        dets.push({ kind: "module", blob: b, desc: d, ob: V.obb(b, d.ang), label: "Modül", color: "#7fffb0", topY: T + 0.002 + TST.mod.h });
      }
    }
    await this.arm.sleep(0.45);
    this.dets = dets;
    this.stage = 1;
    c.rec = true;
    c.loc = false;
    const count = (k: string) => dets.filter((d) => d.kind === k).length;
    if (this.proc === "sorting") {
      const by = PRODUCTS.map((p) => `${dets.filter((d) => d.prod === p).length} × ${p.key}`).join(", ");
      this.now = `${dets.length} nesne bulundu: ${by}${count("unknown") ? `, ${count("unknown")} tanınmadı` : ""}.`;
      if (!count("product")) { this.now = "Kasada tanınan ürün kalmadı."; return "end"; }
    } else if (this.proc === "assembly") {
      this.now = `${count("body")} gövde, ${count("pin")} pim bulundu (mavi ve sarı renk bölütleme).`;
      if (!count("body") || !count("pin")) { this.now = count("body") ? "Besleyicide pim kalmadı." : "Gövde görünmüyor."; return "end"; }
    } else {
      this.now = `${count("module")} modül bulundu.`;
      if (!count("module")) { this.now = "Altlıkta test edilecek ürün kalmadı."; return "end"; }
    }
    this.drawDets();
    await this.arm.sleep(1.0);
    return "ok";
  }

  // ---------- Locate ----------
  private async locate(c: Ctx): Promise<"ok" | "end"> {
    const V = this.vision;
    for (const d of this.dets) {
      if (d.kind === "product") {
        const y = d.topY!;
        d.p = V.toWorld(d.desc.u, d.desc.v, y);
        d.ang = d.shape === "kup" ? this.wAng(d.desc.u, d.desc.v, d.desc.ph4 + Math.PI / 4, y)
          : d.shape === "altigen" ? this.wAng(d.desc.u, d.desc.v, d.desc.ph6 + Math.PI / 6, y) : 0;
      } else if (d.kind === "body") {
        const y = d.topY!;
        d.p = V.toWorld(d.desc.u, d.desc.v, y);
        d.ang = this.wAng(d.desc.u, d.desc.v, d.desc.ang, y);
        const ax = new Vector3(Math.sin(d.ang), 0, Math.cos(d.ang));
        d.holes = [-1, 1].map((s) => ({ p: d.p!.clone().addScaledVector(ax, s * ASM.body.hole), filled: false }));
        d.dims = [ASM.body.l, ASM.body.w];
      } else if (d.kind === "module") {
        // üst yüzün yönlü kutusu; konnektör (beyaz, bölütlenmez) olan uç daha az piksel bırakır
        const ob = d.ob!;
        const y = d.topY!;
        d.p = V.toWorld(ob.u, ob.v, y);
        d.ang = this.wAng(ob.u, ob.v, d.desc.ang, y);
        d.conn = wrapPi(d.ang + (ob.nPos < ob.nNeg ? 0 : Math.PI));
        const px = this.pxSize(ob.u, ob.v, y);
        d.dims = [ob.l1 * px, ob.l2 * px];
      }
    }
    // pimler: gövdedeki deliklerin üstündeyse dolu delik, değilse besleyicide
    const body = this.dets.find((d) => d.kind === "body");
    for (const d of this.dets.filter((q) => q.kind === "pin")) {
      const yIn = T + ASM.body.h + (ASM.pin.l - ASM.body.depth), yFeed = T + ASM.feeder.h + (ASM.pin.l - ASM.feeder.depth);
      const pIn = V.toWorld(d.desc.u, d.desc.v, yIn);
      const h = body?.holes?.find((q) => q.p.clone().setY(0).distanceTo(pIn.clone().setY(0)) < 0.008);
      if (h) { h.filled = true; d.inBody = true; d.p = pIn; d.topY = yIn; d.label = "Pim (takılı)"; d.color = "#9aa6ad"; }
      else { d.p = V.toWorld(d.desc.u, d.desc.v, yFeed); d.topY = yFeed; }
      d.ang = 0;
      d.dims = [ASM.pin.r * 2, ASM.pin.r * 2];
    }
    this.stage = 2;
    c.loc = true;
    this.drawDets();
    if (this.proc === "sorting") {
      const n = this.dets.filter((d) => d.kind === "product").length;
      this.now = `${n} ürünün merkezi ve yönü bulundu (momentler, köşe fazı; piksel → masa ışın–düzlem kesişimi).`;
    } else if (this.proc === "assembly") {
      if (!body) return "end";
      const empty = body.holes!.filter((h) => !h.filled).length;
      this.now = `Gövde: x ${this.mm(body.p!.x)} · z ${this.mm(body.p!.z)} mm, açı ${this.deg(body.ang!)}°. CAD'den 2 delik: ${empty} boş.`;
      if (this.nudgeNext && this.body) { this.nudgeNext = false; this.nudgeBody(); this.now += " (Gövde çekimden sonra 2.5 mm kaydı.)"; }
      if (!empty) { this.now = "Gövdedeki iki delik de dolu: montaj tamam."; return "end"; }
    } else {
      this.now = `${this.dets.length} modülün merkezi, yönü ve konnektör ucu bulundu (yönlü kutu, iki yarının piksel farkı).`;
    }
    await this.arm.sleep(1.1);
    return "ok";
  }

  // ---------- Pick ----------
  private async pick(c: Ctx): Promise<"ok" | "fail" | "end"> {
    const src = this.dets.filter((d) => (d.kind === "product" || d.kind === "module" || (d.kind === "pin" && !d.inBody)) && d.p);
    if (!src.length) { this.now = "Alınacak parça yok."; return "end"; }
    const a0 = this.arm.closeAngle(this.arm.ik("ref", new Vector3(0, T + 0.12, 0.08), this.qClear, 80));
    let total = 0, bad = 0;
    for (const d of src) {
      d.grasps = this.candidates(d, a0, src);
      d.best = d.grasps.filter((g) => g.ok).sort((x, y) => y.score - x.score)[0] ?? null;
      total += d.grasps.length;
      bad += d.grasps.filter((g) => !g.ok).length;
    }
    const pickable = src.filter((d) => d.best);
    if (!pickable.length) { this.now = "Hiçbir parça için çarpışmasız kavrama yok."; return "end"; }
    // en iyi puanlı parça; eşitse robota yakın olan
    const d = pickable.sort((x, y) => (y.best!.score - x.best!.score) || (x.p!.z - y.p!.z))[0];
    this.target = d;
    this.stage = 3;
    this.drawDets();
    this.placePads(d);
    const why = [...new Set(src.flatMap((q) => q.grasps!.filter((g) => !g.ok).map((g) => g.why)))].join(", ");
    this.now = `${src.length} parça için ${total} aday kavrama, ${bad} tanesi elendi${why ? ` (${why})` : ""}. Seçilen: ${d.label}, ${(d.best!.w * 1000).toFixed(0)} mm.`;
    await this.arm.sleep(1.1);

    const g = d.best!;
    const yTop = (d.topY ?? T) + 0.1;
    const yGrip = this.gripY(d);
    const qAbove = this.arm.withWrist(this.arm.ik("ust", d.p!.clone().setY(yTop), this.arm.q), g.a);
    const qDown = this.arm.withWrist(this.arm.ik("in", d.p!.clone().setY(yGrip), qAbove), g.a);
    this.drawPath([this.arm.q, qAbove, qDown, qAbove]);
    this.now = `Yol planlandı (ters kinematik, ${this.pathLen.toFixed(2)} m). Parmaklar ${((g.w + PRE) * 1000).toFixed(0)} mm açılıyor, bilek ${this.deg(wrapHalf(g.a - a0))}°.`;
    await Promise.all([this.arm.grip(Math.min(this.arm.maxOpen, g.w + PRE), 0.3), this.arm.moveJ(qAbove)]);
    await this.arm.moveJ(qDown, 0.8);
    // elektrikli tutucu kuvvet sınırıyla kapanır: parmaklar parçaya değince durur (fizik), robot durduğu açıklığı okur
    const tcp = this.arm.tcp();
    const part = this.objs.find((o) => o.state === "src" && o.kind !== "body" && o.obj.getWorldPosition(new Vector3()).setY(tcp.y).distanceTo(tcp) < 0.015);
    this.robot.grip = this.arm.gripFor(part ? this.trueWidth(part) : 0.002);
    await this.arm.sleep(0.5);
    if (part && Math.abs(this.arm.opening() - g.w) > 0.006) {
      this.now = `Parmaklar ${(this.arm.opening() * 1000).toFixed(0)} mm'de durdu, beklenen ${(g.w * 1000).toFixed(0)} mm: başka parça kavrandı. Bırakılıp yeniden bakılacak.`;
      await Promise.all([this.arm.grip(this.arm.maxOpen, 0.3), this.arm.moveJ(qAbove)]);
      return "fail";
    }
    if (!part) {
      this.now = `Parmaklar ${(this.arm.opening() * 1000).toFixed(0)} mm'ye kadar kapandı: parça yok, kavrama başarısız. Yeniden bakılacak.`;
      await Promise.all([this.arm.grip(this.arm.maxOpen, 0.3), this.arm.moveJ(qAbove)]);
      return "fail";
    }
    this.robot.tool0.attach(part.obj);
    part.state = "held";
    c.held = part;
    c.heldDet = d;
    c.aPick = this.arm.closeAngle(qDown);
    c.botOff = tcp.y - part.obj.getWorldPosition(new Vector3()).y;
    c.pinOff = part.obj.getWorldPosition(new Vector3()).sub(tcp);
    c.from = { qAbove, qDown };
    this.pads.forEach((m) => (m.visible = false));
    this.now = `Parmaklar ${(this.arm.opening() * 1000).toFixed(0)} mm'de durdu (görüntüden ${(g.w * 1000).toFixed(0)} mm beklendi): ${d.label} kavrandı.`;
    await this.arm.moveJ(qAbove, 1.0);
    return "ok";
  }
  private trueWidth(o: Obj): number {
    if (o.kind === "product") return o.prod!.size;
    if (o.kind === "module") return TST.mod.w;
    return ASM.pin.r * 2;
  }
  private gripY(d: Det): number {
    if (d.kind === "pin") return d.topY! - 0.012 + 0.012; // parmak uçları pimin tepesinden 12 mm aşağıda
    if (d.kind === "module") return T + 0.002 + 0.004 + 0.012;
    return T + SORT.tote.t + 0.006 + 0.012;
  }
  // biçime göre aday kavramalar; parmakların ineceği yerde komşu parça ya da kasa duvarı var mı
  private candidates(d: Det, a0: number, all: Det[]): Grasp[] {
    const C: Grasp[] = [];
    const add = (a: number, w: number, why = "") => {
      let ok = !why;
      if (ok && w + PRE > this.arm.maxOpen) { ok = false; why = "açıklık yetmez"; }
      if (ok) {
        const ax = new Vector3(Math.sin(a), 0, Math.cos(a));
        for (const s of [-1, 1]) {
          const f = d.p!.clone().addScaledVector(ax, s * ((w + PRE) / 2 + 0.009)).setY(0);
          for (const q of all) {
            if (q === d || !q.p) continue;
            const rq = q.kind === "module" ? Math.hypot(TST.mod.l, TST.mod.w) / 2 * 0.8 : Math.max(...(q.dims ?? [0.02, 0.02])) / 2 * 1.1;
            if (f.distanceTo(q.p.clone().setY(0)) < rq + 0.011) { ok = false; why = "komşu parçaya çarpar"; }
          }
          if (this.proc === "sorting") {
            const S = SORT.tote, hx = S.w / 2 - S.t, hz = S.d / 2 - S.t;
            if (Math.abs(f.x - S.x) > hx - 0.011 || Math.abs(f.z - S.z) > hz - 0.011) { ok = false; why = "kasa duvarına çarpar"; }
          }
        }
      }
      const score = ok ? 1 - (0.6 * Math.abs(wrapHalf(a - a0))) / D2 - 0.2 * (w / this.arm.maxOpen) : 0;
      C.push({ a, w, ok, why, score });
    };
    const ang = d.ang ?? 0;
    if (d.kind === "product" && d.shape === "kup") {
      const s = d.dims![0];
      add(ang, s); add(ang + D2, s);
      add(ang + Math.PI / 4, s * Math.SQRT2, "köşeden: kayar");
    } else if (d.kind === "product" && d.shape === "altigen") {
      const w = d.dims![0];
      for (let k = 0; k < 3; k++) add(ang + (k * Math.PI) / 3, w);
      add(ang + Math.PI / 6, w / 0.866, "köşeden: kayar");
    } else if (d.kind === "product") {
      for (let k = 0; k < 4; k++) add(a0 + (k * Math.PI) / 4, d.dims![0]);
    } else if (d.kind === "pin") {
      for (let k = 0; k < 4; k++) add(a0 + (k * Math.PI) / 4, ASM.pin.r * 2);
    } else if (d.kind === "module") {
      add(ang + D2, d.dims![1]);
      add(ang, d.dims![0], "uzun kenar: konnektöre basar");
    }
    return C;
  }

  // ---------- Align ----------
  private async align(c: Ctx): Promise<"ok" | "fail"> {
    if (!c.held) return "fail";
    if (this.proc === "assembly") {
      const body = this.dets.find((d) => d.kind === "body")!;
      const hi = body.holes!.findIndex((h) => !h.filled);
      const h = body.holes![hi];
      c.hole = hi;
      const off = c.pinOff!;
      const tgt = h.p.clone().setY(T + ASM.body.h + 0.008).sub(off.clone().setX(0).setZ(0)); // pim ucu deliğin 8 mm üstünde
      const qHigh = this.arm.ik("delik-ust", tgt.clone().setY(tgt.y + 0.08), this.arm.q);
      const qA = this.arm.ik("delik", tgt, qHigh);
      this.drawPath([this.arm.q, qHigh, qA]);
      this.marks([{ p: h.p, r: ASM.body.r + 0.003, color: "#7fffb0" }]);
      this.now = `Pim ${hi + 1}. deliğe hizalanıyor: CAD'deki delik konumu + görüntüden gövde pozu (x ${this.mm(h.p.x)}, z ${this.mm(h.p.z)} mm).`;
      this.view("insert", h.p);
      await this.arm.moveJ(qHigh);
      await this.arm.moveJ(qA, 0.6);
      c.dest = "hole";
      return "ok";
    }
    // test fikstürü: öğretilmiş konum; konnektör yaylı pimlere (fikstürün +x ucu) bakacak şekilde bilek döner
    const F = TST.fix, d = c.heldDet!;
    const fixConn = Math.atan2(Math.cos(F.yaw), -Math.sin(F.yaw)); // yerel +x'in dünya açısı
    const delta = wrapPi(fixConn - d.conn!);
    const seatTcp = T + TST.nest + c.botOff + 0.0015;
    const p = new Vector3(F.x, seatTcp, F.z);
    let qHigh = this.arm.ik("fikstur-ust", p.clone().setY(seatTcp + 0.09), this.arm.q);
    qHigh = this.arm.turnWrist(qHigh, wrapPi(c.aPick + delta - this.arm.closeAngle(qHigh)));
    let qDown = this.arm.ik("fikstur", p, qHigh);
    qDown = this.arm.turnWrist(qDown, wrapPi(c.aPick + delta - this.arm.closeAngle(qDown)));
    this.drawPath([this.arm.q, qHigh]);
    this.marks([{ p: new Vector3(F.x, T + 0.024, F.z), rect: [TST.mod.l + 0.004, TST.mod.w + 0.004, F.yaw], color: "#4fd8ea" }]);
    this.now = `Fikstüre hizalanıyor: ürün ${this.deg(delta)}° döndürülüyor (konnektör yaylı pimlere), hedef öğretilmiş yuva.`;
    this.view("test");
    await this.arm.moveJ(qHigh);
    c.dest = "fixture";
    c.destQ = qHigh;
    c.destDown = qDown;
    return "ok";
  }

  // ---------- Insert: kuvvet kontrollü takma, spiral arama ----------
  private async insert(c: Ctx): Promise<"ok" | "fail"> {
    const pin = c.held!, body = this.body!;
    const B = ASM.body;
    const holeLocal = new Vector3((c.hole ? 1 : -1) * B.hole, 0, 0);
    // gerçek delik ekseni (fizik): robot bunu bilmez, yalnız kuvveti ölçer
    const holeTrue = () => body.obj.localToWorld(holeLocal.clone());
    const det = this.dets.find((d) => d.kind === "body")!;
    // görüntüdeki deliklerin sırası gövdenin yerel sırasıyla aynı olmayabilir: en yakın gerçek deliği al
    const est = det.holes![c.hole].p;
    const h0 = body.obj.localToWorld(new Vector3(-B.hole, 0, 0)), h1 = body.obj.localToWorld(new Vector3(B.hole, 0, 0));
    holeLocal.x = h0.distanceTo(est.clone().setY(h0.y)) < h1.distanceTo(est.clone().setY(h1.y)) ? -B.hole : B.hole;
    const topY = T + B.h, botY = topY - B.depth;
    const off = pin.obj.getWorldPosition(new Vector3()).sub(this.arm.tcp()); // pim ucu − TCP
    const tip = () => pin.obj.getWorldPosition(new Vector3());
    const errXY = () => { const a = tip(), b = holeTrue(); return Math.hypot(a.x - b.x, a.z - b.z); };
    this.force = [];
    const t0 = this.arm.t;
    let q = this.arm.q;
    let cmd = tip(); // komut verilen pim ucu konumu
    const goto = (p: Vector3) => {
      const r = solveIK(this.robot, p.clone().sub(off), q, 30);
      q = r.q;
      this.setQ(q);
    };
    let dt = 1 / 60;
    const frame = async () => { const t1 = this.arm.t; await this.arm.sleep(0); dt = Math.max(1e-3, Math.min(0.05, this.arm.t - t1)); };
    const push = (fz: number, r: number) => this.force.push({ t: this.arm.t - t0, fz, r });
    this.forcePhase = "iniş";
    this.now = "Uyumlu iniş: pim deliğe doğru iniyor, kuvvet–tork sensörü okunuyor.";
    // 1) temas noktasına iniş
    const v = 0.012;
    let fz = 0;
    for (;;) {
      await frame();
      cmd.y -= v * dt;
      goto(cmd);
      const n = (Math.random() - 0.5) * 0.25;
      if (cmd.y <= topY + 0.0012) {
        if (errXY() < CAPTURE_R) break; // pah yakaladı
        // yüzeye değdi: kuvvet yükselir, iniş durur
        for (let k = 0; k < 16; k++) { fz = Math.min(10, fz + 1.4); push(fz + n, 0); await frame(); }
        this.forcePhase = "temas";
        this.now = `Temas: kuvvet ${fz.toFixed(0)} N, pim inmedi. Delik görüntüdeki yerde değil; spiral arama başlıyor.`;
        await this.arm.sleep(0.5);
        // 2) spiral arama: yüzeye 6 N bastırarak Arşimet spiralinde gezer, düşüş (kuvvet kaybı) deliği gösterir
        this.forcePhase = "spiral arama";
        const c0 = cmd.clone();
        const pitch = 0.0009;
        let th = 0, found = false;
        while (!this.stopReq) {
          await frame();
          const r = (pitch * th) / (2 * Math.PI);
          th += (0.008 / Math.max(0.0015, r)) * dt;
          cmd.x = c0.x + r * Math.cos(th);
          cmd.z = c0.z + r * Math.sin(th);
          goto(cmd);
          push(6 + (Math.random() - 0.5) * 0.8, r * 1000);
          if (errXY() < CAPTURE_R) { found = true; break; }
          if (r > 0.006) break;
        }
        if (!found) { this.now = "Spiral arama 6 mm içinde deliği bulamadı: takma başarısız."; this.forcePhase = ""; return "fail"; }
        const r = Math.hypot(cmd.x - c0.x, cmd.z - c0.z);
        this.now = `Kuvvet düştü: delik bulundu (${(r * 1000).toFixed(1)} mm ötede). Pim giriyor.`;
        break;
      }
      push(n, 0);
    }
    // 3) giriş: pah pimi eksene iter (yanal uyum), sürtünme kuvveti küçük; dibe oturunca kuvvet yükselir
    this.forcePhase = "giriş";
    for (;;) {
      await frame();
      const ht = holeTrue();
      cmd.x += (ht.x - tip().x) * 0.3;
      cmd.z += (ht.z - tip().z) * 0.3;
      cmd.y -= 0.01 * dt;
      if (cmd.y <= botY) { cmd.y = botY; goto(cmd); break; }
      goto(cmd);
      push(2.5 + Math.random() * 0.8, 0);
    }
    for (let k = 0; k < 14; k++) { fz = 2.5 + k * 1.1; push(fz, 0); await frame(); }
    this.forcePhase = "oturdu";
    this.now = `Pim dibe oturdu (${(B.depth * 1000).toFixed(0)} mm, ${fz.toFixed(0)} N < 25 N sınırı). Tutucu açılıyor.`;
    await this.arm.grip(this.arm.maxOpen, 0.4);
    // pimi gövdeye bağla, eksene oturt
    body.obj.attach(pin.obj);
    pin.obj.position.set(holeLocal.x, B.h - B.depth, 0);
    pin.obj.rotation.set(0, 0, 0);
    pin.state = "done";
    c.held = null;
    c.dest = null;
    const up = this.arm.ik("cekil", this.arm.tcp().setY(T + 0.16), this.arm.q);
    await this.arm.moveJ(up, 1.0);
    this.forcePhase = "";
    return "ok";
  }

  // ---------- Place ----------
  private async place(c: Ctx): Promise<"ok" | "fail"> {
    const o = c.held!;
    if (c.dest === "fixture") {
      this.now = "Ürün yuvaya indiriliyor.";
      await this.arm.moveJ(c.destDown!, 0.5);
      await this.arm.grip(this.arm.maxOpen, 0.35);
      const F = TST.fix;
      const wp = o.obj.getWorldPosition(new Vector3());
      const err = Math.hypot(wp.x - F.x, wp.z - F.z);
      this.release(o, "fixture");
      // pahlı yuva ürünü merkezler (4 mm'ye kadar)
      if (err > 0.004) { this.now = `Ürün yuvaya oturmadı (${(err * 1000).toFixed(1)} mm kaçık).`; return "fail"; }
      o.obj.position.set(F.x, T + TST.nest, F.z);
      const rot = this.objYaw(o) - D2; // +x ekseninin açısından rotation.y'ye
      o.reversed = Math.abs(wrapPi(rot - F.yaw)) > D2;
      o.obj.rotation.set(0, F.yaw + (o.reversed ? Math.PI : 0), 0);
      c.inFix = o;
      c.held = null;
      this.now = `Ürün yuvada (${(err * 1000).toFixed(1)} mm kaçıklık pahla düzeldi).`;
      await this.arm.moveJ(c.destQ!, 0.8);
      return "ok";
    }
    // kutu
    this.now = "Kutuya bırakılıyor.";
    const tcp = this.arm.tcp();
    const qLow = this.arm.ik("birak", tcp.clone().setY(T + 0.12), this.arm.q);
    await this.arm.moveJ(qLow, 0.6);
    this.release(o, "falling");
    await this.arm.grip(this.arm.maxOpen, 0.35);
    this.countDone(o, c);
    c.held = null;
    await this.arm.moveJ(this.arm.ik("cekil", tcp, this.arm.q), 0.8);
    return "ok";
  }
  private countDone(o: Obj, c: Ctx): void {
    if (this.proc === "testing") { if (c.result === false) this.stats.nok++; else this.stats.ok++; }
    this.now = this.proc === "sorting" ? `${o.prod!.key} (${o.prod!.name}) kutu ${o.prod!.key}'ya bırakıldı.` : c.result === false ? "Ürün NOK kutusuna bırakıldı." : "Ürün OK kutusuna bırakıldı.";
  }
  private release(o: Obj, state: Obj["state"]): void {
    this.group.attach(o.obj);
    const e = o.obj.rotation;
    o.obj.rotation.set(0, e.y, 0);
    o.state = state;
    o.vy = 0;
    if (state === "src") o.obj.position.y = o.floor;
  }
  private objYaw(o: Obj): number {
    const ax = new Vector3(1, 0, 0).transformDirection(o.obj.matrixWorld);
    return Math.atan2(ax.x, ax.z);
  }

  // ---------- Test ----------
  private async test(c: Ctx): Promise<"ok" | "fail"> {
    const o = c.inFix!;
    this.now = "Kıskaç kapanıyor, yaylı pimler konnektöre değiyor.";
    this.view("test");
    this.clampOn = true;
    await this.arm.sleep(0.6);
    const fail = !!o.defect || this.failNext || !!o.reversed;
    this.failNext = false;
    const pass = !fail;
    this.testRes = { pass, i: pass ? 38 + Math.random() * 16 : 112 + Math.random() * 18, v: pass ? 4.97 + Math.random() * 0.05 : 4.6 + Math.random() * 0.08 };
    this.testK = 0;
    this.now = "Test cihazı ölçüyor: besleme akımı, gerilim, haberleşme (SCPI komutu).";
    await this.arm.until(() => this.testK >= 1);
    c.result = pass;
    const r = this.testRes!;
    this.now = o.reversed ? "KALDI: konnektör ters takılmış, yaylı pimler temas etmiyor." : pass
      ? `GEÇTİ: akım ${r.i.toFixed(0)} mA (20–80), gerilim ${r.v.toFixed(2)} V (4.90–5.10).`
      : `KALDI: akım ${r.i.toFixed(0)} mA > 80 mA sınırı (kısa devre şüphesi), gerilim ${r.v.toFixed(2)} V.`;
    await this.arm.sleep(0.8);
    this.clampOn = false;
    await this.arm.sleep(0.5);
    return "ok";
  }

  // ---------- Sort ----------
  private async sort(c: Ctx, last: boolean): Promise<"ok" | "fail"> {
    if (!c.held && c.inFix) {
      // fikstürden al: konumu öğretilmiş, genişlik CAD'den
      const F = TST.fix, o = c.inFix;
      const seat = T + TST.nest + 0.004 + 0.012;
      let qUp = this.arm.ik("fikstur-ust", new Vector3(F.x, seat + 0.09, F.z), this.arm.q);
      qUp = this.arm.withWrist(qUp, F.yaw);
      const qDn = this.arm.withWrist(this.arm.ik("fikstur", new Vector3(F.x, seat, F.z), qUp), F.yaw);
      this.now = "Ürün fikstürden alınıyor (öğretilmiş konum, CAD genişliği 42 mm).";
      await Promise.all([this.arm.grip(TST.mod.w + PRE, 0.3), this.arm.moveJ(qUp)]);
      await this.arm.moveJ(qDn, 0.6);
      this.robot.grip = this.arm.gripFor(TST.mod.w);
      await this.arm.sleep(0.45);
      this.robot.tool0.attach(o.obj);
      o.state = "held";
      c.held = o;
      c.inFix = null;
      await this.arm.moveJ(qUp, 0.8);
    }
    const o = c.held!;
    let bin: { x: number; z: number }, label: string;
    if (this.proc === "testing") {
      const pass = c.result !== false;
      bin = pass ? TST.ok : TST.nok;
      label = c.result === null ? "Sınıf: modül → OK kutusu (test yok)" : pass ? "Kural: GEÇTİ → OK kutusu" : "Kural: KALDI → NOK kutusu";
    } else {
      const i = PRODUCTS.indexOf(o.prod!);
      bin = SORT.bins[i];
      label = `Kural: ${o.prod!.key} (${o.prod!.name}) → kutu ${o.prod!.key}`;
    }
    const p = new Vector3(bin.x + (Math.random() - 0.5) * 0.03, T + 0.2, bin.z + (Math.random() - 0.5) * 0.03);
    const qHigh = this.arm.ik("kutu", p, this.arm.q);
    this.drawPath([this.arm.q, qHigh]);
    this.now = `${label}.`;
    if (this.follow) this.view("default");
    await this.arm.moveJ(qHigh);
    c.dest = "bin";
    if (last) {
      const qLow = this.arm.ik("birak", p.clone().setY(T + 0.12), qHigh);
      await this.arm.moveJ(qLow, 0.6);
      this.release(o, "falling");
      await this.arm.grip(this.arm.maxOpen, 0.35);
      this.countDone(o, c);
      c.held = null;
      await this.arm.moveJ(qHigh, 0.8);
    }
    return "ok";
  }

  holesFilled(): number { return this.objs.filter((o) => o.kind === "pin" && o.state === "done").length; }

  // ---------- çizimler ----------
  private clearOverlay(): void {
    this.lines.geometry.dispose();
    this.lines.geometry = new BufferGeometry();
    this.path.visible = false;
    this.pads.forEach((m) => (m.visible = false));
    this.markList = [];
  }
  private markList: Mark[] = [];
  private marks(m: Mark[]): void { this.markList = m; this.drawDets(); }
  // tespitlerin dış çizgileri (masada, kendi yüksekliklerinde)
  private drawDets(): void {
    const pos: number[] = [], col: number[] = [];
    const seg = (pts: Vector3[], color: string, close = true) => {
      const c = new Color(color);
      for (let i = 0; i < pts.length - (close ? 0 : 1); i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    };
    const circle = (p: Vector3, r: number, color: string, n = 32) => seg(Array.from({ length: n }, (_, k) => new Vector3(p.x + Math.sin((k / n) * 6.283) * r, p.y, p.z + Math.cos((k / n) * 6.283) * r)), color);
    const rect = (p: Vector3, l: number, w: number, a: number, color: string) => {
      const ax = new Vector3(Math.sin(a), 0, Math.cos(a)), ay = new Vector3(ax.z, 0, -ax.x);
      seg([[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([sx, sy]) => p.clone().addScaledVector(ax, (sx * l) / 2).addScaledVector(ay, (sy * w) / 2)), color);
    };
    if (this.stage >= 2) for (const d of this.dets) {
      if (!d.p) continue;
      const p = d.p.clone().setY(d.p.y + 0.002);
      const color = d === this.target ? "#7fffb0" : d.color;
      if (d.kind === "product") {
        const s = d.dims![0];
        if (d.shape === "silindir") circle(p, s / 2, color);
        else if (d.shape === "altigen") seg(Array.from({ length: 6 }, (_, k) => { const a = d.ang! + Math.PI / 6 + (k * Math.PI) / 3, r = s / Math.sqrt(3); return new Vector3(p.x + Math.sin(a) * r, p.y, p.z + Math.cos(a) * r); }), color);
        else rect(p, s, s, d.ang!, color);
      } else if (d.kind === "body") {
        rect(p, d.dims![0], d.dims![1], d.ang!, color);
        for (const h of d.holes!) circle(h.p.clone().setY(p.y), ASM.body.r, h.filled ? "#8a969c" : "#7fffb0", 24);
      } else if (d.kind === "pin") circle(p, ASM.pin.r + 0.002, color, 20);
      else if (d.kind === "module") {
        rect(p, d.dims![0], d.dims![1], d.ang!, color);
        const ax = new Vector3(Math.sin(d.conn!), 0, Math.cos(d.conn!));
        seg([p, p.clone().addScaledVector(ax, d.dims![0] / 2 + 0.012)], "#ffd48a", false);
      }
    }
    for (const m of this.markList) {
      if (m.r) circle(m.p, m.r, m.color);
      if (m.rect) rect(m.p, m.rect[0], m.rect[1], m.rect[2] + D2, m.color);
    }
    this.lines.geometry.dispose();
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new Float32BufferAttribute(col, 3));
    this.lines.geometry = g;
  }
  private placePads(d: Det): void {
    const g = d.best!;
    const ax = new Vector3(Math.sin(g.a), 0, Math.cos(g.a));
    this.pads.forEach((m, i) => {
      m.position.copy(d.p!).setY(this.gripY(d) - 0.004).addScaledVector(ax, (i ? 1 : -1) * ((g.w + PRE) / 2 + 0.004));
      m.rotation.y = g.a;
      m.visible = true;
    });
  }
  pathLen = 0;
  drawPath(qs: number[][]): void {
    const pts = this.arm.path(qs, 14);
    this.pathLen = pts.reduce((s, p, i) => (i ? s + p.distanceTo(pts[i - 1]) : 0), 0);
    this.path.geometry.dispose();
    this.path.geometry = new BufferGeometry().setFromPoints(pts);
    this.path.visible = true;
  }
  private drawScreen(mode: "idle" | "run" | "done"): void {
    const P = this.props.testing, g = P.scr, W = 256, H = 128;
    g.fillStyle = "#06141c";
    g.fillRect(0, 0, W, H);
    g.font = "600 15px Inter, Segoe UI, sans-serif";
    g.fillStyle = "#7fd8e6";
    g.fillText("TEST-STAND 2", 10, 20);
    const r = this.testRes;
    if (mode === "idle" || !r) { g.fillStyle = "#8fb3bf"; g.fillText("Hazır", 10, 70); }
    else {
      // ölçüm eğrisi
      const k = mode === "done" ? 1 : this.testK;
      g.strokeStyle = r.pass || k < 0.4 ? "#4fd8ea" : "#ff7a6a";
      g.lineWidth = 2;
      g.beginPath();
      for (let x = 0; x <= 236 * k; x += 2) {
        const tt = x / 236;
        const lvl = tt < 0.15 ? tt / 0.15 : 1;
        const val = lvl * (r.pass ? 0.45 : tt > 0.4 ? 0.95 : 0.45) + Math.sin(x * 0.4) * 0.03;
        const y = 112 - val * 70;
        x ? g.lineTo(10 + x, y) : g.moveTo(10 + x, y);
      }
      g.stroke();
      g.font = "600 13px Inter, Segoe UI, sans-serif";
      g.fillStyle = "#dcecf2";
      g.fillText(`I ${(r.i * Math.min(1, k * 2)).toFixed(0)} mA   U ${(r.v * Math.min(1, k * 3)).toFixed(2)} V`, 10, 40);
      if (mode === "done") {
        g.font = "800 26px Inter, Segoe UI, sans-serif";
        g.fillStyle = r.pass ? "#5fef8f" : "#ff6a5a";
        g.fillText(r.pass ? "GEÇTİ" : "KALDI", 150, 30);
      }
    }
    P.screen.needsUpdate = true;
  }

  // ---------- kamera görünümü ----------
  viewDefault(): void { if (this.demo) this.demo.focus(null); else this.flyCam(new Vector3(0.42, T + 0.88, 2.0), new Vector3(0.02, T + 0.2, -0.02)); }
  view(kind: "camera" | "pick" | "insert" | "test" | "default", at?: Vector3): void {
    if (!this.follow) return;
    if (kind === "camera") this.flyCam(new Vector3(0.62, T + 0.75, 1.0), new Vector3(0, T + 0.18, 0.05));
    else if (kind === "insert" && at) this.flyCam(new Vector3(at.x + 0.3, T + 0.27, at.z + 0.4), at.clone().setY(T + 0.05));
    else if (kind === "test") this.flyCam(new Vector3(0.66, T + 0.21, 0.27), new Vector3(TST.fix.x + 0.015, T + 0.055, TST.fix.z - 0.05));
    else if (kind === "pick" && at) this.flyCam(new Vector3(at.x + 0.45, T + 0.45, at.z + 0.62), at.clone().setY(T + 0.05));
    else this.viewDefault();
  }
  focusSkill(s: LibSkill): void {
    this.follow = true;
    if (this.demo) { this.demo.focus(s); return; }
    const b = this.dets.find((d) => d.kind === "body")?.p ?? this.body?.obj.position;
    if (s === "recognize" || s === "locate") this.view("camera");
    else if (s === "insert" && b) this.view("insert", b.clone());
    else if (s === "test" || (s === "align" && this.proc === "testing")) this.view("test");
    else if (s === "align" && b) this.view("insert", b.clone());
    else if (s === "sort") this.flyCam(new Vector3(0.2, T + 0.55, 1.0), new Vector3(this.proc === "testing" ? -0.3 : 0.35, T + 0.05, 0.05));
    else this.view("pick", new Vector3(0, T, 0.08));
  }
  flyCam(p: Vector3, t: Vector3): void { this.tween = { p0: this.camera.position.clone(), p1: p, t0: this.controls.target.clone(), t1: t, k: 0 }; }

  // Yakınlaşınca kamera ile bakılan yerin arasına giren direk saydamlaşır (gölgesi kalır, kamera görüntüsü değişmez)
  private ghost = new MeshBasicMaterial({ color: 0x9fb4bd, transparent: true, opacity: 0.03, depthWrite: false });
  private faded = new Map<Mesh, Mesh["material"]>();
  private fadePosts(): void {
    const c = this.camera.position, t = this.controls.target, dx = t.x - c.x, dz = t.z - c.z, L = Math.hypot(dx, dz) || 1;
    for (const p of this.env.posts) {
      const along = ((p.x - c.x) * dx + (p.z - c.z) * dz) / L, side = Math.abs((p.x - c.x) * dz - (p.z - c.z) * dx) / L;
      // uzaktan direk incedir; yakınken geniş yer kaplar
      const hide = along > -0.1 && along < L + 0.05 && side < (c.distanceTo(t) < 1.4 ? 0.22 : 0.08);
      p.group.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        if (hide && !this.faded.has(o)) { this.faded.set(o, o.material); o.material = this.ghost; }
        else if (!hide && this.faded.has(o)) { o.material = this.faded.get(o)!; this.faded.delete(o); }
      });
    }
  }

  // ---------- kare ----------
  update(dt: number): void {
    this.t += dt;
    if (this.tween) {
      const w = this.tween;
      w.k = Math.min(1, w.k + dt / 1.1);
      const e = w.k * w.k * (3 - 2 * w.k);
      this.camera.position.lerpVectors(w.p0, w.p1, e);
      this.controls.target.lerpVectors(w.t0, w.t1, e);
      if (w.k >= 1) this.tween = null;
    }
    this.controls.update();
    this.fadePosts();
    if (!this.loaded) return;
    this.arm.update(dt);
    this.demo?.update(dt);
    for (const o of this.objs) {
      if (o.state !== "falling") continue;
      o.vy -= 9.8 * dt;
      o.obj.position.y += o.vy * dt;
      const floor = T + 0.005;
      if (o.obj.position.y <= floor) { o.obj.position.y = floor; o.state = "done"; }
    }
    // fikstür kıskacı, test ekranı
    const P = this.props.testing;
    this.clampK += ((this.clampOn ? 1 : 0) - this.clampK) * Math.min(1, dt * 6);
    P.clamp.rotation.x = -1.1 * (1 - this.clampK) + 0.02 * this.clampK;
    P.pogo.color.setRGB(0.33 + this.clampK * 0.8, 0.23 + this.clampK * 0.5, 0.06);
    if (this.testK >= 0 && this.testK < 1) {
      this.testK = Math.min(1, this.testK + dt / 2.2);
      this.drawScreen(this.testK >= 1 ? "done" : "run");
      P.lamp.emissive.set(this.testK >= 1 ? (this.testRes!.pass ? 0x2aff5a : 0xff2a1a) : 0xffb21a);
      P.lamp.emissiveIntensity = 2;
    }
    if (!this.clampOn && this.clampK < 0.05 && this.testK >= 1) { this.testK = -1; P.lamp.emissiveIntensity = 0; this.drawScreen("idle"); }
    // ışık kulesi: çalışırken yeşil, beklerken sarı, hata sonrası kırmızı yanıp söner
    this.andonFail = Math.max(0, this.andonFail - dt);
    const st = this.env.stack;
    st.g.emissiveIntensity = this.running && !this.andonFail ? 2.2 : 0.05;
    st.y.emissiveIntensity = !this.running ? 1.6 : 0.05;
    st.r.emissiveIntensity = this.andonFail > 0 && Math.sin(this.t * 12) > 0 ? 2.4 : 0.05;
    this.flash = Math.max(0, this.flash - dt * 3);
    this.env.ring.color.setScalar(1 + this.flash * 2);
    // canlı kamera görüntüsü: 6 kare/s
    this.camT += dt;
    if (this.camT > 0.16 && this.flash <= 0) { this.camT = 0; this.camView.capture([this.overlay]); }
  }
  render(): void {
    const now = performance.now();
    if (!UI.idle) this.res.frame(now - this.lastT);
    this.lastT = now;
    this.composer.render();
  }

  // ---------- yardımcılar ----------
  private pxSize(u: number, v: number, y: number): number { return this.vision.toWorld(u + 1, v, y).distanceTo(this.vision.toWorld(u, v, y)); }
  private wAng(u: number, v: number, imgAng: number, y: number): number {
    const p = this.vision.toWorld(u, v, y), q = this.vision.toWorld(u + Math.cos(imgAng) * 10, v + Math.sin(imgAng) * 10, y);
    return Math.atan2(q.x - p.x, q.z - p.z);
  }
  private qDist(a: number[], b: number[]): number { return Math.max(...a.map((v, i) => Math.abs(v - b[i]))); }
  private mm(v: number): string { return (v * 1000).toFixed(0); }
  private deg(a: number): string { return ((a * 180) / Math.PI).toFixed(0); }
  toPixel(p: Vector3): [number, number] { return this.vision.toPixel(p); }
  hideList(): Object3D[] { return [this.overlay]; }
  skillText(s: LibSkill): string { return LIB_SKILLS[s].algo; }
}
