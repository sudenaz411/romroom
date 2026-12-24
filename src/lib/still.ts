import { BufferAttribute, BufferGeometry, Color, Group, Matrix3, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Vector3, type Material, type Object3D } from "three";

// Bir sahnenin o anki hâlini hareketsiz modele çevirir: görünen ağlar malzemelerine göre birleştirilir.
// Yüzlerce parça yerine birkaç on çizim olur; ışık içermez, malzemeler kopyadır.
type Bin = { mat: Material; pos: number[]; nor: number[]; uv: number[]; idx: number[] };
export function still(roots: Object3D[]): Group {
  const bins = new Map<string, Bin>(), p = new Vector3(), n3 = new Matrix3(), out = new Group();
  const add = (geo: BufferGeometry, mat: Material, m: Matrix4, start: number, count: number) => {
    const s = mat as MeshStandardMaterial;
    const key = [s.type, s.color?.getHex(), s.roughness, s.metalness, s.emissive?.getHex(), s.emissiveIntensity, s.map?.uuid, s.transparent && s.opacity, s.side, s.flatShading].join();
    let b = bins.get(key);
    if (!b) bins.set(key, (b = { mat, pos: [], nor: [], uv: [], idx: [] }));
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, base = b.pos.length / 3;
    n3.getNormalMatrix(m);
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i).applyMatrix4(m);
      b.pos.push(p.x, p.y, p.z);
      if (N) p.fromBufferAttribute(N, i).applyMatrix3(n3).normalize(); else p.set(0, 1, 0);
      b.nor.push(p.x, p.y, p.z);
      b.uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
    }
    const I = geo.index, end = Math.min(start + count, I ? I.count : P.count);
    for (let i = start; i < end; i++) b.idx.push(base + (I ? I.getX(i) : i));
  };
  const walk = (o: Object3D) => {
    if (!o.visible) return;
    if (o instanceof Mesh) {
      if (Array.isArray(o.material)) for (const g of o.geometry.groups) add(o.geometry, o.material[g.materialIndex ?? 0], o.matrixWorld, g.start, g.count);
      else add(o.geometry, o.material, o.matrixWorld, 0, Infinity);
    }
    o.children.forEach(walk);
  };
  for (const r of roots) { r.updateWorldMatrix(true, true); walk(r); }
  for (const b of bins.values()) {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(b.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(b.nor), 3));
    g.setAttribute("uv", new BufferAttribute(new Float32Array(b.uv), 2));
    g.setIndex(b.idx);
    const m = b.mat.clone();
    if (m instanceof MeshStandardMaterial && !(m instanceof MeshBasicMaterial)) {
      // oda loş: hücrenin LED ışığı altındaymış gibi hafif kendinden aydınlık
      m.metalness = Math.min(m.metalness, 0.4);
      m.emissive = m.emissive.clone().multiplyScalar(m.emissiveIntensity).add(new Color().copy(m.color).multiplyScalar(0.32));
      m.emissiveIntensity = 1;
      if (m.map) m.emissiveMap = m.map;
    }
    out.add(new Mesh(g, m));
  }
  return out;
}
