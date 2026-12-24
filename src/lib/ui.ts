import { Vector2, Vector3, type Group, type PerspectiveCamera } from "three";
import { HOME, LIB_HINT, LIB_NEED, LIB_PROCS, LIB_SKILLS, LIB_TITLE, type LibProc, type LibSkill } from "../content";
import { ALGO_RUN, ALGOS, CAPS, EXT_NOTE, EXT_ORDER, EXT_PROCS, isExt, type ExtProc } from "../content-lib";
import { EQ_KEYS, EQS, FIELD_NOTE, FIELD_PROC, KINDS, STEPS, type Eq } from "../content-field";
import type { InspectApi } from "../ai/ui";
import { SHAPE_NAME } from "../ai/vision";
import { UI } from "../ui-state";
import { IMG_H, IMG_W, LibCell, valid, validate } from "./cell";
import { LIB_STATE, supports } from "./demo";
import type { Kiosk } from "./kiosk";

// Tam ekran Robot Beceri Kütüphanesi: solda hücrenin 3B modeli (ayrı çizici), sağda kütüphane ve müşteri iş akışı.
const NEAR = 1.6;
const PROCS = (Object.keys(LIB_PROCS) as LibProc[]).filter((p) => p !== "field"); // saha ekipmanları ilk sayfadan açılır
const CW = 320, CH = 240;
const BASE: LibSkill[] = ["recognize", "locate", "pick", "align", "insert", "place", "test", "sort"];
const GROUPS: [string, LibSkill[]][] = [["Ortak çekirdek", BASE], ...(Object.keys(EXT_ORDER) as ExtProc[]).map((p): [string, LibSkill[]] => [`${EXT_PROCS[p].en} ekler`, EXT_ORDER[p]])];
const chip = (s: LibSkill) => `<button class="chip" data-s="${s}"><b>${LIB_SKILLS[s].en}</b><span>${LIB_SKILLS[s].tr}</span></button>`;

export type LibApi = {
  open: () => void; home: () => void; choose: (k: "field" | "library") => Promise<void>; proc: (p: LibProc) => void; mark: (k: "field" | "library" | null) => void;
  isOpen: () => boolean; page: () => "home" | "field" | "library"; runOnce: (speed: number) => void; running: () => boolean;
  drain: () => Promise<void>; reset: () => Promise<void>; front: Vector3; look: Vector3;
};
export function startLib(ctx: { kiosk: Kiosk; camera: PerspectiveCamera; inspect: InspectApi; tickers: ((dt: number, t: number) => void)[]; onStill?: (g: Group) => void }): LibApi {
  const { kiosk, camera, inspect } = ctx;
  const hint = document.createElement("div");
  hint.id = "libhint";
  hint.className = "hide";
  hint.innerHTML = LIB_HINT;
  document.getElementById("ui")!.append(hint);

  const root = document.createElement("div");
  root.id = "lib";
  root.className = "hide";
  root.innerHTML = `
    <div class="view"><canvas class="three"></canvas>
      <div class="top"><b class="pname"></b><span class="pteam"></span></div>
      <div class="cam pane"><canvas width="${CW}" height="${CH}"></canvas><div class="camlab"><span class="cl">Tepe kamerası</span> · <span class="fr"></span></div></div>
      <div class="acts pane"><h3>Ortamı değiştir</h3><div class="ab"></div><div class="amsg"></div></div>
      <div class="status pane"><div class="cur"></div><div class="algo"></div><div class="now"></div><canvas class="force" width="340" height="120"></canvas></div>
      <div class="dpane pane"></div>
      <div class="load">Hücre yükleniyor…</div>
    </div>
    <div class="side">
      <div class="head"><button class="back">← Geri</button><h2></h2><button class="close">Kapat (Q)</button></div>
      <div class="tabs">${PROCS.map((p) => `<button data-p="${p}"><b>${LIB_PROCS[p].en}</b><span>${LIB_PROCS[p].team}</span></button>`).join("")}</div>
      <div class="pwhat"></div>
      <div class="eq">
        <div class="chips">${EQ_KEYS.map((k) => `<button class="eqb" data-e="${k}"><b>${EQS[k].tag}</b></button>`).join("")}</div>
        <div class="detail eqd"></div>
        <h3>Parça gelince ne olur?</h3>
        <div class="runrow"><button class="run eqrun">▶ Çalıştır</button><button class="eqstop">■ Durdur</button><button class="eqstep"></button><button class="eqnext">Sonraki adım ▸</button></div>
        <ol class="eqs">${STEPS.map((s) => `<li>${s}</li>`).join("")}</ol>
        <div class="lg">${Object.values(KINDS).map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`).join("")}</div>
        <h3>Dene</h3>
        <div class="runrow">${FIELD_PROC.acts.map((a) => `<button data-fa="${a.key}">${a.label}</button>`).join("")}</div>
        <div class="amsg eqmsg"></div>
        <div class="sub">${FIELD_NOTE}</div>
      </div>
      <div class="livebox"></div>
      <h3>Beceriler</h3>
      ${GROUPS.map(([t, l]) => `<div class="gl">${t}</div><div class="chips group">${l.map(chip).join("")}</div>`).join("")}
      <div class="detail"></div>
      <h3 class="wfh"></h3>
      <div class="presets"></div>
      <ol class="wf"></ol>
      <div class="gen"></div>
      <div class="runrow"><button class="run">▶ Çalıştır</button><button class="stop">■ Durdur</button><button class="reset">Varsayılana dön</button><button class="fresh">Hücreyi sıfırla</button></div>
      <div class="stats"></div>
      <details class="more algow"><summary>Kullanılan algoritmalar</summary><div class="algos"></div></details>
      <details class="more"><summary>Müşteriden gerekenler</summary><div class="needs"></div></details>
      <details class="more extw"><summary>Modüller ve ticari bilgi</summary><div class="extinfo"></div></details>
    </div>
    <div class="home"><button class="close">Kapat (Q)</button>
      <div class="hc">${(["field", "library"] as const).map((k) => `<button data-h="${k}"><b>${HOME[k].name}</b><i>${HOME[k].tr}</i><span>${HOME[k].what}</span></button>`).join("")}</div>
    </div>`;
  document.body.append(root);
  const $ = <T extends Element>(s: string) => root.querySelector<T>(s)!;
  const canvas = $<HTMLCanvasElement>("canvas.three");
  const camCv = $<HTMLCanvasElement>(".cam canvas"), cg = camCv.getContext("2d")!;
  const forceCv = $<HTMLCanvasElement>("canvas.force"), fg = forceCv.getContext("2d")!;
  const src = document.createElement("canvas");
  src.width = IMG_W;
  src.height = IMG_H;
  const sg = src.getContext("2d")!;

  let cell: LibCell | null = null;
  let open = false;
  let sel: LibSkill | null = null;
  let lastMsg = "";
  let preset = 0, lastPanel = "", panelT = 0;
  let shownKey = "", lastFrame = -1; // canlı bölümler değişince yenilenir

  const near = () => Math.hypot(camera.position.x - kiosk.front.x, camera.position.z - kiosk.front.z) < NEAR;
  async function show(): Promise<void> {
    if (open) return;
    open = true;
    UI.overlay = true;
    root.classList.remove("hide");
    hint.classList.add("hide");
    goHome();
    await prepare();
    cell!.resize();
  }
  // Hücre bir kez, oda açılır açılmaz kurulur; yürürken ya da E'ye basınca takılma olmaz
  let ready: Promise<void> | null = null;
  function prepare(): Promise<void> {
    return (ready ??= (async () => {
      cell = new LibCell(canvas);
      await cell.load();
      ctx.onStill?.(cell.fieldStill());
      $(".load").classList.add("hide");
      renderAll();
    })());
  }
  function hide(): void {
    if (!open) return;
    open = false;
    UI.overlay = false;
    root.classList.add("hide");
  }
  window.addEventListener("resize", () => { if (open && cell) { cell.resize(); if (UI.paused) cell.render(); } });
  window.addEventListener("keydown", (e) => {
    if (open) {
      if (e.code === "KeyQ" || e.code === "Escape") { hide(); e.preventDefault(); }
      e.stopImmediatePropagation();
      return;
    }
    if (e.code === "KeyE" && near() && !inspect.inspecting()) { show(); e.preventDefault(); }
  }, true);
  root.querySelectorAll(".close").forEach((b) => b.addEventListener("click", hide));

  // ---------- ilk sayfa: iki seçenek ----------
  let speed = 1; // turda hızlı
  let home = true, libProc: LibProc = "sorting"; // libProc: kütüphanede en son bakılan proses
  function goHome(): void {
    home = true;
    cell?.stop(); // çalışan hücre arkada durur
    root.classList.add("athome");
  }
  function leaveHome(): void { home = false; root.classList.remove("athome"); }
  async function choose(k: "field" | "library"): Promise<void> {
    await prepare();
    while (cell!.running) await new Promise((r) => setTimeout(r, 40)); // durması kare döngüsünde hızlandırılır
    if (!home || !open) return;
    pickProc(k === "field" ? "field" : libProc);
    leaveHome();
  }
  function pickProc(p: LibProc): void {
    if (!cell) return;
    if (p !== "field") libProc = p;
    cell.setProc(p);
    preset = 0;
    sel = null;
    lastMsg = "";
    renderAll();
  }
  $(".back").addEventListener("click", goHome);
  root.querySelectorAll<HTMLButtonElement>(".hc button").forEach((b) => b.addEventListener("click", () => choose(b.dataset.h as "field" | "library")));

  // ---------- panel ----------
  root.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((b) => b.addEventListener("click", () => {
    pickProc(b.dataset.p as LibProc);
  }));
  root.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => b.addEventListener("click", () => {
    sel = b.dataset.s as LibSkill;
    cell?.focusSkill(sel);
    renderDetail();
  }));
  $(".detail:not(.eqd)").addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.dataset.add && cell && !cell.running) { cell.flow.push(t.dataset.add as LibSkill); renderFlow(); }
  });
  $("ol.wf").addEventListener("click", (e) => {
    const t = e.target as HTMLElement, li = t.closest("li");
    if (!cell || cell.running || !li || !t.dataset.a) return;
    const i = Number(li.dataset.i), f = cell.flow;
    if (t.dataset.a === "up" && i > 0) [f[i - 1], f[i]] = [f[i], f[i - 1]];
    if (t.dataset.a === "dn" && i < f.length - 1) [f[i + 1], f[i]] = [f[i], f[i + 1]];
    if (t.dataset.a === "x") f.splice(i, 1);
    renderFlow();
  });
  function setPreset(i: number): void {
    if (!cell) return;
    const X = LIB_PROCS[cell.proc].ext;
    preset = i;
    cell.flow = (X ? X.presets[i].flow : LIB_PROCS[cell.proc].flow).slice();
    if (X) cell.resetScene();
    renderFlow();
  }
  const alias = (s: LibSkill): string => (cell && LIB_PROCS[cell.proc].ext?.presets[preset]?.as?.[s]) || LIB_SKILLS[s].en;
  $(".run:not(.eqrun)").addEventListener("click", () => cell?.start());
  $(".stop").addEventListener("click", () => cell?.stop());
  $(".reset").addEventListener("click", () => { if (cell && !cell.running) { setPreset(preset); } });
  $(".presets").addEventListener("click", (e) => { const i = (e.target as HTMLElement).dataset.i; if (i && cell && !cell.running) setPreset(Number(i)); });
  $(".fresh").addEventListener("click", () => { if (cell && !cell.running) { cell.resetScene(); cell.viewDefault(); } });
  $(".ab").addEventListener("click", (e) => {
    const k = (e.target as HTMLElement).dataset.k;
    if (k && cell) lastMsg = cell.act(k);
  });

  // ---------- saha ekipmanları ----------
  $(".eq").addEventListener("click", (e) => {
    const F = cell?.field, b = (e.target as HTMLElement).closest("button");
    if (!cell || !F || !b) return;
    if (b.dataset.e) F.select(b.dataset.e as Eq);
    else if (b.dataset.fa) lastMsg = F.act(b.dataset.fa);
    else if (b.classList.contains("eqrun")) { lastMsg = ""; cell.start(); }
    else if (b.classList.contains("eqstop")) cell.stop();
    else if (b.classList.contains("eqstep")) F.stepMode = !F.stepMode;
    else if (b.classList.contains("eqnext")) F.next();
  });
  // 3B sahnede cihaza tıklama (sürükleme sayılmaz)
  const ndc = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2); };
  let down: [number, number] | null = null;
  canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener("pointermove", (e) => { const F = cell?.field; if (F) { F.hover = e.buttons ? null : F.pick(ndc(e)); canvas.style.cursor = F.hover ? "pointer" : ""; } });
  canvas.addEventListener("pointerleave", () => { const F = cell?.field; if (F) F.hover = null; });
  canvas.addEventListener("pointerup", (e) => {
    const F = cell?.field;
    if (F && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) { const k = F.pick(ndc(e)); if (k || F.sel) F.select(k); }
    down = null;
  });
  let eqKey = "";
  function renderField(): void {
    const F = cell!.field;
    root.classList.toggle("field", !!F);
    if (!F) { eqKey = ""; canvas.style.cursor = ""; $(".status").classList.remove("hide"); return; }
    root.classList.toggle("showcam", F.camOn);
    $(".status").classList.toggle("hide", !!F.sel && !cell!.running);
    const key = [F.sel, F.grip, F.step, F.waiting, F.stepMode, cell!.running, lastMsg].join("|");
    if (key === eqKey) return;
    eqKey = key;
    const I = F.info, run = cell!.running;
    root.querySelectorAll<HTMLElement>(".eqb").forEach((b) => b.classList.toggle("on", b.dataset.e === F.sel));
    $(".eqd").innerHTML = I ? `<div class="dt"><b>${I.name}</b></div><div>${I.what}</div><div class="eqh"><b>Bu hücrede:</b> ${I.here}</div><div class="dused">Bağlı olduğu yer: ${I.link}<br>Örnek üreticiler: ${I.makers}</div>` : `<div class="sub">Hücrede ya da yukarıda bir cihaza tıkla.</div>`;
    root.querySelectorAll<HTMLElement>(".eqs li").forEach((l, i) => { l.className = i === F.step ? "on" : i < F.step ? "past" : ""; });
    $<HTMLButtonElement>(".eqrun").disabled = run;
    $<HTMLButtonElement>(".eqstop").disabled = !run;
    $(".eqstep").textContent = F.stepMode ? "☑ Her adımda dur" : "☐ Her adımda dur";
    $<HTMLButtonElement>(".eqnext").disabled = !F.waiting;
    $(".eqnext").classList.toggle("hot", F.waiting);
    $(".eqmsg").textContent = lastMsg;
  }

  function renderAll(): void {
    if (!cell) return;
    const P = LIB_PROCS[cell.proc];
    root.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.p === cell!.proc));
    $(".pwhat").innerHTML = `<b>${P.tr}.</b> ${P.what}`;
    $(".head h2").textContent = cell.field ? HOME.field.name : LIB_TITLE;
    $(".pname").textContent = cell.field ? HOME.field.name : P.en;
    $(".pteam").textContent = cell.field ? ` · ${P.tr}` : ` · ${P.team} · ${P.tr}`;
    $(".ab").innerHTML = P.acts.map((a) => `<button data-k="${a.key}">${a.label}</button>`).join("");
    $(".needs").innerHTML = (["veri", "egitim", "entegrasyon"] as const).map((n) =>
      `<div class="need"><i class="nd ${n}">${LIB_NEED[n]}</i><ul>${P.needs[n].map((s) => `<li>${s}</li>`).join("")}</ul></div>`).join("");
    root.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => b.classList.toggle("hide", !supports(cell!.proc, b.dataset.s as LibSkill)));
    // yalnız seçili kütüphanenin becerileri; boş kalan grup başlığıyla birlikte gizlenir
    root.querySelectorAll<HTMLElement>(".chips.group").forEach((g) => { const none = !g.querySelector(".chip:not(.hide)"); g.classList.toggle("hide", none); g.previousElementSibling!.classList.toggle("hide", none); });
    renderExt();
    renderDetail();
    renderFlow();
  }
  // ortak yetenekler, modüller ve ticari bilgi (yeni kütüphaneler)
  function renderExt(): void {
    const X = LIB_PROCS[cell!.proc].ext;
    $(".algos").innerHTML = isExt(cell!.proc) ? `${Object.entries(ALGOS[cell!.proc]).map(([k, a]) => `<div class="al" data-k="${k}"><b>${a.name}</b><i class="rn ${a.run}">${ALGO_RUN[a.run]}</i><div>${a.what}${a.note ? ` <span>${a.note}</span>` : ""}</div></div>`).join("")}` : "";
    $(".algow").classList.toggle("hide", !X);
    $(".extw").classList.toggle("hide", !X);
    $(".extinfo").innerHTML = !X ? "" : `<h3>Ortak altyapı ve bu kütüphanenin eklediği</h3>
      <div class="caps">${CAPS.map((c, i) => `<i data-c="${i}">${c.name}</i>`).join("")}</div>
      <div class="adds"><b>+ ${LIB_PROCS[cell!.proc].en}:</b> ${X.adds}</div>
      <h3>Modüller ve müşteriden gerekenler</h3>
      <table class="mods"><tr><th>Modül</th><th>Ortak</th><th>Müşteriye özel</th></tr>${X.modules.map(([m, r, c]) => `<tr><td>${m}</td><td class="${r === "Evet" ? "y" : "c"}">${r}</td><td>${c}</td></tr>`).join("")}</table>
      <div class="sub">${X.training}</div>
      <h3>Ticari fırsat</h3>
      <div class="biz"><div>${X.sell}</div><div><span>Olası müşteriler</span> ${X.customers.join(", ")}</div><div><span>Örnek ürün</span> <a href="${X.ref.url}" target="_blank" rel="noopener noreferrer">${X.ref.name}</a></div></div>
      <div class="sub">${EXT_NOTE}</div>`;
  }
  // çalışan becerinin yazılım bilgisi: animasyonla birlikte değişir
  function renderLive(): void {
    const C = cell!, s = C.skill, on = new Set(C.algos);
    root.querySelectorAll<HTMLElement>(".al").forEach((e) => e.classList.toggle("on", on.has(e.dataset.k!)));
    root.querySelectorAll<HTMLElement>(".caps i").forEach((e) => e.classList.toggle("on", !!s && CAPS[Number(e.dataset.c)].skills.includes(s)));
    const X = LIB_PROCS[C.proc].ext, el = $(".livebox");
    el.classList.toggle("hide", !X || !s);
    if (!X || !s) return;
    const S = LIB_SKILLS[s], need = (t: string, v?: string) => (v ? `<div class="yn yes"><span>${t}</span> ${v}</div>` : "");
    el.innerHTML = `<div class="ls"><b>${alias(s)}</b> ${S.tr}</div>${algoLine()}
      <div class="yn ortak"><span>Yeniden kullanılır</span> ${S.cond ?? "Evet"}</div>${need("Müşteri verisi", S.needs.veri)}${need("Eğitim", S.needs.egitim)}${need("Donanım", S.needs.entegrasyon)}`;
  }
  function algoLine(): string {
    if (!cell || !isExt(cell.proc)) return "";
    const A = ALGOS[cell.proc];
    return cell.algos.map((k) => A[k]).filter(Boolean).map((a) => `<div class="la"><b>${a.name}</b><i class="rn ${a.run}">${ALGO_RUN[a.run]}</i> ${a.what}</div>`).join("");
  }
  function renderDetail(): void {
    const el = $(".detail:not(.eqd)");
    root.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => b.classList.toggle("sel", b.dataset.s === sel));
    if (!sel || !cell) { el.innerHTML = `<div class="sub">Ne yaptığını görmek için bir beceriye tıkla.</div>`; return; }
    const S = LIB_SKILLS[sel];
    el.innerHTML = `<div class="dt"><b>${S.en}</b> · ${S.tr}</div><div>${S.what}</div>
      <div class="dalgo"><span>Algoritma</span> ${S.algo}</div>
      <div class="dneed"><i class="nd ortak">Ortak</i> ${S.core}</div>
      ${(Object.keys(S.needs) as (keyof typeof S.needs)[]).map((n) => `<div class="dneed"><i class="nd ${n}">${LIB_NEED[n]}</i> ${S.needs[n]}</div>`).join("")}
      ${supports(cell.proc, sel) ? "" : `<div class="e">Seçili hücrede bu becerinin donanımı yok; akışa eklenirse doğrulama uyarır.</div>`}
      <button data-add="${sel}" ${cell.running ? "disabled" : ""}>+ İş akışına ekle</button>`;
  }
  function renderFlow(): void {
    if (!cell) return;
    const v = validate(cell.proc, cell.flow);
    $(".wfh").textContent = `Müşteri iş akışı · ${LIB_PROCS[cell.proc].team}`;
    const X = LIB_PROCS[cell.proc].ext;
    $(".presets").innerHTML = X ? `${X.presets.map((p, i) => `<button data-i="${i}" class="${i === preset ? "on" : ""}">${p.name}</button>`).join("")}${X.presets[preset].note ? `<div class="sub">${X.presets[preset].note}</div>` : ""}` : "";
    $("ol.wf").innerHTML = cell.flow.map((s, i) => `<li data-i="${i}" class="${v.step[i] ? "err" : ""}">
      <b>${alias(s)}</b><span class="tr">${LIB_SKILLS[s].tr}${alias(s) !== LIB_SKILLS[s].en ? ` · ${LIB_SKILLS[s].en}` : ""}</span>
      <span class="ctl"><button data-a="up" title="Yukarı">↑</button><button data-a="dn" title="Aşağı">↓</button><button data-a="x" title="Çıkar">✕</button></span>
      <div class="algo">${LIB_SKILLS[s].algo}</div>${v.step[i] ? `<div class="e">${v.step[i]}</div>` : ""}</li>`).join("");
    $(".gen").innerHTML = v.general.map((g) => `<div class="e">${g}</div>`).join("") ;
    shownKey = "";
  }

  // ---------- kare ----------
  ctx.tickers.push((dt) => {
    hint.classList.toggle("hide", open || !near() || inspect.inspecting());
    if (!ready) prepare(); // açılışın hemen ardından
    UI.libBusy = open && !!cell?.running;
    if (!open || !cell?.loaded) return;
    if (home) { // ilk sayfa hücreyi örter: çizilmez; çalışan akış varsa hızlıca durur
      if (cell.running) for (let i = 0; i < 8; i++) cell.update(dt);
      return;
    }
    cell.update(dt * speed);
    cell.render();
    renderField();
    const running = cell.running;
    // canlı bölümler: yalnız değişince
    const key = [cell.active, cell.now, running, cell.cycle, cell.stats.done, cell.stats.ok, cell.stats.nok, cell.stats.fail, lastMsg, cell.forcePhase, cell.algos.join(), LIB_STATE.saved].join("|");
    if (key !== shownKey) {
      shownKey = key;
      const s = cell.skill;
      $(".cur").innerHTML = s ? `<span>Döngü ${cell.cycle} · ${cell.active + 1}/${cell.flow.length}</span> <b>${alias(s)}</b> ${LIB_SKILLS[s].tr}` : cell.field ? (cell.field.step >= 0 ? `<span>Adım ${cell.field.step + 1}/${STEPS.length}</span> <b>${STEPS[cell.field.step]}</b>` : "") : running ? "" : "<b>Bekliyor</b>";
      $(".status .algo").textContent = isExt(cell.proc) ? "" : s ? LIB_SKILLS[s].algo : "";
      renderLive();
      root.querySelectorAll<HTMLButtonElement>(".presets button").forEach((b) => (b.disabled = running));
      $(".status .now").textContent = cell.now;
      const v = validate(cell.proc, cell.flow);
      $<HTMLButtonElement>(".run:not(.eqrun)").disabled = running || !valid(v);
      $<HTMLButtonElement>(".stop").disabled = !running;
      $<HTMLButtonElement>(".reset").disabled = running;
      $<HTMLButtonElement>(".fresh").disabled = running;
      $(".amsg").textContent = lastMsg;
      const st = cell.stats;
      $(".stats").textContent = cell.demo ? cell.demo.stats() : cell.proc === "testing" ? `Test edilen: ${st.ok + st.nok} · OK ${st.ok} · NOK ${st.nok}${st.fail ? ` · yinelenen ${st.fail}` : ""}`
        : cell.proc === "assembly" ? `Takılan pim: ${cell.holesFilled()} / 2${st.fail ? ` · yinelenen ${st.fail}` : ""}` : `Ayrılan parça: ${st.done}${st.fail ? ` · yinelenen ${st.fail}` : ""}`;
      root.querySelectorAll<HTMLLIElement>("ol.wf li").forEach((li, i) => li.classList.toggle("on", i === cell!.active));
      root.querySelectorAll<HTMLButtonElement>("ol.wf li .ctl button").forEach((b) => (b.disabled = running));
      root.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((b) => (b.disabled = running && b.dataset.p !== cell!.proc));
      root.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => b.classList.toggle("act", b.dataset.s === s));
    }
    forceCv.classList.toggle("hide", cell.proc !== "assembly" || !cell.force.length);
    if (cell.proc === "assembly" && cell.force.length) drawForce();
    const D = cell.demo, big = !!D?.big;
    $(".dpane").classList.toggle("hide", !D || !!cell.field);
    if (D && (panelT += dt) > 0.12) { panelT = 0; const h = D.panel(); if (h !== lastPanel) $(".dpane").innerHTML = lastPanel = h; }
    const w = big ? 480 : CW;
    if (camCv.width !== w) { camCv.width = w; camCv.height = w * 0.75; camCv.classList.toggle("big", big); $(".view").classList.toggle("bigcam", big); lastFrame = -1; }
    if (cell.camView.frame !== lastFrame || cell.flash > 0) { lastFrame = cell.camView.frame; drawCam(); }
  });

  function drawCam(): void {
    const C = cell!, V = C.camView, CW = camCv.width, CH = camCv.height;
    $(".cl").textContent = C.demo?.camLabel ?? "Tepe kamerası";
    sg.putImageData(V.img, 0, 0);
    cg.drawImage(src, 0, 0, CW, CH);
    const k = CW / IMG_W;
    cg.save();
    cg.scale(k, k);
    cg.lineWidth = 1.2 / k;
    cg.setLineDash([5, 4]);
    cg.strokeStyle = "rgba(79,216,234,.75)";
    cg.beginPath();
    V.roiPx.forEach(([u, v], i) => (i ? cg.lineTo(u, v) : cg.moveTo(u, v)));
    cg.closePath();
    cg.stroke();
    cg.setLineDash([]);
    C.demo?.drawCam(cg, k);
    cg.font = `${11 / k}px Inter, Segoe UI, sans-serif`;
    for (const d of C.dets) {
      if (C.stage < 1) break;
      const b = d.blob, tgt = d === C.target;
      cg.strokeStyle = tgt ? "#7fffb0" : d.color;
      cg.lineWidth = (tgt ? 2.2 : 1.3) / k;
      cg.strokeRect(b.minU - 2, b.minV - 2, b.maxU - b.minU + 4, b.maxV - b.minV + 4);
      const lab = d.label;
      const tw = cg.measureText(lab).width + 6 / k;
      cg.fillStyle = "rgba(6,28,44,.85)";
      cg.fillRect(b.minU - 2, b.minV - 4 - 13 / k, tw, 13 / k);
      cg.fillStyle = tgt ? "#7fffb0" : d.color;
      cg.fillText(lab, b.minU + 1 / k, b.minV - 4 - 3 / k);
      if (C.stage >= 2 && d.p) {
        const [cu, cv] = C.toPixel(d.p);
        cg.strokeStyle = "#ffd48a";
        cg.lineWidth = 1.2 / k;
        cg.beginPath(); cg.moveTo(cu - 6, cv); cg.lineTo(cu + 6, cv); cg.moveTo(cu, cv - 6); cg.lineTo(cu, cv + 6); cg.stroke();
        if (d.conn !== undefined) {
          const [eu, ev] = C.toPixel(d.p.clone().add(new Vector3(Math.sin(d.conn), 0, Math.cos(d.conn)).multiplyScalar(0.03)));
          cg.beginPath(); cg.moveTo(cu, cv); cg.lineTo(eu, ev); cg.stroke();
        }
        for (const h of d.holes ?? []) {
          const [hu, hv] = C.toPixel(h.p);
          cg.strokeStyle = h.filled ? "#8a969c" : "#7fffb0";
          cg.beginPath(); cg.arc(hu, hv, 7, 0, 7); cg.stroke();
        }
      }
      if (C.stage >= 3 && d.grasps && d.p) for (const g of d.grasps) {
        const ax = new Vector3(Math.sin(g.a), 0, Math.cos(g.a)).multiplyScalar(g.w / 2 + 0.008);
        const [u1, v1] = C.toPixel(d.p.clone().add(ax)), [u2, v2] = C.toPixel(d.p.clone().sub(ax));
        const best = tgt && g === d.best;
        if (!tgt && g.ok) continue;
        cg.setLineDash(g.ok ? [] : [3, 2]);
        cg.strokeStyle = best ? "#7fffb0" : g.ok ? "rgba(200,230,240,.6)" : "rgba(255,110,110,.85)";
        cg.lineWidth = (best ? 2.6 : 1) / k;
        cg.beginPath(); cg.moveTo(u1, v1); cg.lineTo(u2, v2); cg.stroke();
        if (best) { cg.fillStyle = "#7fffb0"; for (const [u, v] of [[u1, v1], [u2, v2]]) { cg.beginPath(); cg.arc(u, v, 3, 0, 7); cg.fill(); } }
      }
      cg.setLineDash([]);
    }
    cg.restore();
    if (C.flash > 0) { cg.fillStyle = `rgba(255,255,255,${C.flash * 0.6})`; cg.fillRect(0, 0, CW, CH); }
    $(".fr").textContent = C.flash > 0.5 ? "çekim" : `kare ${V.frame}`;
  }
  function drawForce(): void {
    const F = cell!.force, W = forceCv.width, H = forceCv.height;
    fg.clearRect(0, 0, W, H);
    fg.fillStyle = "rgba(4,14,20,.6)";
    fg.fillRect(0, 0, W, H);
    const tMax = Math.max(4, F[F.length - 1].t), x = (t: number) => 34 + (t / tMax) * (W - 44), y = (f: number) => H - 18 - (f / 18) * (H - 34);
    fg.strokeStyle = "rgba(127,216,230,.25)";
    fg.lineWidth = 1;
    fg.font = "10px Inter, Segoe UI, sans-serif";
    fg.fillStyle = "#8fb3bf";
    for (const f of [0, 5, 10, 15]) { fg.beginPath(); fg.moveTo(34, y(f)); fg.lineTo(W - 8, y(f)); fg.stroke(); fg.fillText(`${f}`, 12, y(f) + 3); }
    fg.setLineDash([4, 3]);
    fg.strokeStyle = "rgba(255,120,100,.7)";
    fg.beginPath(); fg.moveTo(34, y(10)); fg.lineTo(W - 8, y(10)); fg.stroke();
    fg.setLineDash([]);
    fg.strokeStyle = "#4fd8ea";
    fg.lineWidth = 1.6;
    fg.beginPath();
    F.forEach((p, i) => (i ? fg.lineTo(x(p.t), y(p.fz)) : fg.moveTo(x(p.t), y(p.fz))));
    fg.stroke();
    // spiral yarıçapı (mm)
    fg.strokeStyle = "#ffd48a";
    fg.lineWidth = 1.2;
    fg.beginPath();
    F.forEach((p, i) => (i ? fg.lineTo(x(p.t), y(p.r * 2.5)) : fg.moveTo(x(p.t), y(p.r * 2.5))));
    fg.stroke();
    fg.fillStyle = "#dcecf2";
    fg.font = "600 11px Inter, Segoe UI, sans-serif";
    const last = F[F.length - 1];
    fg.fillText(`Fz ${last.fz.toFixed(1)} N · ${cell!.forcePhase}`, 40, 13);
    fg.fillStyle = "#ffd48a";
    fg.fillText(`spiral r ${last.r.toFixed(1)} mm`, W - 118, 13);
    fg.fillStyle = "rgba(255,140,120,.9)";
    fg.font = "10px Inter, Segoe UI, sans-serif";
    fg.fillText("temas eşiği 10 N", W - 100, y(10) - 4);
  }

  Object.assign(window, {
    lib: {
      open: show, close: hide, home: goHome, choose,
      preset: setPreset,
      // hızlı sarma (test): benzetimi çizmeden s saniye ilerletir
      ff: async (s: number) => { for (let t = 0; cell && t < s; t += 1 / 30) { cell.update(1 / 30); await null; await null; await null; if (t % 1 < 1 / 30) await new Promise((r) => setTimeout(r)); } return cell?.now; },
      proc: (p: LibProc) => { leaveHome(); pickProc(p); },
      run: () => cell?.start(), stop: () => cell?.stop(), act: (k: string) => (lastMsg = cell?.act(k) ?? ""),
      flow: (f?: LibSkill[]) => { if (f && cell) { cell.flow = f; renderFlow(); } return cell?.flow; },
      skill: (s: LibSkill) => { sel = s; cell?.focusSkill(s); renderDetail(); },
      cell: () => cell,
      field: () => cell?.field,
      state: () => cell && ({
        loaded: cell.loaded, proc: cell.proc, running: cell.running, cycle: cell.cycle, active: cell.active, skill: cell.skill, now: cell.now, stats: cell.stats,
        filled: cell.holesFilled(), dets: cell.dets.map((d) => ({ kind: d.kind, label: d.label, shape: d.shape && SHAPE_NAME[d.shape], p: d.p && [d.p.x, d.p.z].map((v) => +v.toFixed(4)), ang: d.ang })),
        valid: validate(cell.proc, cell.flow),
      }),
    },
  });
  async function drain(): Promise<void> {
    cell?.stop();
    for (let i = 0; cell?.running && i < 3000; i++) { cell.update(1 / 25); for (let k = 0; k < 4; k++) await null; }
  }
  return {
    open: () => { show(); }, home: goHome, choose, proc: (p) => { leaveHome(); pickProc(p); }, isOpen: () => open,
    mark: (k) => root.querySelectorAll<HTMLElement>(".hc button").forEach((b) => b.classList.toggle("mark", b.dataset.h === k)),
    page: () => (!open || home ? "home" : cell?.field ? "field" : "library"),
    runOnce: (s) => {
      if (!cell) return;
      if (cell.field) { cell.field.stepMode = false; if (cell.field.grip !== "elektrikli") cell.field.act("grip"); cell.field.select(null); }
      speed = s;
      cell.limit = 1;
      cell.start();
    },
    running: () => !!cell?.running, drain,
    reset: async () => {
      hide();
      await drain();
      speed = 1;
      libProc = "sorting";
      LIB_STATE.saved = false;
      if (cell) { cell.limit = 99; cell.setProc("sorting"); }
      goHome();
    },
    front: kiosk.front, look: kiosk.look,
  };
}
