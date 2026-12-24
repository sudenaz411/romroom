import { Group, Mesh, Object3D, Quaternion, Vector3, type MeshStandardMaterial } from "three";
import type { Uniform } from "./common";
import type { JointModule } from "./joint-module";

// İki robot da bu biçime çevrilir: parçalar (ayrılabilir gövdeler), eklemler (döndürülebilir), takım bağlantısı
export type PartKind = "link" | "tool";
export interface ArmPart {
  key: string;
  kind: PartKind;
  node: Object3D | null; // ayrılınca kayan düğüm (alt düğümler onunla gider)
  dir: Vector3; // ebeveyn çerçevesinde ayrılma yönü
  d: number; // ayrılma mesafesi (model birimi)
  joint: number | null; // bu parçayı döndüren eklem
  meshes: Mesh[];
  mats: MeshStandardMaterial[];
  rim: Uniform;
  base: Vector3;
  open: boolean;
  k: number;
  userData?: { second: Object3D; base2: Vector3; dir2: Vector3 };
}
export interface ArmJoint {
  key: string;
  node: Object3D;
  axis: Vector3; // düğümün kendi çerçevesinde
  rest: Quaternion; // açı 0 iken düğümün dönüşü
  home: number; // sergi duruşu (radyan)
  min: number;
  max: number;
  ratio: number; // redüktör oranı
  gravity: number; // yerçekimi yükü (temsili, sim birimi)
  module: JointModule;
  q: number;
}
export interface RobotModel {
  kind: "staubli" | "cobot";
  root: Group; // dünyaya konan, ölçekli kök
  parts: ArmPart[];
  joints: ArmJoint[];
  tool0: Object3D;
  tcp: Vector3; // takımın iş noktası (tool0 çerçevesinde): şırınganın ucu ya da parmakların arası
  scale: number;
  grip: number; // tutucu: 0 açık, 1 kapalı (dışarıdan yazılır)
  nozzle?: Object3D; // Stäubli: dozaj şırıngası (yalnız çalışırken görünür)
  tick?: (dt: number, t: number) => void; // tutucunun kendi hareketi
}

const _q = new Quaternion();
export function setJoint(j: ArmJoint, q: number): void {
  j.q = q;
  j.node.quaternion.copy(j.rest).multiply(_q.setFromAxisAngle(j.axis, q));
}

// Ters kinematik (sayısal, sönümlü en küçük kareler): iş noktası hedefe gelsin, takım ekseni (tool0 +z) aşağı baksın.
// Robotun kendi sahne ağacı kullanılır; eklemler sonunda eski açılarına döner. Dönüş: açılar ve kalan hata (m).
const DOWN = new Vector3(0, -1, 0);
export function solveIK(R: RobotModel, target: Vector3, seed: number[], iters = 120): { q: number[]; err: number } {
  const q = seed.slice();
  const saved = R.joints.map((j) => j.q);
  const n = 5; // 6. eklem takımı kendi ekseninde döndürür, konumu değiştirmez
  const p = new Vector3(), z = new Vector3();
  const resid = (out: number[]) => {
    R.joints.forEach((j, i) => setJoint(j, q[i]));
    R.root.updateMatrixWorld(true);
    p.copy(R.tcp).applyMatrix4(R.tool0.matrixWorld);
    z.set(0, 0, 1).transformDirection(R.tool0.matrixWorld);
    const w = 0.25 * R.scale; // yön hatasının ağırlığı (metre karşılığı)
    out[0] = target.x - p.x; out[1] = target.y - p.y; out[2] = target.z - p.z;
    out[3] = (DOWN.x - z.x) * w; out[4] = (DOWN.y - z.y) * w; out[5] = (DOWN.z - z.z) * w;
  };
  const e = new Array(6).fill(0), e2 = new Array(6).fill(0);
  const J: number[][] = Array.from({ length: 6 }, () => new Array(n).fill(0));
  let err = Infinity;
  for (let it = 0; it < iters; it++) {
    resid(e);
    err = Math.hypot(e[0], e[1], e[2]);
    if (err < 1e-4 && Math.hypot(e[3], e[4], e[5]) < 1e-3) break;
    const h = 1e-4;
    for (let k = 0; k < n; k++) {
      q[k] += h;
      resid(e2);
      q[k] -= h;
      for (let r = 0; r < 6; r++) J[r][k] = -(e2[r] - e[r]) / h; // d(tcp)/dq
    }
    // Δq = Jᵀ (J Jᵀ + λ² I)⁻¹ e
    const lam2 = 0.0004;
    const A = Array.from({ length: 6 }, (_, r) => Array.from({ length: 6 }, (_, c) => {
      let s = r === c ? lam2 : 0;
      for (let k = 0; k < n; k++) s += J[r][k] * J[c][k];
      return s;
    }));
    const y = solve6(A, e.slice());
    for (let k = 0; k < n; k++) {
      let d = 0;
      for (let r = 0; r < 6; r++) d += J[r][k] * y[r];
      const j = R.joints[k];
      q[k] = Math.min(j.max, Math.max(j.min, q[k] + Math.max(-0.2, Math.min(0.2, d))));
    }
  }
  R.joints.forEach((j, i) => setJoint(j, saved[i]));
  R.root.updateMatrixWorld(true);
  return { q, err };
}

function solve6(A: number[][], b: number[]): number[] {
  const m = A.length;
  for (let c = 0; c < m; c++) {
    let piv = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    [b[c], b[piv]] = [b[piv], b[c]];
    for (let r = c + 1; r < m; r++) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k < m; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(m).fill(0);
  for (let r = m - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < m; k++) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
  return x;
}

export function makePart(key: string, kind: PartKind, node: Object3D | null, own: Object3D[], dir: number[], d: number, joint: number | null): ArmPart {
  const meshes: Mesh[] = [];
  for (const o of own) o.traverse((m) => { if ((m as Mesh).isMesh) meshes.push(m as Mesh); });
  return {
    key, kind, node, dir: new Vector3(...(dir.length ? dir : [0, 0, 0])).normalize(), d, joint, meshes, mats: [],
    rim: { value: 0 }, base: node ? node.position.clone() : new Vector3(), open: false, k: 0,
  };
}
