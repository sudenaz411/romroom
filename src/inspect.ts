import type { TourInspect } from "./ai/ui";
import { UI } from "./ui-state";
import { Box3, Mesh, Raycaster, Vector2, Vector3, type Object3D, type PerspectiveCamera } from "three";
import { K, PANELS, ROOM } from "./config";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { cabInfo, COBOT_PARTS, compInfo, ROBOTS, STAUBLI_PARTS, type Info } from "./content";
import { CAB_NAME, type CabKey } from "./exhibits/cabinet";
import { smooth } from "./exhibits/common";
import type { Exhibit } from "./exhibits/exhibit";
import { COMP_NAME, type CompKey } from "./exhibits/joint-module";
import type { ArmPart } from "./exhibits/robot";

type Ctx = {
  exhibits: Exhibit[];
  camera: PerspectiveCamera;
  controls: OrbitControls;
  canvas: HTMLCanvasElement;
  tickers: ((dt: number, t: number) => void)[];
  obstacles?: { x: number; z: number; rotY: number; w: number; d: number }[]; // başka masalar (döndürülmüş dikdörtgen)
};

const D2R = Math.PI / 180;
const JOINT_NAMES = {
  staubli: ["Eksen 1 · omuz", "Eksen 2 · kol", "Eksen 3 · dirsek", "Eksen 4 · ön kol", "Eksen 5 · bilek", "Eksen 6 · flanş"],
  cobot: ["Eklem 1 · omuz", "Eklem 2 · üst kol", "Eklem 3 · dirsek", "Eklem 4 · bilek 1", "Eklem 5 · bilek 2", "Eklem 6 · bilek 3"],
};
const OVERVIEW = { pos: new Vector3(-1.2, 1.6, 3.9), target: new Vector3(0.5, 1.3, -4) };
const EYE = 1.6; // yürürken göz yüksekliği
const HINT_WALK = "<b>W A S D</b> yürü · <b>Shift</b> koş · <b>sürükle</b> etrafına bak · <b>robota ya da kabine tıkla</b> incele · <b>P</b> durdur";
const HINT_EX = "<b>Q</b> çık ve yürü · <b>sürükle</b> döndür · <b>parçaya bir kez tıkla</b> seç · <b>aynı parçaya bir daha tıkla</b> içini gör";
const WALK_SPEED = 3.2; // m/s; Shift ile 1.8 kat
const TASK_NAME = { staubli: "Dozlama", cobot: "Al ve bırak" };
const PHASE_TEXT = {
  fren: "Fren kapalı: eklem kilitli, motorda akım yok.",
  acilis: "Fren açılıyor: elektromıknatıs plakayı çekiyor, yazılım yükü tutacak akımı hazırlıyor.",
  hareket: "Hareket: yazılım yörüngeyi adım adım veriyor, sürücü motora akım basıyor.",
  oturma: "Konuma oturuyor: enkoder kalan hatayı ölçüyor, yazılım akımı düzelterek hatayı sıfırlıyor.",
};

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function startInspect(ctx: Ctx): TourInspect {
  const { exhibits, camera, controls, canvas } = ctx;
  const root = document.getElementById("ui")!;
  let cur: Exhibit | null = null;

  // ---------- arayüz ----------
  const hint = h("div");
  hint.id = "hint";
  const parts = h("div", "card");
  parts.id = "parts";
  const info = h("div", "card");
  info.id = "info";
  const bar = h("div", "card");
  bar.id = "bar";
  const motion = h("div", "card");
  motion.id = "motion";
  const loop = h("div", "card");
  loop.id = "loop";
  const tip = h("div");
  tip.id = "tip";
  root.append(hint, parts, info, bar, motion, loop, tip);

  function btn(label: string, on: () => void, parent: HTMLElement): HTMLButtonElement {
    const b = h("button", "", label);
    b.addEventListener("click", (e) => { e.stopPropagation(); on(); });
    parent.append(b);
    return b;
  }

  function showInfo(i: Info, sub = "", tipLine = ""): void {
    let s = `<h2>${esc(i.name)}</h2>`;
    if (sub) s += `<div class="sub">${esc(sub)}</div>`;
    if (i.text) s += `<p>${esc(i.text)}</p>`;
    if (tipLine) s += `<p class="tipline">${tipLine}</p>`;
    if (i.how) s += `<h3>Nasıl çalışır</h3><p class="how">${esc(i.how)}</p>`;
    if (i.tech?.length) s += `<table>${i.tech.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</table>`;
    info.innerHTML = s;
    info.scrollTop = 0;
    info.classList.remove("hide");
    runShown = -2;
  }

  const partInfo = (ex: Exhibit, key: string): Info => (ex.kind === "staubli" ? STAUBLI_PARTS : COBOT_PARTS)[key] ?? { name: key, text: "" };

  // ---------- kamera uçuşu ----------
  let mode: "walk" | "orbit" = "walk";
  let yaw = 0, pitch = 0;
  let fly: { p0: Vector3; t0: Vector3; p1: Vector3; t1: Vector3; k: number; dur: number; then: "walk" | "orbit" } | null = null;
  function flyTo(pos: Vector3, target: Vector3, dur = 1.1, then: "walk" | "orbit" = "orbit"): void {
    if (mode === "walk") controls.target.copy(camera.position).addScaledVector(camera.getWorldDirection(new Vector3()), 1.5);
    fly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: target.clone(), k: 0, dur, then };
  }
  const box = new Box3();
  function exhibitView(ex: Exhibit): { pos: Vector3; target: Vector3 } {
    ex.robotBox(box);
    const c = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3()).length();
    const side = Math.sign(ex.fanus.group.position.x);
    const dir = new Vector3(-side * (ex.kind === "cobot" ? 1.1 : 0.35), 0.28, 1).normalize();
    return { pos: c.clone().addScaledVector(dir, Math.max(1.3, size * 0.95)), target: c };
  }
  // axis verilirse kamera o eksene dik bakar (modülün katmanları yan yana görünsün)
  function focusOn(center: Vector3, dist: number, axis?: Vector3): void {
    const dir = camera.position.clone().sub(controls.target).normalize();
    if (axis) {
      dir.addScaledVector(axis, -dir.dot(axis));
      if (dir.lengthSq() < 1e-4) dir.crossVectors(axis, new Vector3(0, 1, 0));
      dir.normalize();
      dir.y += 0.3;
    } else dir.y = Math.max(0.15, Math.min(0.5, dir.y));
    dir.normalize();
    flyTo(center.clone().addScaledVector(dir, dist), center, 0.9);
  }

  // ---------- durum değişiklikleri ----------
  function enter(ex: Exhibit): void {
    if (cur === ex) return;
    if (cur) resetSel(cur);
    for (const e of exhibits) e.active = e === ex;
    cur = ex;
    const v = exhibitView(ex);
    flyTo(v.pos, v.target, 1.4);
    controls.minDistance = 0.25;
    buildParts();
    buildMotion();
    showRobot();
    refreshBar();
  }
  function leave(): void {
    if (!cur) return;
    resetSel(cur);
    cur.active = false;
    cur.motionJoint = -1;
    cur = null;
    flyTo(OVERVIEW.pos, OVERVIEW.target, 1.4, "walk");
    showOverview();
    refreshBar();
  }
  // Q: robottan çık, olduğun yerden yürümeye devam et
  let wide: { pos: Vector3; target: Vector3 } | null = null; // turda robotun birleşikken bakışı
  function exitHere(): void {
    if (!cur) return;
    resetSel(cur);
    cur.active = false;
    cur.motionJoint = -1;
    cur = null;
    showOverview();
    refreshBar();
    toWalk();
    pitch = Math.max(-0.35, Math.min(0.35, pitch));
  }
  function resetSel(ex: Exhibit): void {
    ex.selPart = null;
    ex.partOpen = false;
    ex.selComp = null;
    ex.explodeAll = false;
    ex.cabOpen = false;
    ex.cabComp = null;
    if (!ex.running) ex.showInside = false;
  }
  function showRobot(): void {
    if (!cur) return;
    const r = ROBOTS[cur.kind];
    showInfo({ name: r.name, text: "", tech: r.tech }, r.kind, "Bir parçaya tıkla: seçilir. Aynı parçaya bir daha tıkla: içi açılır.");
  }
  function showOverview(): void {
    info.classList.add("hide");
    parts.classList.add("hide");
    motion.classList.add("hide");
    loop.classList.add("hide");
  }

  function selectPart(p: ArmPart | null): void {
    if (!cur) return;
    cur.cabOpen = false;
    cur.cabComp = null;
    if (p && p === cur.selPart) {
      cur.partOpen = !cur.partOpen;
      const tl = info.querySelector(".tipline");
      if (tl) tl.textContent = cur.partOpen ? "Geri takmak için aynı parçaya tıkla." : p.joint !== null ? "İçini görmek için aynı parçaya bir daha tıkla." : "Ayırmak için aynı parçaya bir daha tıkla.";
      if (cur.partOpen && p.joint !== null) setTimeout(() => { if (cur?.selPart === p) focusPart(p, true); }, 50);
    } else {
      cur.selPart = p;
      cur.partOpen = false;
      cur.selComp = null;
      if (p) {
        const i = partInfo(cur, p.key);
        const j = p.joint !== null ? ` · ${JOINT_NAMES[cur.kind][p.joint]}` : "";
        showInfo(i, (p.kind === "tool" ? "Uç ekipmanı" : "Robot kolu") + j, p.joint !== null ? "İçini görmek için aynı parçaya bir daha tıkla." : "Ayırmak için aynı parçaya bir daha tıkla.");
        focusPart(p, false);
        if (p.joint !== null) setMotionJoint(p.joint);
      } else showRobot();
    }
    refreshParts();
    refreshBar();
  }
  function focusPart(p: ArmPart, open: boolean): void {
    if (!cur) return;
    const c = cur.partCenter(p, new Vector3());
    if (p.joint === null) return focusOn(c, 0.8);
    const m = cur.robot.joints[p.joint].module;
    const mc = new Vector3().setFromMatrixPosition(m.mount.matrixWorld);
    const axis = new Vector3(1, 0, 0).transformDirection(m.mount.matrixWorld);
    if (open) {
      // modülün dışarı çıktığı yer ile parçanın arası
      const out = mc.clone().add(m.outward.clone().transformDirection(m.mount.parent!.matrixWorld).multiplyScalar(m.outward.length() * cur.robot.scale));
      c.copy(out.lerp(mc, 0.25));
    } else c.lerp(mc, 0.6);
    focusOn(c, open ? 1.2 : 0.9, axis);
  }
  function selectComp(k: CompKey): void {
    if (!cur || !cur.selPart || cur.selPart.joint === null) return;
    cur.selComp = cur.selComp === k ? null : k;
    if (cur.selComp) showInfo(compInfo(k, cur.kind), `${JOINT_NAMES[cur.kind][cur.selPart.joint]} · eklem modülü`);
    else showInfo(partInfo(cur, cur.selPart.key));
    refreshParts();
  }
  function openCabinet(k: CabKey | null): void {
    if (!cur) return;
    cur.selPart = null;
    cur.partOpen = false;
    cur.selComp = null;
    if (!cur.cabOpen) {
      cur.cabOpen = true;
      const c = cur.cabinet.worldCenter(null, new Vector3());
      const g = cur.cabinet.group;
      const front = new Vector3(Math.sin(g.rotation.y), 0.35, Math.cos(g.rotation.y)).normalize();
      flyTo(c.clone().addScaledVector(front, 1.45), c, 1.0);
    }
    cur.cabComp = k && cur.cabComp !== k ? k : null;
    showInfo(cabInfo(cur.cabComp ?? "kabin", cur.kind), cur.kind === "staubli" ? "CS9 kontrol kabini" : "Kontrol kutusu");
    refreshParts();
    refreshBar();
  }

  // ---------- parça listesi ----------
  let partBtns: { b: HTMLButtonElement; on: () => boolean }[] = [];
  function buildParts(): void {
    if (!cur) return;
    const ex = cur;
    parts.innerHTML = "";
    partBtns = [];
    parts.classList.remove("hide");
    const sec = (name: string) => parts.append(h("h3", "", name));
    const add = (label: string, act: () => void, on: () => boolean) => partBtns.push({ b: btn(label, act, parts), on });
    sec("Robot kolu");
    for (const p of ex.robot.parts.filter((q) => q.kind === "link")) add(partInfo(ex, p.key).name, () => selectPart(p), () => ex.selPart === p);
    sec("Uç ekipmanı");
    for (const p of ex.robot.parts.filter((q) => q.kind === "tool")) add(partInfo(ex, p.key).name, () => selectPart(p), () => ex.selPart === p);
    sec(ex.kind === "staubli" ? "CS9 kontrol kabini" : "Kontrol kutusu");
    add("Kabini aç", () => openCabinet(null), () => ex.cabOpen && !ex.cabComp);
    for (const k of ex.cabinet.keys) add(CAB_NAME[k], () => openCabinet(k), () => ex.cabComp === k);
  }
  function refreshParts(): void { for (const p of partBtns) p.b.classList.toggle("on", p.on()); }

  // ---------- alt çubuk ----------
  function refreshBar(): void {
    bar.innerHTML = "";
    bar.classList.toggle("hide", !cur); // genel görünümde alt çubuk yok: robotlara doğrudan tıklanır
    if (!cur) return;
    const ex = cur;
    const p = ex.selPart;
    const a = btn(p && ex.partOpen ? "Parçayı geri tak" : "Seçili parçayı ayır", () => p && selectPart(p), bar);
    a.disabled = !p;
    const all = btn("Hepsini ayır", () => {
      ex.explodeAll = true;
      ex.partOpen = false;
      refreshBar();
    }, bar);
    all.classList.toggle("on", ex.explodeAll);
    all.disabled = ex.explodeAll;
    const join = btn("Hepsini birleştir", () => {
      ex.explodeAll = false;
      ex.partOpen = false;
      ex.selComp = null;
      ex.cabOpen = false;
      ex.cabComp = null;
      if (ex.selPart) showInfo(partInfo(ex, ex.selPart.key));
      refreshParts();
      refreshBar();
    }, bar);
    join.disabled = !(ex.explodeAll || ex.partOpen || ex.cabOpen);
    btn("Çık (Q)", exitHere, bar);
    const go = btn(ex.running ? "Çalışıyor…" : "▶ Çalıştır", () => startRun(ex), bar);
    go.classList.add("run");
    go.disabled = ex.running;
    const ins = btn(ex.showInside ? "İçini gizle" : "İçini göster", () => { ex.showInside = !ex.showInside; if (ex.showInside) { ex.explodeAll = false; ex.partOpen = false; } refreshBar(); }, bar);
    ins.classList.toggle("on", ex.showInside);
  }

  // ---------- çalıştırma ----------
  function startRun(ex: Exhibit): void {
    if (ex.running) return;
    ex.selPart = null;
    ex.selComp = null;
    ex.cabOpen = false;
    ex.cabComp = null;
    ex.run();
    ex.showInside = true;
    // çalışma alanının tamamı (robot, kaplar ya da parça, kabin) görünsün: kaidenin önünden, biraz yukarıdan
    const d = new Vector3(Math.sin(ex.workPhi), 0, Math.cos(ex.workPhi));
    const c = ex.fanus.group.position.clone().addScaledVector(d, 0.3).setY(0.5);
    flyTo(c.clone().addScaledVector(d, 1.45).setY(1.2), c, 1.0);
    if (motionJoint() < 0) setMotionJoint(1);
    refreshParts();
    refreshBar();
  }
  const motionJoint = () => cur?.motionJoint ?? -1;
  let runShown = -2, liveT = 0, wasRunning = false, finished = false;
  function refreshRun(dt: number): void {
    if (!cur) return;
    const ex = cur;
    if (ex.running !== wasRunning) { wasRunning = ex.running; if (!ex.running) ex.showInside = false; refreshBar(); finished = !ex.running; }
    if (!ex.running && !finished) return;
    if (runShown !== ex.stepI || finished) {
      finished = false;
      runShown = ex.stepI;
      const steps = ex.program.map((s, i) => `<li class="${ex.running && i === ex.stepI ? "on" : !ex.running || i < ex.stepI ? "done" : ""}">${esc(s.title)}</li>`).join("");
      const now = ex.running ? ex.step!.text : "Program bitti: robot hazır konumda, frenler kapalı, güç kesildi.";
      info.innerHTML = `<h2>${ex.running ? "Çalışıyor" : "Tamamlandı"} · ${TASK_NAME[ex.kind]}</h2><ol class="steps">${steps}</ol><p class="now">${esc(now)}</p><div class="live" id="live"></div>`;
      info.classList.remove("hide");
    }
    liveT += dt;
    const live = document.getElementById("live");
    if (!live || liveT < 0.12) return;
    liveT = 0;
    const pre = ex.kind === "staubli" ? "E" : "J";
    const mv = ex.sims.map((s, i) => ({ i, v: Math.abs(s.qd) })).filter((x) => x.v > 0.03);
    const brakes = ex.sims.every((s) => s.brake > 0.95) ? "açık" : ex.sims.every((s) => s.brake < 0.05) ? "kapalı" : "açılıyor / kapanıyor";
    live.innerHTML = `<div>Dönen eksenler: <b>${mv.length ? mv.map((x) => pre + (x.i + 1)).join(", ") : "yok"}</b></div>` +
      `<div>Frenler: <b>${brakes}</b> · Tutucu: <b>${ex.robot.grip > 0.5 ? "kapalı" : "açık"}</b></div>`;
  }

  // ---------- hareket paneli ----------
  let jSel: HTMLSelectElement, slider: HTMLInputElement, sliderVal: HTMLSpanElement, slow: HTMLInputElement;
  function buildMotion(): void {
    if (!cur) return;
    const ex = cur;
    motion.classList.remove("hide");
    loop.classList.remove("hide");
    motion.innerHTML = `<h2>Hareket komutu</h2>`;
    jSel = h("select");
    JOINT_NAMES[ex.kind].forEach((n, i) => jSel.append(new Option(n, String(i))));
    jSel.addEventListener("change", () => setMotionJoint(+jSel.value));
    const r1 = h("div", "row");
    r1.append(jSel);
    slider = h("input");
    slider.type = "range";
    slider.step = "1";
    sliderVal = h("span", "", "");
    sliderVal.style.minWidth = "52px";
    sliderVal.style.textAlign = "right";
    slider.addEventListener("input", () => { sliderVal.textContent = `${slider.value}°`; });
    const r2 = h("div", "row");
    r2.append(slider, sliderVal);
    const r3 = h("div", "row");
    btn("Gönder", () => { if (ex.running) return; const i = +jSel.value; ex.sims[i].command(+slider.value * D2R); }, r3);
    btn("Dış kuvvet", () => ex.sims[+jSel.value].kick(), r3);
    btn("Başa dön", () => { if (ex.running) return; const i = +jSel.value; ex.sims[i].command(ex.robot.joints[i].home); }, r3);
    const r4 = h("div", "row");
    const lab = h("label");
    slow = h("input");
    slow.type = "checkbox";
    slow.checked = true;
    slow.addEventListener("change", () => { ex.timeScale = slow.checked ? 0.35 : 1; });
    ex.timeScale = 0.35;
    lab.append(slow, " Yavaş çekim");
    r4.append(lab);
    motion.append(r1, r2, r3, r4);
    buildLoop();
    setMotionJoint(ex.kind === "staubli" ? 2 : 2);
  }
  function setMotionJoint(i: number): void {
    if (!cur) return;
    cur.motionJoint = i;
    jSel.value = String(i);
    const j = cur.robot.joints[i];
    const lo = Math.max(j.min, j.home - Math.PI / 2), hi = Math.min(j.max, j.home + Math.PI / 2);
    slider.min = String(Math.round(lo / D2R));
    slider.max = String(Math.round(hi / D2R));
    const s = cur.sims[i];
    const v = Math.round((s.target + (s.target === j.home ? 0.6 : 0)) / D2R);
    slider.value = String(Math.max(+slider.min, Math.min(+slider.max, v)));
    sliderVal.textContent = `${slider.value}°`;
    hist.length = 0;
  }

  // ---------- kontrol döngüsü göstergesi ----------
  let blk: Record<string, HTMLElement> = {};
  let vals: Record<string, HTMLElement> = {};
  let phaseEl: HTMLElement, chart: HTMLCanvasElement;
  const hist: { r: number; q: number; e: number; u: number }[] = [];
  function buildLoop(): void {
    if (!cur) return;
    const st = cur.kind === "staubli";
    loop.innerHTML = `<h2>Kontrol döngüsü</h2>`;
    const chain = h("div", "chain");
    const names: [string, string][] = [["cmd", "Komut"], ["sw", "Kontrol yazılımı"], ["drv", st ? "Sürücü (kabin)" : "Sürücü (eklem)"], ["brk", "Fren"], ["mot", "Motor"], ["red", "Redüktör"], ["arm", "Kol"]];
    blk = {};
    names.forEach(([k, n], i) => {
      if (i) chain.append(h("span", "arr", "→"));
      chain.append((blk[k] = h("span", "blk", n)));
    });
    const fb = h("div", "chain");
    fb.style.marginTop = "4px";
    fb.append(h("span", "arr", "↻ geri besleme:"), (blk.enc = h("span", "blk fb", "Enkoder")), h("span", "arr", "→"), (blk.sw2 = h("span", "blk fb", "Kontrol yazılımı")));
    const v = h("div", "vals");
    vals = {};
    for (const [k, n] of [["ref", "Hedef"], ["q", "Ölçülen"], ["u", "Motor akımı"], ["brk", "Fren"]] as const) {
      const d = h("div", "", `${n}: `);
      d.append((vals[k] = h("b")));
      v.append(d);
    }
    phaseEl = h("div", "phase");
    chart = h("canvas");
    chart.width = 680;
    chart.height = 220;
    loop.append(chain, fb, v, phaseEl, chart);
  }
  function refreshLoop(): void {
    if (!cur || cur.motionJoint < 0) return;
    const i = cur.motionJoint;
    const s = cur.sims[i];
    const mv = s.moving, run = s.phase === "hareket" || s.phase === "oturma";
    blk.cmd.classList.toggle("on", s.phase === "hareket");
    blk.sw.classList.toggle("on", mv);
    blk.drv.classList.toggle("on", mv);
    blk.brk.classList.toggle("on", s.phase === "acilis");
    blk.mot.classList.toggle("on", run && Math.abs(s.u) > 2);
    blk.red.classList.toggle("on", run && Math.abs(s.qd) > 0.01);
    blk.arm.classList.toggle("on", run && Math.abs(s.qd) > 0.01);
    blk.enc.classList.toggle("on", mv);
    blk.sw2.classList.toggle("on", mv && Math.abs(s.error) > 0.0005);
    const deg = (r: number) => `${(r / D2R).toFixed(1)}°`;
    vals.ref.textContent = deg(s.ref);
    vals.q.textContent = deg(s.q);
    vals.u.textContent = `${Math.round(Math.min(100, (Math.abs(s.u) / 260) * 100))} %`;
    vals.brk.textContent = s.brake > 0.95 ? "açık" : s.brake < 0.05 ? "kapalı" : "açılıyor";
    phaseEl.textContent = PHASE_TEXT[s.phase];
    hist.push({ r: s.ref, q: s.q, e: s.error, u: s.u });
    if (hist.length > 420) hist.shift();
    drawChart();
  }
  function drawChart(): void {
    const g = chart.getContext("2d")!;
    const W = chart.width, H = chart.height;
    g.clearRect(0, 0, W, H);
    g.font = "20px Inter, Segoe UI, sans-serif";
    if (hist.length < 2) return;
    let lo = Infinity, hi = -Infinity;
    for (const p of hist) { lo = Math.min(lo, p.r, p.q); hi = Math.max(hi, p.r, p.q); }
    const pad = Math.max(0.05, (hi - lo) * 0.15);
    lo -= pad; hi += pad;
    const top = H * 0.62;
    const x = (i: number) => (i / 419) * W;
    const y = (v: number) => top - ((v - lo) / (hi - lo)) * (top - 8);
    g.strokeStyle = "rgba(127,216,230,0.15)";
    g.beginPath(); g.moveTo(0, top + 0.5); g.lineTo(W, top + 0.5); g.stroke();
    // akım: altta gri dolgu
    g.fillStyle = "rgba(160,190,200,0.25)";
    g.beginPath(); g.moveTo(0, H);
    hist.forEach((p, i) => g.lineTo(x(i), H - Math.min(1, Math.abs(p.u) / 260) * (H - top - 6)));
    g.lineTo(x(hist.length - 1), H); g.fill();
    const line = (f: (p: (typeof hist)[0]) => number, c: string, w: number) => {
      g.strokeStyle = c; g.lineWidth = w; g.beginPath();
      hist.forEach((p, i) => (i ? g.lineTo(x(i), f(p)) : g.moveTo(x(i), f(p))));
      g.stroke();
    };
    line((p) => y(p.r), "#4fd8ea", 4);
    line((p) => y(p.q), "#f2fbff", 2.5);
    // hata ×50: alt şeritte turuncu
    const mid = top + (H - top) / 2;
    line((p) => mid - Math.max(-1, Math.min(1, (p.e / D2R) / 2)) * ((H - top) / 2 - 4), "#ffb02e", 2.5);
    g.fillStyle = "#4fd8ea"; g.fillText("hedef", 8, 22);
    g.fillStyle = "#f2fbff"; g.fillText("ölçülen (enkoder)", 80, 22);
    g.fillStyle = "#ffb02e"; g.fillText("hata", 8, top + 24);
    g.fillStyle = "#a0bec8"; g.fillText("akım", 64, top + 24);
  }

  // ---------- fareyle seçme ----------
  const ray = new Raycaster();
  const ndc = new Vector2();
  let pointer: { x: number; y: number } | null = null;
  let down: { x: number; y: number } | null = null;
  canvas.addEventListener("pointermove", (e) => { pointer = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener("pointerleave", () => { pointer = null; });
  canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    down = null;
    click(pick(e.clientX, e.clientY));
  });

  type Hit = { ex: Exhibit; part?: ArmPart; comp?: CompKey; joint?: number; cab?: CabKey | "kabin"; dome?: boolean } | null;
  function pick(px: number, py: number): Hit {
    const r = canvas.getBoundingClientRect();
    ndc.set(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const list: Object3D[] = [];
    const owner = new Map<Object3D, Exhibit>();
    for (const ex of exhibits) {
      if (ex !== cur) { list.push(ex.fanus.hit); owner.set(ex.fanus.hit, ex); continue; }
      for (const p of ex.robot.parts) for (const m of p.meshes) { list.push(m); owner.set(m, ex); }
      for (const j of ex.robot.joints) if (j.module.mount.visible) j.module.roll.traverse((o) => { if ((o as Mesh).isMesh && o.userData.comp) { list.push(o); owner.set(o, ex); } });
      ex.cabinet.group.traverse((o) => { if ((o as Mesh).isMesh) { list.push(o); owner.set(o, ex); } });
    }
    const hits = ray.intersectObjects(list, false);
    if (!hits.length) return null;
    // röntgenli parçanın ardındaki modül önce gelsin
    let hit = hits[0];
    const first = hit.object.userData.part as ArmPart | undefined;
    if (first && cur) {
      const xi = cur.robot.parts.indexOf(first);
      if (cur.xray[xi] > 0.5) hit = hits.find((x) => x.object.userData.comp) ?? hit;
    }
    const o = hit.object, ex = owner.get(o)!;
    if (ex !== cur) return { ex, dome: true };
    if (o.userData.comp) {
      let joint = -1;
      ex.robot.joints.forEach((j, i) => j.module.roll.traverse((q) => { if (q === o) joint = i; }));
      return { ex, comp: o.userData.comp, joint };
    }
    if (o.userData.part) return { ex, part: o.userData.part };
    return { ex, cab: (o.userData.cab as CabKey | null) ?? "kabin" };
  }
  function click(hit: Hit): void {
    if (!hit) { if (cur && (cur.selPart || cur.cabOpen)) { cur.cabOpen = false; cur.cabComp = null; selectPart(null); } return; }
    if (hit.dome) return enter(hit.ex);
    if (hit.comp) {
      const ex = hit.ex;
      const p = ex.selPart;
      if (!p || p.joint !== hit.joint) { const q = ex.robot.parts.find((r) => r.joint === hit.joint); if (q) selectPart(q); return; }
      // röntgende modüle dokunmak da parçayı ayırır (ikinci dokunuş)
      if (!ex.partOpen) { selectPart(p); return; }
      return selectComp(hit.comp);
    }
    if (hit.part) return selectPart(hit.part);
    if (hit.cab) return openCabinet(hit.cab === "kabin" || !cur?.cabOpen ? null : hit.cab);
  }
  function hover(): void {
    for (const ex of exhibits) { ex.fanus.hover = false; ex.hoverPart = null; ex.hoverComp = null; ex.cabHover = null; }
    tip.style.display = "none";
    canvas.style.cursor = "";
    if (!pointer || fly) return;
    const hit = pick(pointer.x, pointer.y);
    if (!hit) return;
    let label = "";
    if (hit.dome) { hit.ex.fanus.hover = true; label = ROBOTS[hit.ex.kind].name; }
    else if (hit.comp) { if (hit.ex.selPart) { hit.ex.hoverComp = hit.comp; label = COMP_NAME[hit.comp]; } else label = `${COMP_NAME[hit.comp]} · tıkla: bu eklemi seç`; }
    else if (hit.part) { hit.ex.hoverPart = hit.part; const p = hit.part, ex = hit.ex; label = `${partInfo(ex, p.key).name} · ${p !== ex.selPart ? "tıkla: seç" : ex.partOpen ? "tıkla: geri tak" : p.joint !== null ? "bir daha tıkla: içini gör" : "bir daha tıkla: ayır"}`; }
    else if (hit.cab) {
      if (hit.cab !== "kabin" && hit.ex.cabOpen) { hit.ex.cabHover = hit.cab; label = CAB_NAME[hit.cab]; }
      else label = hit.ex.kind === "staubli" ? "CS9 kontrol kabini" : "Kontrol kutusu";
    }
    if (!label) return;
    canvas.style.cursor = "pointer";
    tip.textContent = label;
    tip.style.display = "block";
    tip.style.left = `${pointer.x}px`;
    tip.style.top = `${pointer.y}px`;
  }

  // ---------- yürüme (birinci şahıs) ----------
  // W A S D / oklar: yürü, sürükle: bak, tekerlek: ileri geri. Bir şeye tıklayınca kamera oraya uçar ve
  // etrafında döndürme (orbit) moduna geçer; yürüme tuşuna basınca yeniden yürümeye döner.
  const keys = new Set<string>();
  const MOVE_KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"];
  const typing = (e: Event) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return leave();
    if (typing(e)) return;
    if (e.code === "KeyQ") return exitHere();
    if (!MOVE_KEYS.includes(e.code)) return;
    keys.add(e.code);
    if (e.code.startsWith("Shift")) return;
    if (cur) exitHere(); // incelerken yürümeye başlamak robottan çıkarır
    else if (mode !== "walk") toWalk();
    e.preventDefault();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener("pointerdown", (e) => { if (mode === "walk") drag = { x: e.clientX, y: e.clientY }; });
  window.addEventListener("pointerup", () => { drag = null; });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || mode !== "walk") return;
    yaw -= (e.clientX - drag.x) * 0.0032;
    pitch = Math.max(-1.25, Math.min(1.25, pitch - (e.clientY - drag.y) * 0.0032));
    drag = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener("wheel", (e) => {
    if (mode !== "walk") return;
    walkMove(new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(-e.deltaY * 0.0012));
  }, { passive: true });

  // engeller (xz): kaideler döndürülmüş dikdörtgen, robotun gövdesi ve kabinler daire, panolar kalın çizgi, oda sınırı
  const circles = exhibits.flatMap((ex) => [
    { x: ex.fanus.group.position.x, z: ex.fanus.group.position.z, r: 0.7 },
    { x: ex.cabinet.group.position.x, z: ex.cabinet.group.position.z, r: 0.6 },
  ]);
  const boxes = [...exhibits.map((ex) => ex.fanus.foot), ...(ctx.obstacles ?? [])].map((f) =>
    ({ x: f.x, z: f.z, c: Math.cos(f.rotY), s: Math.sin(f.rotY), hw: f.w / 2 + 0.3, hd: f.d / 2 + 0.3 }));
  const segs = PANELS.map((p) => {
    const dx = (Math.cos(p.rotY) * p.w) / 2, dz = (-Math.sin(p.rotY) * p.w) / 2;
    return { ax: p.x - dx, az: p.z - dz, bx: p.x + dx, bz: p.z + dz, r: p.t / 2 + 0.3 };
  });
  function collide(p: Vector3): void {
    for (let it = 0; it < 3; it++) {
      for (const c of circles) {
        const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
        if (d < c.r && d > 1e-6) { p.x = c.x + (dx / d) * c.r; p.z = c.z + (dz / d) * c.r; }
      }
      for (const b of boxes) {
        // kaide çerçevesine çevir (x yan, z ileri), içerideyse en yakın kenara it
        const wx = p.x - b.x, wz = p.z - b.z;
        let lx = wx * b.c - wz * b.s, lz = wx * b.s + wz * b.c;
        const ex = b.hw - Math.abs(lx), ez = b.hd - Math.abs(lz);
        if (ex > 0 && ez > 0) {
          if (ex < ez) lx = Math.sign(lx || 1) * b.hw; else lz = Math.sign(lz || 1) * b.hd;
          p.x = b.x + lx * b.c + lz * b.s;
          p.z = b.z - lx * b.s + lz * b.c;
        }
      }
      for (const s of segs) {
        const vx = s.bx - s.ax, vz = s.bz - s.az;
        const t = Math.max(0, Math.min(1, ((p.x - s.ax) * vx + (p.z - s.az) * vz) / (vx * vx + vz * vz)));
        const cx = s.ax + vx * t, cz = s.az + vz * t, dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
        if (d < s.r && d > 1e-6) { p.x = cx + (dx / d) * s.r; p.z = cz + (dz / d) * s.r; }
      }
      p.x = Math.max(-ROOM.width / 2 + 0.3, Math.min(ROOM.width / 2 - 0.3, p.x));
      p.z = Math.max(-ROOM.depth / 2 + 0.3, Math.min(ROOM.depth / 2 - 0.3, p.z));
    }
  }
  function walkMove(d: Vector3): void {
    const p = camera.position.clone().add(d);
    collide(p);
    camera.position.x = p.x;
    camera.position.z = p.z;
  }
  function toWalk(): void {
    fly = null;
    mode = "walk";
    controls.enabled = false;
    const d = camera.getWorldDirection(new Vector3());
    yaw = Math.atan2(-d.x, -d.z);
    pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    hint.classList.remove("hide");
  }
  function walkTick(dt: number): void {
    const f = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), r = new Vector3(-f.z, 0, f.x);
    const v = new Vector3();
    if (keys.has("KeyW") || keys.has("ArrowUp")) v.add(f);
    if (keys.has("KeyS") || keys.has("ArrowDown")) v.sub(f);
    if (keys.has("KeyD") || keys.has("ArrowRight")) v.add(r);
    if (keys.has("KeyA") || keys.has("ArrowLeft")) v.sub(r);
    const speed = WALK_SPEED * (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 1.8 : 1);
    const p = camera.position.clone();
    if (v.lengthSq()) p.addScaledVector(v.normalize(), speed * dt);
    p.y += (EYE - p.y) * Math.min(1, dt * 4);
    collide(p);
    camera.position.copy(p); // (eskiden lerp vardı: hızı 60 karede ~5 kat düşürüyordu)
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    controls.target.copy(camera.position).addScaledVector(camera.getWorldDirection(new Vector3()), 1.5);
  }

  // ---------- kare döngüsü ----------
  let hoverT = 0, hintNow = "-";
  ctx.tickers.push((dt) => {
    if (UI.overlay) { keys.clear(); drag = null; return; } // tam ekran kütüphane açık
    if (fly) {
      fly.k = Math.min(1, fly.k + dt / fly.dur);
      const e = smooth(fly.k);
      camera.position.lerpVectors(fly.p0, fly.p1, e);
      controls.target.lerpVectors(fly.t0, fly.t1, e);
      camera.lookAt(controls.target);
      controls.enabled = false;
      if (fly.k >= 1) {
        const then = fly.then;
        fly = null;
        if (then === "walk") toWalk();
        else { mode = "orbit"; controls.enabled = true; hint.classList.add("hide"); }
      }
    } else if (mode === "walk") walkTick(dt);
    hoverT += dt;
    if (hoverT > 0.05) { hoverT = 0; hover(); }
    const hh = cur ? HINT_EX : mode === "walk" && !fly ? HINT_WALK : "";
    if (hh !== hintNow) { hintNow = hh; hint.innerHTML = hh; }
    hint.classList.toggle("hide", !hh);
    if (cur) {
      refreshLoop();
      refreshRun(dt);
      for (const ex of exhibits) ex.timeScale = slow?.checked ? 0.35 : 1;
    }
  });

  camera.position.copy(OVERVIEW.pos);
  camera.lookAt(OVERVIEW.target);
  toWalk();

  showOverview();
  refreshBar();

  // test kancası
  Object.assign(window, {
    inspect: {
      enter: (i: number) => enter(exhibits[i]),
      leave,
      part: (key: string) => { const p = cur?.robot.parts.find((q) => q.key === key); if (p) selectPart(p); },
      comp: (k: CompKey) => selectComp(k),
      cab: (k: CabKey | null) => openCabinet(k),
      all: () => { if (cur) { cur.explodeAll = !cur.explodeAll; refreshBar(); } },
      move: (i: number, deg: number) => { if (cur) { setMotionJoint(i); cur.sims[i].command(deg * D2R); } },
      kick: (i: number) => cur?.sims[i].kick(),
      skip: () => { if (fly) fly.k = 0.999; },
      run: () => cur && startRun(cur),
      view: (pos: number[], look: number[]) => flyTo(new Vector3(...pos), new Vector3(...look), 0.01),
      walk: (x: number, z: number, yawDeg: number) => { toWalk(); camera.position.set(x, EYE, z); yaw = yawDeg * D2R; pitch = -0.15; },
      keys: () => [...keys],
    },
  });
  function exitAndDrain(): void {
    exitHere();
    for (const ex of exhibits) for (let i = 0; ex.running && i < 4000; i++) ex.update(1 / 30, 0, camera); // yarıda kalan program çizilmeden biter
  }
  return {
    inspecting: () => cur !== null, mode: () => mode, flying: () => fly !== null, flyTo,
    enter: (i) => enter(exhibits[i]), exit: exitAndDrain, run: () => { if (cur) startRun(cur); }, running: () => !!cur?.running,
    explode: (on) => {
      if (!cur) return;
      cur.explodeAll = on;
      refreshBar();
      if (on) wide = exhibitView(cur);
      const v = wide!; // ayrılan parçalar sığsın diye biraz geriden
      flyTo(v.target.clone().add(v.pos.clone().sub(v.target).multiplyScalar(on ? 1.45 : 1)), v.target, 1.2);
    },
    go: (p, l, dur) => flyTo(new Vector3(...p), new Vector3(...l), dur, "walk"),
    // her şey başlangıç hâline: menüye dönünce ve yeni başlangıçta
    reset: () => {
      exitAndDrain();
      fly = null;
      camera.position.copy(OVERVIEW.pos);
      camera.lookAt(OVERVIEW.target);
      toWalk();
    },
  };
}
