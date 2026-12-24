import {
  BufferGeometry, CanvasTexture, Color, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, PointLight, Points, PointsMaterial, SRGBColorSpace, Vector3,
} from "three";
import type { LibSkill } from "../content";
import { rng } from "../ai/arm";
import { shapeOf, type Blob } from "../ai/vision";
import { approach, smooth, std } from "../exhibits/common";
import type { LibCell } from "./cell";
import { Demo, type Res } from "./demo";
import { ALU, box, label, T, tray } from "./props";

// Akıllı makine besleme: dikey CNC torna (kayar kapı, körüklü tavan, üç ayaklı ayna), PLC sinyalleri ve üretim döngüsü.
// Robot makineye yalnız kapı açık, işleme durmuş ve güvenli sinyal varken girer (bkz. enter()).
const RAW = { x: -0.09, z: 0.1, w: 0.25, d: 0.21, h: 0.022, t: 0.005 };
const FIN = { x: -0.43, z: 0.08, w: 0.17, d: 0.19, h: 0.022 };
const P = { r: 0.018, r1: 0.0105, low: 0.024, h: 0.05 }; // parça: alt bölüm aynada kalır, üst bölüm işlenir
const MC = { x: 0.42, z: 0.1, w: 0.32, d: 0.28, h: 0.33 };
const SEAT = T + 0.062; // aynanın oturma yüzü
const GRIP = 0.037; // parça tabanından tutma yüksekliği (üst bölüm)
const MACHINE_T = 7;
const SIG = ["Machine Ready", "Safe to Load", "Door Open", "Chuck Clamped", "Robot Clear", "Machining Active", "Machining Complete", "Safe to Unload", "Machine Fault"] as const;
type Sig = (typeof SIG)[number];
const FROM: Record<Sig, string> = {
  "Machine Ready": "CNC → PLC", "Safe to Load": "PLC → Robot", "Door Open": "CNC → PLC", "Chuck Clamped": "CNC → PLC", "Robot Clear": "Robot → PLC",
  "Machining Active": "CNC → PLC", "Machining Complete": "CNC → PLC", "Safe to Unload": "PLC → Robot", "Machine Fault": "CNC → PLC",
};
type Part = { o: Group; top: Mesh; det: Group; state: "raw" | "held" | "chuck" | "done"; k: number };

function workpiece(): Part {
  const o = new Group(), m = std(0xc9a04a, 0.34, 0.75);
  const cyl = (r: number, h: number, y: number, mat = m, seg = 40) => { const q = new Mesh(new CylinderGeometry(r, r, h, seg), mat); q.position.y = y; q.castShadow = q.receiveShadow = true; return q; };
  const low = cyl(P.r, P.low, P.low / 2), top = cyl(P.r, P.h - P.low, P.low + (P.h - P.low) / 2), det = new Group();
  // işlenmiş ayrıntılar: altıgen faturalı omuz, iki kanal, üstte delik
  const dark = std(0x5a4418, 0.6, 0.5);
  det.add(cyl(0.0145, 0.005, P.low + 0.0025, std(0xe2bd62, 0.18, 0.9, { flatShading: true }), 6));
  for (const y of [0.034, 0.04]) det.add(cyl(P.r1 + 0.0004, 0.0014, y, dark));
  det.add(cyl(P.r1 + 0.0012, 0.003, P.h - 0.0055, std(0xe2bd62, 0.18, 0.9)), cyl(0.0052, 0.0006, P.h + 0.0002, std(0x15110a, 0.8, 0.1)));
  det.visible = false;
  o.add(low, top, det);
  return { o, top, det, state: "raw", k: 0 };
}

export class TendingDemo extends Demo {
  readonly proc = "tending" as const;
  private parts: Part[] = [];
  private cur: Part | null = null; // robotun ya da makinenin elindeki
  private blobs: { b: Blob; p: Vector3; ok: boolean }[] = [];
  private made = 0;
  private sig = new Set<Sig>(["Machine Ready", "Robot Clear"]);
  private hot: Sig | "" = "";
  private hotT = 0;
  private state = "Boşta";
  private prog = 0;
  private cutting = false;
  private doorOn = false; private doorK = 0;
  private clampOn = false; private clampK = 0;
  private spin = 0;
  private headK = 0; private headR = 0.03; private headY = 0.03;
  private roof = new Group(); private leaves: Mesh[] = []; private chuck = new Group(); private jaws: Mesh[] = []; private head = new Group();
  private lamps: MeshStandardMaterial[] = []; private leds: MeshStandardMaterial[] = [];
  readonly work = new PointLight(0xeaf6ff, 0, 0.6, 2);
  private chips: Points; private cv: { p: Vector3; v: Vector3 }[] = [];
  private scr: CanvasRenderingContext2D; private tex: CanvasTexture; private drawn = "";
  private busy = 0; private slipNext = false; private faultNext = false; private emptyNext = false; private resetReq = false; private refillReq = false;
  private auto = true; private evt = new Set<string>();

  constructor(c: LibCell) {
    super(c);
    this.cycles = 14;
    const G = this.group, x = MC.x, z = MC.z, wL = x - MC.w / 2, wR = x + MC.w / 2, zB = z - MC.d / 2, zF = z + MC.d / 2;
    const cyl = (r: number, h: number, mat: MeshStandardMaterial, px: number, py: number, pz: number, seg = 40) => { const q = new Mesh(new CylinderGeometry(r, r, h, seg), mat); q.position.set(px, py, pz); q.castShadow = q.receiveShadow = true; return q; };
    // tepsiler
    const tr = tray(RAW.w, RAW.d, RAW.h, RAW.t, std(0x343a3e, 0.8, 0.05)), tf = tray(FIN.w, FIN.d, FIN.h, 0.005, std(0x2f7d4a, 0.6, 0.02));
    tr.position.set(RAW.x, T, RAW.z);
    tf.position.set(FIN.x, T, FIN.z);
    const lr = label(["HAM PARÇA"], "#2a2e31", 0.08, 0.016, "#ffd86a"), lf = label(["BİTMİŞ PARÇA"], "#1f5a38", 0.09, 0.016);
    lr.position.set(RAW.x, T + 0.011, RAW.z + RAW.d / 2 + 0.006);
    lf.position.set(FIN.x, T + 0.011, FIN.z + FIN.d / 2 + 0.006);
    G.add(tr, tf, lr, lf);
    // tezgâh gövdesi
    const white = std(0xd9dee1, 0.42, 0.15), blue = std(0x1f4f86, 0.42, 0.2), dark = std(0x1b2024, 0.55, 0.4), steel = std(0x9aa4ab, 0.35, 0.8);
    const glass = new MeshStandardMaterial({ color: 0xa9d4e2, roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false });
    const add = (w: number, h: number, d: number, m: MeshStandardMaterial, px: number, py: number, pz: number) => { const b = box(w, h, d, m, px, py, pz); G.add(b); return b; };
    add(MC.w, 0.02, MC.d, dark, x, T + 0.01, z);
    add(MC.w, MC.h, 0.01, white, x, T + MC.h / 2, zB + 0.005); // arka
    add(0.05, MC.h + 0.05, MC.d, white, wR - 0.025, T + (MC.h + 0.05) / 2, z); // sağ kolon
    add(MC.w, 0.055, 0.012, blue, x, T + 0.0275, zF - 0.006); // ön etek
    add(MC.w, 0.02, 0.012, white, x, T + MC.h - 0.01, zF - 0.006);
    add(0.012, MC.h, 0.012, white, wL + 0.006, T + MC.h / 2, zF - 0.006);
    add(0.055, MC.h - 0.05, 0.012, white, wR - 0.0275, T + MC.h / 2 + 0.015, zF - 0.006);
    const win = new Mesh(new PlaneGeometry(MC.w - 0.067, MC.h - 0.075), glass);
    win.position.set(x - 0.0215, T + MC.h / 2 + 0.018, zF - 0.006);
    G.add(win);
    const nm = label(["CNC TORNA", "dikey · 3 ayaklı ayna"], "#1f4f86", 0.13, 0.036);
    nm.position.set(x - 0.05, T + 0.0275, zF + 0.0012);
    G.add(nm);
    // sol yan kapı: iki kanatlı, öne doğru teleskopik kayar; tavan körüğü sağa toplanır
    for (let i = 0; i < 2; i++) { const l = add(0.006, MC.h - 0.03, MC.d / 2, std(0x2f6ea8, 0.4, 0.25), wL + 0.004 - i * 0.008, T + MC.h / 2 + 0.01, z); this.leaves.push(l); }
    this.roof.position.set(wR - 0.05, T + MC.h, z);
    const rw = MC.w - 0.05, rm = new MeshStandardMaterial({ color: 0x30383d, roughness: 0.7, transparent: true, opacity: 0.55 });
    for (let i = 0; i < 9; i++) { const r = box(rw / 9 - 0.002, 0.004 + (i % 2) * 0.004, MC.d - 0.02, rm, -(i + 0.5) * (rw / 9), 0, 0); r.castShadow = false; this.roof.add(r); }
    G.add(this.roof);
    // ayna
    this.chuck.position.set(x, T + 0.02, z);
    this.chuck.add(cyl(0.05, 0.03, steel, 0, 0.015, 0), cyl(0.046, 0.012, dark, 0, 0.036, 0));
    for (let k = 0; k < 3; k++) { const a = (k / 3) * 2 * Math.PI, j = new Group(), m = box(0.024, 0.022, 0.014, steel, 0.012, 0.053, 0); j.rotation.y = a; j.add(m); this.jaws.push(m); this.chuck.add(j); }
    G.add(this.chuck);
    // takım kafası: sağ kolondan gelir
    this.head.add(box(0.05, 0.045, 0.06, blue, 0.045, 0.045, 0), box(0.05, 0.012, 0.014, dark, 0.02, 0.018, 0), box(0.009, 0.005, 0.009, std(0xe0b030, 0.3, 0.6), -0.0045, 0.0145, 0), box(0.12, 0.022, 0.022, steel, 0.12, 0.05, 0));
    G.add(this.head);
    this.work.position.set(x + 0.02, T + MC.h - 0.03, z + 0.06);
    c.group.add(this.work); // hep sahnede: ışık sayısı değişirse bütün gölgelendiriciler yeniden derlenir
    // kumanda ekranı ve lambalar
    const cv = document.createElement("canvas");
    cv.width = 200; cv.height = 260;
    this.scr = cv.getContext("2d")!;
    this.tex = new CanvasTexture(cv);
    this.tex.colorSpace = SRGBColorSpace;
    const sm = new Mesh(new PlaneGeometry(0.047, 0.061), new MeshBasicMaterial({ map: this.tex }));
    sm.position.set(wR - 0.0275, T + 0.235, zF + 0.001);
    G.add(sm);
    [0x2aff5a, 0xffb21a, 0xff2a1a].forEach((e, i) => { const m = std(0x1a1d1f, 0.4, 0, { emissive: new Color(e), emissiveIntensity: 0 }); this.lamps.push(m); G.add(cyl(0.009, 0.016, m, wR - 0.025, T + MC.h + 0.06 + i * 0.017, z + 0.1, 20)); });
    // PLC: DIN rayında, dokuz sinyal ledi
    const px = -0.5, pz = -0.24;
    add(0.2, 0.15, 0.05, std(0x59636a, 0.5, 0.3), px, T + 0.075, pz);
    add(0.17, 0.09, 0.02, dark, px, T + 0.085, pz + 0.03);
    SIG.forEach((s, i) => { const m = std(0x15201a, 0.4, 0, { emissive: new Color(s === "Machine Fault" ? 0xff2a1a : 0x2aff7a), emissiveIntensity: 0 }); this.leds.push(m); add(0.009, 0.009, 0.004, m, px - 0.068 + i * 0.017, T + 0.105, pz + 0.041); });
    const pl = label(["PLC", "robot ↔ CNC"], "#14324f", 0.09, 0.034);
    pl.position.set(px, T + 0.072, pz + 0.0415);
    G.add(pl);
    // haberleşme kablosu: arka kenardan tezgâha
    const cb = cyl(0.004, 0.78, std(0x2f9a5c, 0.6, 0), -0.02, T + 0.005, -0.425, 10);
    cb.rotation.z = Math.PI / 2;
    G.add(cb);
    // talaş
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(new Array(60 * 3).fill(-9), 3));
    this.chips = new Points(g, new PointsMaterial({ color: 0xffd070, size: 0.0032 }));
    this.chips.frustumCulled = false;
    for (let i = 0; i < 60; i++) this.cv.push({ p: new Vector3(0, -9, 0), v: new Vector3() });
    G.add(this.chips);
  }
  override clearPos(): Vector3 { return new Vector3(-0.3, T + 0.42, -0.12); }

  // ---------- sinyaller ----------
  private set(s: Sig, on: boolean): void { if (this.sig.has(s) === on) return; if (on) this.sig.add(s); else this.sig.delete(s); if (on) { this.hot = s; this.hotT = 2.2; } }
  // güvenlik kilidi: robot makineye ancak bu koşullarda girer
  private enter(kind: "Safe to Load" | "Safe to Unload"): boolean {
    const ok = this.sig.has(kind) && this.sig.has("Door Open") && !this.sig.has("Machining Active") && !this.sig.has("Machine Fault") && this.doorK > 0.98;
    if (ok) this.set("Robot Clear", false);
    return ok;
  }

  clear(): void { for (const p of this.parts) p.o.removeFromParent(); this.parts = []; this.cur = null; this.clearMarks(); }
  reset(seed: number): void {
    this.clear();
    this.rnd = rng(seed * 17 + 3);
    this.sig = new Set<Sig>(["Machine Ready", "Robot Clear"]);
    this.hot = "";
    this.state = "Boşta";
    this.prog = this.doorK = this.clampK = this.headK = this.busy = this.made = 0;
    this.cutting = this.doorOn = this.clampOn = this.slipNext = this.faultNext = this.emptyNext = this.resetReq = this.refillReq = false;
    this.evt.clear();
    this.blobs = [];
    this.c.vision.setRoi([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => new Vector3(RAW.x + a * (RAW.w / 2 - RAW.t), T, RAW.z + b * (RAW.d / 2 - RAW.t))));
    this.fill(4);
  }
  private fill(n: number): void {
    for (let i = 0; i < n; i++) { const p = workpiece(); this.parts.push(p); this.group.add(p.o); }
    this.scatter();
  }
  private scatter(): void {
    const A: Vector3[] = [];
    for (const p of this.parts.filter((q) => q.state === "raw")) {
      let v = new Vector3();
      for (let i = 0; i < 300; i++) {
        v = new Vector3(RAW.x + (this.rnd() - 0.5) * (RAW.w - 0.115), T + RAW.t, RAW.z + (this.rnd() - 0.5) * (RAW.d - 0.115));
        if (A.every((q) => q.distanceTo(v) > (i < 200 ? 0.066 : 0.056))) break;
      }
      A.push(v);
      p.o.position.copy(v);
      p.o.rotation.set(0, 0, 0);
    }
  }
  act(k: string): string {
    const run = this.c.running;
    switch (k) {
      case "shuffle": this.scatter(); return "Ham parçalar yer değiştirdi. Kavrama kaçarsa robot yeniden bakacak.";
      case "busy": this.busy = 6; if (!this.cutting) { this.set("Machine Ready", false); this.state = "Meşgul"; } return "Tezgâh 6 saniye başka işle meşgul: robot dışarıda bekleyecek.";
      case "slip": this.slipNext = true; return "Sonraki kavramada parça yerinden kayacak.";
      case "fault": this.faultNext = true; return this.cutting ? "Tezgâh arıza veriyor." : "Tezgâh sonraki işlemede arıza verecek.";
      case "reset": this.resetReq = true; return this.sig.has("Machine Fault") ? "Arıza giderildi, onay verildi." : "Etkin arıza yok.";
      case "empty": if (run && this.c.skill === "pick") return "Robot parça alırken tepsi boşaltılamaz."; for (const p of this.parts.filter((q) => q.state === "raw")) p.o.removeFromParent(); this.parts = this.parts.filter((q) => q.state !== "raw"); return "Ham tepsi boş. Robot yeni parça gelmesini bekleyecek.";
      case "refill": if (run && this.c.skill === "pick") return "Robot parça alırken tepsi doldurulamaz."; { const n = 4 - this.parts.filter((q) => q.state === "raw").length; if (n > 0) this.fill(n); } this.refillReq = true; return "Ham tepsi dolduruldu.";
      case "auto": this.auto = !this.auto; return this.auto ? "Otomatik olaylar açık: kayan parça, meşgul tezgâh ve arıza sırayla gösterilir." : "Otomatik olaylar kapalı: yalnız düz üretim döngüsü.";
    }
    return "";
  }
  // otomatik olaylar: her biri çalıştırma başına bir kez
  private once(k: string, when: boolean): boolean { if (!this.auto || !when || this.evt.has(k)) return false; this.evt.add(k); return true; }

  async exec(s: LibSkill): Promise<Res> {
    switch (s) {
      case "recognize": return this.recognize();
      case "locate": return this.locate();
      case "pick": return this.pick();
      case "status": return this.status();
      case "load": return this.load();
      case "wait": return this.wait();
      case "unload": return this.unload();
      case "inspect": return this.inspect();
      case "place": return this.place();
    }
    return "fail";
  }
  private async recognize(): Promise<Res> {
    this.use("detect");
    this.clearMarks();
    this.focus(null);
    await this.home();
    for (let tries = 0; !this.stop; tries++) {
      this.c.flash = 1;
      this.c.vision.capture([this.c.overlay]);
      const V = this.c.vision;
      this.blobs = V.segment(250, [25, 65]).filter((b) => !b.edge).map((b) => { const d = V.analyze(b); return { b, p: V.toWorld(d.u, d.v, T + RAW.t + P.h), ok: shapeOf(d) === "silindir" || d.elong < 1.3 }; }).filter((q) => q.ok);
      if (this.blobs.length) break;
      this.use("fsm", "replan");
      this.state = "Parça bekliyor";
      if (tries >= 1) { this.say(`Yeni ham parça gelmedi: robot güvenli konumda durdu. Bu çalıştırmada ${this.made} parça üretildi.`); this.state = "Boşta"; return "end"; }
      this.say("Ham tepsi boş. Robot bekliyor: “Ham tepsiyi doldur” ile devam eder (10 s).");
      this.refillReq = false;
      const e = this.arm.t + 10;
      await this.arm.until(() => this.refillReq || this.stop || this.arm.t > e);
      this.use("detect");
    }
    this.say(`${this.blobs.length} ham silindir bulundu (pirinç rengi, yuvarlak üst yüz).`);
    this.blobs.forEach((q, i) => this.rect(`b${i}`, q.p.clone().setY(q.p.y + 0.002), 0.042, 0.042, 0, "#7fe0ff"));
    await this.sleep(0.9);
    return "ok";
  }
  private async locate(): Promise<Res> {
    this.use("pose");
    this.blobs.sort((a, b) => b.p.x - a.p.x);
    const t = this.blobs[0].p;
    this.circle("t", t.clone().setY(t.y + 0.003), P.r, "#7fffb0");
    this.say(`Seçilen parça: x ${(t.x * 1000).toFixed(0)} · z ${(t.z * 1000).toFixed(0)} mm, dik duruyor.`);
    await this.sleep(0.8);
    if (this.once("slip", this.made === 1)) this.slipNext = true;
    return "ok";
  }
  private async pick(): Promise<Res> {
    this.use("grasp", "motion", "ik");
    const t = this.blobs[0].p, raw = this.parts.filter((p) => p.state === "raw");
    const part = raw.sort((a, b) => a.o.position.distanceTo(t) - b.o.position.distanceTo(t))[0];
    const p = t.clone().setY(T + RAW.t + GRIP);
    // aday açılar: parmakların ineceği yere en uzak komşu
    let a = 0, best = -1;
    const nat = this.natural(p.clone().setY(p.y + 0.1));
    for (let k = 0; k < 12; k++) {
      const q = nat + (k / 12) * Math.PI, ax = new Vector3(Math.sin(q), 0, Math.cos(q)).multiplyScalar(0.034);
      const gap = Math.min(0.045, ...this.blobs.slice(1).flatMap((b) => [1, -1].map((s) => Math.hypot(b.p.x - t.x - s * ax.x, b.p.z - t.z - s * ax.z)))), sc = gap - 0.004 * Math.min(k, 12 - k);
      if (sc > best) { best = sc; a = q; }
    }
    this.say("12 aday kavramadan komşu parçalara en uzak olanı seçildi: Ø36 mm silindir.");
    if (this.slipNext && part) {
      this.slipNext = false;
      const dx = part.o.position.x > RAW.x ? -1 : 1;
      let q = part.o.position.clone();
      for (const [ex, ez] of [[dx, 0], [0, 1], [0, -1], [-dx, 0], [dx, 1], [dx, -1]]) {
        q = part.o.position.clone().add(new Vector3(ex * 0.032, 0, ez * 0.032));
        if (Math.abs(q.x - RAW.x) < RAW.w / 2 - 0.03 && Math.abs(q.z - RAW.z) < RAW.d / 2 - 0.03 && raw.every((r) => r === part || r.o.position.distanceTo(q) > 0.045)) break;
      }
      part.o.position.copy(q);
      this.say("Parça çekimden sonra yer değiştirdi. Robot bunu bilmiyor.");
    }
    if (!part || !(await this.grab(part.o, p, a, P.r * 2, 0.16))) {
      this.use("replan", "detect");
      this.blobs = [];
      this.say("Parmaklar boş kapandı: kavrama başarısız. Robot yeniden bakıp yeni konuma göre deneyecek.");
      await this.sleep(1);
      return "fail";
    }
    part.state = "held";
    this.cur = part;
    this.blobs = [];
    this.clearMarks();
    this.say("Ham parça alındı.");
    return "ok";
  }
  // PLC'ye sor, meşgulse bekle, yükleme için güvenli duruma getir
  private async status(): Promise<Res> {
    this.use("plc", "fsm");
    this.focus("status");
    await this.arm.moveJ(this.arm.ik("bekle", new Vector3(0.12, T + 0.44, 0.02), this.arm.q));
    if (this.once("busy", this.made === 1)) this.act("busy");
    if (this.busy > 0 || !this.sig.has("Machine Ready")) {
      this.use("sync", "plc");
      this.say("Tezgâh meşgul: Machine Ready yok. Robot elinde parçayla dışarıda bekliyor.");
      await this.arm.until(() => this.sig.has("Machine Ready") || this.stop);
      if (this.stop) return "ok";
      this.use("plc", "fsm");
    }
    this.say("Machine Ready alındı. Robot yükleme izni istiyor, kapı açılıyor.");
    await this.sleep(0.6);
    await this.openDoor("Safe to Load");
    this.say("Kapı açık, ayna açık, iş mili duruyor: Safe to Load.");
    await this.sleep(0.6);
    return "ok";
  }
  private async openDoor(s: "Safe to Load" | "Safe to Unload"): Promise<void> {
    this.state = "Kapı açılıyor";
    this.doorOn = true;
    await this.arm.until(() => this.doorK >= 1);
    this.set("Door Open", true);
    await this.sleep(0.3);
    this.set(s, true);
    this.state = s === "Safe to Load" ? "Yüklemeye hazır" : "Boşaltmaya hazır";
  }
  private at(h: number): Vector3 { return new Vector3(MC.x, SEAT + h, MC.z); }
  private async load(): Promise<Res> {
    this.use("motion", "ik", "plc");
    this.focus("load");
    const part = this.cur!, A = this.arm;
    if (!this.enter("Safe to Load")) { this.say("Güvenlik koşulu yok: robot makineye girmedi."); return "fail"; }
    this.state = "Yükleniyor";
    this.say("Robot parçayı üstten aynaya indiriyor. Yol tezgâh duvarlarının üstünden geçiyor.");
    const up = A.withWrist(A.ik("tezgah-ust", this.at(0.36), A.q), 0), dn = A.withWrist(A.ik("ayna", this.at(GRIP + 0.0005), up), 0);
    this.c.drawPath([A.q, up, dn]);
    await A.moveJ(up);
    await A.moveJ(dn, 0.7);
    this.use("plc", "sync");
    this.say("Parça aynada. Ayna sıkıyor; robot Chuck Clamped gelmeden bırakmaz.");
    this.clampOn = true;
    await A.until(() => this.clampK >= 1);
    this.set("Chuck Clamped", true);
    await this.sleep(0.5);
    this.toChuck(part);
    this.say("Chuck Clamped alındı: robot bırakıyor ve çekiliyor.");
    await A.grip(A.maxOpen * 0.75, 0.4);
    await A.moveJ(up, 0.9);
    await A.moveJ(A.ik("disari", new Vector3(0.0, T + 0.44, 0.0), A.q));
    this.set("Robot Clear", true);
    return "ok";
  }
  private toChuck(p: Part): void {
    this.chuck.attach(p.o);
    p.o.position.set(0, SEAT - T - 0.02, 0);
    p.o.rotation.set(0, 0, 0);
    p.state = "chuck";
    this.cur = p;
  }
  private async wait(): Promise<Res> {
    this.use("sync", "plc");
    this.focus("wait");
    if (!this.c.flow.includes("load")) { // makine parçayı kendi üretir
      if (this.made >= 4) { this.say(this.summary()); return "end"; }
      await this.home();
      const p = workpiece();
      this.parts.push(p);
      this.group.add(p.o);
      this.toChuck(p);
      this.clampOn = true;
      this.set("Chuck Clamped", true);
    }
    const part = this.cur!;
    this.set("Safe to Load", false);
    this.set("Machine Ready", false);
    this.say("Robot Clear verildi: kapı kapanıyor.");
    this.doorOn = false;
    this.set("Door Open", false);
    this.state = "Kapı kapanıyor";
    await this.arm.until(() => this.doorK <= 0);
    this.set("Machining Active", true);
    this.state = "İşliyor";
    this.prog = 0;
    this.cutting = true;
    this.say("İşleme başladı. Robot dışarıda Machining Complete sinyalini bekliyor.");
    if (this.once("fault", this.made === 2)) this.faultNext = true;
    while (this.prog < 1 && !this.stop) {
      await this.sleep(0.05);
      if (this.faultNext && this.prog > 0.4) {
        this.faultNext = this.resetReq = false;
        this.cutting = false;
        this.set("Machining Active", false);
        this.set("Machine Fault", true);
        this.state = "ARIZA";
        this.c.andonFail = 99;
        this.use("fsm", "replan", "plc");
        const auto = this.auto;
        this.say(`Machine Fault: iş mili durdu, kapı kilitli kaldı. Robot durdu, makineye girmiyor.${auto ? " Operatör arızayı gideriyor (benzetim)." : " “Arızayı gider” bekleniyor (25 s)."}`);
        const e = this.arm.t + (auto ? 6 : 25);
        await this.arm.until(() => this.resetReq || this.stop || this.arm.t > e);
        this.c.andonFail = 0;
        if (!auto && !this.resetReq) { this.say("Arıza giderilmedi: program güvenli biçimde durdu, operatör gerekli."); return "end"; }
        if (this.stop) break;
        this.set("Machine Fault", false);
        this.set("Machining Active", true);
        this.state = "İşliyor";
        this.cutting = true;
        this.use("sync", "plc");
        this.say("Arıza giderildi ve onaylandı: işleme kaldığı yerden sürüyor.");
      }
    }
    this.cutting = false;
    if (this.stop) return "ok";
    part.top.scale.set(P.r1 / P.r, 1, P.r1 / P.r);
    part.det.visible = true;
    this.set("Machining Active", false);
    this.set("Machining Complete", true);
    this.state = "Bitti";
    this.say("Machining Complete: takım geri çekiliyor, iş mili duruyor.");
    await this.arm.until(() => this.headK <= 0.02 && this.spin < 0.3);
    this.spin = 0;
    await this.openDoor("Safe to Unload");
    this.say("İş mili durdu, kapı açık: Safe to Unload.");
    await this.sleep(0.5);
    return "ok";
  }
  private async unload(): Promise<Res> {
    this.use("motion", "grasp", "plc");
    this.focus("load");
    const A = this.arm, part = this.cur!;
    if (!this.enter("Safe to Unload")) { this.say("Güvenlik koşulu yok: robot makineye girmedi."); return "fail"; }
    this.state = "Boşaltılıyor";
    this.say("Robot bitmiş parçayı kavrıyor: üst bölüm artık Ø21 mm, parmaklar buna göre kapanıyor.");
    const up = A.withWrist(A.ik("tezgah-ust", this.at(0.36), A.q), 0);
    await A.moveJ(up);
    const ok = await this.grab(part.o, this.at(GRIP), 0, P.r1 * 2, 0.1, async () => {
      this.use("plc", "sync");
      this.say("Parça tutuldu. Ancak şimdi ayna açılıyor.");
      this.clampOn = false;
      await A.until(() => this.clampK <= 0);
      this.set("Chuck Clamped", false);
      await this.sleep(0.3);
    });
    if (!ok) { this.say("Bitmiş parça kavranamadı."); return "fail"; }
    part.state = "held";
    await A.moveJ(up, 1);
    await A.moveJ(A.ik("disari", new Vector3(0.0, T + 0.44, 0.0), A.q));
    this.set("Robot Clear", true);
    this.set("Safe to Unload", false);
    this.set("Machining Complete", false);
    this.set("Machine Ready", this.busy <= 0);
    this.state = this.busy > 0 ? "Meşgul" : "Boşta";
    this.prog = 0;
    return "ok";
  }
  // bitmiş parçayı tepe kamerasına göster (enjeksiyon akışı)
  private async inspect(): Promise<Res> {
    this.use("detect", "pose");
    this.say("Parça tepe kamerasının altında gösteriliyor.");
    await this.arm.moveJ(this.arm.ik("goster", new Vector3(-0.09, T + 0.2, 0.1), this.arm.q));
    this.c.flash = 1;
    await this.sleep(1);
    this.say("Görsel denetim (benzetim): parça tam, tepsiye alınabilir.");
    await this.sleep(0.8);
    return "ok";
  }
  private async place(): Promise<Res> {
    this.use("motion", "ik");
    this.focus(null);
    const part = this.cur!, n = this.made % 6;
    this.say("Bitmiş parça çıkış tepsisine konuyor.");
    await this.put(part.o, new Vector3(FIN.x + (n % 2 ? 0.035 : -0.035), T + 0.0055 + GRIP, FIN.z + (Math.floor(n / 2) - 1) * 0.055), 0.14, Math.PI / 2);
    part.state = "done";
    this.cur = null;
    this.made++;
    this.c.stats.ok++;
    this.use("fsm");
    this.say(`${this.made}. parça tamam. Döngü baştan başlıyor.`);
    await this.sleep(0.4);
    return "ok";
  }
  override async recover(): Promise<void> {
    this.use("replan", "fsm");
    if (this.cur?.state === "held") { // elde kalan parçayı tepsiye geri bırak
      const p = this.cur;
      await this.put(p.o, new Vector3(RAW.x, T + RAW.t + GRIP, RAW.z), 0.16);
      p.state = p.det.visible ? "done" : "raw";
      this.cur = null;
    }
    this.clearMarks();
    await this.arm.grip(this.arm.maxOpen, 0.2);
    await this.home();
  }
  summary(): string { return `Bitti: ${this.made} parça üretildi.`; }
  stats(): string { return `Üretilen: ${this.made} · ham ${this.parts.filter((p) => p.state === "raw").length}${this.c.stats.fail ? ` · yinelenen kavrama ${this.c.stats.fail}` : ""}`; }
  panel(): string {
    const c = this.sig.has("Machine Fault") ? "n" : "y";
    return `<h3>Makine haberleşmesi · benzetim</h3><div class="mst ${c}">${this.state}${this.cutting || this.prog > 0 ? ` · %${Math.round(this.prog * 100)}` : ""}</div><div class="bar"><b style="width:${(this.prog * 100).toFixed(0)}%"></b></div>`
      + SIG.map((s) => `<div class="sg ${this.sig.has(s) ? (s === "Machine Fault" ? "bad" : "on") : ""} ${this.hot === s && this.hotT > 0 ? "hot" : ""}"><i></i>${s}<span>${FROM[s]}</span></div>`).join("")
      + `<div class="s">Otomatik olaylar: ${this.auto ? "açık" : "kapalı"}</div>`;
  }
  focus(s: LibSkill | null): void {
    if (!this.c.follow) return;
    if (s && ["status", "load", "wait", "unload"].includes(s)) this.c.flyCam(new Vector3(0.12, T + 0.52, 1.12), new Vector3(0.3, T + 0.15, 0.06));
    else this.c.flyCam(new Vector3(0.36, T + 0.82, 1.9), new Vector3(0.1, T + 0.17, 0));
  }

  override update(dt: number): void {
    this.hotT -= dt;
    if (this.busy > 0) { this.busy -= dt; if (this.busy <= 0 && !this.clampOn && !this.cutting) { this.set("Machine Ready", true); this.state = "Boşta"; } }
    this.doorK = approach(this.doorK, this.doorOn, dt, 1.3);
    this.clampK = approach(this.clampK, this.clampOn, dt, 0.6);
    const d = smooth(this.doorK), z = MC.z;
    this.leaves[0].position.z = z + MC.d / 4;
    this.leaves[1].position.z = z - MC.d / 4 + (MC.d / 2) * d;
    this.roof.scale.x = 1 - 0.86 * d;
    // ayaklar: açıkken 6 mm dışarıda, sıkınca parçaya değer
    for (const j of this.jaws) j.position.x = P.r + 0.012 + 0.006 * (1 - this.clampK);
    // iş mili ve takım
    this.spin += ((this.cutting ? 26 : 0) - this.spin) * Math.min(1, dt * 3);
    if (this.spin > 0.2) this.chuck.rotation.y += this.spin * dt;
    this.headK = approach(this.headK, this.cutting, dt, 0.8);
    const part = this.cur;
    if (this.cutting && part && this.headK >= 1) {
      this.prog = Math.min(1, this.prog + dt / MACHINE_T);
      const N = 4, u = this.prog * N, n = Math.min(N - 1, Math.floor(u)), f = Math.min(1, (u - n) / 0.85), r = P.r + (P.r1 - P.r) * ((n + 1) / N), len = P.h - P.low;
      this.headR = r;
      this.headY = P.h - len * f;
      part.top.scale.x = part.top.scale.z = (P.r + (P.r1 - P.r) * ((n + f) / N)) / P.r;
      if (this.prog > 0.93) part.det.visible = true;
      for (let i = 0; i < 2; i++) {
        const q = this.cv[(Math.random() * this.cv.length) | 0];
        q.p.set(MC.x + r, SEAT + this.headY, MC.z);
        q.v.set(0.1 + Math.random() * 0.25, 0.1 + Math.random() * 0.35, (Math.random() - 0.3) * 0.5);
      }
    }
    const h = smooth(this.headK);
    this.head.position.set(MC.x + 0.085 + (this.headR - 0.085) * h, SEAT + 0.12 + (this.headY - 0.12 - 0.0145) * h, MC.z);
    const a = this.chips.geometry.getAttribute("position");
    this.cv.forEach((q, i) => { if (q.p.y > T + 0.022) { q.v.y -= 3 * dt; q.p.addScaledVector(q.v, dt); q.p.x = Math.min(MC.x + 0.105, q.p.x); q.p.z = Math.min(MC.z + 0.125, Math.max(MC.z - 0.125, q.p.z)); } a.setXYZ(i, q.p.x, q.p.y, q.p.z); });
    a.needsUpdate = true;
    // lambalar, ledler, ekran
    const F = this.sig.has("Machine Fault"), on = [this.sig.has("Machining Active"), !F && !this.sig.has("Machining Active"), F && Math.sin(this.c.t * 10) > 0];
    this.lamps.forEach((m, i) => (m.emissiveIntensity = on[i] ? 2 : 0.03));
    this.leds.forEach((m, i) => (m.emissiveIntensity = this.sig.has(SIG[i]) ? (this.hot === SIG[i] && this.hotT > 0 ? 3 : 1.4) : 0.02));
    const key = `${this.state}|${Math.round(this.prog * 50)}`;
    if (key !== this.drawn) {
      this.drawn = key;
      const g = this.scr;
      g.fillStyle = F ? "#3a0a08" : "#06141c"; g.fillRect(0, 0, 200, 260);
      g.fillStyle = "#7fd8e6"; g.font = "600 22px Segoe UI, sans-serif"; g.fillText("CNC-1", 14, 34);
      g.fillStyle = F ? "#ff7a6a" : "#f2fbff"; g.font = "700 23px Segoe UI, sans-serif"; g.fillText(this.state, 14, 90, 176);
      g.fillStyle = "#17323d"; g.fillRect(14, 120, 172, 20);
      g.fillStyle = "#4fd8ea"; g.fillRect(14, 120, 172 * this.prog, 20);
      g.fillStyle = "#8fb3bf"; g.font = "500 20px Segoe UI, sans-serif"; g.fillText(`Parça ${this.made}`, 14, 180);
      this.tex.needsUpdate = true;
    }
  }
  override drawCam(q: CanvasRenderingContext2D, k: number): void {
    if (this.c.active < 0 || this.cur) return;
    q.font = `600 ${11 / k}px Inter, Segoe UI, sans-serif`;
    q.lineWidth = 1.6 / k;
    this.blobs.forEach(({ b }, i) => { q.strokeStyle = q.fillStyle = i ? "#7fe0ff" : "#7fffb0"; q.strokeRect(b.minU - 2, b.minV - 2, b.maxU - b.minU + 4, b.maxV - b.minV + 4); q.fillText(i ? "Ham" : "Ham · seçili", b.minU, b.minV - 6); });
  }
}
