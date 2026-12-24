import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { COLORS, NEON_GAIN } from "../config";
import { std } from "./common";

export const FANUS = { height: 2.0, base: 0.12 };
// Kaidenin ölçüsü (robotun çalışma yönüne göre): w yanlara, d ileri; merkez robottan off kadar öne kayık
export const FOOT = { w: 0.9, d: 0.9, off: 0.12 };

export type Footprint = { x: number; z: number; rotY: number; w: number; d: number };

// Robotun durduğu kaide: alçak, köşeleri yuvarlatılmış dikdörtgen; altında neon şerit, üst kenarında çelik çerçeve.
// (Cam fanus 2026-12-24'te, yuvarlak büyük kaide yine aynı gün kullanıcı isteğiyle kaldırıldı.) Ölçüsü robot yüklenince
// çalışma yönüne göre verilir (setFootprint). Genel görünümde robotu seçmek için görünmez bir kutu taşır.
export class Fanus {
  readonly group = new Group();
  readonly hit: Mesh;
  open = false;
  hover = false;
  foot: Footprint;
  private stage = new Group();
  private ringMat = new MeshBasicMaterial({ color: COLORS.neon });

  constructor(x: number, z: number) {
    this.group.position.set(x, 0, z);
    this.group.add(this.stage);
    this.hit = new Mesh(new BoxGeometry(1, FANUS.height, 1), new MeshBasicMaterial({ visible: false }));
    this.hit.position.y = FANUS.base + FANUS.height / 2;
    this.stage.add(this.hit);
    this.foot = { x, z, rotY: 0, w: FOOT.w, d: FOOT.d };
  }

  get floorY(): number { return FANUS.base + 0.03; }

  // rotY: çalışma yönü (yerel +z bu yöne döner)
  setFootprint(rotY: number): void {
    const { w, d, off } = FOOT, B = FANUS.base;
    const S = this.stage;
    S.rotation.y = rotY;
    S.position.set(Math.sin(rotY) * off, 0, Math.cos(rotY) * off);
    const plinth = new Mesh(new RoundedBoxGeometry(w, B, d, 3, 0.04), std(0x0f171b, 0.55, 0.3, { envMapIntensity: 0.4 }));
    plinth.position.y = B / 2;
    plinth.receiveShadow = true;
    S.add(plinth);
    // üst kenarda ince çelik çerçeve, altta zemine değen neon şerit
    const steel = std(0x9aa4aa, 0.3, 0.85);
    for (const [gw, gd, x, z] of [[w - 0.06, 0.014, 0, d / 2 - 0.03], [w - 0.06, 0.014, 0, -d / 2 + 0.03], [0.014, d - 0.06, w / 2 - 0.03, 0], [0.014, d - 0.06, -w / 2 + 0.03, 0]]) {
      const e = new Mesh(new BoxGeometry(gw, 0.006, gd), steel);
      e.position.set(x, B + 0.003, z);
      S.add(e);
    }
    const s = 0.012, gap = 0.012;
    for (const [gw, gd, x, z] of [[w + 2 * gap, s, 0, d / 2 + gap], [w + 2 * gap, s, 0, -d / 2 - gap], [s, d + 2 * gap, w / 2 + gap, 0], [s, d + 2 * gap, -w / 2 - gap, 0]]) {
      const e = new Mesh(new BoxGeometry(gw, 0.012, gd), this.ringMat);
      e.position.set(x, 0.006, z);
      S.add(e);
    }
    this.hit.scale.set(w, 1, d);
    const p = this.group.position;
    this.foot = { x: p.x + S.position.x, z: p.z + S.position.z, rotY, w, d };
  }

  // robotun merkezinden (grup başlangıcı) dünya yönü dir boyunca kaidenin kenarına uzaklık
  edgeToward(dir: Vector3): number {
    const r = -this.foot.rotY, c = Math.cos(r), s = Math.sin(r);
    const dx = dir.x * c + dir.z * s, dz = -dir.x * s + dir.z * c; // kaide çerçevesinde (x yan, z ileri)
    const ox = 0, oz = -FOOT.off;
    const hw = this.foot.w / 2, hd = this.foot.d / 2;
    const tx = Math.abs(dx) < 1e-6 ? Infinity : ((dx > 0 ? hw : -hw) - ox) / dx;
    const tz = Math.abs(dz) < 1e-6 ? Infinity : ((dz > 0 ? hd : -hd) - oz) / dz;
    return Math.min(tx, tz);
  }

  tick(_dt: number): void {
    this.ringMat.color.setHex(COLORS.neon).multiplyScalar(NEON_GAIN * (this.hover && !this.open ? 0.9 : 0.5));
  }
}
