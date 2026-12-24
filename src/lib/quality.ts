import {
  CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path, PerspectiveCamera,
  PlaneGeometry, Shape, SRGBColorSpace, TorusGeometry, Vector3,
} from "three";
import type { LibSkill } from "../content";
import { rng } from "../ai/arm";
import { Vision } from "../ai/vision";
import { std } from "../exhibits/common";
import { IMG_H, IMG_W, type LibCell } from "./cell";
import { Demo, type Res } from "./demo";
import { brightBlobs, drawPlate, fitCircle, Gray, hough, ocr, PATCH, PatchBank, patches, PLATE, plateAngle, type Circle } from "./metrology";
import { ALU, bar, box, label, T, tray } from "./props";

// Akıllı kalite kontrol: flanşlar tepsiden denetim platformuna gelir, dar açılı denetim kamerası görüntüsünde
// gerçekten ölçülür, okunur ve normal örneklerle karşılaştırılır; sonuç PASS / FAIL kutusunu belirler.
const F = { R: 0.034, h: 0.01, hub: 0.013, hubH: 0.016, bore: 0.006, bolt: 0.027, hole: 0.003, n: 6, rS: 0.0187 };
const TRAY = { x: -0.14, z: 0.09, w: 0.29, d: 0.2, h: 0.035, t: 0.005 };
const PLAT = { x: 0.15, z: 0.08, h: 0.03, r: 0.047 };
const BIN = { pass: { x: 0.43, z: -0.12 }, fail: { x: 0.43, z: 0.12 }, w: 0.12, d: 0.21, h: 0.05 };
const ICAM = { y: T + 0.86, w: 0.11 };
const SPEC = { d: 68, bore: 12, boreTol: 0.4, holes: 6 };
type Kind = "good" | "scratch" | "hole" | "diam" | "worn" | "format";
type Part = { o: Group; kind: Kind; state: "src" | "plat" | "done" };
type Row = { name: string; val: string; ok: boolean };

function flange(kind: Kind, serial: string): Group {
  const g = new Group(), R = kind === "diam" ? 0.0325 : F.R;
  const metal = std(0x8f979c, 0.55, 0.35);
  const sh = new Shape();
  sh.absarc(0, 0, R, 0, Math.PI * 2);
  for (let k = 0; k < F.n; k++) {
    if (kind === "hole" && k === 2) continue;
    // yerel +z plakanın yönü; delikler plakadan 30° kaçık
    const a = ((k + 0.5) / F.n) * 2 * Math.PI, p = new Path();
    p.absarc(Math.sin(a) * F.bolt, -Math.cos(a) * F.bolt, F.hole, 0, Math.PI * 2, true);
    sh.holes.push(p);
  }
  const geo = new ExtrudeGeometry(sh, { depth: F.h, bevelEnabled: false, curveSegments: 72 }).rotateX(-Math.PI / 2);
  const disc = new Mesh(geo, metal);
  disc.castShadow = disc.receiveShadow = true;
  const hs = new Shape();
  hs.absarc(0, 0, F.hub, 0, Math.PI * 2);
  const hb = new Path();
  hb.absarc(0, 0, F.bore, 0, Math.PI * 2, true);
  hs.holes.push(hb);
  const hub = new Mesh(new ExtrudeGeometry(hs, { depth: F.hubH, bevelEnabled: false, curveSegments: 48 }).rotateX(-Math.PI / 2), metal);
  hub.position.y = F.h;
  const dark = std(0x0c0e10, 0.95, 0);
  const deep = new Mesh(new CylinderGeometry(F.bore, F.bore, 0.0005, 32), dark);
  deep.position.y = F.h + 0.0004;
  // deliklerin dibi: denetim kamerası koyu görür
  const under = new Mesh(new CylinderGeometry(R - 0.002, R - 0.002, 0.0006, 48), dark);
  under.position.y = 0.0004;
  const cv = document.createElement("canvas");
  drawPlate(cv, serial, kind === "worn");
  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  const plate = new Mesh(new PlaneGeometry(PLATE.w / 1000, PLATE.h / 1000), new MeshStandardMaterial({ map: tex, roughness: 0.9, metalness: 0 }));
  plate.rotation.x = -Math.PI / 2;
  plate.position.set(0, F.h + 0.0004, F.rS);
  g.add(disc, hub, deep, under, plate);
  if (kind === "scratch") for (const [a, r, len, tilt] of [[2.09, 0.0225, 0.018, 0.7], [3.14, 0.022, 0.011, 0.5]]) {
    const s = new Mesh(new PlaneGeometry(0.0008, len), std(0x3a3d40, 0.9, 0));
    s.rotation.set(-Math.PI / 2, 0, a + tilt);
    s.position.set(Math.sin(a) * r, F.h + 0.0003, Math.cos(a) * r);
    g.add(s);
  }
  return g;
}

export class QualityDemo extends Demo {
  readonly proc = "quality" as const;
  private icam = new PerspectiveCamera((2 * Math.atan((ICAM.w * IMG_H) / IMG_W / 2 / (ICAM.y - T - PLAT.h - F.h)) * 180) / Math.PI, IMG_W / IMG_H, 0.2, 1.5);
  private iv: Vision | null = null;
  private onPlat = false; // denetim kamerası gösteriliyor
  private parts: Part[] = [];
  private cur: Part | null = null;
  private src: { p: Vector3; box: [number, number, number, number]; d: number }[] = [];
  private bank: PatchBank | null = null;
  private g: Gray | null = null;
  private thr = 100; // metal / zemin ara parlaklığı (görüntüden)
  private body: Circle | null = null;
  private boreC: Circle | null = null;
  private ang = 0;
  private px = 0.17; // mm / piksel
  private holesF: { u: number; v: number; ok: boolean }[] = [];
  private bad: { u: number; v: number }[] = [];
  private rows: Row[] = [];
  private verdict: boolean | null = null;
  private showR = 0; // görüntüde çizilen aşama
  private tol = 0.5;
  private count = { pass: 0, fail: 0 };
  private serial = "";
  private platP: Vector3 | null = null;

  constructor(c: LibCell) {
    super(c);
    const G = this.group, t = tray(TRAY.w, TRAY.d, TRAY.h, TRAY.t, std(0x181b1d, 0.92, 0));
    t.position.set(TRAY.x, T, TRAY.z);
    const tl = label(["GİRİŞ", "flanş F-68"], "#2a2e31", 0.075, 0.026, "#cfd6da");
    tl.position.set(TRAY.x, T + 0.018, TRAY.z + TRAY.d / 2 + 0.004);
    G.add(t, tl);
    // denetim platformu: mat siyah tabla, alüminyum ayak
    const cyl = (r: number, h: number, m: MeshStandardMaterial, x: number, y: number, z: number) => { const q = new Mesh(new CylinderGeometry(r, r, h, 48), m); q.position.set(x, y, z); q.castShadow = q.receiveShadow = true; return q; };
    G.add(cyl(0.03, PLAT.h - 0.008, ALU, PLAT.x, T + (PLAT.h - 0.008) / 2, PLAT.z), cyl(PLAT.r, 0.008, std(0x0c0e0f, 0.97, 0), PLAT.x, T + PLAT.h - 0.004, PLAT.z), cyl(0.05, 0.004, ALU, PLAT.x, T + PLAT.h - 0.01, PLAT.z));
    const pl = label(["DENETİM"], "#14324f", 0.06, 0.018);
    pl.position.set(PLAT.x, T + 0.011, PLAT.z + 0.0515);
    G.add(pl);
    // denetim kamerası ve büyük halka ışık (köprüden sarkar)
    G.add(bar(new Vector3(PLAT.x, T + 1.11, PLAT.z), new Vector3(PLAT.x, ICAM.y + 0.09, PLAT.z)));
    G.add(box(0.06, 0.09, 0.06, std(0xd8a21c, 0.45, 0.25), PLAT.x, ICAM.y + 0.05, PLAT.z), cyl(0.022, 0.05, std(0x0a0c0e, 0.25, 0.6), PLAT.x, ICAM.y - 0.018, PLAT.z));
    const ringH = new Mesh(new TorusGeometry(0.075, 0.012, 12, 56), std(0x1a1d20, 0.5, 0.4)), ringL = new Mesh(new TorusGeometry(0.075, 0.008, 10, 56), new MeshBasicMaterial({ color: 0xffffff }));
    for (const r of [ringH, ringL]) r.rotation.x = Math.PI / 2;
    ringH.position.set(PLAT.x, ICAM.y - 0.05, PLAT.z);
    ringL.position.set(PLAT.x, ICAM.y - 0.056, PLAT.z);
    G.add(ringH, ringL, box(0.006, 0.09, 0.006, ALU, PLAT.x - 0.06, ICAM.y, PLAT.z), box(0.006, 0.09, 0.006, ALU, PLAT.x + 0.06, ICAM.y, PLAT.z), box(0.13, 0.006, 0.012, ALU, PLAT.x, ICAM.y + 0.044, PLAT.z));
    for (const [b, txt, col, hex] of [[BIN.pass, "PASS", "#1f9a4c", 0x2f7d4a], [BIN.fail, "FAIL", "#c8322a", 0x9a3a30]] as const) {
      const q = tray(BIN.w, BIN.d, BIN.h, 0.005, std(hex, 0.55, 0.02));
      q.position.set(b.x, T, b.z);
      const l = label([txt], col, 0.08, 0.034);
      l.position.set(b.x, T + 0.028, b.z + BIN.d / 2 + 0.004);
      G.add(q, l);
    }
    this.icam.position.set(PLAT.x, ICAM.y, PLAT.z);
    this.icam.rotation.set(-Math.PI / 2, 0, 0);
    G.add(this.icam);
  }
  override get cam(): Vision { return this.onPlat && this.iv ? this.iv : this.c.vision; }
  override clearPos(): Vector3 { return new Vector3(0.33, T + 0.4, -0.2); }

  clear(): void { for (const p of this.parts) p.o.removeFromParent(); this.parts = []; this.cur = null; this.clearMarks(); }
  private wipe(): void { this.body = this.boreC = null; this.holesF = []; this.bad = []; this.rows = []; this.verdict = null; this.showR = 0; this.clearMarks(); }
  reset(seed: number): void {
    this.clear();
    this.wipe();
    this.rnd = rng(seed * 13 + 1);
    this.count = { pass: 0, fail: 0 };
    this.onPlat = false;
    this.big = false;
    this.camLabel = "Tepe kamerası";
    this.src = [];
    const x0 = TRAY.x, hx = TRAY.w / 2 - TRAY.t, hz = TRAY.d / 2 - TRAY.t;
    this.c.vision.setRoi([[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([x, z]) => new Vector3(x0 + x, T, TRAY.z + z)));
    const kinds: Kind[] = ["good", "scratch", "hole", "good", "diam", seed % 2 ? "worn" : "format"];
    kinds.forEach((kind, i) => {
      const n = 2041 + ((seed * 7 + i * 13) % 900), o = flange(kind, kind === "format" ? `FX-${n}` : `FL-${n}`);
      this.parts.push({ o, kind, state: "src" });
      this.group.add(o);
    });
    this.scatter();
  }
  private scatter(): void {
    const S = this.parts.filter((p) => p.state === "src");
    S.forEach((p, i) => {
      p.o.position.set(TRAY.x + ((i % 3) - 1) * 0.0885 + (this.rnd() - 0.5) * 0.012, T + TRAY.t, TRAY.z + (i < 3 ? -0.044 : 0.044) + (this.rnd() - 0.5) * 0.008);
      p.o.rotation.set(0, this.rnd() * 6.283, 0);
    });
  }
  act(k: string): string {
    if (k === "tol") { this.tol = this.tol === 0.5 ? 4 : 0.5; return `Müşteri ayarı: dış çap toleransı artık ±${this.tol.toFixed(1)} mm. ${this.tol > 1 ? "Dar çaplı parça da kabul edilir." : "Dar çaplı parça reddedilir."}`; }
    if (this.c.running) return "Önce durdur: tepsi çalışırken değiştirilemez.";
    if (k === "refill") { this.c.resetScene(); return "Tepsiye yeni parçalar kondu."; }
    this.scatter();
    return "Parçalar karıştırıldı. Robot bir sonraki çekimde yeniden algılayacak.";
  }

  // normal örneklerin yama belleği: kusursuz flanş platformda farklı açılarda çekilir (bir kez)
  override async prepare(): Promise<void> {
    if (this.bank) return;
    this.use("patch");
    this.say("Normal ürün örnekleri çekiliyor (6 kusursuz görüntü): kusur denetiminin yama belleği kuruluyor.");
    const o = flange("good", "FL-0000"), sets = [];
    this.group.add(o);
    this.showInspection(true);
    for (let i = 0; i < 6; i++) {
      o.position.set(PLAT.x + (i % 3 - 1) * 0.0007, T + PLAT.h, PLAT.z + (i % 2 - 0.5) * 0.001);
      o.rotation.y = i * 1.03;
      this.shoot();
      if (this.localize()) sets.push(patches(this.g!, this.surface()));
      await this.sleep(0.2);
    }
    o.removeFromParent();
    this.bank = new PatchBank(sets);
    this.wipe();
    this.showInspection(false);
  }
  private showInspection(on: boolean): void {
    if (!this.iv) {
      this.iv = new Vision(this.c.renderer, this.c.scene, this.icam, () => T + PLAT.h + F.h, IMG_W, IMG_H);
      this.iv.roi.fill(1);
      this.iv.roiPx = [];
    }
    this.onPlat = on;
    this.big = on;
    this.camLabel = on ? "Denetim kamerası" : "Tepe kamerası";
  }
  private shoot(): void {
    this.c.scene.updateMatrixWorld(true);
    this.c.flash = 1;
    this.iv!.capture([this.c.overlay]);
    this.g = new Gray(this.iv!.img);
    this.px = this.iv!.toWorld(321, 240).distanceTo(this.iv!.toWorld(320, 240)) * 1000;
  }
  // parça sınırı → çember → yazı plakasıyla açı
  private localize(): boolean {
    const g = this.g!, b = brightBlobs(g, 70, 4000).sort((x, y) => y.n - x.n)[0];
    if (!b) return false;
    const c0 = { u: (b.minU + b.maxU) / 2, v: (b.minV + b.maxV) / 2, r: (b.maxU - b.minU) / 2 };
    const ring = (r: number) => { const a = Array.from({ length: 72 }, (_, k) => g.at(c0.u + Math.cos(k / 11.459) * r, c0.v + Math.sin(k / 11.459) * r)).sort((x, y) => x - y); return a[36]; };
    this.thr = (ring(c0.r - 12) + ring(c0.r + 12)) / 2;
    const f = fitCircle(g, c0, this.thr, c0.r + 12, c0.r - 14);
    if (!f) return false;
    this.body = f.c;
    // şablon eşleştirme: kaba açı yazı plakasından, ince açı delik düzeninin en koyu düştüğü yerden
    const a0 = plateAngle(g, f.c, 17 / this.px, 20.5 / this.px), rb = (F.bolt * 1000) / this.px, rh = (F.hole * 1000) / this.px;
    let best = Infinity;
    for (let d = -0.24; d <= 0.24; d += 0.004) {
      let s = 0;
      for (let k = 0; k < F.n; k++) { const t = a0 + d + ((k + 0.5) / F.n) * 2 * Math.PI, u = f.c.u + Math.cos(t) * rb, v = f.c.v + Math.sin(t) * rb; for (let j = 0; j < 8; j++) s += g.at(u + Math.cos(j * 0.785) * rh * 0.85, v + Math.sin(j * 0.785) * rh * 0.85); }
      if (s < best) { best = s; this.ang = a0 + d; }
    }
    return true;
  }
  private expected(): { u: number; v: number }[] {
    return Array.from({ length: F.n }, (_, k) => { const a = this.ang + ((k + 0.5) / F.n) * 2 * Math.PI, r = (F.bolt * 1000) / this.px; return { u: this.body!.u + Math.cos(a) * r, v: this.body!.v + Math.sin(a) * r }; });
  }
  // yüzey bölgesi: göbek, delikler, yazı ve kenar dışında kalan pikseller
  private surface(): (u: number, v: number) => boolean {
    const b = this.body!, px = this.px, E = this.expected(), ca = Math.cos(this.ang), sa = Math.sin(this.ang);
    return (u, v) => {
      const x = (u - b.u) * px, y = (v - b.v) * px, r = Math.hypot(x, y);
      if (r < 15 || r > b.r * px - 1.4) return false;
      if (E.some((h) => Math.hypot(h.u - u, h.v - v) * px < 4.3)) return false;
      const d = x * ca + y * sa, w = -x * sa + y * ca;
      return !(Math.abs(d - F.rS * 1000) < PLATE.h / 2 + 1.2 && Math.abs(w) < PLATE.w / 2 + 1.2);
    };
  }
  private wp(u: number, v: number): Vector3 { return this.iv!.toWorld(u, v, T + PLAT.h + F.h + 0.001); }

  async exec(s: LibSkill): Promise<Res> {
    switch (s) {
      case "recognize": return this.recognize();
      case "locate": return this.locate();
      case "pick": return this.pick();
      case "place": return this.place();
      case "measure": return this.measure();
      case "holes": return this.holes();
      case "inspect": return this.inspect();
      case "read": return this.read();
      case "classify": return this.classify();
      case "sort": return this.sort();
    }
    return "fail";
  }
  private async recognize(): Promise<Res> {
    this.wipe();
    this.showInspection(false);
    this.use("pattern", "edge");
    this.focus(null);
    await this.home();
    this.c.flash = 1;
    this.c.vision.capture([this.c.overlay]);
    const V = this.c.vision, g = new Gray(V.img), y = T + TRAY.t + F.h;
    this.src = [];
    for (const b of brightBlobs(g, 70, 500, V.roi)) {
      const p = V.toWorld((b.minU + b.maxU) / 2 + 0.5, (b.minV + b.maxV) / 2 + 0.5, y), px = V.toWorld(1, 0, y).distanceTo(V.toWorld(0, 0, y));
      const d = ((b.maxU - b.minU + b.maxV - b.minV) / 2 + 1) * px * 1000;
      if (d > 60 && d < 76 && Math.abs(b.maxU - b.minU - b.maxV + b.minV) < 8) this.src.push({ p, box: [b.minU, b.minV, b.maxU, b.maxV], d });
    }
    if (!this.src.length) { this.say(`Tepsi boş. ${this.summary()}`); return "end"; }
    this.say(`${this.src.length} flanş bulundu: dış sınır yuvarlak, çap yaklaşık 68 mm (şablon F-68).`);
    this.src.forEach((q, i) => this.rect(`src${i}`, q.p.clone().setY(y + 0.018), 0.072, 0.072, 0, "#7fe0ff"));
    await this.sleep(1.1);
    return "ok";
  }
  private async locate(): Promise<Res> {
    this.use("pattern", "edge");
    this.src.sort((a, b) => Math.round((a.p.z - b.p.z) / 0.05) || a.p.x - b.p.x);
    const t = this.src[0];
    this.circle("src-t", t.p.clone().setY(t.p.y + 0.018), 0.035, "#7fffb0");
    this.say(`Sıradaki flanşın merkezi: x ${(t.p.x * 1000).toFixed(0)} · z ${(t.p.z * 1000).toFixed(0)} mm (görüntüden).`);
    await this.sleep(0.8);
    return "ok";
  }
  private async pick(): Promise<Res> {
    this.use("grasp", "ik");
    const t = this.src[0], S = this.parts.filter((p) => p.state === "src");
    const part = S.sort((a, b) => a.o.position.distanceTo(t.p) - b.o.position.distanceTo(t.p))[0];
    const p = t.p.clone().setY(T + TRAY.t + F.h + 0.0145);
    this.say("Kavrama: göbek Ø26 mm. Yüzeye ve kenara dokunmaz, denetlenecek alan çizilmez.");
    if (!(await this.grab(part.o, p, this.natural(p.clone().setY(p.y + 0.1)), F.hub * 2, 0.12))) { this.say("Kavrama kaçtı, yeniden bakılacak."); return "fail"; }
    this.cur = part;
    this.clearMarks();
    return "ok";
  }
  private async place(): Promise<Res> {
    const o = this.cur!;
    this.use("ik");
    this.say("Parça denetim kamerasının altına konuyor.");
    this.wipe();
    const up = this.arm.tcp().y - o.o.getWorldPosition(new Vector3()).y;
    await this.put(o.o, new Vector3(PLAT.x, T + PLAT.h + up + 0.0005, PLAT.z), 0.12);
    o.state = "plat";
    await this.home();
    // 1) konumlama + 2) şablon eşleştirme
    this.showInspection(true);
    this.c.path.visible = false;
    this.focus("inspect");
    this.use("edge", "pattern");
    await this.sleep(0.4);
    this.shoot();
    if (!this.localize()) { this.say("Denetim kamerasında parça bulunamadı."); return "fail"; }
    const b = this.body!;
    this.showR = 1;
    this.platP = this.wp(b.u, b.v);
    this.rect("box", this.platP.clone().setY(this.platP.y + 0.002), 0.074, 0.074, 0, "#7fe0ff");
    this.tag("t1", "Flanş F-68", this.platP.clone().add(new Vector3(0, 0.075, 0)), "#7fe0ff");
    this.say(`Konumlama: parça bulundu, merkez kaçıklığı ${(Math.hypot(b.u - 320, b.v - 240) * this.px).toFixed(1)} mm.`);
    await this.sleep(1);
    this.showR = 2;
    this.use("pattern");
    this.say(`Şablon eşleşti: flanş F-68, açı ${(((this.ang * 180) / Math.PI + 270) % 360).toFixed(0)}°. Beklenen 6 delik ve yazı yeri işaretlendi.`);
    await this.sleep(1);
    return "ok";
  }
  private add(name: string, val: string, ok: boolean): void { this.rows.push({ name, val, ok }); }
  private async measure(): Promise<Res> {
    this.use("edge");
    const b = this.body!, y = T + PLAT.h + F.h + 0.002, d = 2 * b.r * this.px, okD = Math.abs(d - SPEC.d) <= this.tol;
    this.showR = Math.max(3, this.showR);
    const R = b.r * this.px / 1000, c = this.platP!.clone().setY(y);
    this.line("dia", [c.clone().add(new Vector3(-R, 0, 0)), c.clone().add(new Vector3(R, 0, 0))], okD ? "#7fffb0" : "#ff5a4a");
    for (const s of [-1, 1]) this.line(`dia${s}`, [c.clone().add(new Vector3(s * R, 0, -0.008)), c.clone().add(new Vector3(s * R, 0, 0.008))], okD ? "#7fffb0" : "#ff5a4a");
    this.circle("edge", c, R, "#ffd86a", 72);
    this.tag("dim", `Ø ${d.toFixed(1)} mm`, c.clone().add(new Vector3(0.07, 0.03, 0)), okD ? "#7fffb0" : "#ff5a4a");
    this.add("Dış çap", `${d.toFixed(2)} mm (68.0 ±${this.tol.toFixed(1)})`, okD);
    this.say(`Dış çap ${d.toFixed(2)} mm: ${okD ? "tolerans içinde" : "TOLERANS DIŞI"}. Kenar alt piksel bulundu, çember oturtuldu.`);
    await this.sleep(1.2);
    // orta delik göbeğin üstünde: ölçek o yüksekliğe göre
    const px = (this.px * (ICAM.y - (T + PLAT.h + F.h + F.hubH))) / (ICAM.y - (T + PLAT.h + F.h)), r0 = (F.bore * 1000) / px;
    const f = fitCircle(this.g!, b, this.thr, r0 * 0.4, r0 * 1.6);
    if (f) {
      this.boreC = f.c;
      const q = 2 * f.c.r * px, ok = Math.abs(q - SPEC.bore) <= SPEC.boreTol;
      this.add("Orta delik", `${q.toFixed(2)} mm (12.0 ±${SPEC.boreTol})`, ok);
      this.say(`Orta delik ${q.toFixed(2)} mm: ${ok ? "tolerans içinde" : "TOLERANS DIŞI"}.`);
    } else { this.add("Orta delik", "ölçülemedi", false); this.say("Orta delik ölçülemedi."); }
    await this.sleep(1);
    return "ok";
  }
  private async holes(): Promise<Res> {
    this.use("hough", "pattern");
    const px = this.px, b = this.body!, H = hough(this.g!, b, (F.bolt * 1000 - 2) / px, (F.bolt * 1000 + 2) / px, (F.hole * 1000) / px);
    this.holesF = this.expected().map((e) => { const h = H.find((q) => Math.hypot(q.u - e.u, q.v - e.v) * px < 2.2); return { u: h?.u ?? e.u, v: h?.v ?? e.v, ok: !!h }; });
    this.showR = Math.max(4, this.showR);
    const n = this.holesF.filter((h) => h.ok).length, ok = n === SPEC.holes;
    this.holesF.forEach((h, i) => this.circle(`h${i}`, this.wp(h.u, h.v), h.ok ? 0.0036 : 0.005, h.ok ? "#7fffb0" : "#ff5a4a", 24));
    const miss = this.holesF.find((h) => !h.ok);
    if (miss) this.tag("hm", "Eksik delik", this.wp(miss.u, miss.v).add(new Vector3(0, 0.045, 0)), "#ff5a4a");
    this.add("Delikler", `${n} / ${SPEC.holes}`, ok);
    this.say(ok ? "Hough dönüşümü 6 deliğin 6'sını beklenen yerde buldu." : `${SPEC.holes - n} delik eksik: şablonun beklediği yerde delik bulunamadı.`);
    await this.sleep(1.3);
    return "ok";
  }
  private async inspect(): Promise<Res> {
    this.use("patch");
    const P = patches(this.g!, this.surface()), B = this.bank!;
    let max = 0;
    this.bad = [];
    for (const [k, p] of P) { const d = B.dist(k, p); if (d === Infinity) continue; max = Math.max(max, d / B.thr); if (d > B.thr) this.bad.push({ u: p.u, v: p.v }); }
    const ok = this.bad.length < 2;
    if (ok) this.bad = [];
    this.showR = Math.max(5, this.showR);
    if (!ok) {
      const h = (PATCH / 2 + 1) * this.px / 1000;
      this.bad.forEach((q, i) => this.rect(`bad${i}`, this.wp(q.u + PATCH / 2, q.v + PATCH / 2), 2 * h, 2 * h, 0, "#ff3a2a"));
      const m = this.bad[this.bad.length >> 1];
      this.tag("bt", "Yüzey kusuru", this.wp(m.u, m.v).add(new Vector3(-0.03, 0.05, 0)), "#ff5a4a");
    }
    this.add("Yüzey", `anomali ${max.toFixed(2)} (sınır 1.00)`, ok);
    this.say(ok ? `${P.size} yama ${B.size} normal yamayla karşılaştırıldı: yüzey normal.` : `${this.bad.length} yama normal örneklere benzemiyor (puan ${max.toFixed(1)}): kusurlu bölge kırmızı.`);
    await this.sleep(1.4);
    return "ok";
  }
  private async read(): Promise<Res> {
    this.use("ocr");
    const r = ocr(this.g!, this.body!, this.ang, F.rS * 1000, this.px), readable = r.conf > 0.72 && !r.text.includes("?"), ok = readable && /^FL-\d{4}$/.test(r.text);
    this.serial = r.text;
    this.showR = Math.max(6, this.showR);
    const a = this.ang, rr = (F.rS * 1000) / this.px, p = this.wp(this.body!.u + Math.cos(a) * rr, this.body!.v + Math.sin(a) * rr);
    this.rect("ocr", p, PLATE.h / 1000 + 0.002, PLATE.w / 1000 + 0.002, Math.atan2(Math.cos(a), Math.sin(a)), ok ? "#7fffb0" : "#ff5a4a");
    this.tag("ot", readable ? r.text : "Okunamadı", p.clone().add(new Vector3(0.02, 0.055, 0.02)), ok ? "#7fffb0" : "#ff5a4a");
    this.add("Seri no", readable ? `${r.text}${ok ? "" : " (biçim FL-0000 değil)"}` : `okunamadı (${r.text})`, ok);
    this.say(ok ? `Okunan: ${r.text}, güven %${(r.conf * 100).toFixed(0)}. Biçim kuralına uyuyor.` : readable ? `Okunan: ${r.text}. Beklenen biçim FL-0000: seri numarası yanlış.` : `Yazı güvenle okunamadı (güven %${(Math.max(0, r.conf) * 100).toFixed(0)}).`);
    await this.sleep(1.3);
    return "ok";
  }
  private decide(): void {
    this.use("rules");
    this.verdict = this.rows.every((r) => r.ok);
    this.showR = 7;
    this.untag();
    this.tag("res", this.verdict ? "PASS" : "FAIL", this.platP!.clone().add(new Vector3(0, 0.08, 0)), this.verdict ? "#3dff7a" : "#ff3a2a");
  }
  private async classify(): Promise<Res> {
    this.decide();
    const bad = this.rows.filter((r) => !r.ok).map((r) => r.name.toLowerCase()), off = (["measure", "holes", "inspect", "read"] as LibSkill[]).filter((s) => !this.c.flow.includes(s)).length;
    this.say(`${this.verdict ? "PASS: seçilen bütün denetimler geçti" : `FAIL: ${bad.join(", ")} uygun değil`}.${off ? ` Akışta olmayan ${off} denetim karara katılmadı.` : ""}`);
    await this.sleep(1.3);
    return "ok";
  }
  private async sort(): Promise<Res> {
    if (this.verdict === null) { this.decide(); await this.sleep(0.8); }
    const o = this.cur!, ok = this.verdict!, b = ok ? BIN.pass : BIN.fail;
    this.use("rules", "ik", "grasp");
    this.focus(null);
    this.unline("");
    const p = this.platP!.clone().setY(T + PLAT.h + F.h + 0.0145);
    this.say(`Kural: ${ok ? "PASS → yeşil" : "FAIL → kırmızı"} kutu.`);
    if (!(await this.grab(o.o, p, this.natural(p.clone().setY(p.y + 0.1)), F.hub * 2, 0.12))) { this.say("Platformdan kavrama kaçtı."); return "fail"; }
    this.showInspection(false);
    const n = ok ? this.count.pass++ : this.count.fail++;
    const up = this.arm.tcp().y - o.o.getWorldPosition(new Vector3()).y;
    await this.put(o.o, new Vector3(b.x, T + 0.006 + (n >> 1) * 0.0265 + up, b.z + (n % 2 ? 0.05 : -0.05)), 0.14, 0);
    o.state = "done";
    this.cur = null;
    this.untag();
    if (ok) this.c.stats.ok++; else this.c.stats.nok++;
    this.say(`Parça ${ok ? "PASS" : "FAIL"} kutusunda.`);
    return "ok";
  }
  override async recover(): Promise<void> {
    if (this.cur) { this.drop(this.cur.o); this.cur.o.removeFromParent(); this.cur.state = "done"; this.cur = null; this.say("Parça hücreden çıkarıldı, sıradakine geçiliyor."); }
    this.wipe();
    this.showInspection(false);
    await this.arm.grip(this.arm.maxOpen, 0.2);
    await this.home();
  }
  summary(): string { return `Bitti: ${this.count.pass + this.count.fail} parça denetlendi · PASS ${this.count.pass} · FAIL ${this.count.fail}.`; }
  stats(): string { return `Denetlenen: ${this.count.pass + this.count.fail} · PASS ${this.count.pass} · FAIL ${this.count.fail}`; }
  panel(): string {
    const st = ["Konumlama", "Şablon", "Ölçüm", "Delikler", "Kusur", "OCR", "Karar"].map((s, i) => `<i class="${this.showR === i + 1 ? "on" : this.showR > i + 1 ? "past" : ""}">${s}</i>`).join("");
    const rows = this.rows.map((r) => `<tr class="${r.ok ? "y" : "n"}"><td>${r.name}</td><td>${r.val}</td><td>${r.ok ? "✓" : "✕"}</td></tr>`).join("");
    return `<h3>Denetim sonuçları</h3><div class="stg">${st}</div><table>${rows || "<tr><td>Parça bekleniyor</td></tr>"}</table>${this.verdict === null ? "" : `<div class="verdict ${this.verdict ? "y" : "n"}">${this.verdict ? "PASS" : "FAIL"}</div>`}`;
  }
  focus(s: LibSkill | null): void {
    if (!this.c.follow) return;
    if (s && ["measure", "holes", "inspect", "read", "classify"].includes(s)) this.c.flyCam(new Vector3(PLAT.x + 0.02, T + 0.34, PLAT.z + 0.34), new Vector3(PLAT.x - 0.035, T + 0.055, PLAT.z));
    else this.c.flyCam(new Vector3(0.42, T + 0.78, 1.72), new Vector3(0.1, T + 0.2, 0));
  }
  override drawCam(q: CanvasRenderingContext2D, k: number): void {
    const txt = (s: string, u: number, v: number, col: string) => { q.font = `600 ${12 / k}px Inter, Segoe UI, sans-serif`; const w = q.measureText(s).width + 8 / k; q.fillStyle = "rgba(6,28,44,.85)"; q.fillRect(u, v - 13 / k, w, 17 / k); q.fillStyle = col; q.fillText(s, u + 4 / k, v); };
    q.lineWidth = 1.6 / k;
    if (!this.onPlat) {
      if (this.c.active >= 0 && !this.cur) this.src.forEach((s, i) => { q.strokeStyle = i ? "#7fe0ff" : "#7fffb0"; q.strokeRect(s.box[0], s.box[1], s.box[2] - s.box[0], s.box[3] - s.box[1]); });
      return;
    }
    const b = this.body, n = this.showR;
    if (!b || !n) return;
    const G = "#7fffb0", X = "#ff5a4a", row = (s: string) => this.rows.find((r) => r.name === s);
    if (n >= 1) { q.strokeStyle = "#7fe0ff"; q.strokeRect(b.u - b.r - 6, b.v - b.r - 6, 2 * b.r + 12, 2 * b.r + 12); txt("Flanş F-68", b.u + b.r - 70, Math.max(26, b.v - b.r - 14), "#7fe0ff"); }
    if (n === 2) { q.strokeStyle = "#ffd48a"; q.setLineDash([6, 5]); for (const e of this.expected()) { q.beginPath(); q.arc(e.u, e.v, 22, 0, 7); q.stroke(); } q.setLineDash([]); }
    const D = row("Dış çap"), O = row("Orta delik");
    if (D) {
      q.strokeStyle = D.ok ? G : X;
      q.beginPath(); q.arc(b.u, b.v, b.r, 0, 7); q.stroke();
      q.beginPath(); q.moveTo(b.u - b.r, b.v); q.lineTo(b.u + b.r, b.v); q.stroke();
      txt(`Ø ${(2 * b.r * this.px).toFixed(2)}`, b.u + b.r * 0.42, b.v - 8, D.ok ? G : X);
    }
    if (O && this.boreC) { q.strokeStyle = O.ok ? G : X; q.beginPath(); q.arc(this.boreC.u, this.boreC.v, this.boreC.r, 0, 7); q.stroke(); txt(`Ø ${O.val.slice(0, 5)}`, b.u - 34, b.v + 62, O.ok ? G : X); }
    for (const h of this.holesF) { q.strokeStyle = h.ok ? G : X; q.lineWidth = (h.ok ? 1.6 : 3) / k; q.beginPath(); q.arc(h.u, h.v, h.ok ? 20 : 26, 0, 7); q.stroke(); if (!h.ok) txt("eksik", h.u - 20, h.v - 32, X); }
    q.fillStyle = "rgba(255,40,30,.45)";
    for (const p of this.bad) q.fillRect(p.u - 1, p.v - 1, PATCH + 2, PATCH + 2);
    const S = row("Seri no");
    if (S) {
      const r = (F.rS * 1000) / this.px;
      q.save(); q.translate(b.u + Math.cos(this.ang) * r, b.v + Math.sin(this.ang) * r); q.rotate(this.ang - Math.PI / 2); q.strokeStyle = S.ok ? G : X; q.lineWidth = 1.6 / k; q.strokeRect(-54, -18, 108, 36); q.restore();
      txt(`OCR: ${this.serial}`, 10, 470, S.ok ? G : X);
    }
    if (this.verdict !== null) { q.font = `800 ${30 / k}px Inter, Segoe UI, sans-serif`; q.fillStyle = this.verdict ? "#3dff7a" : "#ff3a2a"; q.fillText(this.verdict ? "PASS" : "FAIL", 640 - 84 / k, 470); }
  }
}
