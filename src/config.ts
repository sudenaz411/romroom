// Bütün ölçüler metre. Oda merkezi x=0, z=0; giriş (kamera tarafı) +z, arka duvar -z.
// Odanın ölçeği: yerleşim (lambalar, panolar, sergiler, kamera noktaları) bununla büyür; eşyaların kendi boyu değişmez.
export const K = 1.15; // 2026-12-24: oda %15 büyütüldü (8 × 10 × 3.4 m idi)
export const ROOM = { width: 8 * K, depth: 10 * K, height: 3.4 * K };

export const COLORS = {
  neon: 0x19e6ff,
  wall: 0x336877,
  ceiling: 0x0c1317,
  coffer: 0x26363d,
  panel: 0x4d7783,
  panelInset: 0x1d3b45,
  lampShade: 0x2c3940,
  lampLight: 0xfff4e6,
};

// Neon şeritlerin parlaklık çarpanı (bloom bunu yayar)
export const NEON_GAIN = 2.2;
export const PANEL_NEON_GAIN = 0.75; // ortadaki panoların şeritleri: parlamaz, yalnız renk verir

export const CEILING = { cell: 0.42, beamDepth: 0.2, beamWidth: 0.05, stripDrop: 0.24 };

// Lamba sıraları panoların tam üstüne düşmesin (spot, pano yüzünde leke yapıyor)
export const LAMPS = {
  xs: [-2.7, 0, 2.7].map((v) => v * K),
  zs: [-3.7, -1.1, 2.0, 4.0].map((v) => v * K),
  drop: 0.38, // kirişlerin altından aşağı sarkma
};

// Ortadaki panolar. rotY radyan; çerçeveli panonun ışıklı yüzü yerel +z'ye bakar.
export type PanelDef = { kind: "plain" | "framed"; x: number; z: number; rotY: number; w: number; h: number; t: number };
const ROOM_D2 = ROOM.depth / 2;
export const PANELS: PanelDef[] = [
  // 2026-12-24: ortadaki düz pano ve iki yan pano kaldırıldı; arkadaki çerçeveli pano robotların arka fonu
  { kind: "framed", x: 0, z: -ROOM_D2 + 0.4, rotY: 0, w: 1.7, h: 2.05, t: 0.2 }, // arka duvarın önünde
];

export const CAMERA = { fov: 62, pos: [0.4 * K, 1.95, 4.7 * K] as const, target: [0, 1.25, -1 * K] as const };
