import {
  Box3, BoxGeometry, CatmullRomCurve3, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  SphereGeometry, TubeGeometry, Vector3, type Camera, type Material,
} from "three";
import { COLORS, NEON_GAIN } from "../config";
import { DriveSim } from "../sim/drive";
import { Cabinet, type CabKey } from "./cabinet";
import { buildCobot } from "./cobot";
import { approach, liveTag, rimMat, setXray, smooth, std } from "./common";
import { FANUS, Fanus } from "./fanus";
import type { CompKey } from "./joint-module";
import type { ArmPart, RobotModel } from "./robot";
import { setJoint, solveIK } from "./robot";
import { buildStaubli } from "./staubli";

export type ExKind = "staubli" | "cobot";
// yerçekimi yükünün açıya göre değişimi için kayma (temsili): yük ∝ cos(q + off)
const G_OFF: Record<ExKind, number[]> = {
  staubli: [0, -Math.PI / 2, -Math.PI / 2, 0, -Math.PI / 2, 0],
  cobot: [0, 0, 0, 0, 0, 0],
};

type Pulse = { m: Mesh; u: number; back: boolean; j: number };
// çalışma programının bir adımı: pose verilirse bütün eklemler aynı anda oraya gider ("here": olduğu yerde, freni açmak için)
export type Step = { title: string; text: string; pose?: number[] | "here"; grip?: number; hold?: number; act?: () => void; power?: boolean; end?: boolean };
type Drop = { m: Mesh; v: number; floor: number; cup: number };

// Bir sergi: kaide üstünde robot, yanında kontrol kabini ve aradaki kablo. Seçim, ayrılma, röntgen, sinyal akışı
// ve "Çalıştır" ile oynayan iş programı (cobot: al-bırak, Stäubli: dozlama) burada.
export class Exhibit {
  readonly group = new Group(); // dünya çerçevesi: etiketler ve sinyal darbeleri burada
  readonly fanus: Fanus;
  readonly cabinet: Cabinet;
  readonly kind: ExKind;
  robot!: RobotModel;
  sims: DriveSim[] = [];
  active = false;
  explodeAll = false;
  selPart: ArmPart | null = null;
  partOpen = false; // seçili parça ayrıldı mı (ikinci tık)
  selComp: CompKey | null = null;
  hoverPart: ArmPart | null = null;
  hoverComp: CompKey | null = null;
  cabOpen = false;
  cabComp: CabKey | null = null;
  cabHover: CabKey | null = null;
  motionJoint = -1; // hareket panelindeki eklem (röntgenle görünür)
  timeScale = 1;
  showInside = false; // kolun içi (röntgen) görünsün mü; çalışınca kendiliğinden açılır
  program: Step[] = [];
  stepI = -1;
  workPhi = 0; // çalışma alanının yönü (robotun tabanından, dünya xz; atan2(x, z))
  xray: number[] = [];
  private yaw: number;
  private seen = [0, 0, 0, 0, 0, 0];
  private pulses: Pulse[] = [];
  private pulseGeo = new SphereGeometry(1, 10, 8);
  private cmdMat = new MeshBasicMaterial({ color: COLORS.neon });
  private fbMat = new MeshBasicMaterial({ color: 0xffb02e });
  private powMat = new MeshBasicMaterial({ color: 0xfff1a0 });
  private spawn = 0;
  private cabCable = new Vector3();
  private stepT = 0;
  private stepOn = false;
  private jointTags: ReturnType<typeof liveTag>[] = [];
  // iş parçaları
  private props = new Group();
  private cups: { liquid: Mesh; level: number; want: number; pos: Vector3 }[] = [];
  private drops: Drop[] = [];
  private dropGeo = new SphereGeometry(0.006, 8, 6);
  private dropMat = new MeshStandardMaterial({ color: 0x2f8fff, emissive: 0x1a5fd0, emissiveIntensity: 0.8 });
  private dosing = -1; // şu an doldurulan kap
  private dropT = 0;
  private box?: Mesh;
  private boxAt = 0; // parça hangi noktada (0: A, 1: B)
  private poses: Record<string, number[]> = {};
  private edgeD = 0.5; // kaide merkezinden kabin yönünde kaide kenarına uzaklık

  constructor(kind: ExKind, x: number, z: number, yaw: number, cab: { x: number; z: number; yaw: number }) {
    this.kind = kind;
    this.yaw = yaw;
    this.fanus = new Fanus(x, z);
    this.cabinet = new Cabinet(kind === "staubli" ? "cs9" : "ur");
    this.cabinet.group.position.set(cab.x, 0, cab.z);
    this.cabinet.group.rotation.y = cab.yaw;
    this.group.add(this.fanus.group, this.cabinet.group);
    for (const s of this.cabinet.tags.values()) this.group.add(s);
    this.cmdMat.color.multiplyScalar(NEON_GAIN * 1.4);
    this.fbMat.color.multiplyScalar(2.6);
    this.powMat.color.multiplyScalar(2.4);
  }

  async load(): Promise<void> {
    const scale = this.kind === "staubli" ? 1.45 : 1.2;
    this.robot = this.kind === "staubli" ? await buildStaubli(scale) : await buildCobot(scale);
    const R = this.robot;
    // robotun oturduğu küçük yükselti
    const riserH = 0.08;
    const riser = new Mesh(new CylinderGeometry(0.24, 0.27, riserH, 48), std(0x1a2328, 0.45, 0.6));
    riser.position.set(0, this.fanus.floorY + riserH / 2, 0);
    this.fanus.group.add(riser);
    R.root.position.set(0, this.fanus.floorY + riserH, 0);
    R.root.rotation.y = this.yaw;
    this.fanus.group.add(R.root, this.props);

    // her parçaya kendi malzeme kopyası (kenar parıltısı ve röntgen parça parça çalışsın); iç içe parçalarda en içteki kazanır
    const owner = new Map<Mesh, ArmPart>();
    for (let i = R.parts.length - 1; i >= 0; i--) for (const m of R.parts[i].meshes) if (!owner.has(m)) owner.set(m, R.parts[i]);
    for (const p of R.parts) {
      p.meshes = p.meshes.filter((m) => owner.get(m) === p);
      const copies = new Map<Material, MeshStandardMaterial>();
      for (const m of p.meshes) {
        const orig = m.material as MeshStandardMaterial;
        let c = copies.get(orig);
        if (!c) {
          c = rimMat(orig.clone(), p.rim);
          copies.set(orig, c);
          p.mats.push(c);
        }
        m.material = c;
        m.userData.part = p;
      }
    }
    this.xray = R.parts.map(() => 0);
    for (const j of R.joints) {
      j.module.mount.visible = false;
      for (const s of j.module.tags.values()) this.group.add(s);
      const tag = liveTag();
      this.jointTags.push(tag);
      this.group.add(tag.sprite);
    }
    this.sims = R.joints.map((j, i) => new DriveSim(j.home, j.gravity, G_OFF[this.kind][i]));

    this.buildTask();
    this.fanus.setFootprint(this.workPhi);

    // kabinden kaideye yerde kablo; kaidenin kenarında biter
    this.group.updateMatrixWorld(true);
    const port = this.cabinet.group.localToWorld(this.cabinet.port.clone());
    const fc = this.fanus.group.position;
    const toCab = new Vector3(port.x - fc.x, 0, port.z - fc.z).normalize();
    this.edgeD = this.fanus.edgeToward(toCab) - 0.05; // ucu kaidenin altında kalsın
    const edge = fc.clone().addScaledVector(toCab, this.edgeD).setY(0.02);
    this.cabCable.copy(port);
    const pts = [port.clone().setY(0.06), port.clone().setY(0.02), port.clone().lerp(edge, 0.5).setY(0.02), edge];
    const cable = new Mesh(new TubeGeometry(new CatmullRomCurve3(pts), 48, 0.018, 8), std(0x15191c, 0.6, 0.2));
    this.group.add(cable);
  }

  // ---------- iş programı: parçaları kaideye koy, hedef duruşları ters kinematikle bul ----------
  private buildTask(): void {
    const R = this.robot;
    this.group.updateMatrixWorld(true);
    const base = R.root.getWorldPosition(new Vector3());
    const tcp = R.tcp.clone().applyMatrix4(R.tool0.matrixWorld);
    const phi0 = Math.atan2(tcp.x - base.x, tcp.z - base.z); // ev duruşunda takımın baktığı yön
    this.workPhi = phi0;
    const top = FANUS.base; // kaidenin üst yüzü (dünya y)
    const home = R.joints.map((j) => j.home);
    const at = (r: number, a: number, y: number) => new Vector3(base.x + Math.sin(phi0 + a) * r, y, base.z + Math.cos(phi0 + a) * r);
    const ik = (name: string, p: Vector3, seed: number[]) => {
      const { q, err } = solveIK(R, p, seed);
      if (err > 0.005) console.warn(`IK ${this.kind} ${name}: ${(err * 1000).toFixed(1)} mm`);
      this.poses[name] = q;
      return q;
    };
    const local = (w: Vector3) => this.fanus.group.worldToLocal(w.clone());

    if (this.kind === "staubli") {
      // üç kap; şırınganın ucu kabın 3 cm üstüne iner
      const glass = new MeshStandardMaterial({ color: 0xcfe8ee, roughness: 0.08, transparent: true, opacity: 0.35, side: DoubleSide, depthWrite: false });
      const H = 0.07, r = 0.032;
      let seed = home;
      [-0.6, 0, 0.6].forEach((a, i) => {
        const c = at(0.55, a, top);
        const g = new Group();
        g.position.copy(local(c));
        const wall = new Mesh(new CylinderGeometry(r, r * 0.9, H, 28, 1, true), glass);
        wall.position.y = H / 2;
        const bottom = new Mesh(new CylinderGeometry(r * 0.9, r * 0.9, 0.004, 28), glass);
        const liquid = new Mesh(new CylinderGeometry(r * 0.85, r * 0.8, 1, 24), this.dropMat);
        liquid.position.y = 0.003;
        liquid.scale.y = 0.0001;
        g.add(wall, bottom, liquid);
        this.props.add(g);
        this.cups.push({ liquid, level: 0, want: 0, pos: c.clone().setY(top + H) });
        seed = ik(`ust${i}`, c.clone().setY(top + H + 0.13), seed);
        seed = ik(`kap${i}`, c.clone().setY(top + H + 0.03), seed);
      });
    } else {
      // 5 cm'lik parça A noktasında; program A ↔ B arasında taşır
      const S = 0.05;
      this.box = new Mesh(new BoxGeometry(S, S, S), std(0xff8a1f, 0.45, 0.1));
      this.box.castShadow = true;
      this.props.add(this.box);
      let seed = home;
      ["A", "B"].forEach((n, i) => {
        const c = at(0.45, i ? 0.85 : -0.85, top + S / 2 + 0.004);
        seed = ik(`ust${n}`, c.clone().setY(top + 0.2), seed);
        seed = ik(`al${n}`, c, seed);
        if (i === 0) {
          this.box!.position.copy(local(c.clone().setY(top + S / 2)));
          // parmaklar parçanın yüzlerine dik gelsin: tutucunun x ekseni yönünde döndür
          R.joints.forEach((j, k) => setJoint(j, this.poses.alA[k]));
          R.root.updateMatrixWorld(true);
          const xw = new Vector3(1, 0, 0).transformDirection(R.tool0.matrixWorld);
          this.box!.rotation.y = Math.atan2(xw.x, xw.z) - this.fanus.group.rotation.y;
          R.joints.forEach((j, k) => setJoint(j, this.sims[k].q));
          R.root.updateMatrixWorld(true);
        }
      });
    }
  }

  get running(): boolean { return this.stepI >= 0; }

  run(): void {
    if (this.running || !this.robot) return;
    this.explodeAll = false;
    this.partOpen = false;
    this.selComp = null;
    this.program = this.kind === "staubli" ? this.dosingProgram() : this.pickProgram();
    for (const s of this.sims) { s.servo = true; s.vmax = 1.6; s.amax = 4; }
    this.stepI = 0;
    this.stepOn = false;
  }

  private pickProgram(): Step[] {
    const a = this.boxAt ? "B" : "A", b = this.boxAt ? "A" : "B";
    const P = this.poses, R = this.robot, box = this.box!;
    const load = (on: boolean) => { this.sims[1].gravity = R.joints[1].gravity * (on ? 1.25 : 1); this.sims[2].gravity = R.joints[2].gravity * (on ? 1.25 : 1); };
    return [
      { title: "Güç veriliyor", text: "Kontrol kutusu eklemlere 48 V ve veri yolunu açıyor; her eklemdeki sürücü kartı uyanıyor.", power: true, hold: 1.2 },
      { title: "Frenler açılıyor", text: "Sürücüler fren bobinlerine akım veriyor, yaylar geri çekiliyor. Motorlar kolu artık akımla yerinde tutuyor.", pose: "here" },
      { title: "Parçanın üstüne gidiyor", text: "Yazılım hedef noktayı eklem açılarına çeviriyor (ters kinematik). Bütün eklemler aynı anda varacak hızda dönüyor.", pose: P[`ust${a}`], grip: 0 },
      { title: "Parçaya iniyor", text: "Yavaş ve düz iniş: dirsek ve bilek eklemleri birlikte küçük düzeltmeler yapıyor.", pose: P[`al${a}`] },
      { title: "Tutucu kapanıyor", text: "Tutucunun kendi motoru parmakları kapatıyor; parça kavrandı.", grip: 1, hold: 0.7, act: () => { R.tool0.attach(box); load(true); } },
      { title: "Parçayı kaldırıyor", text: "Yük arttı: omuz ve dirsek motorları daha çok akım çekiyor, enkoderler sapmayı görüp yazılım akımı artırıyor.", pose: P[`ust${a}`] },
      { title: "Bırakma yerine taşıyor", text: "Omuz (eklem 1) kolu döndürüyor; diğer eklemler yükü dengede tutuyor.", pose: P[`ust${b}`] },
      { title: "İniyor", text: "Parça bırakma noktasına iniyor.", pose: P[`al${b}`] },
      { title: "Tutucu açılıyor", text: "Parmaklar açıldı, parça bırakıldı. Kol yükten kurtuldu, akım düştü.", grip: 0, hold: 0.7, act: () => {
        this.props.attach(box);
        box.position.y = FANUS.base + 0.025;
        load(false);
        this.boxAt = 1 - this.boxAt;
      } },
      { title: "Yukarı çekiliyor", text: "Tutucu parçadan uzaklaşıyor.", pose: P[`ust${b}`] },
      { title: "Hazır konuma dönüyor", text: "Bütün eklemler başlangıç açılarına dönüyor.", pose: R.joints.map((j) => j.home) },
      { title: "Frenler kapanıyor", text: "Eklemler oturdu. Sürücüler fren akımını kesti, yaylar frenleri kapattı; güç kesildi.", end: true },
    ];
  }

  private dosingProgram(): Step[] {
    const P = this.poses, R = this.robot;
    const steps: Step[] = [
      { title: "Güç veriliyor", text: "CS9 kabinindeki güç kaynağı altı eksen sürücüsüne enerji veriyor; kola motor gücü ve enkoder hattı açılıyor.", power: true, hold: 1.2,
        act: () => { for (const c of this.cups) c.want = 0; } },
      { title: "Frenler açılıyor", text: "Kabindeki sürücüler motorlara akım veriyor ve frenleri açıyor; kol düşmüyor, motorlar onu yerinde tutuyor.", pose: "here" },
      { title: "Şırıngayı kavrıyor", text: "Pnömatik tutucuya hava verildi, parmaklar dozaj şırıngasını sıkıca tuttu.", grip: 1, hold: 0.6, act: () => { if (R.nozzle) R.nozzle.visible = true; } },
    ];
    this.cups.forEach((_, i) => steps.push(
      { title: `Kap ${i + 1}: üstüne gidiyor`, text: "Yazılım kabın konumunu eklem açılarına çeviriyor; eksen 1 kolu kaba doğru döndürüyor.", pose: P[`ust${i}`] },
      { title: `Kap ${i + 1}: iniyor`, text: "Şırınganın ucu kabın 3 cm üstüne iniyor. Enkoderler her eksenin açısını ölçüyor, yazılım farkı düzeltiyor.", pose: P[`kap${i}`] },
      { title: `Kap ${i + 1}: dozlama`, text: "Kol hareketsiz duruyor (servo konumu tutuyor); şırınga ölçülü sıvıyı bırakıyor.", hold: 1.0,
        act: () => { this.dosing = i; this.cups[i].want = 1; } },
      { title: `Kap ${i + 1}: kalkıyor`, text: "Doz bitti, şırınga yukarı çekiliyor.", pose: P[`ust${i}`], act: () => { this.dosing = -1; } },
    ));
    steps.push(
      { title: "Hazır konuma dönüyor", text: "Bütün eksenler başlangıç açılarına dönüyor.", pose: R.joints.map((j) => j.home) },
      { title: "Şırıngayı bırakıyor", text: "Tutucu açıldı.", grip: 0, hold: 0.5, act: () => { if (R.nozzle) R.nozzle.visible = false; } },
      { title: "Frenler kapanıyor", text: "Eksenler oturdu. Sürücüler fren akımını kesti, yaylar frenleri kapattı; güç kesildi.", end: true },
    );
    return steps;
  }

  get step(): Step | null { return this.running ? this.program[this.stepI] : null; }

  private tickProgram(dt: number): void {
    const s = this.program[this.stepI];
    if (!this.stepOn) {
      this.stepOn = true;
      this.stepT = 0;
      if (s.pose) {
        const pose = s.pose === "here" ? this.sims.map((x) => x.q) : s.pose;
        const T = Math.max(...this.sims.map((x, i) => x.timeTo(pose[i])));
        this.sims.forEach((x, i) => x.command(pose[i], T));
      }
      if (s.grip !== undefined) this.robot.grip = s.grip;
      if (s.end) for (const x of this.sims) x.servo = false;
      s.act?.();
    }
    this.stepT += dt;
    const settled = this.sims.every((x) => x.settled);
    let done = this.stepT >= (s.hold ?? 0) && (!s.pose || settled);
    if (s.end) done = this.sims.every((x) => x.phase === "fren") || this.stepT > 3;
    if (this.stepT > 8) done = true;
    if (!done) return;
    this.stepI++;
    this.stepOn = false;
    if (this.stepI >= this.program.length) {
      this.stepI = -1;
      for (const x of this.sims) { x.vmax = 1.1; x.amax = 2.5; }
    }
  }

  // parçanın eklemini ve gövdesini röntgenle görmek için: çocuk (dönen) ve ebeveyn (statorun bağlı olduğu) parça
  private jointParts(j: number): number[] {
    const parts = this.robot.parts;
    const child = parts.findIndex((p) => p.joint === j);
    const parent = j === 0 ? parts.findIndex((p) => p.key === "taban") : parts.findIndex((p) => p.joint === j - 1);
    return [child, parent].filter((i) => i >= 0);
  }

  get busy(): boolean { return this.sims.some((s) => s.moving); }

  partCenter(p: ArmPart, out: Vector3): Vector3 {
    const b = new Box3();
    for (const m of p.meshes) b.expandByObject(m);
    return b.isEmpty() ? out.setFromMatrixPosition(this.robot.root.matrixWorld) : b.getCenter(out);
  }

  robotBox(out: Box3): Box3 {
    out.makeEmpty();
    for (const p of this.robot.parts) for (const m of p.meshes) out.expandByObject(m);
    return out;
  }

  // kabinden ekleme sinyal yolu (dünya); j = −1: yalnız robotun tabanına kadar (güç)
  private signalPath(j: number): CatmullRomCurve3 {
    const R = this.robot;
    const base = new Vector3().setFromMatrixPosition(R.root.matrixWorld);
    const fc = this.fanus.group.position;
    const edge = fc.clone().lerp(this.cabCable, this.edgeD / fc.distanceTo(this.cabCable.clone().setY(0))).setY(0.03);
    const pts = [this.cabCable.clone().setY(0.25), this.cabCable.clone().setY(0.04), edge, base.clone().setY(0.06), base.clone().add(new Vector3(0, 0.05, 0))];
    for (let i = 0; i <= j; i++) {
      const p = new Vector3();
      R.joints[i].module.worldCenter("motor", p);
      if (i < j && p.distanceTo(pts[pts.length - 1]) < 0.04) continue;
      pts.push(p);
    }
    return new CatmullRomCurve3(pts);
  }

  update(dt: number, t: number, camera: Camera): void {
    this.fanus.open = this.active;
    this.fanus.tick(dt);
    if (!this.robot) return;
    const R = this.robot;
    const run = this.running;
    const sdt = dt * (run ? 1 : this.timeScale);
    if (run) this.tickProgram(sdt);

    // servo benzetimi ve eklem açıları
    this.sims.forEach((s, i) => {
      s.step(sdt);
      setJoint(R.joints[i], s.q);
    });

    // parçalar: kenar parıltısı ve ayrılma
    for (const p of R.parts) {
      const sel = p === this.selPart;
      p.rim.value += ((sel ? 0.5 : p === this.hoverPart ? 0.4 : 0) - p.rim.value) * Math.min(1, dt * 10);
      p.open = this.active && !run && (this.explodeAll || (sel && this.partOpen));
      p.k = approach(p.k, p.open, dt, 0.9);
      const e = smooth(p.k);
      if (p.node) p.node.position.copy(p.base).addScaledVector(p.dir, p.d * e);
      if (p.userData) p.userData.second.position.copy(p.userData.base2).addScaledVector(p.userData.dir2, p.d * e);
    }

    // eklem modülleri: hangisi görünür, hangisi ayrılır; röntgen. Çalışırken hepsi içeride görünür.
    const selJ = this.selPart?.joint ?? -1;
    const xr = R.parts.map(() => 0);
    const inside = this.active && this.showInside && !this.explodeAll && !this.partOpen;
    if (inside) R.parts.forEach((p, i) => { if (p.kind === "link") xr[i] = 0.6; });
    this.sims.forEach((s, i) => { this.seen[i] = s.moving ? 2 : Math.max(0, this.seen[i] - dt); });
    R.joints.forEach((j, i) => {
      const m = j.module;
      const show = this.active && (inside || this.explodeAll || i === selJ || (i === this.motionJoint && this.seen[i] > 0));
      const wantX = show && !inside && !this.explodeAll && !(i === selJ && this.partOpen) ? 1 : 0;
      if (wantX) for (const k of this.jointParts(i)) xr[k] = 1;
      m.explode = approach(m.explode, show && !run && i === selJ && this.partOpen, dt, 1.1);
      m.mount.visible = show || m.explode > 0;
      const s = this.sims[i];
      m.motorAngle = s.q * j.ratio;
      m.outAngle = s.q;
      m.brakeOpen = s.brake;
      m.current = Math.min(1, Math.abs(s.u) / 120 + (s.brake > 0.5 ? 0.08 : 0));
      m.activity = s.moving ? 1 : 0;
      m.focus = i === selJ ? this.selComp : null;
      m.setHighlight(i === selJ ? this.selComp : null, i === selJ ? this.hoverComp : null);
      if (m.mount.visible) m.update(dt, camera, t);
      else for (const s2 of m.tags.values()) s2.visible = false;
      // canlı eklem etiketi: açı; dönen eklem camgöbeği yanar
      const tag = this.jointTags[i];
      tag.sprite.visible = this.active && (run || this.seen[i] > 0) && !this.partOpen && !this.explodeAll;
      if (tag.sprite.visible) {
        const moving = Math.abs(s.qd) > 0.03;
        const pre = this.kind === "staubli" ? "E" : "J";
        tag.draw(`${pre}${i + 1}  ${Math.round((s.q * 180) / Math.PI)}°`, moving);
        m.mount.getWorldPosition(tag.sprite.position);
        tag.sprite.position.y += 0.07;
      }
    });
    R.parts.forEach((p, i) => {
      this.xray[i] += (xr[i] - this.xray[i]) * Math.min(1, dt * 2.5);
      setXray(p.mats, this.xray[i] * 0.85);
    });
    R.tick?.(dt, t);
    this.updateProps(sdt);

    // kabin: kapak ve bileşenler; sürücü ışıkları hareketle yanar. Çalışırken kapak açık (sürücüler görünsün).
    const C = this.cabinet;
    C.open = approach(C.open, this.active && (this.cabOpen || (run && this.kind === "staubli")), dt, 0.8);
    C.explode = approach(C.explode, this.active && this.cabOpen && C.open > 0.6, dt, 0.8);
    C.driveLevel = this.sims.map((s) => (s.moving ? Math.min(1, 0.3 + Math.abs(s.u) / 150) : 0));
    C.pcActivity = this.busy || run ? 1 : 0;
    C.setHighlight(this.cabComp, this.cabHover);
    C.update(dt, t);
    C.pendantScreen.color.setHex(this.busy || run ? 0x2fa6c8 : 0x1f6f8b);

    this.updatePulses(sdt);
  }

  // kaplar dolar, damlalar düşer
  private updateProps(dt: number): void {
    for (const c of this.cups) {
      c.level = c.want ? Math.min(1, c.level + dt * 1.1) : Math.max(0, c.level - dt * 3);
      c.liquid.scale.y = Math.max(0.0001, 0.045 * c.level);
      c.liquid.position.y = 0.003 + c.liquid.scale.y / 2;
    }
    const R = this.robot;
    if (this.dosing >= 0 && R.nozzle?.visible && this.cups[this.dosing].level < 0.98) {
      this.dropT += dt * 28; // saniyede 28 damla
      while (this.dropT > 1) {
        this.dropT -= 1;
        const m = new Mesh(this.dropGeo, this.dropMat);
        m.position.copy(R.tcp).applyMatrix4(R.tool0.matrixWorld);
        this.group.add(m);
        this.drops.push({ m, v: 0, floor: this.cups[this.dosing].pos.y - 0.06 + 0.045 * this.cups[this.dosing].level, cup: this.dosing });
      }
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.v += 9.8 * dt;
      d.m.position.y -= d.v * dt;
      if (d.m.position.y <= d.floor) {
        this.group.remove(d.m);
        this.drops.splice(i, 1);
      }
    }
  }

  // komut (camgöbeği) kabinden eklemlere, enkoder ölçümü (turuncu) eklemlerden kabine, güç (sarı) kabinden tabana akar
  private updatePulses(dt: number): void {
    const moving = this.sims.map((s, i) => (s.moving ? i : -1)).filter((i) => i >= 0);
    const step = this.step;
    const power = !!step?.power;
    const paths = new Map<number, CatmullRomCurve3>();
    const path = (j: number) => { let p = paths.get(j); if (!p) { p = this.signalPath(j); paths.set(j, p); } return p; };
    if (this.active && (moving.length || power)) {
      this.spawn += dt * (power ? 14 : 10);
      let k = 0;
      while (this.spawn > 1) {
        this.spawn -= 1;
        if (power) { this.addPulse(-1, false, this.powMat); continue; }
        const j = moving[k++ % moving.length];
        this.addPulse(j, false, this.cmdMat);
        this.addPulse(j, true, this.fbMat);
      }
    }
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.u += dt * 0.9;
      const alive = this.active && (p.j < 0 || this.sims[p.j].moving);
      if (!alive || p.u >= 1) {
        this.group.remove(p.m);
        this.pulses.splice(i, 1);
        continue;
      }
      path(p.j).getPointAt(p.back ? 1 - p.u : p.u, p.m.position);
    }
  }

  private addPulse(j: number, back: boolean, mat: Material): void {
    const m = new Mesh(this.pulseGeo, mat);
    m.scale.setScalar(j < 0 ? 0.018 : 0.013);
    this.group.add(m);
    this.pulses.push({ m, u: 0, back, j });
  }
}
