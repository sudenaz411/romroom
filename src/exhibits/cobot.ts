import { Box3, Group, Mesh, MeshStandardMaterial, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { JointModule } from "./joint-module";
import { makePart, setJoint, type ArmJoint, type RobotModel } from "./robot";

// UR5e (Universal Robots, BSD-3) ve Robotiq 2F-85 (Robotiq, BSD-3): ROM-game'deki models/robots/ur5e-gripper ile aynı dosya.
// Düğümler URDF çerçeveleri: j1–j6 kendi z eksenleri çevresinde döner.
const FILE = "models/ur5e-gripper/ur5e-gripper.glb";
const POSE = [0, -1.75, 1.75, -1.55, -1.57, 0]; // ROM-game sergi duruşu: kol yukarıda, gripper öne ve aşağı
// modül: c eksen boyunca kayma, r yarıçap, out ayrılınca eksen boyunca dışarı çıkış (işaretli, m)
const MOD = [
  { c: -0.035, r: 0.058, out: -0.3 },
  { c: 0.0, r: 0.058, out: -0.27 },
  { c: 0.0, r: 0.046, out: -0.23 },
  { c: 0.0, r: 0.036, out: -0.19 },
  { c: 0.0, r: 0.036, out: -0.19 },
  { c: 0.0, r: 0.034, out: 0.18 },
];
const GRAVITY = [0, 100, 60, 10, 3, 0];
const PARTS: { key: string; nodes: string[]; dir: number[]; d: number; joint: number | null; kind: "link" | "tool" }[] = [
  { key: "taban", nodes: ["taban"], dir: [], d: 0, joint: null, kind: "link" },
  { key: "omuz", nodes: ["j1"], dir: [0, 0, 1], d: 0.12, joint: 0, kind: "link" },
  { key: "ustkol", nodes: ["j2"], dir: [0, -1, 0], d: 0.12, joint: 1, kind: "link" },
  { key: "onkol", nodes: ["j3"], dir: [-1, 0, 0], d: 0.12, joint: 2, kind: "link" },
  { key: "bilek1", nodes: ["j4"], dir: [-0.3922, 0, 0.1333], d: 0.14, joint: 3, kind: "link" },
  { key: "bilek2", nodes: ["j5"], dir: [0, -1, 0], d: 0.14, joint: 4, kind: "link" },
  { key: "bilek3", nodes: ["j6"], dir: [0, 1, 0], d: 0.14, joint: 5, kind: "link" },
  { key: "adaptor", nodes: ["adaptor"], dir: [0, 0, 1], d: 0.1, joint: null, kind: "tool" },
  { key: "gripper", nodes: ["gripper"], dir: [0, 0, 1], d: 0.12, joint: null, kind: "tool" },
  { key: "parmak", nodes: ["parmak-sol", "parmak-sag"], dir: [1, 0, 0.25], d: 0.07, joint: null, kind: "tool" },
];
const LOOK: Record<string, [number, number]> = { LinkGrey: [0.5, 0.35], JointGrey: [0.2, 0.5], URBlue: [0.05, 0.45], Black: [0.1, 0.6] };

export async function buildCobot(scale: number): Promise<RobotModel> {
  let gltf: Awaited<ReturnType<GLTFLoader["loadAsync"]>> | null = null;
  for (let k = 0; !gltf; k++) {
    try { gltf = await new GLTFLoader().loadAsync(FILE); }
    catch (e) { if (k >= 3) throw e; await new Promise((r) => setTimeout(r, 400 * (k + 1))); } // ağ hatasında yeniden dene
  }
  const model = gltf.scene.getObjectByName("ur5e-gripper") ?? gltf.scene;
  const root = new Group();
  root.scale.setScalar(scale);
  root.add(gltf.scene);
  model.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    const mat = m.material as MeshStandardMaterial;
    const [mt, ro] = LOOK[mat.name] ?? [0.3, 0.45];
    mat.metalness = mt;
    mat.roughness = ro;
  });
  const get = (n: string) => model.getObjectByName(n)!;

  const joints: ArmJoint[] = POSE.map((home, i) => {
    const node = get(`j${i + 1}`);
    const rest = node.quaternion.clone();
    const axisP = new Vector3(0, 0, 1).applyQuaternion(rest); // eklem ekseni ebeveyn çerçevesinde
    const cfg = MOD[i];
    const m = new JointModule(cfg.r, { reducer: "harmonic", driver: true });
    node.parent!.add(m.mount);
    const outward = i === 0 ? new Vector3(0.3, 0, 0) : axisP.clone().multiplyScalar(cfg.out);
    m.place(node.position.clone().addScaledVector(axisP, cfg.c), axisP, outward);
    return { key: `j${i + 1}`, node, axis: new Vector3(0, 0, 1), rest, home, min: -2 * Math.PI, max: 2 * Math.PI, ratio: 101, gravity: GRAVITY[i], module: m, q: 0 };
  });
  for (const j of joints) setJoint(j, j.home);

  // parçanın kendi gövdesi: düğümün '-m' çocukları (alttaki eklemler başka parça); parmaklar bütün
  const parts = PARTS.map((p) => {
    const nodes = p.nodes.map(get);
    const own: Object3D[] = p.key === "parmak" ? nodes : nodes.flatMap((n) => n.children.filter((c) => c.name.endsWith("-m")));
    const part = makePart(p.key, p.kind, nodes[0], own, p.dir, p.d, p.joint);
    if (p.key === "parmak") {
      // iki parmak ters yönlere açılır: ikinci düğümü ayrıca taşı
      part.userData = { second: nodes[1], base2: nodes[1].position.clone(), dir2: new Vector3(-1, 0, 0.25).normalize() };
    }
    return part;
  });

  const knuck = ["knuckle-sol", "knuckle-sag", "inner-sol", "inner-sag", "tip-sol", "tip-sag"].map((n) => model.getObjectByName(n));
  const sgn = [-1, 1, -1, 1, 1, -1]; // URDF mimic: aynı açı, işaretler farklı
  // iş noktası: parmak yastıklarının ucuna yakın. Düğümlerin yerinden değil parmak ağının gerçek ucundan bulunur
  // (düğümler uçtan ~6 cm yukarıda; onlara göre alınca parmaklar masanın ve soketin içine giriyordu).
  const tool0 = get("tool0");
  root.updateMatrixWorld(true);
  let end = 0;
  const toTool = tool0.matrixWorld.clone().invert();
  for (const n of ["tip-sol", "tip-sag"]) model.getObjectByName(n)!.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    end = Math.max(end, new Box3().setFromBufferAttribute(o.geometry.attributes.position).applyMatrix4(toTool.clone().multiply(o.matrixWorld)).max.z);
  });
  const tcp = new Vector3(0, 0, end - 0.005); // parmaklar kapandıkça uç 1.3 cm daha uzar

  let g = 0;
  const R: RobotModel = {
    kind: "cobot", root, parts, joints, tool0, tcp, scale, grip: 0,
    tick: (dt) => {
      // elektrikli tutucu: yumuşak kapanır; 0.42 rad 5 cm'lik parçayı kavrar (temsili)
      g += (R.grip - g) * Math.min(1, dt * 5);
      const q = 0.04 + 0.38 * g;
      knuck.forEach((n, i) => { if (n) n.rotation.y = sgn[i] * q; });
    },
  };
  return R;
}
