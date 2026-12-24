import {
  BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type Material, type MeshStandardMaterial,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { smooth, std, tagSprite } from "./common";

// Kontrol kabini. "cs9": Stäubli CS9 gibi eksen sürücüleri kabinin içinde (6 sürücü kartı). "ur": UR kontrol kutusu gibi;
// sürücüler eklemlerin içinde olduğu için kabinde yok. Kapak soldan menteşeli; ayrılınca modüller öne kayar. Temsili, logo yok.
export type CabKey = "pc" | "surucu" | "guc" | "guvenlik" | "gc" | "panel";
export const CAB_NAME: Record<CabKey, string> = {
  pc: "Kontrol bilgisayarı", surucu: "Eksen sürücüleri", guc: "Güç kaynağı", guvenlik: "Güvenlik kartı", gc: "G/Ç klemensleri", panel: "Öğretme paneli",
};

export class Cabinet {
  readonly group = new Group();
  readonly keys: CabKey[];
  readonly comps: Partial<Record<CabKey, Material[]>> = {};
  readonly tags = new Map<CabKey, ReturnType<typeof tagSprite>>();
  readonly port = new Vector3(); // kablonun çıktığı yer (yerel)
  readonly pendantScreen: MeshBasicMaterial;
  open = 0; // kapak (0..1)
  explode = 0; // modüller öne (0..1)
  driveLevel = [0, 0, 0, 0, 0, 0];
  pcActivity = 0;
  private door = new Group();
  private movers: { o: Group; key: CabKey; z0: number; dz: number }[] = [];
  private driveLeds: MeshBasicMaterial[] = [];
  private pcLed: MeshBasicMaterial;
  private fan: Mesh;
  private H: number;

  constructor(style: "cs9" | "ur") {
    const W = style === "cs9" ? 0.62 : 0.5, H = style === "cs9" ? 0.82 : 0.62, D = style === "cs9" ? 0.42 : 0.28;
    const LEG = style === "cs9" ? 0.12 : 0.5;
    this.H = LEG + H;
    this.keys = style === "cs9" ? ["pc", "surucu", "guc", "guvenlik", "gc", "panel"] : ["pc", "guc", "guvenlik", "gc", "panel"];
    const reg = (k: CabKey, ...ms: Material[]) => (this.comps[k] ??= []).push(...ms);
    const box = std(style === "cs9" ? 0xd9dcdf : 0x9aa3aa, 0.45, 0.35);
    const dark = std(0x2b2f34, 0.5, 0.3);
    const y0 = LEG;
    const pane = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const o = new Mesh(new BoxGeometry(w, h, d), box);
      o.position.set(x, y, z);
      o.castShadow = true;
      this.group.add(o);
    };
    pane(W, H, 0.02, 0, y0 + H / 2, -D / 2 + 0.01);
    pane(0.02, H, D, -W / 2 + 0.01, y0 + H / 2, 0);
    pane(0.02, H, D, W / 2 - 0.01, y0 + H / 2, 0);
    pane(W, 0.02, D, 0, y0 + H - 0.01, 0);
    pane(W, 0.02, D, 0, y0 + 0.01, 0);
    if (style === "cs9") {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const l = new Mesh(new BoxGeometry(0.04, LEG, 0.04), dark);
        l.position.set(sx * (W / 2 - 0.05), LEG / 2, sz * (D / 2 - 0.05));
        this.group.add(l);
      }
    } else {
      const post = new Mesh(new BoxGeometry(0.08, LEG, 0.08), dark);
      post.position.set(0, LEG / 2, -D / 2 + 0.06);
      const foot = new Mesh(new BoxGeometry(0.4, 0.03, 0.4), dark);
      foot.position.set(0, 0.015, -D / 2 + 0.06);
      this.group.add(post, foot);
    }
    const back = -D / 2 + 0.03;
    const mount = new Mesh(new BoxGeometry(W - 0.06, H - 0.06, 0.01), std(0xe2e5e7, 0.6, 0.1));
    mount.position.set(0, y0 + H / 2, back);
    this.group.add(mount);

    const mod = (key: CabKey, dz: number, build: (g: Group) => void) => {
      const g = new Group();
      build(g);
      this.group.add(g);
      this.movers.push({ o: g, key, z0: 0, dz });
      return g;
    };
    const blk = (g: Group, w: number, h: number, d: number, x: number, y: number, z: number, m: Material) => {
      const o = new Mesh(new BoxGeometry(w, h, d), m);
      o.position.set(x, y0 + y, back + z);
      g.add(o);
      return o;
    };
    // kontrol bilgisayarı: yeşil kart, işlemci ve yongalar, çalışma ışığı
    const pcbM = std(0x1f6b3a, 0.6, 0.1);
    this.pcLed = new MeshBasicMaterial({ color: 0x3fdc6a });
    mod("pc", 0.32, (g) => {
      blk(g, 0.24, 0.24, 0.012, W * 0.22, H - 0.17, 0.02, pcbM);
      for (let i = 0; i < 6; i++) blk(g, 0.04, 0.04, 0.012, W * 0.22 - 0.07 + (i % 3) * 0.07, H - 0.22 + Math.floor(i / 3) * 0.09, 0.032, dark);
      const l = new Mesh(new CylinderGeometry(0.008, 0.008, 0.01, 12).rotateX(Math.PI / 2), this.pcLed);
      l.position.set(W * 0.22 + 0.09, y0 + H - 0.07, back + 0.03);
      g.add(l);
    });
    reg("pc", pcbM);
    // güç kaynağı
    const psuM = std(0x9aa1a7, 0.35, 0.6);
    mod("guc", 0.26, (g) => {
      blk(g, 0.18, 0.22, 0.12, -W * 0.25, H - 0.17, 0.065, psuM);
      for (let i = 0; i < 6; i++) blk(g, 0.14, 0.008, 0.002, -W * 0.25, H - 0.25 + i * 0.03, 0.126, dark);
    });
    reg("guc", psuM);
    // eksen sürücüleri (yalnız CS9): altı dikey kart, her birinde ışık
    if (style === "cs9") {
      const drvM = std(0x3a4148, 0.4, 0.5);
      mod("surucu", 0.38, (g) => {
        for (let i = 0; i < 6; i++) {
          const x = -W * 0.32 + i * 0.075;
          blk(g, 0.05, 0.22, 0.16, x, H * 0.42, 0.085, drvM);
          blk(g, 0.04, 0.03, 0.01, x, H * 0.42 - 0.07, 0.17, dark);
          const led = new MeshBasicMaterial({ color: 0x1d5a2a });
          const l = new Mesh(new CylinderGeometry(0.007, 0.007, 0.01, 12).rotateX(Math.PI / 2), led);
          l.position.set(-W * 0.32 + i * 0.075, y0 + H * 0.42 + 0.08, back + 0.17);
          g.add(l);
          this.driveLeds.push(led);
        }
      });
      reg("surucu", drvM);
    }
    // güvenlik kartı ve G/Ç klemensleri
    const safeM = std(0xd8b62e, 0.6, 0.1);
    mod("guvenlik", 0.22, (g) => blk(g, 0.22, 0.08, 0.012, W * 0.22, style === "cs9" ? H * 0.42 : H * 0.42, 0.02, safeM));
    reg("guvenlik", safeM);
    const termM = [std(0x8a9096), std(0x2d6fd0), std(0xd23a2a), std(0x3aa655)];
    mod("gc", 0.16, (g) => { for (let i = 0; i < 16; i++) blk(g, 0.022, 0.05, 0.05, -W / 2 + 0.07 + i * 0.03, 0.09, 0.03, termM[i % 4]); });
    reg("gc", ...termM);
    // fan
    this.fan = new Mesh(new CylinderGeometry(0.05, 0.05, 0.004, 5), std(0x50575e));
    this.fan.rotation.x = Math.PI / 2;
    this.fan.position.set(W * 0.3, y0 + 0.2, back + 0.03);
    this.group.add(this.fan);

    // kapak
    this.door.position.set(-W / 2, y0, D / 2);
    const dp = new Mesh(new BoxGeometry(W, H, 0.02), box);
    dp.position.set(W / 2, H / 2, 0.01);
    dp.castShadow = true;
    const handle = new Mesh(new BoxGeometry(0.02, 0.12, 0.03), dark);
    handle.position.set(W - 0.05, H / 2, 0.03);
    const lamp = new Mesh(new CylinderGeometry(0.012, 0.012, 0.01, 16).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: 0x3fdc6a }));
    lamp.position.set(W - 0.08, H - 0.07, 0.025);
    this.door.add(dp, handle, lamp);
    this.group.add(this.door);

    // öğretme paneli kabinin yanında askıda
    const tp = new Group();
    tp.position.set(W / 2 + 0.03, y0 + H * 0.62, 0.02);
    tp.rotation.y = Math.PI / 2;
    const padM = std(0x2b2f34, 0.5, 0.3);
    tp.add(new Mesh(new RoundedBoxGeometry(0.3, 0.22, 0.04, 2, 0.012), padM));
    this.pendantScreen = new MeshBasicMaterial({ color: 0x1f6f8b });
    const scr = new Mesh(new PlaneGeometry(0.22, 0.15), this.pendantScreen);
    scr.position.set(-0.02, 0.01, 0.021);
    const es = new Mesh(new CylinderGeometry(0.018, 0.018, 0.015, 20).rotateX(Math.PI / 2), std(0xd8202a));
    es.position.set(0.12, 0.07, 0.028);
    tp.add(scr, es);
    this.group.add(tp);
    reg("panel", padM);
    this.movers.push({ o: tp, key: "panel", z0: 0, dz: 0 });

    // tıklama: her mesh kendi bileşenini bilir; kabuk ve kapak bütün kabini seçer
    const byMat = new Map<Material, CabKey>();
    for (const [k, ms] of Object.entries(this.comps)) for (const m of ms!) byMat.set(m, k as CabKey);
    this.group.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.userData.cab = byMat.get(mesh.material as Material) ?? (this.isUnder(o, tp) ? "panel" : null);
      if (this.driveLeds.includes(mesh.material as MeshBasicMaterial)) mesh.userData.cab = "surucu";
      if (mesh.material === this.pcLed) mesh.userData.cab = "pc";
    });
    for (const k of this.keys) this.tags.set(k, tagSprite(CAB_NAME[k], "#ffc24a", true));
    this.port.set(0, 0.05, -D / 2 - 0.02);
  }

  private isUnder(o: { parent: unknown }, g: Group): boolean {
    for (let p = o as { parent: unknown } | null; p; p = p.parent as { parent: unknown } | null) if (p === g) return true;
    return false;
  }

  setHighlight(key: CabKey | null, hover: CabKey | null): void {
    for (const [k, ms] of Object.entries(this.comps)) {
      const on = k === key ? 0.5 : k === hover ? 0.3 : 0;
      for (const m of ms! as MeshStandardMaterial[]) {
        m.emissive.setHex(on ? 0x2fb6d6 : 0);
        m.emissiveIntensity = on;
      }
    }
  }

  worldCenter(k: CabKey | null, out: Vector3): Vector3 {
    const m = this.movers.find((v) => v.key === k);
    if (m) {
      m.o.updateMatrixWorld(true);
      const b = new Vector3();
      let n = 0;
      m.o.traverse((o) => { if ((o as Mesh).isMesh) { b.add(new Vector3().setFromMatrixPosition(o.matrixWorld)); n++; } });
      return out.copy(b.divideScalar(Math.max(1, n)));
    }
    return out.set(0, this.H * 0.6, 0).applyMatrix4(this.group.matrixWorld);
  }

  update(_dt: number, t: number): void {
    const o = smooth(this.open), E = smooth(this.explode);
    this.door.rotation.y = -1.9 * o;
    for (const m of this.movers) m.o.position.z = m.z0 + m.dz * E;
    this.fan.rotation.y = t * 12;
    this.driveLeds.forEach((l, i) => {
      const v = this.driveLevel[i];
      l.color.setHex(v > 0.02 && Math.floor(t * (8 + 30 * v)) % 2 ? 0x7dff9a : v > 0.02 ? 0x2f9a48 : 0x1d5a2a);
    });
    this.pcLed.color.setHex(this.pcActivity > 0.05 && Math.floor(t * 20) % 2 ? 0x9dffb5 : 0x2f9a48);
    this.group.updateMatrixWorld(true);
    let i = 0;
    for (const [k, s] of this.tags) {
      s.visible = E > 0.05;
      if (!s.visible) continue;
      s.material.opacity = E;
      this.worldCenter(k, s.position);
      s.position.y += k === "panel" ? -0.16 : 0.06 + (i++ % 2) * 0.05;
    }
  }
}
