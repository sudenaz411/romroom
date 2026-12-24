import { BufferGeometry, Color, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Vector3, type Object3D, type Sprite } from "three";
import { LIB_ERR, type LibProc, type LibSkill } from "../content";
import { RULE_ERR, RULES, type ExtProc } from "../content-lib";
import { rng, wrapPi } from "../ai/arm";
import type { Vision } from "../ai/vision";
import { tagSprite } from "../exhibits/common";
import type { LibCell, Validation } from "./cell";

// Kütüphane hücresine takılan proses modülü: kendi düzeneğini kurar, kendi becerilerini uygular.
// Robot, tepe kamerası, çizici, iş akışı döngüsü ve arayüz ortak hücreden (LibCell) gelir.
export type Res = "ok" | "fail" | "end";
export const LIB_STATE = { saved: false }; // öğrenilen Cable Insertion becerisi kütüphanede kayıtlı mı
export const PRE = 0.016; // parmak ön açma payı

export abstract class Demo {
  readonly group = new Group(); // düzenek ve parçalar
  readonly marks = new Group(); // çizgi ve etiketler (kamera görüntüsüne girmez)
  cycles = 12;
  dirty = false; // yarıda kaldı: sonraki çalıştırmada hücre sıfırlanır
  camLabel = "Tepe kamerası";
  big = false; // kamera görüntüsü büyük gösterilsin
  protected rnd = rng(11);
  private tags = new Map<string, Sprite>();
  constructor(protected c: LibCell) { this.group.visible = false; }

  abstract readonly proc: LibProc;
  run?(): Promise<void>; // beceri akışı yerine kendi çevrimi (saha ekipmanları)
  abstract clear(): void; // parçaları sahneden kaldır (tutucudaki dahil)
  abstract reset(seed: number): void;
  abstract exec(s: LibSkill, last: boolean): Promise<Res>;
  abstract summary(): string;
  abstract stats(): string;
  abstract panel(): string;
  abstract focus(s: LibSkill | null): void;
  abstract act(key: string): string;
  get cam(): Vision { return this.c.vision; }
  clearPos(): Vector3 { return new Vector3(0.3, 0.8 + 0.36, -0.12); }
  async prepare(): Promise<void> {}
  async cycleStart(): Promise<void> {}
  async recover(): Promise<void> {}
  update(_dt: number): void {}
  drawCam(_g: CanvasRenderingContext2D, _k: number): void {}

  // ---------- kısayollar ----------
  protected get arm() { return this.c.arm; }
  protected say(s: string): void { this.c.now = s; }
  protected use(...k: string[]): void { this.c.algos = k; }
  protected sleep(s: number): Promise<void> { return this.arm.sleep(s); }
  protected get stop(): boolean { return this.c.stopReq; }
  protected wrist(q: number[], a: number): number[] { return this.arm.turnWrist(q, wrapPi(a - this.arm.closeAngle(q))); }
  protected natural(p: Vector3): number { return this.arm.closeAngle(this.arm.ik("ref", p, this.arm.q, 80)); }
  protected async home(): Promise<void> { await this.arm.moveJ(this.c.qClear); }

  // yaklaş → in → parmakları kapat → denetle → kaldır. Parça parmakların arasında değilse false (kavrama kaçtı).
  protected async grab(o: Object3D, p: Vector3, a: number, w: number, up: number, before?: () => Promise<void>, full = false): Promise<boolean> {
    const A = this.arm, W = (q: number[]) => (full ? this.wrist(q, a) : A.withWrist(q, a)); // full: 180° ters kavrama kabul edilmez
    const qUp = W(A.ik("ust", p.clone().setY(p.y + up), A.q)), qDn = W(A.ik("in", p, qUp));
    this.c.drawPath([A.q, qUp, qDn, qUp]);
    await Promise.all([A.grip(Math.min(A.maxOpen, w + PRE), 0.3), A.moveJ(qUp)]);
    await A.moveJ(qDn, 0.8);
    const tcp = A.tcp(), hit = o.getWorldPosition(new Vector3()).setY(tcp.y).distanceTo(tcp) < 0.012;
    this.c.robot.grip = A.gripFor(hit ? w : 0.002);
    await this.sleep(0.5);
    if (hit) { this.c.robot.tool0.attach(o); if (before) await before(); }
    else await A.grip(A.maxOpen, 0.3);
    await A.moveJ(qUp, 1);
    return hit;
  }
  // tutulan parçayı p noktasına indir (p: tutucu uç noktası), bırak, çekil
  protected async put(o: Object3D, p: Vector3, up: number, a?: number, before?: () => Promise<void>, v = 0.7): Promise<void> {
    const A = this.arm;
    let qUp = A.ik("ust", p.clone().setY(p.y + up), A.q);
    if (a !== undefined) qUp = A.withWrist(qUp, a);
    let qDn = A.ik("in", p, qUp);
    if (a !== undefined) qDn = A.withWrist(qDn, a);
    this.c.drawPath([A.q, qUp, qDn]);
    await A.moveJ(qUp);
    await A.moveJ(qDn, v);
    if (before) await before();
    this.drop(o);
    await A.grip(A.maxOpen, 0.4);
    await A.moveJ(qUp, 1);
  }
  // sahneye geri bağla, dik dursun
  protected drop(o: Object3D): void {
    const ry = this.yaw(o);
    this.group.attach(o);
    o.rotation.set(0, ry, 0);
  }
  protected yaw(o: Object3D): number {
    o.updateWorldMatrix(true, false);
    const z = new Vector3(0, 0, 1).transformDirection(o.matrixWorld);
    return Math.atan2(z.x, z.z);
  }

  // ---------- katman ----------
  protected line(key: string, segs: Vector3[], color: string | number, pairs = false): void {
    this.unline(key);
    const pts = pairs ? segs : segs.flatMap((p, i) => (i ? [segs[i - 1], p] : []));
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pts.flatMap((p) => [p.x, p.y, p.z]), 3));
    const m = new LineSegments(g, new LineBasicMaterial({ color: new Color(color), depthTest: false, transparent: true, opacity: 0.95 }));
    m.name = key;
    m.renderOrder = 32;
    m.frustumCulled = false;
    this.marks.add(m);
  }
  protected unline(prefix: string): void {
    for (const o of this.marks.children.filter((q) => q.name.startsWith(prefix))) {
      o.removeFromParent();
      if (o instanceof LineSegments) { o.geometry.dispose(); (o.material as LineBasicMaterial).dispose(); }
    }
  }
  protected circle(key: string, c: Vector3, r: number, color: string, n = 40): void {
    this.line(key, Array.from({ length: n + 1 }, (_, k) => new Vector3(c.x + Math.sin((k / n) * 6.2832) * r, c.y, c.z + Math.cos((k / n) * 6.2832) * r)), color);
  }
  protected rect(key: string, c: Vector3, l: number, w: number, a: number, color: string): void {
    const u = new Vector3(Math.sin(a), 0, Math.cos(a)), v = new Vector3(u.z, 0, -u.x);
    this.line(key, [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 1]].map(([i, j]) => c.clone().addScaledVector(u, (i * l) / 2).addScaledVector(v, (j * w) / 2)), color);
  }
  protected tag(key: string, text: string, p: Vector3, color = "#4fd8ea"): Sprite {
    this.untag(key);
    const s = tagSprite(text, color, true);
    s.position.copy(p);
    s.scale.multiplyScalar(0.72);
    s.material.opacity = 1;
    s.visible = true;
    s.renderOrder = 40;
    this.tags.set(key, s);
    this.marks.add(s);
    return s;
  }
  protected untag(prefix = ""): void {
    for (const [k, s] of this.tags) if (k.startsWith(prefix)) { s.removeFromParent(); s.material.map?.dispose(); s.material.dispose(); this.tags.delete(k); }
  }
  protected clearMarks(): void { this.untag(); this.unline(""); }
}

// Akış doğrulaması: her becerinin ön koşulu önceki adımlardan sağlanıyor mu
export function validateExt(proc: ExtProc, flow: LibSkill[]): Validation {
  const step: (string | null)[] = flow.map(() => null), general: string[] = [];
  if (!flow.length) return { step, general: [LIB_ERR.empty] };
  const F = new Set<string>();
  if (proc === "learning" && !flow.includes("pick")) F.add("held"); // konnektör baştan tutucuda
  if (proc === "learning" && LIB_STATE.saved) F.add("saved").add("policy");
  if (proc === "tending" && !flow.includes("load")) F.add("mc"); // makine parçayı kendi üretir
  flow.forEach((s, i) => {
    const r = RULES[proc][s];
    if (!r) { step[i] = RULE_ERR.none; return; }
    for (const n of r.need ?? []) if (n[0] === "!" ? F.has(n.slice(1)) : !F.has(n)) { step[i] = RULE_ERR[n] ?? n; break; }
    r.drop?.forEach((d) => F.delete(d));
    r.give?.forEach((g) => F.add(g));
  });
  if (proc === "tending" && F.has("mc")) general.push(RULE_ERR.endMc);
  if (proc !== "learning" && F.has("held")) general.push(RULE_ERR.endHeld);
  if (proc === "learning" && flow.includes("pick") && F.has("held")) general.push(RULE_ERR.endHeld);
  if (F.has("plat")) general.push(RULE_ERR.endPlat);
  if (proc !== "learning" && !F.has("out") && !general.length) general.push("Akış hiçbir parçayı sonuca ulaştırmıyor.");
  return { step, general };
}
export const supports = (proc: LibProc, s: LibSkill): boolean =>
  proc === "field" ? false : proc in RULES ? !!RULES[proc as ExtProc][s] : proc === "assembly" ? ["recognize", "locate", "pick", "align", "insert"].includes(s)
    : proc === "sorting" ? ["recognize", "locate", "pick", "sort", "place"].includes(s) : ["recognize", "locate", "pick", "align", "place", "test", "sort"].includes(s);
