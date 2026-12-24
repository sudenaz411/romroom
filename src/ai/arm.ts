import { Vector3 } from "three";
import { setJoint, solveIK, type RobotModel } from "../exhibits/robot";

// Ortak robot kontrol katmanı (beceri kütüphanesinin alt katmanı): eklem uzayında eşzamanlı hareket,
// tutucu kalibrasyonu ve açıklık kontrolü, ters kinematik, bilek hizalama, yol önizleme.
// Masa istasyonu ve kütüphane hücresi aynı sınıfı kullanır.
export const D2 = Math.PI / 2;
export const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const wrapHalf = (a: number) => { let x = wrapPi(a); if (x > D2) x -= Math.PI; if (x <= -D2) x += Math.PI; return x; };

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Arm {
  t = 0;
  readonly maxOpen: number;
  private waits: { until: () => boolean; res: () => void }[] = [];
  private mv: { q0: number[]; q1: number[]; T: number; k: number } | null = null;
  readonly closeDir = new Vector3(); // parmakların kapanma ekseni (tool0 çerçevesi)
  private gripTab: { w: number; g: number }[] = [];

  constructor(readonly R: RobotModel, private name: string) {
    this.maxOpen = 0.085 * R.scale; // Robotiq 2F-85
    this.calibrate();
  }

  get moving(): boolean { return this.mv !== null; }

  // Tutucu: parmak ucu aralığını açıya göre ölç (gerçekte tutucunun kendi konum geri beslemesi)
  private calibrate(): void {
    const R = this.R;
    const a = R.root.getObjectByName("tip-sol")!, b = R.root.getObjectByName("tip-sag")!;
    const pa = new Vector3(), pb = new Vector3();
    const raw: { d: number; g: number }[] = [];
    R.root.updateMatrixWorld(true);
    for (let g = -0.105; g <= 2.0; g += 0.035) {
      R.grip = g;
      R.tick!(1, 0);
      R.root.updateMatrixWorld(true);
      a.getWorldPosition(pa);
      b.getWorldPosition(pb);
      raw.push({ d: pa.distanceTo(pb), g });
      if (raw.length === 1) {
        const la = R.tool0.worldToLocal(pa.clone()), lb = R.tool0.worldToLocal(pb.clone());
        this.closeDir.copy(lb).sub(la).normalize();
      }
    }
    const pad = raw[0].d - this.maxOpen; // tamamen açıkken parmak iç yüzleri arası = 85 mm × ölçek
    this.gripTab = raw.map((r) => ({ w: r.d - pad, g: r.g }));
    R.grip = this.gripFor(this.maxOpen);
    R.tick!(1, 0);
  }
  gripFor(w: number): number {
    const t = this.gripTab;
    if (w >= t[0].w) return t[0].g;
    for (let i = 1; i < t.length; i++) if (t[i].w <= w) {
      const k = (t[i - 1].w - w) / (t[i - 1].w - t[i].w);
      return t[i - 1].g + (t[i].g - t[i - 1].g) * k;
    }
    return t[t.length - 1].g;
  }
  opening(): number {
    const g = this.R.grip, t = this.gripTab;
    for (let i = 1; i < t.length; i++) if (t[i].g >= g) return t[i - 1].w + (t[i].w - t[i - 1].w) * ((g - t[i - 1].g) / (t[i].g - t[i - 1].g));
    return t[t.length - 1].w;
  }

  // ---------- zaman ----------
  until(c: () => boolean): Promise<void> { return new Promise((res) => this.waits.push({ until: c, res })); }
  sleep(s: number): Promise<void> { const e = this.t + s; return this.until(() => this.t >= e); }
  moveJ(q: number[], vmax = 1.5, minT = 0.5): Promise<void> {
    const q0 = this.R.joints.map((j) => j.q);
    this.mv = { q0, q1: q, T: Math.max(minT, Math.max(...q.map((v, i) => Math.abs(v - q0[i]))) / vmax), k: 0 };
    return this.until(() => this.mv === null);
  }
  grip(w: number, s = 0.45): Promise<void> { this.R.grip = this.gripFor(w); return this.sleep(s); }

  // ---------- kinematik ----------
  get q(): number[] { return this.R.joints.map((j) => j.q); }
  ik(name: string, p: Vector3, seed: number[], iters = 160): number[] {
    const { q, err } = solveIK(this.R, p, seed, iters);
    if (err > 0.004) console.warn(`IK ${this.name} ${name}: ${(err * 1000).toFixed(1)} mm`);
    return q;
  }
  private withPose<T>(q: number[], f: () => T): T {
    const R = this.R, saved = this.q;
    R.joints.forEach((j, i) => setJoint(j, q[i]));
    R.root.updateMatrixWorld(true);
    const out = f();
    R.joints.forEach((j, i) => setJoint(j, saved[i]));
    R.root.updateMatrixWorld(true);
    return out;
  }
  tcp(out = new Vector3()): Vector3 { return out.copy(this.R.tcp).applyMatrix4(this.R.tool0.matrixWorld); }
  fk(q: number[]): Vector3 { return this.withPose(q, () => this.tcp()); }
  closeAngle(q: number[]): number {
    return this.withPose(q, () => {
      const d = this.closeDir.clone().transformDirection(this.R.tool0.matrixWorld);
      return Math.atan2(d.x, d.z);
    });
  }
  // 6. eklemi döndürerek parmakları istenen eksene getir (simetrik: en kısa yön)
  withWrist(q: number[], a: number): number[] {
    const a0 = this.closeAngle(q);
    const t = q.slice();
    t[5] += 0.1;
    const sgn = Math.sign(wrapPi(this.closeAngle(t) - a0)) || 1;
    const out = q.slice();
    out[5] += sgn * wrapHalf(a - a0);
    return out;
  }
  // Takımın dünya yatay açısını (tool0 x) a kadar döndürmek için 6. eklem farkı; tutulan parçanın yönünü ayarlamakta
  turnWrist(q: number[], delta: number): number[] {
    const a0 = this.closeAngle(q);
    const t = q.slice();
    t[5] += 0.1;
    const sgn = Math.sign(wrapPi(this.closeAngle(t) - a0)) || 1;
    const out = q.slice();
    out[5] += sgn * wrapPi(delta);
    return out;
  }
  // yol önizlemesi: eklem uzayı ara noktalarından takım ucu yolu
  path(qs: number[][], n = 16): Vector3[] {
    const pts: Vector3[] = [];
    for (let s = 0; s < qs.length - 1; s++) for (let k = 0; k <= n; k++) {
      const e = k / n, w = e * e * e * (10 - 15 * e + 6 * e * e);
      pts.push(this.fk(qs[s].map((v, i) => v + (qs[s + 1][i] - v) * w)));
    }
    return pts;
  }

  update(dt: number): void {
    this.t += dt;
    const R = this.R;
    if (this.mv) {
      const m = this.mv;
      m.k = Math.min(1, m.k + dt / m.T);
      const e = m.k, w = e * e * e * (10 - 15 * e + 6 * e * e);
      R.joints.forEach((j, i) => setJoint(j, m.q0[i] + (m.q1[i] - m.q0[i]) * w));
      if (m.k >= 1) this.mv = null;
    }
    R.tick?.(dt, this.t);
    const ws = this.waits;
    this.waits = [];
    for (const w of ws) (w.until() ? w.res() : this.waits.push(w));
  }
}
