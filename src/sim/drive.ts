// Bir eklemin servo döngüsü (temsili, birimsiz): trapez yörünge → PID (konum + hız + integral) → akım sınırı →
// kol dinamiği (atalet, sürtünme, yerçekimi yükü). Fren: hareketten önce açılır, eklem oturunca kapanır.
// 1 kHz alt adımla çalışır; her şey zamana bağlı, rastgelelik yok.
export type DrivePhase = "fren" | "acilis" | "hareket" | "oturma";

const WN = 30, ZETA = 0.75;
const KP = WN * WN, KD = 2 * ZETA * WN, KI = 1800;
const U_MAX = 260; // akım (tork) sınırı
const STEP = 0.001;

export class DriveSim {
  q: number; // ölçülen açı (enkoder)
  qd = 0;
  ref: number; // yörüngenin o anki hedefi
  refV = 0;
  target: number;
  u = 0; // akım (tork) isteği
  integ = 0;
  brake = 0; // 0 kapalı, 1 açık
  phase: DrivePhase = "fren";
  vmax = 1.1;
  amax = 2.5;
  servo = false; // true iken (program çalışırken) eklem oturunca fren kapanmaz, servo konumu tutar
  gravity: number;
  private vcur = 1.1; // bu hareketin tepe hızı (eşzamanlı harekette daha düşük olabilir)
  private gOff: number;
  private wait = 0;
  private still = 0;
  private start = 0;
  private dist = 0;
  private dir = 1;
  private tt = 0;
  private hold = 0; // fren kapalıyken tutulan açı
  private push = 0;

  constructor(q: number, gravity: number, gOff = 0) {
    this.q = this.ref = this.target = this.hold = q;
    this.gravity = gravity;
    this.gOff = gOff;
  }

  get error(): number { return this.ref - this.q; }
  get moving(): boolean { return this.phase === "acilis" || this.phase === "hareket" || this.phase === "oturma"; }

  // bu eklemin şu anki yerinden hedefe trapez profille en kısa süresi
  timeTo(target: number): number {
    const from = this.phase === "fren" ? this.q : this.ref;
    const d = Math.abs(target - from), a = this.amax, v = this.vmax;
    return d < 1e-6 ? 0 : d < (v * v) / a ? 2 * Math.sqrt(d / a) : d / v + v / a;
  }

  // oturdu mu: hedefte, neredeyse durgun
  get settled(): boolean {
    return (this.phase === "oturma" || this.phase === "fren") && Math.abs(this.target - this.q) < 0.004 && Math.abs(this.qd) < 0.05;
  }

  // duration verilirse hareket o sürede biter (bütün eklemler aynı anda varsın diye tepe hız düşürülür)
  command(target: number, duration = 0): void {
    this.target = target;
    this.start = this.ref = this.phase === "fren" ? this.q : this.ref;
    this.dist = Math.abs(target - this.start);
    this.dir = Math.sign(target - this.start) || 1;
    this.tt = 0;
    this.vcur = this.vmax;
    if (duration > 0 && this.dist > 1e-6) {
      const a = this.amax, T = duration, disc = a * a * T * T - 4 * a * this.dist;
      if (disc > 0) this.vcur = Math.min(this.vmax, (a * T - Math.sqrt(disc)) / 2);
    }
    if (this.phase === "fren") {
      this.phase = "acilis";
      this.wait = 0;
      this.integ = this.gload(this.q) / KI; // yükü önceden karşıla (fren açılınca kol düşmesin)
    } else this.phase = "hareket";
  }

  // dış kuvvet: kola 1.6 s bastırılır; fren kapalıysa önce eklem uyanır (fren açılır, yazılım konumu tutar)
  kick(): void {
    if (this.phase === "fren") this.command(this.q);
    else if (this.phase === "oturma") this.still = 0;
    this.push = 1.6;
  }

  private gload(q: number): number { return this.gravity * Math.cos(q + this.gOff); }

  step(dt: number): void {
    let n = Math.min(200, Math.ceil(dt / STEP));
    const h = dt / n;
    while (n--) this.sub(h);
  }

  private sub(h: number): void {
    if (this.phase === "fren") {
      this.brake = Math.max(0, this.brake - h / 0.12);
      this.q = this.hold;
      this.qd = 0;
      this.u = 0;
      return;
    }
    // fren açılırken yörünge bekler
    if (this.phase === "acilis") {
      this.brake = Math.min(1, this.brake + h / 0.2);
      this.wait += h;
      if (this.wait > 0.28) this.phase = "hareket";
    }
    if (this.phase === "hareket") {
      this.tt += h;
      const [p, v, done] = trap(this.dist, this.vcur, this.amax, this.tt);
      this.ref = this.start + this.dir * p;
      this.refV = this.dir * v;
      if (done) { this.phase = "oturma"; this.still = 0; }
    }
    if (this.phase === "oturma") {
      this.ref = this.target;
      this.refV = 0;
      this.still = Math.abs(this.error) < 0.002 && Math.abs(this.qd) < 0.01 && this.push <= 0 ? this.still + h : 0;
      if (this.still > 0.6 && !this.servo) { this.phase = "fren"; this.hold = this.q; }
    }
    // kontrol: konum ve hız hatası, integral (yükü zamanla karşılar)
    const e = this.ref - this.q;
    this.integ += e * h;
    let u = KP * e + KD * (this.refV - this.qd) + KI * this.integ;
    u = Math.max(-U_MAX, Math.min(U_MAX, u));
    this.u = this.brake > 0.9 ? u : u * this.brake;
    // kol: atalet 1, viskoz sürtünme, yerçekimi; fren tam açılmadan sürtünme büyük
    const drag = 2 + (1 - this.brake) * 400;
    let acc = this.u - drag * this.qd - this.gload(this.q);
    // dış kuvvet: bir süre sabit bastırır; önce kol biraz kayar, sonra integral terimi kuvveti karşılayıp hatayı sıfırlar
    if (this.push > 0) { acc += 75; this.push -= h; }
    this.qd += acc * h;
    this.q += this.qd * h;
  }
}

// trapez hız profili: [konum, hız, bitti mi]
function trap(d: number, vmax: number, amax: number, t: number): [number, number, boolean] {
  if (d < 1e-6) return [d, 0, true];
  let ta = vmax / amax;
  let v = vmax;
  if (amax * ta * ta > d) { ta = Math.sqrt(d / amax); v = amax * ta; }
  const tc = (d - amax * ta * ta) / v;
  const T = 2 * ta + tc;
  if (t >= T) return [d, 0, true];
  if (t < ta) return [0.5 * amax * t * t, amax * t, false];
  if (t < ta + tc) return [0.5 * amax * ta * ta + v * (t - ta), v, false];
  const r = T - t;
  return [d - 0.5 * amax * r * r, amax * r, false];
}
