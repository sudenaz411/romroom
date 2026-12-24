import {
  BoxGeometry, CanvasTexture, CylinderGeometry, DoubleSide, DynamicDrawUsage, ExtrudeGeometry, Group, InstancedMesh, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, Path, RingGeometry, Shape, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3,
  type Camera, type Material,
} from "three";
import { smooth, std, tagSprite } from "./common";

// Eklem modülünün iç yapısı. Birim uzayda çizilir (yarıçap 1, boy 3, eksen +x; arka −x motor tarafı, ön +x çıkış),
// sonra yarıçapa göre ölçeklenir. Parçalar: enkoder, (sürücü kartı), fren, motor, redüktör (harmonik ya da sikloidal),
// çapraz makaralı rulman, çıkış flanşı. Hepsi temsilidir, logo yok.
export type CompKey = "enkoder" | "surucu" | "fren" | "motor" | "reduktor" | "rulman";
export const COMP_ORDER: CompKey[] = ["surucu", "enkoder", "fren", "motor", "reduktor", "rulman"]; // eksen boyunca sıra
export const COMP_NAME: Record<CompKey, string> = {
  enkoder: "Enkoder", surucu: "Sürücü kartı", fren: "Fren", motor: "Motor", reduktor: "Redüktör", rulman: "Rulman",
};

export type ModuleOptions = { reducer: "harmonic" | "cycloid"; driver: boolean };

const TAU = Math.PI * 2;
const CUT_L = TAU * 0.72; // kesitte kapalı kalan yay
const GAP_ANGLE = CUT_L + (TAU - CUT_L) / 2 + Math.PI / 2; // açık pencerenin x ekseni çevresindeki açısı (y→z)
// ayrılınca her parçanın eksen boyunca kayması (birim uzay)
const EXPLODE: Record<CompKey | "cikis", number> = { surucu: -3.0, enkoder: -2.2, fren: -1.2, motor: 0, reduktor: 1.2, rulman: 2.1, cikis: 2.9 };

const ax = <T extends Object3D>(o: T): T => { o.rotation.z = -Math.PI / 2; return o; };
const cyl = (r1: number, r2: number, h: number, m: Material, seg = 40, open = false, ts = 0, tl = TAU) =>
  ax(new Mesh(new CylinderGeometry(r1, r2, h, seg, 1, open, ts, tl), m));
const ring = (r: number, tube: number, m: Material) => { const o = new Mesh(new TorusGeometry(r, tube, 10, 64), m); o.rotation.y = Math.PI / 2; return o; };

function encoderTexture(): CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#20262c";
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = "#d8e4ea";
  g.lineWidth = 2;
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * TAU;
    g.beginPath();
    g.moveTo(128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92);
    g.lineTo(128 + Math.cos(a) * 122, 128 + Math.sin(a) * 122);
    g.stroke();
  }
  // mutlak iz: düzensiz bloklar
  for (let i = 0; i < 32; i++) {
    if ((i * 7) % 5 < 2) continue;
    const a0 = (i / 32) * TAU;
    g.beginPath();
    g.arc(128, 128, 76, a0, a0 + TAU / 32);
    g.lineWidth = 10;
    g.stroke();
  }
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// Sikloidal disk profili: Np pimli halkada Np−1 loblu disk, e eksantriklik
function cycloidShape(Rp: number, rp: number, e: number, Np: number, holes: number, holeR: number, holeAt: number): Shape {
  const s = new Shape();
  const n = 360;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * TAU;
    const psi = Math.atan2(Math.sin((1 - Np) * t), Rp / (e * Np) - Math.cos((1 - Np) * t));
    const x = Rp * Math.cos(t) - rp * Math.cos(t + psi) - e * Math.cos(Np * t);
    const y = -Rp * Math.sin(t) + rp * Math.sin(t + psi) + e * Math.sin(Np * t);
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  for (let i = 0; i < holes; i++) {
    const a = (i / holes) * TAU;
    const h = new Path();
    h.absarc(Math.cos(a) * holeAt, Math.sin(a) * holeAt, holeR, 0, TAU, true);
    s.holes.push(h);
  }
  const c = new Path();
  c.absarc(0, 0, 0.22, 0, TAU, true);
  s.holes.push(c);
  return s;
}

type Mover = { o: Object3D; c: CompKey | "cikis"; x0: number; inner: number };

export class JointModule {
  readonly mount = new Group(); // eklemin yerine ve eksenine oturur (+x = eklem ekseni)
  readonly roll = new Group(); // kesit penceresi kameraya dönsün diye eksen çevresinde döner
  readonly comps: Partial<Record<CompKey, Material[]>> = {};
  readonly keys: CompKey[];
  readonly tags = new Map<CompKey, ReturnType<typeof tagSprite>>();
  // dışarıdan yazılan durum
  motorAngle = 0;
  outAngle = 0;
  brakeOpen = 0; // 0 kapalı, 1 açık
  current = 0; // 0..1, sargıların ışıması
  activity = 0; // enkoder ve sürücü ışıkları
  explode = 0; // 0..1
  focus: CompKey | null = null; // seçili parça kendi içinde toplanır ve çalışır
  outward = new Vector3(); // ayrılınca modülün eklemden dışarı kayacağı yön (mount'un ebeveyni çerçevesinde)
  private base = new Vector3();
  private spin = new Group();
  private out = new Group();
  private movers: Mover[] = [];
  private shellMat: MeshStandardMaterial;
  private copper: MeshStandardMaterial;
  private ledMat: MeshBasicMaterial;
  private drvLed?: MeshBasicMaterial;
  private plate: Mesh;
  private fsTeeth?: InstancedMesh;
  private discs: Group[] = [];
  private rollers: InstancedMesh;
  private dummy = new Object3D();
  private opts: ModuleOptions;

  constructor(radius: number, opts: ModuleOptions) {
    this.opts = opts;
    this.keys = COMP_ORDER.filter((k) => k !== "surucu" || opts.driver);
    this.mount.add(this.roll);
    this.roll.scale.setScalar(radius);
    const reg = (k: CompKey, ...ms: Material[]) => (this.comps[k] ??= []).push(...ms);
    const R = this.roll;
    R.add(this.spin, this.out);

    // gövde: yarı saydam, bir dilimi açık
    this.shellMat = new MeshStandardMaterial({ color: 0x9fdcea, transparent: true, opacity: 0.12, roughness: 0.2, side: DoubleSide, depthWrite: false });
    const shell = cyl(1.0, 1.0, 3.0, this.shellMat, 64, true, 0, CUT_L);
    shell.raycast = () => {};
    R.add(shell);

    // mil (içi boş: kablolar ortasından geçer)
    const steel = std(0xb9c0c6, 0.3, 0.8);
    this.spin.add(cyl(0.15, 0.15, 2.9, steel, 24, true));
    reg("motor", steel);

    // enkoder: çizgili disk ve okuyucu kafa
    const encM = new MeshStandardMaterial({ map: encoderTexture(), roughness: 0.4, metalness: 0.3 });
    const disk = cyl(0.72, 0.72, 0.03, encM, 64);
    const headM = std(0x2a3036);
    const head = new Mesh(new BoxGeometry(0.22, 0.2, 0.16), headM);
    head.position.set(0, 0.78, 0);
    this.ledMat = new MeshBasicMaterial({ color: 0xff3b30 });
    const led = new Mesh(new SphereGeometry(0.04, 10, 8), this.ledMat);
    led.position.set(0, 0.7, 0.09);
    const encG = new Group();
    encG.position.x = -1.3;
    encG.add(head, led);
    const encSpin = new Group();
    encSpin.position.x = -1.3;
    encSpin.add(disk);
    this.spin.add(encSpin);
    R.add(encG);
    reg("enkoder", encM, headM);
    this.movers.push({ o: encG, c: "enkoder", x0: -1.3, inner: 0 }, { o: encSpin, c: "enkoder", x0: -1.3, inner: 0 });

    // sürücü kartı (eklemin içinde elektronik): halka biçimli kart, yongalar, ışık
    if (opts.driver) {
      const pcbM = std(0x1f6b3a, 0.6, 0.1);
      const chipM = std(0x1a1d20, 0.5, 0.2);
      const drv = new Group();
      drv.position.x = -1.55;
      // halka kart; kesit penceresinin önü açık kalsın diye o dilim yok
      // (−π/2 döndürmeyle halkanın açısı gövde silindirinin açısının tersi olur: aynı dilim için −CUT_L'den başlar)
      const board = new Mesh(new RingGeometry(0.3, 0.92, 48, 1, -CUT_L, CUT_L), pcbM);
      board.rotation.y = -Math.PI / 2;
      pcbM.side = DoubleSide;
      drv.add(board);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        const c = new Mesh(new BoxGeometry(0.06, 0.18, 0.18), chipM);
        c.position.set(0.05, Math.cos(a) * 0.6, Math.sin(a) * 0.6);
        c.rotation.x = -a;
        drv.add(c);
      }
      this.drvLed = new MeshBasicMaterial({ color: 0x3fdc6a });
      const l = new Mesh(new SphereGeometry(0.05, 10, 8), this.drvLed);
      l.position.set(0.06, 0.82, 0);
      drv.add(l);
      R.add(drv);
      reg("surucu", pcbM, chipM);
      this.movers.push({ o: drv, c: "surucu", x0: -1.55, inner: 0 });
    }

    // fren: dönen sürtünme diski, kayan plaka, sabit bobin
    const padM = std(0x6b4a35, 0.9, 0.1);
    const pad = cyl(0.7, 0.7, 0.07, padM, 48);
    pad.position.x = -1.0;
    this.spin.add(pad);
    const plateM = std(0xa7adb3, 0.35, 0.7);
    this.plate = cyl(0.75, 0.75, 0.06, plateM, 48);
    R.add(this.plate);
    const coilM = std(0xb87333, 0.4, 0.6);
    const coil = ring(0.6, 0.09, coilM);
    coil.position.x = -0.75;
    const yoke = cyl(0.75, 0.75, 0.15, plateM, 48, true, 0, CUT_L);
    yoke.position.x = -0.75;
    R.add(coil, yoke);
    reg("fren", padM, plateM, coilM);
    this.movers.push({ o: pad, c: "fren", x0: -1.0, inner: -0.3 }, { o: coil, c: "fren", x0: -0.75, inner: 0.25 }, { o: yoke, c: "fren", x0: -0.75, inner: 0.25 });

    // motor: bakır sargılı stator (sabit), mıknatıslı rotor (döner)
    const statM = std(0x5d646b, 0.5, 0.6);
    const stat = cyl(0.85, 0.85, 0.8, statM, 48, true, 0, CUT_L);
    stat.position.x = -0.15;
    R.add(stat);
    this.copper = std(0xc27a3a, 0.35, 0.75);
    this.copper.emissive.setHex(0xff7a2a);
    this.copper.emissiveIntensity = 0;
    const coilG = new BoxGeometry(0.75, 0.15, 0.25);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const m = new Mesh(coilG, this.copper);
      m.position.set(-0.15, Math.cos(a) * 0.67, Math.sin(a) * 0.67);
      m.rotation.x = -a;
      R.add(m);
    }
    const rotM = std(0x3a3f45, 0.5, 0.7);
    const rot = cyl(0.42, 0.42, 0.75, rotM, 32);
    rot.position.x = -0.15;
    this.spin.add(rot);
    const magR = std(0xc8352d), magB = std(0x2c5fb0);
    const magG = new BoxGeometry(0.75, 0.06, 0.3);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const m = new Mesh(magG, i % 2 ? magB : magR);
      m.position.set(-0.15, Math.cos(a) * 0.45, Math.sin(a) * 0.45);
      m.rotation.x = -a;
      this.spin.add(m);
    }
    reg("motor", statM, this.copper, rotM, magR, magB);

    // redüktör
    const redX = 0.75;
    const redG = new Group();
    redG.position.x = redX;
    R.add(redG);
    this.movers.push({ o: redG, c: "reduktor", x0: redX, inner: 0 });
    if (opts.reducer === "harmonic") this.harmonic(redG, reg);
    else this.cycloid(redG, reg);

    // çapraz makaralı rulman: dış halka sabit, iç halka çıkışla döner, makaralar arada yarı hızla
    const brgM = std(0xc3c9ce, 0.25, 0.9);
    const rollM = std(0x8f969c, 0.3, 0.85);
    const brg = new Group();
    brg.position.x = 1.18;
    const outer = cyl(0.97, 0.97, 0.2, brgM, 64, true, 0, CUT_L);
    const innerRing = cyl(0.62, 0.62, 0.2, brgM, 64, true);
    this.out.add(innerRing);
    innerRing.position.x = 1.18;
    brg.add(outer);
    this.rollers = new InstancedMesh(new CylinderGeometry(0.09, 0.09, 0.14, 12), rollM, 24);
    this.rollers.instanceMatrix.setUsage(DynamicDrawUsage);
    brg.add(this.rollers);
    R.add(brg);
    reg("rulman", brgM, rollM);
    this.movers.push({ o: brg, c: "rulman", x0: 1.18, inner: 0 }, { o: innerRing, c: "rulman", x0: 1.18, inner: 0 });

    // çıkış flanşı: kola bağlanan yüz, dönüş görünsün diye sarı işaret
    const outM = std(0xc9ced2, 0.3, 0.8);
    const boltM = std(0x2a3036);
    const fl = new Group();
    fl.position.x = 1.42;
    fl.add(cyl(0.88, 0.88, 0.15, outM, 64));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const b = cyl(0.06, 0.06, 0.17, boltM, 12);
      b.position.set(0, Math.cos(a) * 0.68, Math.sin(a) * 0.68);
      fl.add(b);
    }
    const mark = new Mesh(new BoxGeometry(0.17, 0.25, 0.06), new MeshBasicMaterial({ color: 0xffc400 }));
    mark.position.set(0.02, 0.38, 0);
    fl.add(mark);
    this.out.add(fl);
    reg("reduktor", outM);
    this.movers.push({ o: fl, c: "cikis", x0: 1.42, inner: 0 });

    // tıklanan parça kendi bileşenini seçer (malzemesinden)
    const byMat = new Map<Material, CompKey>();
    for (const [k, ms] of Object.entries(this.comps)) for (const m of ms!) byMat.set(m, k as CompKey);
    this.roll.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const k = byMat.get(mesh.material as Material);
      if (k) mesh.userData.comp = k;
      else if (mesh.material === this.ledMat) mesh.userData.comp = "enkoder";
      else if (mesh.material === this.drvLed) mesh.userData.comp = "surucu";
      else if (o.parent === fl || o === fl) mesh.userData.comp = "reduktor";
    });
    fl.traverse((o) => { if ((o as Mesh).isMesh) o.userData.comp = "reduktor"; });

    for (const k of this.keys) {
      const s = tagSprite(COMP_NAME[k], "#ffc24a", true);
      this.tags.set(k, s);
    }
  }

  private harmonic(g: Group, reg: (k: CompKey, ...m: Material[]) => void): void {
    // sabit dişli halka (iç dişli), esneyen dişli kap (flexspline), eliptik dalga üreteci
    const csM = std(0x8f979e, 0.4, 0.75);
    g.add(cyl(0.82, 0.82, 0.35, csM, 64, true, 0, CUT_L));
    const ZC = 60;
    const csT = new InstancedMesh(new BoxGeometry(0.3, 0.06, 0.045), csM, ZC);
    for (let i = 0; i < ZC; i++) {
      const a = (i / ZC) * TAU;
      this.dummy.position.set(0, Math.cos(a) * 0.79, Math.sin(a) * 0.79);
      this.dummy.rotation.set(-a, 0, 0);
      this.dummy.updateMatrix();
      csT.setMatrixAt(i, this.dummy.matrix);
    }
    g.add(csT);
    const fsM = std(0xd9dde0, 0.25, 0.8);
    this.fsTeeth = new InstancedMesh(new BoxGeometry(0.27, 0.06, 0.04), fsM, 58);
    this.fsTeeth.instanceMatrix.setUsage(DynamicDrawUsage);
    g.add(this.fsTeeth);
    const cup = cyl(0.58, 0.58, 0.25, fsM, 48, true, 0, CUT_L);
    cup.position.x = -0.2;
    g.add(cup);
    const wgM = std(0x404850, 0.4, 0.7);
    const wg = cyl(0.47, 0.47, 0.25, wgM, 48);
    const wgOv = new Group();
    wgOv.add(wg);
    wgOv.scale.set(1, 1.12, 0.88);
    wgOv.position.x = 0.75;
    this.spin.add(wgOv);
    this.movers.push({ o: wgOv, c: "reduktor", x0: 0.75, inner: -0.35 });
    reg("reduktor", csM, fsM, wgM);
  }

  private cycloid(g: Group, reg: (k: CompKey, ...m: Material[]) => void): void {
    // sabit pimli halka, iki eksantrik sikloidal disk (180° farkla), diskleri döndüren krank
    const pinM = std(0x8f979e, 0.35, 0.8);
    const Np = 12, Rp = 0.8, rp = 0.07, e = 0.06;
    g.add(cyl(0.95, 0.95, 0.4, pinM, 64, true, 0, CUT_L));
    const pins = new InstancedMesh(new CylinderGeometry(rp, rp, 0.42, 12), pinM, Np);
    for (let i = 0; i < Np; i++) {
      const a = (i / Np) * TAU;
      this.dummy.position.set(0, Math.cos(a) * Rp, Math.sin(a) * Rp);
      this.dummy.rotation.set(0, 0, -Math.PI / 2);
      this.dummy.updateMatrix();
      pins.setMatrixAt(i, this.dummy.matrix);
    }
    g.add(pins);
    const discM = std(0xd0d5d9, 0.3, 0.75);
    const geo = new ExtrudeGeometry(cycloidShape(Rp, rp, e, Np, 4, 0.12, 0.45), { depth: 0.14, bevelEnabled: false, curveSegments: 24 });
    geo.translate(0, 0, -0.07);
    geo.rotateY(Math.PI / 2); // şekil yz düzleminde, kalınlık x boyunca
    for (const [i, x] of [[0, -0.09], [1, 0.09]] as const) {
      const pivot = new Group();
      pivot.position.x = x;
      const d = new Mesh(geo, discM);
      pivot.add(d);
      pivot.userData.phase = i * Math.PI;
      pivot.userData.e = e;
      this.discs.push(pivot);
      g.add(pivot);
    }
    const crankM = std(0x404850, 0.4, 0.7);
    const crank = cyl(0.2, 0.2, 0.42, crankM, 24);
    crank.position.x = 0.75;
    this.spin.add(crank);
    this.movers.push({ o: crank, c: "reduktor", x0: 0.75, inner: 0 });
    reg("reduktor", pinM, discM, crankM);
  }

  // mount'u ebeveynine yerleştir: konum, eksen (ebeveyn çerçevesinde) ve ayrılınca dışarı kayma yönü
  place(pos: Vector3, axis: Vector3, outward: Vector3): void {
    this.base.copy(pos);
    this.mount.position.copy(pos);
    this.mount.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), axis.clone().normalize());
    this.outward.copy(outward);
  }

  setHighlight(key: CompKey | null, hover: CompKey | null): void {
    for (const [k, ms] of Object.entries(this.comps)) {
      const on = k === key ? 0.5 : k === hover ? 0.3 : 0;
      for (const m of ms! as MeshStandardMaterial[]) {
        if (m === this.copper) continue;
        m.emissive.setHex(on ? 0x2fb6d6 : 0x000000);
        m.emissiveIntensity = on;
      }
    }
  }

  worldCenter(k: CompKey, out: Vector3): Vector3 {
    const m = this.movers.find((v) => v.c === k);
    const x = m ? m.o.position.x : 0;
    return out.set(x, 0, 0).applyMatrix4(this.roll.matrixWorld);
  }

  update(dt: number, camera: Camera, t: number): void {
    const E = smooth(this.explode);
    const length = this.roll.scale.x;
    // modül dışarı çıkar
    this.mount.position.copy(this.base).addScaledVector(this.outward, E);
    this.mount.updateMatrixWorld();
    // kesit kameraya dönsün
    const c = this.mount.worldToLocal(camera.position.clone());
    const want = Math.atan2(c.z, c.y) - GAP_ANGLE;
    let d = want - this.roll.rotation.x;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.roll.rotation.x += d * Math.min(1, dt * 6);
    // ayrılma: seçili parça kendi içinde toplanır
    for (const m of this.movers) {
      const inner = this.focus === m.c ? 0 : m.inner;
      m.o.position.x = m.x0 + EXPLODE[m.c] * E + inner * E;
    }
    this.shellMat.opacity = 0.12 * (1 - E);
    // dönen parçalar
    this.spin.rotation.x = this.motorAngle;
    this.out.rotation.x = this.outAngle;
    const pX = -0.93 + 0.08 * this.brakeOpen;
    this.plate.position.x = pX + EXPLODE.fren * E;
    this.copper.emissiveIntensity = 0.9 * this.current;
    this.ledMat.color.setHex(this.activity > 0.05 && Math.floor(t * 16) % 2 ? 0xff3b30 : 0x5a1010);
    this.drvLed?.color.setHex(this.activity > 0.05 && Math.floor(t * 9) % 2 ? 0x7dff9a : 0x1d5a2a);
    if (this.fsTeeth) {
      for (let i = 0; i < 58; i++) {
        const a = (i / 58) * TAU + this.outAngle;
        const r = 0.61 + 0.04 * Math.cos(2 * (a - this.motorAngle));
        this.dummy.position.set(0, Math.cos(a) * r, Math.sin(a) * r);
        this.dummy.rotation.set(-a, 0, 0);
        this.dummy.updateMatrix();
        this.fsTeeth.setMatrixAt(i, this.dummy.matrix);
      }
      this.fsTeeth.instanceMatrix.needsUpdate = true;
    }
    // sikloidal: krank motorla döner (ilk kademeden sonra), diskler eksantrik yörüngede dolanırken çıkış hızında döner
    const crankA = this.motorAngle * (11 / 100);
    for (const d2 of this.discs) {
      const ph = crankA + (d2.userData.phase as number), e = d2.userData.e as number;
      d2.position.y = Math.cos(ph) * e;
      d2.position.z = Math.sin(ph) * e;
      d2.rotation.x = this.outAngle;
    }
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU + this.outAngle / 2;
      this.dummy.position.set(0, Math.cos(a) * 0.8, Math.sin(a) * 0.8);
      this.dummy.rotation.set(-a, 0, (i % 2 ? 1 : -1) * Math.PI / 4);
      this.dummy.updateMatrix();
      this.rollers.setMatrixAt(i, this.dummy.matrix);
    }
    this.rollers.instanceMatrix.needsUpdate = true;
    // etiketler: parçanın dünyadaki ortasının üstünde, sırayla iki yükseklikte (üst üste binmesin)
    this.roll.updateMatrixWorld(true);
    for (const [k, s] of this.tags) {
      s.visible = E > 0.05;
      if (!s.visible) continue;
      s.material.opacity = E;
      this.worldCenter(k, s.position);
      s.position.y += length * (1.6 + (this.keys.indexOf(k) % 2) * 0.9);
    }
  }
}
