import { BoxGeometry, Color, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path, Shape } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { COLORS, PANEL_NEON_GAIN, PANELS, type PanelDef } from "./config";

// panoların şeritleri odanınkinden çok daha sönük (kullanıcı 2026-12-24: ortadaki duvarların ışığı azalsın)
const neonMaterial = new MeshBasicMaterial({ color: new Color(COLORS.neon).multiplyScalar(PANEL_NEON_GAIN) });

const panelMat = new MeshStandardMaterial({ color: COLORS.panel, roughness: 0.85, metalness: 0.05 });
const insetMat = new MeshStandardMaterial({ color: COLORS.panelInset, roughness: 0.6, metalness: 0.2 });

const BORDER = 0.17; // çerçeve kenar genişliği
const STRIP = 0.022; // ışık şeridi kalınlığı

function plain({ w, h, t }: PanelDef): Group {
  const g = new Group();
  const slab = new Mesh(new RoundedBoxGeometry(w, h, t, 2, 0.012), panelMat);
  slab.position.y = h / 2;
  g.add(slab);
  return g;
}

// Dış çerçeve (delikli şeklin kalınlaştırılması), içeride geride kalan koyu yüzey, iç kenarda ışık şeridi
function framed({ w, h, t }: PanelDef): Group {
  const g = new Group();
  const iw = w - 2 * BORDER, ih = h - 2 * BORDER;
  const outer = new Shape();
  outer.moveTo(-w / 2, 0).lineTo(w / 2, 0).lineTo(w / 2, h).lineTo(-w / 2, h).closePath();
  const hole = new Path();
  hole.moveTo(-iw / 2, BORDER).lineTo(-iw / 2, BORDER + ih).lineTo(iw / 2, BORDER + ih).lineTo(iw / 2, BORDER).closePath();
  outer.holes.push(hole);
  const frameGeo = new ExtrudeGeometry(outer, { depth: t, bevelEnabled: false });
  frameGeo.translate(0, 0, -t / 2);
  g.add(new Mesh(frameGeo, panelMat));

  const insetT = t * 0.35;
  const inset = new Mesh(new BoxGeometry(iw, ih, insetT), insetMat);
  inset.position.y = BORDER + ih / 2;
  g.add(inset);

  // iki yüzde de iç kenar boyunca dört şerit; çerçeve yüzüyle çakışıp titremesin diye 2 mm içeride
  const gap = 0.002, sw = iw - 2 * gap, sh = ih - 2 * gap;
  for (const side of [1, -1]) {
    const z = side * (insetT / 2 + STRIP / 2);
    const top = new BoxGeometry(sw, STRIP, STRIP);
    const vert = new BoxGeometry(STRIP, sh - 2 * STRIP, STRIP);
    for (const [geo, x, y] of [
      [top, 0, BORDER + gap + sh - STRIP / 2], [top, 0, BORDER + gap + STRIP / 2],
      [vert, -sw / 2 + STRIP / 2, BORDER + ih / 2], [vert, sw / 2 - STRIP / 2, BORDER + ih / 2],
    ] as const) {
      const s = new Mesh(geo, neonMaterial);
      s.position.set(x, y, z);
      g.add(s);
    }
  }
  return g;
}

export function buildPanels(): Group {
  const g = new Group();
  for (const def of PANELS) {
    const p = def.kind === "plain" ? plain(def) : framed(def);
    // tabanda zemine değen ince ışık
    const base = new Mesh(new BoxGeometry(def.w, 0.018, def.t + 0.02), neonMaterial);
    base.position.y = 0.009;
    p.add(base);
    p.position.set(def.x, 0, def.z);
    p.rotation.y = def.rotY;
    g.add(p);
  }
  return g;
}
