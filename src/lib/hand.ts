import { CatmullRomCurve3, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, SphereGeometry, TubeGeometry, Vector3 } from "three";
import { std } from "../exhibits/common";

// Eldivenli sağ el, robot bileğini şişe tutar gibi kavrar. Yerel y: bileğin ekseni; avuç +x yüzünde,
// parmaklar +z önünden dolanır, başparmak arkadan karşılar, ön kol geriye ve dışarı uzanır.
const R = 0.0375; // UR5e bilek yarıçapı

export function buildHand(): Group {
  const G = new Group(), glove = std(0x7d868c, 0.9, 0), cuff = std(0x2c3236, 0.85, 0);
  const add = (m: Mesh) => { m.castShadow = true; G.add(m); return m; };
  const at = (deg: number, r: number, y: number) => new Vector3(Math.cos((deg * Math.PI) / 180) * r, y, Math.sin((deg * Math.PI) / 180) * r);
  // boğumlu parmak: yay üstünde, uca doğru incelen boru, yuvarlak uç ve boğum kabartıları
  const finger = (pts: Vector3[], r0: number, r1: number) => {
    const c = new CatmullRomCurve3(pts), n = 28, g = new TubeGeometry(c, n, 1, 12), P = g.attributes.position, q = new Vector3();
    for (let i = 0; i <= n; i++) {
      const k = i / n, o = c.getPointAt(k), r = (r0 + (r1 - r0) * k) * (1 + 0.07 * Math.exp(-(((k - 0.38) / 0.05) ** 2)) + 0.06 * Math.exp(-(((k - 0.7) / 0.05) ** 2)));
      for (let j = 0; j <= 12; j++) { const a = i * 13 + j; q.fromBufferAttribute(P, a).sub(o).multiplyScalar(r).add(o); P.setXYZ(a, q.x, q.y, q.z); }
    }
    g.computeVertexNormals();
    add(new Mesh(g, glove));
    for (const [p, r] of [[pts[0], r0], [pts[pts.length - 1], r1]] as const) { const s = add(new Mesh(new SphereGeometry(r, 16, 12), glove)); s.position.copy(p); }
  };
  const L = [172, 186, 180, 160]; // işaret, orta, yüzük, serçe: nereye kadar dolanır (derece)
  for (let i = 0; i < 4; i++) {
    const y = 0.0285 - i * 0.019, r = 0.0092 - (i === 3 ? 0.0012 : 0), d = R + r;
    finger([at(18, d + 0.007, y * 0.95), at(48, d + 0.005, y), at(85, d + 0.002, y), at(125, d, y), at(L[i], d, y)], r + 0.0008, r - 0.0014);
  }
  finger([at(-38, R + 0.017, -0.006), at(-68, R + 0.014, 0.012), at(-105, R + 0.0105, 0.021), at(-142, R + 0.009, 0.024)], 0.0135, 0.0095); // başparmak
  // avuç ve el sırtı: parmak köklerinden bileğe uzanan yassı gövde
  const palm = add(new Mesh(new SphereGeometry(1, 28, 20), glove));
  palm.scale.set(0.0165, 0.041, 0.05);
  palm.position.set(R + 0.0155, 0, -0.012);
  const heel = add(new Mesh(new SphereGeometry(1, 24, 18), glove));
  heel.scale.set(0.02, 0.031, 0.034);
  heel.position.set(R + 0.021, 0, -0.045);
  // ön kol: elin arkasından geriye, dışarı ve biraz aşağı; ucu saydamlaşır (kesik kol gibi durmasın)
  const wrist = new Vector3(R + 0.026, 0, -0.062), dir = new Vector3(0.45, -0.2, -0.87).normalize();
  const limb = (r0: number, r1: number, a: number, b: number, mat: MeshStandardMaterial) => {
    const m = add(new Mesh(new CylinderGeometry(r1, r0, b - a, 28, 12), mat));
    m.position.copy(wrist).addScaledVector(dir, (a + b) / 2);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir);
    m.scale.z = 0.86;
    return m;
  };
  limb(0.026, 0.0295, -0.012, 0.035, glove);
  limb(0.0325, 0.0335, 0.026, 0.044, cuff);
  const cloth = new MeshStandardMaterial({ color: 0x2b4a66, roughness: 0.95, metalness: 0, transparent: true, vertexColors: true });
  const sleeve = limb(0.032, 0.05, 0.04, 0.34, cloth), P = sleeve.geometry.attributes.position;
  const col: number[] = [];
  for (let i = 0; i < P.count; i++) { const k = P.getY(i) / 0.3 + 0.5; col.push(1, 1, 1, Math.min(1, (1 - k) / 0.45)); }
  sleeve.geometry.setAttribute("color", new Float32BufferAttribute(col, 4));
  sleeve.castShadow = false;
  G.rotation.y = -1.45; // ön kol odanın önüne ve sağa (operatörün durduğu yer) bakar
  return G;
}
