import {
  BoxGeometry, CircleGeometry, Color, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, MeshStandardMaterial, PlaneGeometry, SpotLight, Vector2,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { bake, LIVE_LAMPS, SPOT } from "./bake";
import { CEILING, COLORS, LAMPS, NEON_GAIN, ROOM } from "./config";
import { floorTextures, plasterTexture, wallGlowTexture } from "./textures";

const { width: W, depth: D, height: H } = ROOM;

export const neonMaterial = new MeshBasicMaterial({ color: new Color(COLORS.neon).multiplyScalar(NEON_GAIN) });

function floor(): Mesh<PlaneGeometry, MeshStandardMaterial> {
  const { map, roughnessMap, tiles } = floorTextures();
  const lightMap = bake(72, 90, (u, v, p, n) => { p.set((u - 0.5) * W, 0, (0.5 - v) * D); n.set(0, 1, 0); });
  for (const t of [map, roughnessMap]) t.repeat.set(W / tiles, D / tiles);
  const mesh = new Mesh(
    new PlaneGeometry(W, D),
    new MeshStandardMaterial({ map, roughnessMap, lightMap, roughness: 1, metalness: 0.15 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

// Dört duvar, içe bakan düzlemler. Alt ve üst kenardaki camgöbeği iz emissiveMap ile.
function walls(): Group {
  const g = new Group();
  const glow = wallGlowTexture();
  const defs = [
    { len: W, x: 0, z: -D / 2, rotY: 0 },
    { len: W, x: 0, z: D / 2, rotY: Math.PI },
    { len: D, x: -W / 2, z: 0, rotY: Math.PI / 2 },
    { len: D, x: W / 2, z: 0, rotY: -Math.PI / 2 },
  ];
  defs.forEach(({ len, x, z, rotY }, i) => {
    const map = plasterTexture(11 + i);
    map.repeat.set(len / 2.5, H / 2.5);
    const nx = Math.sin(rotY), nz = Math.cos(rotY);
    const lightMap = bake(64, 28, (u, v, p, n) => { const k = (u - 0.5) * len; p.set(x + nz * k, v * H, z - nx * k); n.set(nx, 0, nz); });
    const wall = new Mesh(
      new PlaneGeometry(len, H),
      new MeshLambertMaterial({
        color: COLORS.wall, map, lightMap,
        emissive: COLORS.neon, emissiveMap: glow, emissiveIntensity: 0.1,
      }),
    );
    wall.position.set(x, H / 2, z);
    wall.rotation.y = rotY;
    g.add(wall);

    // Zemin ve tavan şeritleri: duvardan 2 cm içeride
    for (const y of [0.045, H - CEILING.stripDrop]) {
      const strip = new Mesh(new BoxGeometry(len - 0.04, 0.035, 0.025), neonMaterial);
      strip.position.set(x + nx * 0.02, y, z + nz * 0.02);
      strip.rotation.y = rotY;
      g.add(strip);
    }
    // Şeritlerin yere, duvara ve kafes tavana vurduğu ışık bake.ts'te haritaya işlenir
  });
  return g;
}

// Kafes tavan: tavan düzlemi ve altında iki yönde sık kirişler (tek mesh)
function ceiling(): Group {
  const g = new Group();
  const slab = new Mesh(new PlaneGeometry(W, D), new MeshLambertMaterial({ color: COLORS.ceiling, lightMap: bake(48, 60, (u, v, p, n) => { p.set((u - 0.5) * W, H, (v - 0.5) * D); n.set(0, -1, 0); }) }));
  slab.rotation.x = Math.PI / 2;
  slab.position.y = H;
  g.add(slab);

  const { cell, beamDepth: bd, beamWidth: bw } = CEILING;
  const parts: BoxGeometry[] = [];
  for (let z = -D / 2 + cell; z < D / 2 - 0.01; z += cell) parts.push(new BoxGeometry(W, bd, bw).translate(0, H - bd / 2, z) as BoxGeometry);
  for (let x = -W / 2 + cell; x < W / 2 - 0.01; x += cell) parts.push(new BoxGeometry(bw, bd, D).translate(x, H - bd / 2, 0) as BoxGeometry);
  // ışık haritası beş şerit: kirişlerin +x, -x, +z, -z ve alt yüzleri
  const geo = mergeGeometries(parts), nor = geo.attributes.normal, pos = geo.attributes.position, uv = geo.attributes.uv, S = 40;
  const face = (nx: number, nz: number) => (nx > 0.5 ? 0 : nx < -0.5 ? 1 : nz > 0.5 ? 2 : nz < -0.5 ? 3 : 4);
  for (let i = 0; i < uv.count; i++) {
    const u = 0.5 / S + (pos.getX(i) / W + 0.5) * (1 - 1 / S);
    uv.setXY(i, (face(nor.getX(i), nor.getZ(i)) + u) / 5, pos.getZ(i) / D + 0.5);
  }
  const lightMap = bake(S * 5, 50, (u, v, p, n) => {
    const f = Math.floor(u * 5);
    p.set((u * 5 - f - 0.5) * W, H - bd / 2, (v - 0.5) * D);
    n.set([1, -1, 0, 0, 0][f], f === 4 ? -1 : 0, [0, 0, 1, -1, 0][f]);
  });
  const beams = new Mesh(geo, new MeshStandardMaterial({ color: COLORS.coffer, roughness: 0.55, metalness: 0.5, lightMap }));
  g.add(beams);
  return g;
}

// Çan biçimli sarkıt lamba, altı ışık veren disk, altında aşağı bakan spot (yalnız eşyaların üstündekiler canlı)
function lamps(): Group {
  const g = new Group();
  const profile = [
    [0.0, 0], [0.07, 0], [0.08, -0.04], [0.1, -0.14], [0.15, -0.24], [0.19, -0.29], [0.2, -0.3],
  ].map(([r, y]) => new Vector2(r, y));
  const shadeGeo = new LatheGeometry(profile, 40);
  const shadeMat = new MeshStandardMaterial({ color: COLORS.lampShade, roughness: 0.38, metalness: 0.85, side: DoubleSide });
  const rodGeo = new CylinderGeometry(0.008, 0.008, LAMPS.drop, 8).translate(0, LAMPS.drop / 2, 0);
  const diskGeo = new CircleGeometry(0.15, 32).rotateX(Math.PI / 2);
  const diskMat = new MeshBasicMaterial({ color: new Color(COLORS.lampLight).multiplyScalar(5) });

  for (const x of LAMPS.xs) for (const z of LAMPS.zs) {
    const lamp = new Group();
    lamp.position.set(x, H - CEILING.beamDepth - LAMPS.drop, z);
    lamp.add(new Mesh(rodGeo, shadeMat), new Mesh(shadeGeo, shadeMat));
    const disk = new Mesh(diskGeo, diskMat);
    disk.position.y = -0.26; // abajurun bu yükseklikteki yarıçapı 0.166, disk ona değmesin
    lamp.add(disk);
    if (LIVE_LAMPS.some((l) => l.x === x && l.z === z)) {
      const spot = new SpotLight(COLORS.lampLight, SPOT.power, 0, SPOT.angle, 1, 2);
      spot.position.y = -0.27;
      spot.target.position.set(0, -3, 0);
      lamp.add(spot, spot.target);
    }
    g.add(lamp);
  }
  return g;
}

export function buildRoom(): Group & { floor: ReturnType<typeof floor> } {
  const g = Object.assign(new Group(), { floor: floor() });
  g.add(g.floor, walls(), ceiling(), lamps());
  return g;
}
