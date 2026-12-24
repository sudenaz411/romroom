import { BoxGeometry, CanvasTexture, CatmullRomCurve3, Color, Group, Mesh, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, TubeGeometry, Vector3, type Material } from "three";
import { std } from "../exhibits/common";
import { bar, CAM } from "./props";

// Odadaki otomasyon hücresi (açık; camlı kabin 2026-12-24'te kaldırıldı): önündeki ekranda yapılanlar burada oluyormuş gibi durur.
// Masa, robot ve cihazlar sonradan eklenir (LibCell.fieldStill): hareketsiz görüntü, tıklanmaz.
// Yerel çerçeve: ön yüz +z, genişlik x boyunca. Işık eklemez (sahnedeki ışık sayısı sabit kalmalı).
export const CELL = { w: 1.8, d: 1.25 };

export class EmptyCell {
  readonly group = new Group();
  // hücrenin içindeki masa ve ekipman görüntüsü, zemin plakasının üstüne
  mount(g: Group): void { g.position.y = 0.04; this.group.add(g); }
  readonly foot: { x: number; z: number; rotY: number; w: number; d: number };
  constructor(x: number, z: number, yaw: number) {
    const G = this.group, { w, d } = CELL, Z = d / 2 - 0.03;
    G.position.set(x, 0, z);
    G.rotation.y = yaw;
    // odada bu köşe loş: ışık eklemek yerine yüzeyler hafifçe kendinden aydınlık
    const alu = std(0xc3cbd1, 0.42, 0.35, { emissive: new Color(0x3a4a52) });
    const box = (a: number, b: number, c: number, m: Material, px: number, py: number, pz: number) => { const q = new Mesh(new BoxGeometry(a, b, c), m); q.position.set(px, py, pz); q.castShadow = q.receiveShadow = true; G.add(q); return q; };
    // zemin plakası ve önünde sarı-siyah bant
    box(w, 0.04, d, std(0x59646b, 0.65, 0.15, { emissive: new Color(0x1b2529) }), 0, 0.02, 0);
    const tape = canvas(256, 16, (g) => {
      g.fillStyle = "#e8b21c"; g.fillRect(0, 0, 256, 16);
      g.fillStyle = "#15181a";
      for (let i = -16; i < 256; i += 32) { g.beginPath(); g.moveTo(i, 16); g.lineTo(i + 16, 0); g.lineTo(i + 32, 0); g.lineTo(i + 16, 16); g.fill(); }
    });
    tape.wrapS = RepeatWrapping;
    tape.repeat.set(w / 0.5, 1);
    const tp = new Mesh(new PlaneGeometry(w - 0.1, 0.07), new MeshStandardMaterial({ map: tape, roughness: 0.7 }));
    tp.rotation.x = -Math.PI / 2;
    tp.position.set(0, 0.042, Z - 0.08);
    G.add(tp);
    // kamera askısı: masanın arkasında iki dikme, üst kuşak ve öne uzanan kol; kablo sol dikmeden çıkar
    const B = (a: [number, number, number], b: [number, number, number]) => G.add(bar(new Vector3(...a), new Vector3(...b), alu));
    const mx = 0.42, mz = -0.485, top = CAM.y + 0.24;
    for (const sx of [-1, 1]) B([sx * mx, 0.04, mz], [sx * mx, top, mz]);
    B([-mx + 0.02, top - 0.02, mz], [mx - 0.02, top - 0.02, mz]);
    B([0, top - 0.02, mz + 0.02], [0, top - 0.02, CAM.z + 0.02]);
    B([0, top - 0.04, CAM.z], [0, CAM.y + 0.1, CAM.z]);
    const cable = [[-mx, 1.1, -0.36], [-mx, 1.2, mz + 0.026], [-mx, top + 0.004, mz + 0.026], [-0.026, top + 0.004, mz + 0.026], [-0.026, top + 0.004, CAM.z], [-0.026, CAM.y + 0.11, CAM.z]].map((q) => new Vector3(...(q as [number, number, number])));
    G.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(cable, false, "catmullrom", 0.05), 90, 0.004, 6), std(0x1f7f5a, 0.6, 0, { emissive: new Color(0x0b3324) })));
    G.updateMatrixWorld(true);
    this.foot = { x, z, rotY: yaw, w, d };
  }
}
function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
