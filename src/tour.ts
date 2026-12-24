import { Vector3 } from "three";
import type { AIStation } from "./ai/station";
import type { TourAI, TourInspect } from "./ai/ui";
import { LIB_PROCS, MENU, type LibProc } from "./content";
import type { LibApi } from "./lib/ui";
import { UI } from "./ui-state";

// Oyunun üst katı: ana menü, serbest dolaşma, hızlı tur ve durdurma (P).
// Tur, serbest dolaşmada elle yapılan işlemlerin aynısını sırayla çağırır; bütün beklemeler kare döngüsündedir, P her şeyi dondurur.
type Mode = "menu" | "free" | "tour" | "end";
export type GameCtx = { inspect: TourInspect; ai: TourAI; lib: LibApi; station: AIStation };
const SKIP = Symbol("atla"), QUIT = Symbol("bırak");
const SPEED = 1.5; // turda robotlar bu kadar hızlı

export class Game {
  mode: Mode = "menu";
  private ctx: GameCtx | null = null;
  private t = 0;
  private clock = 0;
  private waits: { ok: () => boolean; res: () => void; rej: (e: unknown) => void }[] = [];
  private stop = 0; // turun durağı
  private busy = false; // menüye dönerken hücreler durduruluyor
  private menu = layer("menu", `<div class="gb"><button data-g="free" disabled><b>${MENU.free}</b><span>${MENU.freeSub}</span></button><button data-g="tour" disabled><b>${MENU.tour}</b><span>${MENU.tourSub}</span></button></div><div class="gl">${MENU.loading}</div>`);
  private pause = layer("pause hide", `<div class="gp"><h2>${MENU.paused}</h2><button data-g="resume">${MENU.resume}</button><button data-g="menu">${MENU.toMenu}</button></div>`);
  private end = layer("end hide", `<div class="gp"><h2>${MENU.ended}</h2><button data-g="menu">${MENU.toMenu}</button></div>`);
  private shield = layer("shield hide", `<div class="tb"><i></i><div><b></b><span></span></div><button data-g="skip">${MENU.skip}</button></div>`);

  constructor() {
    for (const l of [this.menu, this.pause, this.end, this.shield]) l.addEventListener("click", (e) => {
      const k = (e.target as HTMLElement).closest("button")?.dataset.g;
      if (k === "free") this.free();
      else if (k === "tour") this.tour();
      else if (k === "resume") this.setPause(false);
      else if (k === "menu") this.toMenu();
      else if (k === "skip") this.fail(SKIP);
    });
    // en önce bu dinler: menüde, turda ve durdurulmuşken oda ve kütüphane tuş almaz
    window.addEventListener("keydown", (e) => {
      const play = this.mode === "free" || this.mode === "tour";
      if (e.code === "KeyP" && play && !this.busy) { if (!e.repeat) this.setPause(!UI.paused); }
      else if (this.mode === "free" && !UI.paused) return;
      e.stopImmediatePropagation();
    }, true);
    UI.game = true;
    this.sync();
  }
  ready(ctx: GameCtx): void {
    this.ctx = ctx;
    this.menu.querySelectorAll("button").forEach((b) => (b.disabled = false));
    this.menu.querySelector(".gl")!.classList.add("hide");
    if (new URLSearchParams(location.search).has("serbest")) this.free(); // test betikleri menüyü atlar
  }

  private sync(): void {
    const m = this.mode;
    UI.game = m === "menu";
    UI.tour = m === "tour";
    document.body.classList.toggle("intour", m === "tour" || m === "end");
    document.body.classList.toggle("inmenu", m === "menu");
    this.menu.classList.toggle("hide", m !== "menu");
    this.end.classList.toggle("hide", m !== "end");
    this.shield.classList.toggle("hide", m !== "tour");
    this.pause.classList.toggle("hide", !UI.paused);
  }
  setPause(on: boolean): void { UI.paused = on; this.sync(); }
  free(): void {
    if (!this.ctx || this.busy) return;
    this.ctx.inspect.reset();
    this.mode = "free";
    this.sync();
  }
  async toMenu(): Promise<void> {
    if (!this.ctx || this.busy) return;
    const { inspect, ai, lib, station } = this.ctx;
    this.busy = true;
    this.fail(QUIT);
    this.mode = "menu";
    UI.paused = false;
    this.sync();
    // yarıda kalan işler çizilmeden bitirilir: menüden sonra her şey baştan başlasın
    ai.back();
    inspect.reset();
    await station.drain();
    await lib.reset();
    station.rounds = 4;
    station.speed = 1;
    this.busy = false;
  }

  // ---------- kare ----------
  tick(dt: number): void {
    this.clock += dt;
    const ws = this.waits;
    this.waits = [];
    for (const w of ws) (w.ok() ? w.res() : this.waits.push(w));
  }
  // menü arkasında oda yavaşça salınır (öteki işlerden sonra çağrılır)
  camera(dt: number, cam: { position: Vector3; lookAt(v: Vector3): void }): void {
    if (this.mode !== "menu") return;
    if (!UI.idle) this.t += dt;
    const a = this.t * 0.13;
    cam.position.set(2.3 * Math.sin(a), 1.95 + 0.2 * Math.sin(a * 0.7), 4.1 + 0.5 * Math.cos(a));
    cam.lookAt(new Vector3(0.9 * Math.sin(a + 0.9), 1.15, -2.6));
  }

  // ---------- tur ----------
  private fail(e: unknown): void { const ws = this.waits; this.waits = []; for (const w of ws) w.rej(e); }
  private until(ok: () => boolean): Promise<void> { return new Promise((res, rej) => this.waits.push({ ok, res, rej })); }
  private sleep(s: number): Promise<void> { const e = this.clock + s; return this.until(() => this.clock >= e); }
  private say(title: string, text: string): void {
    const q = (s: string) => this.shield.querySelector(s)!;
    q("i").textContent = `${this.stop + 1}/${this.stops.length}`;
    q("b").textContent = title;
    q("span").textContent = text;
  }
  private get stops(): (() => Promise<void>)[] {
    return [() => this.robot(1), () => this.robot(0), () => this.adaptive(), () => this.equipment(),
      ...(Object.keys(LIB_PROCS) as LibProc[]).filter((p) => p !== "field").map((p) => () => this.process(p))];
  }
  async tour(): Promise<void> {
    if (!this.ctx || this.busy) return;
    const { inspect, ai, lib, station } = this.ctx;
    inspect.reset();
    station.rounds = 2;
    station.speed = SPEED;
    this.mode = "tour";
    this.sync();
    try {
      const S = this.stops;
      for (this.stop = 0; this.stop < S.length; this.stop++) {
        try { await S[this.stop](); }
        catch (e) {
          if (e !== SKIP) throw e;
          // atlandı: bu durağın işi hemen bitirilir
          inspect.exit();
          ai.back();
          await station.drain();
          await lib.drain();
        }
        if (this.mode !== "tour") return;
      }
      this.mode = "end";
      this.sync();
    } catch (e) { if (e !== QUIT) { console.error(e); this.toMenu(); } }
  }
  private async robot(i: number): Promise<void> {
    const { inspect } = this.ctx!, T = MENU.robots[i];
    document.body.classList.remove("tourrun");
    this.say(T, "Robota gidiyoruz");
    await inspect.go([0, 1.6, 0.4], [i ? 1.1 : -1.1, 1, -4.2], 1.6);
    await this.until(() => !inspect.flying());
    inspect.enter(i);
    await this.sleep(1.8);
    this.say(T, "Bütün parçalarına ayrılıyor");
    inspect.explode(true);
    await this.sleep(6);
    this.say(T, "Parçalar birleşiyor");
    inspect.explode(false);
    await this.sleep(2.8);
    this.say(T, "Çalışıyor: kolun içini ve sinyalleri izle");
    inspect.run();
    document.body.classList.add("tourrun"); // kontrol döngüsü yalnız çalışırken görünür
    await this.until(() => !inspect.running());
    await this.sleep(1.2);
    inspect.exit();
  }
  private async adaptive(): Promise<void> {
    const { inspect, ai, station } = this.ctx!, T = MENU.adaptive;
    this.say(T, "Yanına gidiyoruz");
    const f = station.front, l = station.view.target;
    inspect.go([f.x, f.y, f.z], [l.x, 1, l.z], 2.2);
    await this.until(() => !inspect.flying());
    this.say(T, "Parçanın yeri ve şekli her seferinde değişiyor; robot kamerayla bulup uyum sağlıyor");
    ai.zoom();
    await this.sleep(0.5);
    await this.until(() => !station.running);
    await this.sleep(1.5);
    ai.back();
    await this.until(() => !inspect.flying());
  }
  private async screen(card: "field" | "library"): Promise<void> {
    const { inspect, lib } = this.ctx!;
    if (!lib.isOpen()) {
      const f = lib.front, l = lib.look;
      inspect.go([f.x, f.y, f.z], [l.x, l.y, l.z], 2.4);
      await this.until(() => !inspect.flying());
      await this.sleep(0.6);
      lib.open();
    } else lib.home();
    await this.sleep(1.4);
    lib.mark(card); // hangi seçeneğe basıldığı görünsün
    await this.sleep(1.2);
    let done = false;
    lib.choose(card).then(() => { done = true; });
    await this.until(() => done);
    lib.mark(null);
  }
  private async equipment(): Promise<void> {
    const T = MENU.field;
    this.say(T, "Ekrana gidiyoruz");
    await this.screen("field");
    await this.runCell(T, "Sinyalin yolunu izle: sensör → I/O kutusu → PLC → robot → tutucu");
  }
  private async process(p: LibProc): Promise<void> {
    const { lib } = this.ctx!, T = LIB_PROCS[p].en;
    this.say(MENU.library, "Kütüphaneye geçiyoruz");
    if (lib.page() !== "library") await this.screen("library");
    lib.proc(p);
    await this.runCell(T, LIB_PROCS[p].tr);
  }
  private async runCell(title: string, text: string): Promise<void> {
    const { lib } = this.ctx!;
    this.say(title, text);
    await this.sleep(1.8);
    lib.runOnce(SPEED);
    await this.sleep(0.3);
    await this.until(() => !lib.running());
    await this.sleep(1.6);
  }
}
function layer(cls: string, html: string): HTMLDivElement {
  const d = document.createElement("div");
  d.className = `glayer ${cls}`;
  d.innerHTML = html;
  document.body.append(d);
  return d;
}
