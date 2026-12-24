import { BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3 } from "three";
import { COLORS } from "../config";
import { HOME } from "../content";
import { std } from "../exhibits/common";

// Odadaki kütüphane ekranı: ayaklı büyük ekran. Önüne gelince E ile tam ekran kütüphane açılır.
export class Kiosk {
  readonly group = new Group();
  readonly front: Vector3;
  readonly look: Vector3;
  readonly foot: { x: number; z: number; rotY: number; w: number; d: number };

  constructor(x: number, z: number, yaw: number) {
    const G = this.group;
    G.position.set(x, 0, z);
    G.rotation.y = yaw;
    const dark = std(0x1a2125, 0.5, 0.5), alu = std(0xaab3b9, 0.35, 0.85);
    const base = new Mesh(new BoxGeometry(0.62, 0.03, 0.42), dark);
    base.position.y = 0.015;
    const col = new Mesh(new BoxGeometry(0.11, 1.12, 0.06), alu);
    col.position.set(0, 0.6, -0.08);
    const housing = new Mesh(new BoxGeometry(1.2, 0.7, 0.06), std(0x0d1114, 0.4, 0.5));
    housing.position.set(0, 1.45, -0.04);
    const tex = new CanvasTexture(drawScreen());
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
    const sm = new MeshBasicMaterial({ map: tex });
    sm.color.multiplyScalar(0.82); // parıltı eşiğinin biraz altında
    const screen = new Mesh(new PlaneGeometry(1.15, 0.647), sm);
    screen.position.set(0, 1.45, -0.009);
    // altta ince neon şerit (odadaki gibi)
    const neon = new MeshBasicMaterial({ color: COLORS.neon });
    const strip = new Mesh(new BoxGeometry(0.6, 0.006, 0.006), neon);
    strip.position.set(0, 0.032, 0.212);
    for (const m of [base, col, housing]) { m.castShadow = true; m.receiveShadow = true; }
    G.add(base, col, housing, screen, strip);
    G.updateMatrixWorld(true);
    this.front = G.localToWorld(new Vector3(0, 1.6, 1.25));
    this.look = G.localToWorld(new Vector3(0, 1.45, 0));
    this.foot = { x, z, rotY: yaw, w: 0.85, d: 0.42 };
  }
}

function drawScreen(): HTMLCanvasElement {
  const W = 1600, H = 900;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d")!;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#08202a");
  bg.addColorStop(1, "#04090c");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.textAlign = "center";
  // iki büyük seçenek (açılan ilk sayfayla aynı)
  [HOME.field, HOME.library].forEach((c, i) => {
    const x = 70 + i * 750, y = 130, w = 710, h = 560, m = x + w / 2;
    g.fillStyle = "rgba(29,142,163,0.45)";
    round(g, x, y, w, h, 30);
    g.fill();
    g.strokeStyle = "rgba(127,233,247,0.8)";
    g.lineWidth = 4;
    g.stroke();
    g.fillStyle = "#f2fbff";
    g.font = "700 50px Inter, Segoe UI, sans-serif";
    g.fillText(c.name, m, y + 165);
    g.fillStyle = "#7fe9f7";
    g.font = "500 34px Inter, Segoe UI, sans-serif";
    g.fillText(c.tr, m, y + 225);
    g.fillStyle = "#c9dee5";
    g.font = "400 32px Inter, Segoe UI, sans-serif";
    let line = "", ly = y + 315;
    for (const t of c.what.split(" ")) {
      if (g.measureText(`${line} ${t}`).width > w - 90) { g.fillText(line, m, ly); ly += 46; line = t; } else line = line ? `${line} ${t}` : t;
    }
    g.fillText(line, m, ly);
  });
  g.fillStyle = "#dff6fb";
  g.font = "600 38px Inter, Segoe UI, sans-serif";
  g.fillText("Önüne gel, E ile aç", W / 2, 800);
  return cv;
}
function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
