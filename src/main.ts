import {
  ACESFilmicToneMapping, Color, HalfFloatType, HemisphereLight, Mesh, MeshBasicMaterial, PerspectiveCamera, PMREMGenerator, Scene, Vector2, Vector3,
  WebGLRenderer, WebGLRenderTarget, type Material, type MeshLambertMaterial, type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { AutoRes } from "./autores";
import { CAMERA, ROOM } from "./config";
import { AIStation } from "./ai/station";
import { startAI } from "./ai/ui";
import { Exhibit } from "./exhibits/exhibit";
import { EmptyCell } from "./lib/emptycell";
import { Kiosk } from "./lib/kiosk";
import { startLib } from "./lib/ui";
import { Game } from "./tour";
import { UI } from "./ui-state";
import { startInspect } from "./inspect";
import { buildPanels } from "./panels";
import { buildRoom } from "./room";

const game = new Game(); // ana menü hemen görünür; oda arkada yüklenir
await new Promise((r) => setTimeout(r, 40)); // menü ekrana çizilsin, oda ondan sonra kurulsun
const canvas = document.getElementById("app") as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: false }); // kenar yumuşatma composer'ın hedefinde
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;

const scene = new Scene();
scene.background = new Color(0x05080a);
// alttan gelen renk: zemindeki neon ve lamba ışığının tavana yansıması
scene.add(new HemisphereLight(0x7fb4c4, 0x2a5260, 0.8));
const room = buildRoom();
scene.add(room, buildPanels());

// Yansımalar için sahne bir kez küp haritaya çizilir (giriş ile panolar arasından)
// ışıksız kopyalarla (ışık haritası yeter): yoksa yalnız bu çizim için ayrı gölgelendiriciler derlenir
const swapped: [Mesh, Material | Material[]][] = [];
scene.traverse((o) => {
  if (!(o instanceof Mesh) || o.material instanceof MeshBasicMaterial) return;
  const m = o.material as MeshLambertMaterial;
  swapped.push([o, m]);
  o.material = new MeshBasicMaterial({ color: m.color, map: m.map, lightMap: m.lightMap, side: m.side });
});
const env = new PMREMGenerator(renderer).fromScene(scene, 0.01, 0.05, 30, { position: new Vector3(0, 1.6, 2.6) }).texture;
for (const [o, m] of swapped) o.material = m;
scene.environment = env;
scene.environmentIntensity = 0.5;
room.floor.material.envMap = env;
room.floor.material.envMapIntensity = 1;

const camera = new PerspectiveCamera(CAMERA.fov, 1, 0.05, 60);
camera.position.set(...CAMERA.pos);
const controls = new OrbitControls(camera, canvas);
controls.target.set(...CAMERA.target);
controls.enableDamping = true;
controls.maxDistance = ROOM.depth * 0.6;
controls.maxPolarAngle = Math.PI * 0.55;

// Ara görüntüde de kenar yumuşatma olsun (yoksa ince neon şeritler kesik kesik görünür)
const composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.32, 0.25, 0.95);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// bloom zaten bulanık: yarı çözünürlük yeter
const bloomSize = bloom.setSize.bind(bloom);
bloom.setSize = (w, h) => bloomSize(w / 2, h / 2);

const res = new AutoRes(Math.min(window.devicePixelRatio, 1.5), 0.7, resize);
function resize(): void {
  const { clientWidth: w, clientHeight: h } = canvas;
  renderer.setPixelRatio(res.ratio);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(res.ratio);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

// her modül her karede çağrılacak işini buraya ekler
export const tickers: ((dt: number, t: number) => void)[] = [];
let last = performance.now();
let simT = 0;
// Kare sınırı: 144 Hz ekranda boş yere 144 kare çizip bilgisayarı ısıtmasın. En çok ~60 kare;
// bir şey hareket etmiyor ve kullanıcı dokunmuyorsa 12 kare.
let lastInput = performance.now();
const keysDown = new Set<string>();
for (const e of ["pointermove", "pointerdown", "wheel", "keydown"]) window.addEventListener(e, () => { lastInput = performance.now(); }, { capture: true, passive: true });
window.addEventListener("keydown", (e) => keysDown.add(e.code), true);
window.addEventListener("keyup", (e) => keysDown.delete(e.code), true);
window.addEventListener("blur", () => keysDown.clear());
const busy = () => keysDown.size > 0 || UI.tour || (UI.game && performance.now() - lastInput < 60000) || UI.libBusy || station.running || exhibits.some((x) => x.running || x.sims.some((s) => s.moving));
const frame = (now: number): void => {
  const idle = UI.paused || (now - lastInput > 3000 && !busy());
  if (now - last < (idle ? 80 : 15.5)) return;
  if (!UI.overlay && !idle && !UI.idle) res.frame(now - last);
  UI.idle = idle;
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (!UI.paused) { // P: her şey donar, yalnız çizim sürer
    simT += dt;
    for (const tick of tickers) tick(dt, simT);
    game.tick(dt);
    game.camera(dt, camera);
  }
  if (controls.enabled && !UI.paused) controls.update(); // yürürken kamerayı inspect.ts sürer
  if (!UI.overlay) composer.render(); // tam ekran kütüphane açıkken oda çizilmez
  canvas.dataset.ready = "1";
};

// sergiler: solda endüstriyel robot, sağda cobot; kabinler yanlarında
const exhibits = [
  // yan yana, arka duvarın önünde (pano arkalarında); ikisinin de çalışma alanı odaya (+z, girişe) bakar
    new Exhibit("staubli", -1.1, -4.2, -0.04, { x: -2.7, z: -4.95, yaw: 0.5 }),
  new Exhibit("cobot", 1.1, -4.2, -1.88, { x: 2.7, z: -4.95, yaw: -0.5 }),
];
// fiziksel yapay zekâ istasyonu: sol duvarın önünde masa ve küçük kol, çalışma yüzü odaya (+x) bakar
const station = new AIStation(-3.75, 0.8, Math.PI / 2, renderer, scene);
scene.add(station.group);
// sağ duvarın önünde otomasyon hücresi, içinde saha ekipmanları masası (yalnız görüntü); ekran onun önünde, girişe doğru hafif dönük
const emptyCell = new EmptyCell(3.8, 0.35, -Math.PI / 2);
const kiosk = new Kiosk(3.0, -0.98, -Math.PI / 2 + 0.35);
scene.add(emptyCell.group, kiosk.group);

// Gölgelendiriciler arka planda derlenir: önce oda görünür, robotlar hazır olunca eklenir.
// Işık sayısı baştan sabit; sonradan ışık eklemek her şeyi yeniden derletir.
async function compile(o: Object3D): Promise<void> {
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(composer.renderTarget1);
  const done = renderer.compileAsync(o, camera, scene);
  renderer.setRenderTarget(prev);
  await done;
}
const roomReady = compile(scene).then(() => { last = performance.now(); renderer.setAnimationLoop(frame); });
Promise.all([...exhibits.map((ex) => ex.load()), station.load(), roomReady]).then(async () => {
  for (const ex of exhibits) await compile(ex.group);
  await compile(station.group);
  for (const ex of exhibits) scene.add(ex.group);
  tickers.push((dt, t) => { for (const ex of exhibits) ex.update(UI.tour ? dt * 1.5 : dt, t, camera); });
  tickers.push((dt) => station.update(dt * station.speed));
  const inspect = startInspect({ exhibits, camera, controls, canvas, tickers, obstacles: [station.foot, kiosk.foot, emptyCell.foot] });
  const ai = startAI({ station, camera, inspect, tickers });
  const lib = startLib({ kiosk, camera, inspect, tickers, onStill: (g) => compile(g).then(() => emptyCell.mount(g)) });
  game.ready({ inspect, ai, lib, station });
  canvas.dataset.loaded = "1";
}).catch((e) => console.error(e));

// test kancası: cdp.mjs kamerayı ve sahneyi buradan yönetir
Object.assign(window, { scene, camera, controls, renderer, bloom, exhibits, station, kiosk, game });
