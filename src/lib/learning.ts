import { CapsuleGeometry, CylinderGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from "three";
import type { LibSkill } from "../content";
import { D2, rng, wrapHalf } from "../ai/arm";
import { Vision } from "../ai/vision";
import { solveIK } from "../exhibits/robot";
import { std } from "../exhibits/common";
import { IMG_H, IMG_W, type LibCell } from "./cell";
import { buildHand } from "./hand";
import { Demo, LIB_STATE, type Res } from "./demo";
import { ALU, box, label, T } from "./props";

// Robota beceri öğretme: gösterimler robotun izlediği konumlardan kaydedilir, küçük bir regresyon modeli gradyan inişiyle
// gerçekten eğitilir, soketin yeni yeri bilek kamerasının görüntüsünden bulunur ve öğrenilen yol oraya taşınır.
const PLUG = { l: 0.032, w: 0.018, h: 0.038 }; // uzun kenar yerel z
const SOCK = { l: 0.05, w: 0.034, h: 0.02, base: 0.016, depth: 0.013 };
const TOP = T + SOCK.base + SOCK.h; // soketin üst yüzü
const STAND = { x: -0.2, z: 0.1 };
const ZONE = { x0: 0.0, x1: 0.2, z0: 0.03, z1: 0.17, yaw: 0.5 };
const GRIP = 0.034; // tutucu uç noktasının konnektör tabanından yüksekliği
const FMAX = 15;
const M = 14; // taban fonksiyonu sayısı
type Pose = { x: number; z: number; yaw: number };
type Sample = { f: number; x: number; y: number; z: number }; // evre ve soket çerçevesinde konum (m)
const rbf = (f: number): number[] => { const b = Array.from({ length: M }, (_, j) => Math.exp(-(((f - j / (M - 1)) * (M - 1)) ** 2) / 1.1)), s = b.reduce((a, c) => a + c, 0); return b.map((v) => v / s); };
const ease = (x: number) => { const e = Math.min(1, Math.max(0, x)); return e * e * e * (10 - 15 * e + 6 * e * e); };
const DEMO_COL = ["#ffb35a", "#ff8fd0", "#c9a2ff"];

export class LearningDemo extends Demo {
  readonly proc = "learning" as const;
  private wcam = new PerspectiveCamera(62, IMG_W / IMG_H, 0.02, 2);
  private wv: Vision | null = null;
  private useWrist = false;
  private plug = new Group();
  private sock = new Group();
  private hand = buildHand();
  private stand: Group;
  private camBody = new Group();
  private bracket: Group | null = null;
  private pose: Pose = { x: 0.1, z: 0.1, yaw: 0 }; // gerçek yer (fizik)
  private est: Pose | null = null; // kameradan bulunan
  private seated = false;
  private held = false;
  private demos: { s: Sample[]; w: Vector3[]; target: Pose }[] = [];
  private W: number[][] = []; // M × 3 ağırlık
  private loss: number[] = [];
  private epoch = 0;
  private stageN = 0;
  private live = { n: 0, rec: false, fz: 0, depth: 0 };
  private nudgeNext = false;
  private box: [number, number, number, number, string][] = [];
  private s0: Vector3 | null = null;
  private corr = 0;
  private plugEst: Vector3 | null = null;

  constructor(c: LibCell) {
    super(c);
    this.cycles = 1;
    const G = this.group;
    // konnektör: mavi gövde, altta altın temaslar, üstte kablo
    const blue = std(0x1f62d8, 0.45, 0.05);
    this.plug.add(box(PLUG.w, PLUG.h - 0.008, PLUG.l, blue, 0, 0.008 + (PLUG.h - 0.008) / 2, 0));
    this.plug.add(box(PLUG.w - 0.005, 0.01, PLUG.l - 0.006, std(0xd8dce0, 0.4, 0.3), 0, 0.005, 0));
    for (let k = 0; k < 5; k++) this.plug.add(box(0.002, 0.004, 0.002, std(0xe0b040, 0.3, 0.9), 0, 0.0005, -0.01 + k * 0.005));
    this.plug.add(box(0.008, 0.008, 0.01, std(0x111417, 0.6, 0), 0, PLUG.h - 0.006, PLUG.l / 2 + 0.004));
    const cable = new Mesh(new CapsuleGeometry(0.0032, 0.05, 6, 12), std(0x15181a, 0.6, 0));
    cable.position.set(0, PLUG.h - 0.006, PLUG.l / 2 + 0.034);
    cable.rotation.x = D2;
    this.plug.add(cable);
    // soket: turuncu gövde, ortası boş (dört duvar), kaydırılabilir fikstür plakasında
    const or = std(0xf07a1e, 0.5, 0.03), dk = std(0x23292d, 0.55, 0.5), y = SOCK.base;
    this.sock.add(box(0.075, SOCK.base - 0.004, 0.095, dk, 0, SOCK.base / 2 + 0.002, 0), box(0.09, 0.004, 0.11, ALU, 0, 0.002, 0));
    const tw = (SOCK.w - PLUG.w - 0.001) / 2, tl = (SOCK.l - PLUG.l - 0.001) / 2;
    for (const s of [-1, 1]) this.sock.add(box(tw, SOCK.h, SOCK.l, or, s * (SOCK.w - tw) / 2, y + SOCK.h / 2, 0), box(SOCK.w - 2 * tw, SOCK.h, tl, or, 0, y + SOCK.h / 2, s * (SOCK.l - tl) / 2));
    this.sock.add(box(SOCK.w - 2 * tw, 0.004, SOCK.l - 2 * tl, std(0x0b0d0f, 0.8, 0), 0, y + 0.004, 0));
    for (const s of [-1, 1]) { const n = new Mesh(new CylinderGeometry(0.007, 0.007, 0.012, 20), ALU); n.position.set(0.03 * s, 0.02, 0.046 * s); this.sock.add(n); }
    G.add(this.sock);
    // raylar: fikstürün yer değiştirebildiği alan
    for (const z of [0.0, 0.215]) G.add(box(0.34, 0.006, 0.012, ALU, 0.1, T + 0.003, z));
    this.stand = new Group();
    this.stand.add(box(0.08, 0.006, 0.09, dk, 0, 0.003, 0));
    const sl = label(["KONNEKTÖR"], "#2a2e31", 0.07, 0.014, "#cfd6da");
    sl.position.set(0, 0.0065, 0.036);
    sl.rotation.x = -D2;
    this.stand.add(sl);
    this.stand.position.set(STAND.x, T, STAND.z);
    G.add(this.stand);
    G.add(this.hand); // operatörün eli: gösterim sırasında bileği tutar
    this.hand.visible = false;
    // bilek kamerası gövdesi
    this.camBody.add(box(0.034, 0.026, 0.03, std(0x15191c, 0.45, 0.35)), this.wcam);
    this.camBody.visible = false;
  }
  override get cam(): Vision { return this.useWrist && this.wv ? this.wv : this.c.vision; }
  override clearPos(): Vector3 { return new Vector3(-0.1, T + 0.3, -0.06); }

  // kamera ve el takım flanşına bir kez bağlanır
  private rig(): void {
    if (this.wv) return;
    const R = this.c.robot, A = this.arm, z = new Vector3(0, 0, 1), side = A.closeDir.clone().setZ(0).normalize().cross(z).normalize();
    const pos = side.clone().multiplyScalar(0.085).add(new Vector3(0, 0, R.tcp.z - 0.052)), at = R.tcp.clone().addScaledVector(side, 0.035).add(new Vector3(0, 0, 0.06));
    R.tool0.add(this.camBody);
    this.camBody.position.copy(pos);
    // yukarı yönü: takımdan dışarı; kamera -z yönüne bakar
    const f = at.clone().sub(pos).normalize(), r = f.clone().cross(side).normalize(), u = r.clone().cross(f);
    this.camBody.matrix.makeBasis(r, u, f.clone().negate());
    this.camBody.quaternion.setFromRotationMatrix(this.camBody.matrix);
    const lens = new Mesh(new CylinderGeometry(0.009, 0.009, 0.014, 20), std(0x050607, 0.2, 0.6));
    lens.rotation.x = D2;
    lens.position.z = -0.02;
    this.camBody.add(lens);
    this.wcam.position.z = -0.03;
    // kamera braketi: flanştan kameraya
    const br = new Group(), out = box(0.014, 0.006, 0.07, ALU), dn = box(0.014, 0.006, pos.z - 0.012, ALU);
    out.position.set(0, 0, 0.055);
    dn.position.set(0, -(pos.z - 0.012) / 2, 0.088);
    dn.rotation.x = D2;
    br.add(out, dn); // yerel z: yana, yerel -y: takım boyunca aşağı
    br.matrix.makeBasis(new Vector3(0, 0, -1).cross(side), new Vector3(0, 0, -1), side);
    br.quaternion.setFromRotationMatrix(br.matrix);
    br.position.set(0, 0, 0.012);
    R.tool0.add(br);
    this.bracket = br;
    this.wv = new Vision(this.c.renderer, this.c.scene, this.wcam, () => TOP, IMG_W, IMG_H);
    this.wv.roi.fill(1);
  }

  clear(): void {
    this.plug.removeFromParent();
    this.hand.visible = this.camBody.visible = false;
    if (this.bracket) this.bracket.visible = false;
    this.useWrist = false;
    this.clearMarks();
  }
  reset(seed: number): void {
    this.clear();
    this.rig();
    this.camBody.visible = this.bracket!.visible = true;
    this.rnd = rng(seed * 31 + 5);
    this.camLabel = "Tepe kamerası";
    this.big = false;
    this.seated = false;
    this.est = null;
    this.stageN = LIB_STATE.saved ? 4 : 0;
    this.box = [];
    this.c.vision.setRoi([[-0.27, -0.03], [0.27, -0.03], [0.27, 0.235], [-0.27, 0.235]].map(([x, z]) => new Vector3(x, T, z)));
    this.setSock({ x: 0.1, z: 0.1, yaw: 0 });
    this.ready();
  }
  // konnektör: akışta Pick varsa sehpada, yoksa tutucuda başlar
  private ready(): void {
    const pick = this.c.flow.includes("pick");
    this.seated = false;
    if (pick) {
      this.group.add(this.plug);
      this.plug.position.set(STAND.x + (this.rnd() - 0.5) * 0.02, T + 0.006, STAND.z - 0.012 + (this.rnd() - 0.5) * 0.02);
      this.plug.rotation.set(0, D2 + (this.rnd() - 0.5) * 0.7, 0);
      this.held = false;
      this.c.robot.grip = this.arm.gripFor(this.arm.maxOpen);
    } else this.toHand();
  }
  private toHand(): void {
    const A = this.arm, p = A.tcp();
    this.group.add(this.plug);
    this.plug.position.set(p.x, p.y - GRIP, p.z);
    this.plug.rotation.set(0, A.closeAngle(A.q) - D2, 0);
    this.plug.updateMatrixWorld(true);
    this.c.robot.tool0.attach(this.plug);
    this.c.robot.grip = A.gripFor(PLUG.w);
    this.held = true;
  }
  private setSock(p: Pose): void {
    this.pose = p;
    this.sock.position.set(p.x, T, p.z);
    this.sock.rotation.y = p.yaw;
    this.sock.updateMatrixWorld(true);
  }
  private randPose(far = 0): Pose {
    let p = this.pose;
    for (let i = 0; i < 60; i++) {
      p = { x: ZONE.x0 + this.rnd() * (ZONE.x1 - ZONE.x0), z: ZONE.z0 + this.rnd() * (ZONE.z1 - ZONE.z0), yaw: (this.rnd() - 0.5) * 2 * ZONE.yaw };
      if (Math.hypot(p.x - this.pose.x, p.z - this.pose.z) > far) break;
    }
    return p;
  }
  act(k: string): string {
    if (k === "forget") {
      if (this.c.running) return "Önce durdur.";
      LIB_STATE.saved = false;
      this.stageN = 0;
      this.demos = [];
      this.W = [];
      this.loss = [];
      this.clearMarks();
      return "Cable Insertion becerisi kütüphaneden silindi.";
    }
    if (k === "nudge") { this.nudgeNext = true; return "Soket, hizalamadan hemen önce 12 mm kayacak. Bilek kamerası bunu görüp düzeltecek."; }
    if (this.c.running) return "Soket hareket sırasında taşınmaz; bunun için “soketi kaydır” düğmesini kullan.";
    if (this.seated) { this.plug.removeFromParent(); this.ready(); }
    this.setSock(this.randPose(0.05));
    this.est = null;
    return "Soket yeni yerinde. Robot bilek kamerasıyla yeniden bulacak.";
  }
  override async cycleStart(): Promise<void> {
    if (this.seated) { // önceki ürün hücreden çıktı, yenisi geldi
      this.plug.removeFromParent();
      this.ready();
      this.setSock(this.randPose(0.05));
      this.unline("a");
    }
    if (this.c.flow.includes("pick") === this.held) { this.plug.removeFromParent(); this.ready(); }
    this.cycles = this.c.flow.includes("record") ? 1 : 3;
    this.est = null;
  }

  // ---------- soket çerçevesi ----------
  private toWorld(s: { x: number; y: number; z: number }, p: Pose): Vector3 {
    const c = Math.cos(p.yaw), n = Math.sin(p.yaw);
    return new Vector3(p.x + s.x * c + s.z * n, TOP + s.y, p.z - s.x * n + s.z * c);
  }
  private toLocal(w: Vector3, p: Pose): Vector3 {
    const c = Math.cos(p.yaw), n = Math.sin(p.yaw), x = w.x - p.x, z = w.z - p.z;
    return new Vector3(x * c - z * n, w.y - TOP, x * n + z * c);
  }
  // kare kare izleme: konnektör ucu f evresinde nerede olmalı (dünya) ve soket açısı
  private async track(T0: number, at: (f: number) => { p: Vector3; yaw: number }, f0 = 0, f1 = 1, each?: (f: number, p: Vector3) => void): Promise<void> {
    const A = this.arm, R = this.c.robot;
    let q = A.q, k = 0, last = A.t;
    while (k < 1 && !this.stop) {
      await A.sleep(0);
      k = Math.min(1, k + Math.min(0.05, A.t - last) / T0);
      last = A.t;
      const f = f0 + (f1 - f0) * k, g = at(f);
      const s = solveIK(R, g.p.clone().setY(g.p.y + GRIP), q, 14);
      q = this.wrist(s.q, g.yaw + D2);
      this.c.setQ(q);
      each?.(f, g.p);
    }
  }
  // sahnedeki konnektör ucunun gerçek yeri (robotun kinematiğinden)
  private tip(): Vector3 { const p = this.arm.tcp(); return p.setY(p.y - GRIP); }

  async exec(s: LibSkill): Promise<Res> {
    switch (s) {
      case "record": return this.record();
      case "learn": return this.learn();
      case "observe": return this.observe();
      case "recognize": return this.recognize();
      case "locate": return this.locate();
      case "pick": return this.pick();
      case "adapt": return this.adapt();
      case "align": return this.align();
      case "insert": return this.insert();
      case "verify": return this.verify();
      case "save": return this.save();
      case "execute": return this.execute();
    }
    return "fail";
  }

  // ---------- 1: gösterim ----------
  private async record(): Promise<Res> {
    this.stageN = 1;
    this.demos = [];
    this.W = [];
    this.loss = [];
    this.clearMarks();
    this.focus("record");
    for (let i = 0; i < 3 && !this.stop; i++) {
      this.use("lfd", "pose");
      this.setSock([{ x: 0.06, z: 0.07, yaw: -0.2 }, { x: 0.13, z: 0.12, yaw: 0.15 }, { x: 0.09, z: 0.14, yaw: 0.35 }][i]);
      await this.home();
      this.c.vision.capture([this.c.overlay]);
      this.box = [];
      const target = this.findOver() ?? this.pose;
      this.est = target;
      this.hand.visible = true;
      this.say(`Gösterim ${i + 1} / 3: operatör robotu elle yönlendiriyor. Soket yeni bir yerde.`);
      await this.sleep(0.6);
      this.use("lfd", "ik");
      // insanın eli: aynı görev, her seferinde biraz farklı yol
      const w = this.rnd() * 6, amp = 0.004 + this.rnd() * 0.005, st = this.tip(), l0 = this.toLocal(st, this.pose), side = (this.rnd() - 0.5) * 0.02;
      const via = new Vector3(side, 0.075 + this.rnd() * 0.015, 0.055), top = new Vector3(0, 0.022, 0);
      const path = (f: number): { p: Vector3; yaw: number } => {
        const a = ease(f / 0.5), b = ease((f - 0.42) / 0.36), c = ease((f - 0.8) / 0.18), l = l0.clone().lerp(via, a).lerp(top, b);
        const n = amp * Math.sin(Math.PI * Math.min(1, f / 0.78));
        l.x += n * Math.sin(f * 9 + w);
        l.y += n * 0.6 * Math.sin(f * 7 + 2 * w);
        l.y += (-SOCK.depth - l.y) * c;
        return { p: this.toWorld(l, this.pose), yaw: this.pose.yaw * ease(f / 0.45) + (1 - ease(f / 0.45)) * (this.arm0 ?? 0) };
      };
      this.arm0 = this.arm.closeAngle(this.arm.q) - D2;
      const S: Sample[] = [], pts: Vector3[] = [];
      let nx = 0;
      this.live = { ...this.live, rec: true, n: 0 };
      await this.track(5.2, path, 0, 1, (f) => {
        if (f < nx) return;
        nx = f + 0.012;
        const p = this.tip(), l = this.toLocal(p, target);
        S.push({ f, x: l.x, y: l.y, z: l.z });
        pts.push(p);
        this.live.n = S.length;
        if (pts.length > 1 && pts.length % 3 === 0) this.line(`d${i}`, pts, DEMO_COL[i]);
      });
      this.line(`d${i}`, pts, DEMO_COL[i]);
      this.live.rec = false;
      this.demos.push({ s: S, w: pts, target });
      this.say(`Gösterim ${i + 1} kaydedildi: ${S.length} örnek (eklemler, uç konumu, hedef).`);
      await this.sleep(0.5);
      if (this.stop) break;
      await this.track(1.2, (f) => ({ p: this.toWorld({ x: 0, y: -SOCK.depth + 0.11 * f, z: 0 }, this.pose), yaw: this.pose.yaw }));
    }
    this.hand.visible = false;
    await this.home();
    return "ok";
  }
  private arm0: number | null = null;

  // ---------- 2: öğrenme (gerçek, küçük regresyon) ----------
  private async learn(): Promise<Res> {
    this.stageN = 2;
    this.use("bc", "lfd");
    const D = this.demos.flatMap((d) => d.s);
    if (!D.length) { this.say("Öğrenecek gösterim yok."); return "fail"; }
    this.say(`${D.length} gözlem–hareket örneği hazırlanıyor: konumlar masaya göre değil, sokete göre yazılıyor.`);
    await this.sleep(1.2);
    const X = D.map((s) => rbf(s.f));
    // gözlem: evre ve sokete göre başlangıç farkı; hedef: sokete göre konum. Fark erken evrede sönümlenir (bkz. rel)
    const S0 = this.demos.map((d) => d.s[0]), m0 = ["x", "y", "z"].map((k) => S0.reduce((a, s) => a + s[k as "x"], 0) / S0.length);
    const Y = this.demos.flatMap((d) => d.s.map((s) => { const e = 1 - ease(s.f / 0.5), a = d.s[0]; return [s.x - e * (a.x - m0[0]), s.y - e * (a.y - m0[1]), s.z - e * (a.z - m0[2])].map((v) => v * 10); }));
    const W = Array.from({ length: M }, () => [0, 0, 0]);
    this.loss = [];
    for (this.epoch = 0; this.epoch < 240 && !this.stop; this.epoch++) {
      let L = 0;
      const g = W.map(() => [0, 0, 0]);
      for (let i = 0; i < D.length; i++) for (let k = 0; k < 3; k++) {
        let e = -Y[i][k];
        for (let j = 0; j < M; j++) e += W[j][k] * X[i][j];
        L += e * e;
        for (let j = 0; j < M; j++) g[j][k] += (2 * e * X[i][j]) / D.length;
      }
      for (let j = 0; j < M; j++) for (let k = 0; k < 3; k++) W[j][k] -= 4 * g[j][k];
      this.loss.push(Math.sqrt(L / D.length / 100) * 1000);
      if (this.epoch % 4 === 0) {
        this.W = W;
        this.say(`Eğitim: tur ${this.epoch + 1} / 240, ortalama hata ${this.loss[this.loss.length - 1].toFixed(1)} mm.`);
        if (this.epoch % 12 === 0) this.line("m", this.policyPts(this.demos[0].target, null), "#ffffff");
        await this.sleep(0.05);
      }
    }
    this.W = W;
    this.line("m", this.policyPts(this.demos[0].target, null), "#ffffff");
    this.say(`Cable Insertion Skill öğrenildi: model gösterimlere ortalama ${this.loss[this.loss.length - 1].toFixed(1)} mm uyuyor. Tek bir sabit yolu ezberlemedi, sokete göre hareketi öğrendi.`);
    await this.sleep(1.8);
    return "ok";
  }
  private policy(f: number): Vector3 {
    const b = rbf(f), o = [0, 0, 0];
    for (let j = 0; j < M; j++) for (let k = 0; k < 3; k++) o[k] += (b[j] * this.W[j][k]) / 10;
    return new Vector3(o[0], o[1], o[2]);
  }
  // öğrenilen yol: başlangıç farkı erken evrede sönümlenir; sonda görsel konum esas alınır
  private rel(f: number, s0: Vector3 | null): Vector3 {
    const p = this.policy(f);
    if (s0) p.addScaledVector(s0.clone().sub(this.policy(0)), 1 - ease(f / 0.5));
    const e = ease((f - 0.6) / 0.2);
    p.x *= 1 - e;
    p.z *= 1 - e;
    return p;
  }
  private policyPts(t: Pose, s0: Vector3 | null): Vector3[] { return Array.from({ length: 50 }, (_, i) => this.toWorld(this.rel(i / 49, s0), t)); }

  // ---------- 3: gözle, uyarla, hizala, tak ----------
  private findOver(): Pose | null {
    const V = this.c.vision, b = V.segment(200, [12, 40]).sort((p, q) => q.n - p.n)[0];
    if (!b) return null;
    const p = V.toWorld((b.minU + b.maxU) / 2, (b.minV + b.maxV) / 2, TOP), q = V.toWorld(b.u + Math.cos(b.ang) * 10, b.v + Math.sin(b.ang) * 10, TOP), r = V.toWorld(b.u, b.v, TOP);
    this.box.push([b.minU, b.minV, b.maxU, b.maxV, "Soket"]);
    return { x: p.x, z: p.z, yaw: wrapHalf(Math.atan2(q.x - r.x, q.z - r.z)) };
  }
  // bilek kamerası: turuncu bölge → üst yüzeye izdüşüm → yönlü kutunun ortası
  private findWrist(): Pose | null {
    const V = this.wv!;
    this.c.scene.updateMatrixWorld(true);
    this.c.flash = 1;
    V.capture([this.c.overlay]);
    this.box = [];
    const b = V.segment(500, [12, 40]).sort((p, q) => q.n - p.n)[0];
    if (!b) return null;
    this.box = [[b.minU, b.minV, b.maxU, b.maxV, "Soket"]];
    // üst yüz: en parlak pikseller; dünya düzleminde en küçük alanlı dikdörtgen
    const P: [number, number][] = [], d = V.img.data;
    let mx = 0;
    const lum = (u: number, v: number) => d[(v * V.W + u) * 4], or = (u: number, v: number) => { const i = (v * V.W + u) * 4, r = d[i], g = d[i + 1], bl = d[i + 2]; return r > 70 && r > g * 1.35 && g > bl * 1.15; };
    for (let v = b.minV; v <= b.maxV; v += 2) for (let u = b.minU; u <= b.maxU; u += 2) if (or(u, v)) mx = Math.max(mx, lum(u, v));
    for (let v = b.minV; v <= b.maxV; v += 2) for (let u = b.minU; u <= b.maxU; u += 2) if (or(u, v) && lum(u, v) > mx * 0.78) { const w = V.toWorld(u + 0.5, v + 0.5, TOP); P.push([w.x, w.z]); }
    if (P.length < 60) return null;
    let best = { a: Infinity, x: 0, z: 0, yaw: 0 };
    for (let k = 0; k < 90; k++) {
      const t = (k / 90) * Math.PI - D2, s = Math.sin(t), c = Math.cos(t);
      const A = P.map(([x, z]) => x * s + z * c).sort((p, q) => p - q), B = P.map(([x, z]) => x * c - z * s).sort((p, q) => p - q), n = A.length, lo = (n * 0.004) | 0, hi = n - 1 - lo;
      const l = A[hi] - A[lo], w = B[hi] - B[lo], ma = (A[hi] + A[lo]) / 2, mb = (B[hi] + B[lo]) / 2;
      if (l > w && l * w < best.a) best = { a: l * w, x: ma * s + mb * c, z: ma * c - mb * s, yaw: t };
    }
    return best.a < Infinity ? { x: best.x, z: best.z, yaw: wrapHalf(best.yaw) } : null;
  }
  private wrist3(on: boolean): void { this.useWrist = on; this.camLabel = on ? "Bilek kamerası" : "Tepe kamerası"; }
  // kamera soketin üstünde dursun: konnektör soketin yanında (kamera tarafının tersinde)
  private lookAt(p: Pose, h: number): Vector3 { return this.toWorld({ x: 0, y: h, z: 0.06 }, p); }
  private async observe(): Promise<Res> {
    this.stageN = 3;
    this.focus("observe");
    if (this.demos.length && !this.seated) {
      this.setSock(this.randPose(0.07));
      this.say("Soket başka bir yere ve açıya taşındı. Robot bunu bilmiyor.");
      await this.sleep(1.1);
    }
    return this.look();
  }
  private async look(): Promise<Res> {
    this.use("pose", "servo");
    this.wrist3(true);
    const A = this.arm;
    let p: Pose = this.est ?? { x: 0.1, z: 0.1, yaw: 0 };
    this.say("Bilek kamerası sokete çevriliyor.");
    let q = A.ik("bak", this.lookAt(p, 0.13), A.q);
    q = this.wrist(q, p.yaw + D2);
    await A.moveJ(q);
    await this.sleep(0.2);
    let f = this.findWrist();
    if (!f) { this.wrist3(false); await this.home(); this.c.vision.capture([this.c.overlay]); this.box = []; f = this.findOver(); this.wrist3(true); }
    if (!f) { this.say("Soket görülemedi."); return "fail"; }
    // ikinci bakış: kamera bulunan yerin tam üstüne gelir, açı kesinleşir
    p = f;
    q = this.wrist(A.ik("bak", this.lookAt(p, 0.12), A.q), p.yaw + D2);
    await A.moveJ(q);
    await this.sleep(0.15);
    f = this.findWrist() ?? f;
    this.est = f;
    this.say("Soket bilek kamerasında bulundu; kamera üstüne gelip ikinci kez ölçtü.");
    await this.sleep(0.7);
    return "ok";
  }
  private async recognize(): Promise<Res> {
    this.use("pose");
    this.focus(null);
    this.wrist3(false);
    await this.home();
    this.c.flash = 1;
    const V = this.c.vision;
    V.capture([this.c.overlay]);
    this.box = [];
    this.est = this.findOver();
    const b = V.segment(120, [200, 235]).sort((p, q) => q.n - p.n)[0];
    if (!b || !this.est) { this.say("Konnektör ya da soket görünmüyor."); return "fail"; }
    this.box.push([b.minU, b.minV, b.maxU, b.maxV, "Konnektör"]);
    const y = T + 0.006 + PLUG.h, d = V.analyze(b), m = V.obb(b, d.ang), c = V.toWorld(m.u, m.v, y), e = V.toWorld(m.u + Math.cos(d.ang) * 10, m.v + Math.sin(d.ang) * 10, y);
    // sehpada kablo hep +x tarafında: 180° belirsizliği bununla çözülür
    this.plugEst = new Vector3(c.x, D2 + wrapHalf(Math.atan2(e.x - c.x, e.z - c.z) - D2), c.z);
    this.say("Konnektör (mavi) ve soket (turuncu) tepe kamerasında tanındı.");
    await this.sleep(1);
    return "ok";
  }
  private async locate(): Promise<Res> {
    this.use("pose");
    const e = this.est;
    if (!e) return "fail";
    this.rect("est", new Vector3(e.x, TOP + 0.001, e.z), SOCK.l, SOCK.w, e.yaw, "#7fffb0");
    this.say(`Soket: x ${(e.x * 1000).toFixed(0)} · z ${(e.z * 1000).toFixed(0)} mm, açı ${((e.yaw * 180) / Math.PI).toFixed(0)}° (görüntüden).`);
    await this.sleep(1);
    return "ok";
  }
  private async pick(): Promise<Res> {
    this.use("ik", "pose");
    const e = this.plugEst!, p = new Vector3(e.x, T + 0.006 + GRIP, e.z);
    this.say("Konnektör dar yüzünden kavranıyor (18 mm).");
    if (!(await this.grab(this.plug, p, e.y + D2, PLUG.w, 0.13, undefined, true))) { this.say("Konnektör kavranamadı, yeniden bakılacak."); return "fail"; }
    this.held = true;
    return "ok";
  }
  private async adapt(): Promise<Res> {
    this.stageN = 3;
    this.use("bc", "ik");
    if (!this.W.length || !this.est) { this.say("Öğrenilmiş hareket bulunamadı: önce öğret."); return "fail"; }
    this.wrist3(true);
    this.focus("adapt");
    const from = this.demos[0].target;
    // başlangıç: soketten uzakta, serbest yükseklikte
    const A = this.arm, q = this.wrist(A.ik("bas", new Vector3(-0.08, T + 0.2, 0.05), A.q), this.est.yaw * 0.3 + D2);
    await A.moveJ(q);
    this.arm0 = A.closeAngle(A.q) - D2;
    this.s0 = this.toLocal(this.tip(), this.est);
    this.unline("d");
    this.unline("m");
    this.line("ao", this.demos[0].w, "#ff9a3c");
    this.line("an", this.policyPts(this.est, this.s0), "#3dff9a");
    this.tag("ao", "Gösterilen yol", this.toWorld({ x: 0, y: 0.09, z: 0.03 }, from), "#ff9a3c");
    this.tag("an", "Uyarlanmış yol", this.toWorld({ x: 0, y: 0.13, z: 0.02 }, this.est), "#3dff9a");
    this.say(`Hareket yeni sokete taşındı: hedef gösterimden ${(Math.hypot(this.est.x - from.x, this.est.z - from.z) * 1000).toFixed(0)} mm ve ${(((this.est.yaw - from.yaw) * 180) / Math.PI).toFixed(0)}° farklı.`);
    await this.sleep(1.4);
    await this.follow(0, 0.5, 3);
    return "ok";
  }
  private follow(f0: number, f1: number, t: number): Promise<void> {
    const e = this.est!, y0 = this.arm0 ?? 0;
    return this.track(t, (f) => { const k = ease(f / 0.45); return { p: this.toWorld(this.rel(f, this.s0), e), yaw: y0 + (e.yaw - y0) * k }; }, f0, f1);
  }
  private async align(): Promise<Res> {
    this.use("servo", "pose", "ik");
    this.focus("align");
    if (this.nudgeNext) {
      this.nudgeNext = false;
      const a = this.rnd() * 6.283;
      this.setSock({ x: this.pose.x + Math.cos(a) * 0.012, z: this.pose.z + Math.sin(a) * 0.012, yaw: this.pose.yaw + 0.08 });
      this.say("Soket kaydı!");
      await this.sleep(0.8);
    }
    // görsel servo: bak → düzelt → yeniden bak, fark 0.5 mm'nin altına inene kadar
    for (let i = 0; i < 4 && !this.stop; i++) {
      const f = this.findWrist();
      if (!f) { this.say("Soket bilek kamerasında kayboldu."); return "fail"; }
      const e = this.est!, d = Math.hypot(f.x - e.x, f.z - e.z);
      this.corr = d * 1000;
      this.est = f;
      this.rect("est", new Vector3(f.x, TOP + 0.001, f.z), SOCK.l, SOCK.w, f.yaw, "#7fffb0");
      this.line("an", this.policyPts(f, this.s0), "#3dff9a");
      this.say(`Görsel düzeltme ${i + 1}: fark ${this.corr.toFixed(1)} mm, ${(((f.yaw - e.yaw) * 180) / Math.PI).toFixed(1)}°.`);
      const p0 = this.tip(), y0 = this.arm.closeAngle(this.arm.q) - D2, p1 = this.toWorld(this.rel(0.5, this.s0), f);
      await this.track(0.7, (k) => ({ p: p0.clone().lerp(p1, ease(k)), yaw: y0 + (f.yaw - y0) * ease(k) }));
      this.arm0 = f.yaw;
      if (i > 0 && d < 0.0005) break;
    }
    this.use("bc", "ik");
    await this.follow(0.5, 0.79, 2.2);
    this.say("Konnektör soketin tam üstünde ve hizalı.");
    await this.sleep(0.4);
    return "ok";
  }
  private async insert(): Promise<Res> {
    this.use("force", "bc");
    this.focus("align");
    const e = this.est!, p0 = this.tip(), t = this.pose;
    const err = Math.hypot(p0.x - t.x, p0.z - t.z), da = Math.abs(wrapHalf(this.arm.closeAngle(this.arm.q) - D2 - t.yaw));
    this.say(`Uyumlu takma: kuvvet en çok ${FMAX} N.`);
    // fizik: 2.5 mm ve 5° içindeyse pah konnektörü sokete yönlendirir; değilse kenara oturur ve kuvvet sınırı durdurur
    const fits = err < 0.0025 && da < 0.09, end = fits ? -SOCK.depth : 0.0005;
    this.live.fz = 0;
    await this.track(2.2, (k) => {
      const y = p0.y - TOP + (end - (p0.y - TOP)) * k, a = fits ? ease((0.004 - y) / 0.006) : 0;
      return { p: new Vector3(p0.x + (t.x - p0.x) * a, TOP + y, p0.z + (t.z - p0.z) * a), yaw: e.yaw + (t.yaw - e.yaw) * a };
    }, 0, 1, (k, p) => { const y = p.y - TOP; this.live.depth = Math.max(0, -y) * 1000; this.live.fz = y > 0.001 ? 0.2 : fits ? 3 + 5 * Math.max(0, -y / SOCK.depth) + (k > 0.96 ? 4 : 0) : FMAX; });
    if (this.stop) return "ok";
    if (!fits) { this.say(`Kuvvet ${FMAX} N sınırına ulaştı, konnektör girmedi. Geri çekiliyor.`); await this.sleep(0.6); return "fail"; }
    // soket konnektörü tutar
    this.sock.attach(this.plug);
    const ry = new Vector3(0, 0, 1).applyQuaternion(this.plug.quaternion).z < 0 ? Math.PI : 0;
    this.plug.rotation.set(0, ry, 0);
    this.plug.position.set(0, SOCK.base + SOCK.h - SOCK.depth, 0);
    this.held = false;
    this.seated = true;
    this.say(`Konnektör ${(SOCK.depth * 1000).toFixed(0)} mm girdi, kilitlendi. Tutucu açılıyor.`);
    await this.arm.grip(this.arm.maxOpen * 0.6, 0.4);
    const A = this.arm;
    await A.moveJ(A.withWrist(A.ik("cekil", A.tcp().setY(TOP + 0.15), A.q), A.closeAngle(A.q)), 1);
    return "ok";
  }
  private async verify(): Promise<Res> {
    this.use("pose");
    this.live.fz = 0;
    const p = this.plug.getWorldPosition(new Vector3()), d = (TOP - p.y) * 1000, off = Math.hypot(p.x - this.pose.x, p.z - this.pose.z) * 1000;
    const ok = this.seated && d > 12 && off < 1;
    this.untag();
    this.tag("v", ok ? "Bağlantı tamam" : "Oturmadı", new Vector3(this.pose.x, TOP + 0.1, this.pose.z), ok ? "#3dff7a" : "#ff5a4a");
    this.say(ok ? `Doğrulandı: derinlik ${d.toFixed(0)} mm (en az 12), son konum kabul sınırında.` : "Doğrulama başarısız: konnektör tam oturmamış.");
    if (ok) this.c.stats.ok++;
    await this.sleep(1.3);
    return ok ? "ok" : "fail";
  }
  private async save(): Promise<Res> {
    this.stageN = 4;
    this.use("lfd");
    LIB_STATE.saved = true;
    this.say("Cable Insertion Skill ortak kütüphaneye eklendi. Artık başka müşteri akışlarında tek adım olarak seçilebilir.");
    await this.sleep(1.6);
    return "ok";
  }
  // kayıtlı beceri: gözle → uyarla → hizala → tak
  private async execute(): Promise<Res> {
    if (!this.W.length) { this.say("Kayıtlı beceri yüklenemedi: yeniden öğret."); LIB_STATE.saved = false; return "end"; }
    for (const f of [() => this.look(), () => this.adapt(), () => this.align(), () => this.insert()]) {
      if (this.stop) return "ok";
      const r = await f();
      if (r !== "ok") return r;
    }
    return "ok";
  }
  override async recover(): Promise<void> {
    const A = this.arm;
    this.live.fz = 0;
    await A.moveJ(A.ik("kurtar", A.tcp().setY(T + 0.24), A.q), 1);
    this.est = null;
    this.plug.removeFromParent();
    this.ready();
    this.untag();
    await this.home();
  }
  override update(): void {
    if (this.wv) this.wcam.updateMatrixWorld();
    // operatörün eli bileği kavrar: bilek kendi ekseninde dönse de kol hep operatörün durduğu yerden gelir
    if (this.hand.visible) { const t = this.c.robot.tool0; t.updateWorldMatrix(true, false); this.hand.position.set(0, 0, -0.03).applyMatrix4(t.matrixWorld); }
  }
  summary(): string {
    this.wrist3(false);
    return this.c.flow.includes("save") ? "Bitti: beceri öğrenildi, yeni sokete uyarlandı ve kütüphaneye kaydedildi. Şimdi “Elektronik: kablo montajı” akışını dene." : `Bitti: kayıtlı beceriyle ${this.c.stats.ok} bağlantı yapıldı.`;
  }
  stats(): string { return `Kütüphanede: ${LIB_STATE.saved ? "Cable Insertion Skill ✓" : "henüz öğrenilmiş beceri yok"} · yapılan bağlantı ${this.c.stats.ok}${this.c.stats.fail ? ` · yinelenen ${this.c.stats.fail}` : ""}`; }
  panel(): string {
    const A = this.arm, p = A ? this.tip() : new Vector3(), mm = (v: number) => (v * 1000).toFixed(0), e = this.est;
    const st = ["1 Gösterim", "2 Öğrenme", "3 Uyarlama", "4 Kaydet"].map((s, i) => `<i class="${this.stageN === i + 1 ? "on" : this.stageN > i + 1 ? "past" : ""}">${s}</i>`).join("");
    let h = `<h3>Beceri öğrenme</h3><div class="stg">${st}</div>`;
    if (this.stageN === 2) {
      const L = this.loss, mx = Math.max(...L, 1), pts = L.map((v, i) => `${((i / 240) * 210).toFixed(1)},${(50 - (v / mx) * 46).toFixed(1)}`).join(" ");
      h += `<div class="pipe">Gösterimler → Gözlem ve hareketler → <b>Öğrenme</b> → Cable Insertion Skill</div><svg width="212" height="54" viewBox="0 0 212 54"><polyline points="${pts}" fill="none" stroke="#4fd8ea" stroke-width="1.6"/></svg><div class="s">Eğitim hatası ${L.length ? L[L.length - 1].toFixed(1) : "–"} mm · ${this.demos.reduce((a, d) => a + d.s.length, 0)} örnek · 42 ağırlık</div>`;
      return h;
    }
    const row = (a: string, b: string) => `<tr><td>${a}</td><td>${b}</td></tr>`;
    h += `<table>${row("Eklemler", A ? A.q.map((q) => ((q * 180) / Math.PI).toFixed(0)).join("° ") + "°" : "")}${row("Uç konumu", `${mm(p.x)}, ${mm(p.y - T)}, ${mm(p.z)} mm`)}`
      + row("Hedef (kamera)", e ? `${mm(e.x)}, ${mm(e.z)} mm · ${((e.yaw * 180) / Math.PI).toFixed(0)}°` : "–")
      + (this.stageN === 1 ? row("Kayıt", `${this.live.rec ? "● " : ""}${this.live.n} örnek · gösterim ${this.demos.length + (this.live.rec ? 1 : 0)}/3`) : row("Görsel düzeltme", `${this.corr.toFixed(1)} mm`) + row("Kuvvet (benzetim)", `${this.live.fz.toFixed(1)} N`)) + "</table>";
    h += `<div class="s">Kütüphane: ${LIB_STATE.saved ? "<b>Cable Insertion Skill ✓</b>" : "beceri henüz kayıtlı değil"}</div>`;
    return h;
  }
  focus(s: LibSkill | null): void {
    if (!this.c.follow) return;
    if (s && ["align", "insert", "verify", "execute"].includes(s)) this.c.flyCam(new Vector3(this.pose.x + 0.34, T + 0.3, this.pose.z + 0.46), new Vector3(this.pose.x, T + 0.08, this.pose.z));
    else if (s) this.c.flyCam(new Vector3(0.5, T + 0.55, 1.05), new Vector3(0.04, T + 0.13, 0.05));
    else this.c.flyCam(new Vector3(0.42, T + 0.72, 1.55), new Vector3(0.02, T + 0.2, 0));
  }
  override drawCam(q: CanvasRenderingContext2D, k: number): void {
    q.lineWidth = 1.8 / k;
    q.font = `600 ${11 / k}px Inter, Segoe UI, sans-serif`;
    if (this.c.active < 0) return;
    if (!this.useWrist) for (const [a, b, c, d, t] of this.box) { q.strokeStyle = q.fillStyle = t === "Soket" ? "#7fffb0" : "#7fb6ff"; q.strokeRect(a, b, c - a, d - b); q.fillText(t, a, b - 5); }
    if (this.est && this.useWrist) { // bulunan soketin çerçevesi, canlı görüntüde
      q.strokeStyle = "#ffd48a";
      q.beginPath();
      [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 1]].forEach(([i, j], n) => { const [u, v] = this.wv!.toPixel(this.toWorld({ x: (i * SOCK.w) / 2, y: 0, z: (j * SOCK.l) / 2 }, this.est!)); n ? q.lineTo(u, v) : q.moveTo(u, v); });
      q.stroke();
    }
  }
}
