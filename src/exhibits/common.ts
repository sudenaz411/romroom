import {
  CanvasTexture, Color, Mesh, MeshStandardMaterial, SRGBColorSpace, Sprite, SpriteMaterial, type Material, type Object3D,
} from "three";

export type Uniform = { value: number };

// Kenar parıltısı: bakış açısına göre (Fresnel) kenarlarda artan ışıma; value 0 iken görünüm değişmez
export function rimMat<T extends MeshStandardMaterial>(m: T, v: Uniform, color = 0x4fd8ea): T {
  const c = new Color(color);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = v;
    sh.uniforms.uRimC = { value: c };
    sh.fragmentShader = "uniform float uRim;\nuniform vec3 uRimC;\n" + sh.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n  totalEmissiveRadiance += uRimC * uRim * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.2);",
    );
  };
  m.customProgramCacheKey = () => "rim";
  return m;
}

export const std = (color: number, roughness = 0.5, metalness = 0.2, extra: Partial<MeshStandardMaterial> = {}) =>
  Object.assign(new MeshStandardMaterial({ color, roughness, metalness }), extra);

export const smooth = (v: number) => v * v * (3 - 2 * v);
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const approach = (v: number, on: boolean, dt: number, seconds: number) => clamp01(v + (on ? dt : -dt) / seconds);

// Yuvarlak numara ya da yazılı etiket (her zaman önde)
export function tagSprite(text: string, ring = "#4fd8ea", wide = false): Sprite {
  const W = wide ? 512 : 128, H = 128;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d")!;
  g.fillStyle = "rgba(6,28,44,.88)";
  g.strokeStyle = ring;
  g.lineWidth = 6;
  if (wide) {
    g.beginPath();
    g.roundRect(4, 14, W - 8, H - 28, 50);
    g.fill();
    g.stroke();
  } else {
    g.beginPath();
    g.arc(64, 64, 56, 0, 7);
    g.fill();
    g.stroke();
  }
  g.fillStyle = "#f2fbff";
  g.font = `600 ${wide ? 54 : 64}px Inter, "Segoe UI", Arial, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, W / 2, 68);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  // ekranda hep aynı boyda (uzaklıkla küçülmez): ölçek ekran yüksekliğinin kesri
  const s = new Sprite(new SpriteMaterial({ map: t, transparent: true, depthTest: false, opacity: 0, sizeAttenuation: false }));
  s.scale.set(wide ? 0.15 : 0.04, wide ? 0.0375 : 0.04, 1);
  s.renderOrder = 20;
  s.visible = false;
  return s;
}

// Yazısı değişen etiket (eklemin canlı açısı gibi): draw() ile yeniden çizilir
export function liveTag(): { sprite: Sprite; draw: (text: string, on: boolean) => void } {
  const W = 320, H = 96;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d")!;
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map: t, transparent: true, depthTest: false, sizeAttenuation: false }));
  sprite.scale.set(0.1, 0.03, 1);
  sprite.renderOrder = 21;
  sprite.visible = false;
  let last = "";
  const draw = (text: string, on: boolean) => {
    const key = text + on;
    if (key === last) return;
    last = key;
    g.clearRect(0, 0, W, H);
    g.fillStyle = on ? "rgba(8,60,74,.92)" : "rgba(6,28,44,.8)";
    g.strokeStyle = on ? "#7fe9f7" : "#5d7f8a";
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(4, 8, W - 8, H - 16, 36);
    g.fill();
    g.stroke();
    g.fillStyle = on ? "#ffffff" : "#b9ccd2";
    g.font = `600 46px Inter, "Segoe UI", Arial, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, W / 2, H / 2 + 2);
    t.needsUpdate = true;
  };
  return { sprite, draw };
}

export function meshesOf(o: Object3D): Mesh[] {
  const out: Mesh[] = [];
  o.traverse((m) => { if ((m as Mesh).isMesh) out.push(m as Mesh); });
  return out;
}

// Röntgen: malzemeyi yarı saydam yapıp geri alabilmek için ilk değerleri saklar
export function setXray(mats: Material[], k: number): void {
  for (const m of mats) {
    const u = m.userData as { op?: number };
    u.op ??= m.opacity;
    const transparent = k > 0.01;
    if (m.transparent !== transparent) {
      m.transparent = transparent;
      m.needsUpdate = true;
    }
    m.opacity = u.op * (1 - 0.82 * k);
    m.depthWrite = k < 0.5;
  }
}
