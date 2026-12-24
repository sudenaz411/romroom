import { Vector3, type PerspectiveCamera } from "three";
import { AI_HINT_NEAR, AI_HINT_ZOOM, AI_STEPS, AI_SUB, AI_TITLE } from "../content";
import { IMG_H, IMG_W } from "./vision";
import { SHAPE_NAME, type AIStation } from "./station";

export type InspectApi = {
  inspecting: () => boolean;
  mode: () => "walk" | "orbit";
  flying: () => boolean;
  flyTo: (pos: Vector3, target: Vector3, dur?: number, then?: "walk" | "orbit") => void;
};

// hızlı turun kullandığı ek işler
export type TourInspect = InspectApi & {
  enter: (i: number) => void; exit: () => void; explode: (on: boolean) => void; run: () => void; running: () => boolean;
  go: (pos: number[], look: number[], dur: number) => void; reset: () => void;
};
export type TourAI = { zoom: () => void; back: () => void };

const NEAR = 2.3; // istasyonun önündeki noktaya bu kadar yaklaşınca E görünür
const CW = 360, CH = 270;

export function startAI(ctx: { station: AIStation; camera: PerspectiveCamera; inspect: InspectApi; tickers: ((dt: number, t: number) => void)[] }): TourAI {
  const { station: S, camera, inspect } = ctx;
  const root = document.getElementById("ui")!;
  const card = document.createElement("div");
  card.id = "ai";
  card.className = "card hide";
  card.innerHTML = `<h2>${AI_TITLE}</h2><div class="sub">${AI_SUB}</div>
    <div class="camwrap"><canvas width="${CW}" height="${CH}"></canvas><div class="camlab">Tepe kamerası · <span class="fr"></span></div></div>
    <table class="found"></table>
    <ol class="aisteps">${AI_STEPS.map((s) => `<li title="${s.algo}"><b>${s.name}</b><span class="algo">${s.algo}</span></li>`).join("")}</ol>
    <div class="now"></div>
    <div class="btns"><button class="run">▶ Çalıştır (E)</button><button class="back">Çık (Q)</button></div>`;
  const hint = document.createElement("div");
  hint.id = "aihint";
  hint.className = "hide";
  root.append(card, hint);
  const cv = card.querySelector("canvas")!, g = cv.getContext("2d")!;
  const src = document.createElement("canvas");
  src.width = IMG_W;
  src.height = IMG_H;
  const sg = src.getContext("2d")!;
  const lis = [...card.querySelectorAll<HTMLLIElement>("ol.aisteps li")];
  const nowEl = card.querySelector<HTMLDivElement>(".now")!, found = card.querySelector<HTMLTableElement>(".found")!, fr = card.querySelector<HTMLSpanElement>(".fr")!;
  const runB = card.querySelector<HTMLButtonElement>("button.run")!, backB = card.querySelector<HTMLButtonElement>("button.back")!;

  let zoomed = false;
  const near = () => Math.hypot(camera.position.x - S.front.x, camera.position.z - S.front.z) < NEAR;
  function zoomIn(): void {
    inspect.flyTo(S.view.pos, S.view.target, 1.3, "orbit");
    zoomed = true;
    S.start();
  }
  function back(): void {
    if (!zoomed) return;
    zoomed = false;
    const look = S.view.target.clone().setY(1.0);
    inspect.flyTo(S.front, look, 1.0, "walk");
  }
  runB.addEventListener("click", (e) => { e.stopPropagation(); zoomed ? S.start() : zoomIn(); });
  backB.addEventListener("click", (e) => { e.stopPropagation(); back(); });
  window.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || inspect.inspecting()) return;
    if (e.code === "KeyE" && (zoomed || near())) { zoomed ? S.start() : zoomIn(); e.preventDefault(); }
    if ((e.code === "Escape" || e.code === "KeyQ") && zoomed) back();
  });

  let shownStep = -2, shownNow = "", shownFound: unknown = null, shownFStep = -2, lastFrame = -1;
  ctx.tickers.push(() => {
    // yürüme tuşuna basınca yakın görünümden çıkılır
    if (zoomed && inspect.mode() === "walk" && !inspect.flying()) zoomed = false;
    const show = !inspect.inspecting() && zoomed; // Q ile çıkınca panel kapanır, yalnız E ipucu kalır
    card.classList.toggle("hide", !show);
    S.live = show;
    const hintOn = !inspect.inspecting() && (zoomed || near());
    hint.classList.toggle("hide", !hintOn);
    hint.innerHTML = zoomed ? AI_HINT_ZOOM : AI_HINT_NEAR;
    if (!show) return;
    runB.disabled = S.running;
    runB.textContent = S.running ? `Çalışıyor… ${S.round}/${S.rounds}` : zoomed ? "▶ Yeniden çalıştır (E)" : "▶ Yaklaş ve çalıştır (E)";
    backB.classList.toggle("hide", !zoomed);
    if (S.step !== shownStep || S.now !== shownNow) {
      lis.forEach((li, i) => { li.classList.toggle("on", i === S.step); li.classList.toggle("done", S.done[i] && i !== S.step); });
      nowEl.textContent = S.now || "Parça bekleniyor.";
      shownStep = S.step;
      shownNow = S.now;
    }
    const f = S.found;
    if (f !== shownFound || S.step !== shownFStep) {
      shownFound = f;
      shownFStep = S.step;
      found.innerHTML = f
        ? `<tr><td>Biçim</td><td>${SHAPE_NAME[f.shape]}</td></tr><tr><td>Ölçü</td><td>${f.size}</td></tr>` +
          `<tr><td>Konum</td><td>x ${(f.local.x * 1000).toFixed(0)} mm · y ${(f.local.z * 1000).toFixed(0)} mm</td></tr>` +
          `<tr><td>Kavrama</td><td>${f.best && S.step >= 4 ? `${(f.best.w * 1000).toFixed(0)} mm genişlik · parmak ${(f.best.w * 1000 + 16).toFixed(0)} mm açılır` : "—"}</td></tr>`
        : "";
    }
    if (S.vision.frame !== lastFrame || S.flash > 0) {
      lastFrame = S.vision.frame;
      drawCam();
    }
  });

  function drawCam(): void {
    sg.putImageData(S.vision.img, 0, 0);
    g.drawImage(src, 0, 0, CW, CH);
    const k = CW / IMG_W;
    // ilgi bölgesi
    g.save();
    g.scale(k, k);
    g.lineWidth = 1 / k;
    g.setLineDash([4, 3]);
    g.strokeStyle = "rgba(79,216,234,.7)";
    const roi = S.vision.roiPx;
    g.beginPath();
    roi.forEach(([u, v], i) => (i ? g.lineTo(u, v) : g.moveTo(u, v)));
    g.closePath();
    g.stroke();
    g.setLineDash([]);
    const f = S.found;
    if (f && !f.picked && S.step >= 1) {
      const b = f.blob;
      g.strokeStyle = "#7fffb0";
      g.lineWidth = 1.5 / k;
      g.strokeRect(b.minU - 2, b.minV - 2, b.maxU - b.minU + 4, b.maxV - b.minV + 4);
      if (S.step >= 2) {
        g.fillStyle = "rgba(6,28,44,.85)";
        const label = SHAPE_NAME[f.shape];
        g.font = `${11 / k}px Inter, Segoe UI, sans-serif`;
        const tw = g.measureText(label).width + 6 / k;
        g.fillRect(b.minU - 2, b.minV - 4 - 13 / k, tw, 13 / k);
        g.fillStyle = "#7fffb0";
        g.fillText(label, b.minU + 1 / k, b.minV - 4 - 3 / k);
      }
      if (S.step >= 3) {
        // merkez artısı
        const [cu, cv2] = S.toPixel(f.p);
        g.strokeStyle = "#ffd48a";
        g.beginPath();
        g.moveTo(cu - 6, cv2); g.lineTo(cu + 6, cv2); g.moveTo(cu, cv2 - 6); g.lineTo(cu, cv2 + 6);
        g.stroke();
      }
      if (S.step >= 4) {
        // aday kavramalar: seçilen kalın yeşil, uygun olanlar ince, uygunsuzlar kırmızı kesikli
        for (const c of f.grasps) {
          const ax = new Vector3(Math.sin(c.a), 0, Math.cos(c.a)).multiplyScalar(c.w / 2 + 0.006);
          const [u1, v1] = S.toPixel(f.p.clone().add(ax)), [u2, v2] = S.toPixel(f.p.clone().sub(ax));
          const best = c === f.best;
          g.setLineDash(c.ok ? [] : [3, 2]);
          g.strokeStyle = best ? "#7fffb0" : c.ok ? "rgba(200,230,240,.55)" : "rgba(255,110,110,.8)";
          g.lineWidth = (best ? 2.5 : 1) / k;
          g.beginPath(); g.moveTo(u1, v1); g.lineTo(u2, v2); g.stroke();
          if (best) { g.fillStyle = "#7fffb0"; for (const [u, v] of [[u1, v1], [u2, v2]]) { g.beginPath(); g.arc(u, v, 2.6, 0, 7); g.fill(); } }
        }
        g.setLineDash([]);
      }
    }
    g.restore();
    if (S.flash > 0) { g.fillStyle = `rgba(255,255,255,${S.flash * 0.6})`; g.fillRect(0, 0, CW, CH); }
    fr.textContent = S.step === 0 ? "çekim" : `kare ${S.vision.frame}`;
  }

  Object.assign(window, {
    ai: {
      zoom: zoomIn, back, start: () => S.start(),
      state: () => ({ running: S.running, round: S.round, step: S.step, now: S.now, found: S.found && { shape: S.found.shape, size: S.found.size, x: S.found.local.x, z: S.found.local.z, a4: S.found.desc.a4, a6: S.found.desc.a6, el: S.found.desc.elong } }),
    },
  });
  return { zoom: zoomIn, back };
}
