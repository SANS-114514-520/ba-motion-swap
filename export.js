// Export dialog: PNG (still), APNG, GIF, animated WebP and WebM, rendered frame by frame off screen.
// Loaded on demand by app.js; talks to the viewer only through the `renderer` bridge it is given.

const GIFENC = "./vendor/gifenc.esm.js";
const STORE_KEY = "ba-viewer-export";

const FORMATS = [
  { id: "png", label: "PNG", sub: "图片", anim: false, ext: "png" },
  { id: "apng", label: "APNG", sub: "动态", anim: true, ext: "png" },
  { id: "gif", label: "GIF", sub: "动态", anim: true, ext: "gif" },
  { id: "webp", label: "WebP", sub: "动态", anim: true, ext: "webp" },
  { id: "webm", label: "WebM", sub: "视频", anim: true, ext: "webm" },
];
const SIZES = [512, 768, 1024, 1440, 1920, 2560, 3840];
const ASPECTS = [["viewport", "视口"], ["1:1", "1:1"], ["4:5", "4:5"], ["9:16", "9:16"], ["16:9", "16:9"]];
const ASPECT_VALUE = { "1:1": 1, "4:5": 4 / 5, "9:16": 9 / 16, "16:9": 16 / 9 };
const FPS = [10, 12, 15, 20, 24, 25, 30, 50, 60];
// GIF 的帧间隔以 1/100 秒存储，浏览器会把小于 2cs（20ms）的间隔当成 100ms 播，
// 所以 GIF 最高只给到 50fps；APNG / WebP / WebM 没有这个限制。
const GIF_MAX_FPS = 50;
const fpsChoices = (fmt) => (fmt.id === "gif" ? FPS.filter((v) => v <= GIF_MAX_FPS) : FPS);
// 导出速度：0.25×（慢放 4 倍）到 2×（快放 2 倍）；auto = 跟随当前播放速度
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2];

// ---------- 设备档位 ----------
// 手机/平板：GPU 弱、可用内存少，而且切到别的 App 时 requestAnimationFrame 会完全停下。
// 下面这几个参数专门给这一类设备降配，桌面端保持原来的画质。
const TOUCH = (() => { try { return matchMedia("(pointer: coarse)").matches; } catch { return false; } })();
const MOBILE = TOUCH || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
const SIZE_CAP = MOBILE ? 1920 : 3840; // 1920×1440 一帧就要 11MB，再大手机上很容易直接崩标签页
const RT_SAMPLES = MOBILE ? 0 : 4; // 关掉 MSAA：省显存、读回也快，手机上肉眼几乎看不出差别

const DEFAULTS = {
  format: "png", sizeStill: 1920, sizeAnim: 1024, aspect: "viewport", transparent: false, shadow: true,
  framing: "fit", padding: 8,
  fps: 24, quality: 80, colors: 256, speed: 1,
};

// ---------- capabilities ----------
let capsPromise = null;
function detectCaps() {
  capsPromise ??= (async () => {
    const caps = { webp: false, apng: "CompressionStream" in window, webm: null, webmAlpha: false };
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 2;
      caps.webp = c.toDataURL("image/webp").startsWith("data:image/webp");
    } catch {}
    if ("VideoEncoder" in window) {
      for (const codec of ["vp09.00.10.08", "vp8"]) {
        try {
          const base = { codec, width: 640, height: 360, bitrate: 2e6, framerate: 24 };
          if ((await VideoEncoder.isConfigSupported(base)).supported) {
            caps.webm = codec;
            caps.webmAlpha = true; // encoded as a second stream, see encodeWebM
            break;
          }
        } catch {}
      }
    }
    return caps;
  })();
  return capsPromise;
}
const unsupportedReason = (id, caps) => ({
  webp: !caps.webp && "此浏览器无法编码 WebP 图片。",
  apng: !caps.apng && "此浏览器无法压缩 PNG 数据。",
  webm: !caps.webm && "此浏览器无法编码视频（需要 WebCodecs）。",
})[id] || "";
const alphaSupport = (id, caps) => (id === "webm" ? caps.webmAlpha : true); // GIF: 1-bit

// ---------- settings ----------
const SETTINGS_VERSION = 2;
function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    const s = { ...DEFAULTS, ...raw };
    // v1 的默认速度是「跟随播放」，导出常在播放器被调慢时跟着变慢；升级后默认回 1×
    if (raw.v !== SETTINGS_VERSION) {
      s.speed = 1;
      s.fps = Math.min(Number(s.fps) || 24, s.format === "gif" ? GIF_MAX_FPS : 60);
    }
    return s;
  } catch { return { ...DEFAULTS }; }
}
function saveSettings(s) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ ...s, v: SETTINGS_VERSION })); } catch {}
}

// ---------- dialog ----------
let dialog, renderer, settings, caps, abortCtl = null, range = { start: 0, end: 0 }, lastInfo = null;

export async function openExport(bridge) {
  renderer = bridge;
  dialog = document.getElementById("export-dialog");
  settings = loadSettings();
  caps = await detectCaps();
  lastInfo = renderer.info();
  if (!lastInfo.ready) return;
  range = { start: 0, end: lastInfo.duration };
  if (unsupportedReason(settings.format, caps)) settings.format = "png";
  if (settings.format === "gif" && settings.fps > GIF_MAX_FPS) settings.fps = GIF_MAX_FPS;
  if (settings.sizeAnim > SIZE_CAP) settings.sizeAnim = SIZE_CAP;
  if (settings.sizeStill > SIZE_CAP) settings.sizeStill = SIZE_CAP;
  renderForm();
  if (!dialog.open) dialog.showModal();
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function renderForm() {
  const fmt = FORMATS.find((f) => f.id === settings.format);
  const info = lastInfo;
  const sizeKey = fmt.anim ? "sizeAnim" : "sizeStill";
  const alphaOk = alphaSupport(fmt.id, caps);
  dialog.innerHTML = `
  <form method="dialog" class="export-form">
    <header class="export-head">
      <h2 id="export-title">导出</h2>
      <button type="button" class="icon-btn" data-act="close" aria-label="关闭">✕</button>
    </header>
    <p class="export-sub">${esc(info.base)}</p>
    <fieldset class="export-formats">
      <legend class="sr-only">格式</legend>
      ${FORMATS.map((f) => {
        const why = unsupportedReason(f.id, caps);
        return `<label class="export-format${why ? " disabled" : ""}" title="${esc(why)}">
          <input type="radio" name="format" value="${f.id}" ${f.id === fmt.id ? "checked" : ""} ${why ? "disabled" : ""}>
          <span class="fmt-name">${f.label}</span><span class="fmt-sub">${why ? "此环境不支持" : f.sub}</span>
        </label>`;
      }).join("")}
    </fieldset>
    <div class="export-grid">
      <label class="field">尺寸（最长边）
        <select name="size">${SIZES.map((v) => {
          const over = v > SIZE_CAP;
          return `<option value="${v}" ${v === settings[sizeKey] ? "selected" : ""} ${over ? "disabled" : ""}>${v} px${over ? "（手机上限）" : ""}</option>`;
        }).join("")}</select>
      </label>
      <label class="field">宽高比
        <select name="aspect">${ASPECTS.map(([v, l]) => `<option value="${v}" ${v === settings.aspect ? "selected" : ""}>${l}</option>`).join("")}</select>
      </label>
      <label class="field">取景
        <select name="framing">
          <option value="fit" ${settings.framing === "fit" ? "selected" : ""}>适配模型</option>
          <option value="view" ${settings.framing === "view" ? "selected" : ""}>当前视角</option>
        </select>
      </label>
      ${settings.framing === "fit" ? `
      <label class="field">留白
        <select name="padding">${[0, 4, 8, 15, 25].map((v) => `<option value="${v}" ${v === settings.padding ? "selected" : ""}>${v}%</option>`).join("")}</select>
      </label>` : ""}
      ${fmt.anim ? `
      <label class="field" title="${fmt.id === "gif" ? "GIF 每帧最短 20ms，所以最高 50fps；再高浏览器会当成 100ms 播，看起来像慢动作。" : ""}">帧率
        <select name="fps">${fpsChoices(fmt).map((v) => `<option value="${v}" ${v === settings.fps ? "selected" : ""}>${v} fps${v === GIF_MAX_FPS && fmt.id === "gif" ? "（上限）" : ""}</option>`).join("")}</select>
      </label>
      <label class="field">速度
        <select name="speed">
          ${SPEEDS.map((v) => `<option value="${v}" ${v === settings.speed ? "selected" : ""}>${v}×${v < 1 ? " 慢放" : v > 1 ? " 快放" : ""}</option>`).join("")}
          <option value="auto" ${settings.speed === "auto" ? "selected" : ""}>跟随播放（${info.speed}×）</option>
        </select>
      </label>` : ""}
      ${fmt.id === "gif" ? `
      <label class="field">颜色数
        <select name="colors">${[256, 128, 64].map((v) => `<option value="${v}" ${v === settings.colors ? "selected" : ""}>${v}</option>`).join("")}</select>
      </label>` : ""}
      ${fmt.id === "webp" || fmt.id === "webm" ? `
      <label class="field">质量 <span class="q-val">${settings.quality}</span>
        <input type="range" name="quality" min="10" max="100" step="5" value="${settings.quality}">
      </label>` : ""}
    </div>
    ${fmt.anim ? `
    <div class="export-range">
      <label class="field">起点（秒）<input type="number" name="start" min="0" max="${info.duration.toFixed(2)}" step="0.01" value="${range.start.toFixed(2)}"></label>
      <label class="field">终点（秒）<input type="number" name="end" min="0" max="${info.duration.toFixed(2)}" step="0.01" value="${range.end.toFixed(2)}"></label>
      <button type="button" class="btn subtle small" data-act="whole">整段</button>
    </div>` : `<p class="export-note">截取当前帧（${info.time.toFixed(2)} 秒，取自 ${esc(info.clip || "当前姿势")}）。</p>`}
    <div class="export-checks">
      <label class="check ${alphaOk ? "" : "disabled"}" title="${alphaOk ? "" : "此浏览器无法编码透明视频。"}">
        <input type="checkbox" name="transparent" ${settings.transparent && alphaOk ? "checked" : ""} ${alphaOk ? "" : "disabled"}>
        透明背景${fmt.id === "gif" ? " <small>（1 位）</small>" : ""}
      </label>
      <label class="check"><input type="checkbox" name="shadow" ${settings.shadow ? "checked" : ""}> 地面阴影</label>
    </div>
    <p class="export-summary" aria-live="polite"></p>
    <footer class="export-actions">
      <button type="button" class="btn subtle" data-act="close">取消</button>
      ${fmt.id === "png" && navigator.clipboard?.write && window.ClipboardItem ? `<button type="button" class="btn subtle" data-act="copy">复制图片</button>` : ""}
      <button type="submit" class="btn" data-act="save">保存</button>
    </footer>
  </form>`;
  bindForm();
  updateSummary();
}

function readForm() {
  const f = dialog.querySelector("form");
  const fd = new FormData(f);
  const fmt = FORMATS.find((x) => x.id === fd.get("format"));
  const s = settings;
  s.format = fmt.id;
  s[fmt.anim ? "sizeAnim" : "sizeStill"] = Number(fd.get("size"));
  s.aspect = fd.get("aspect");
  if (fd.has("fps")) s.fps = Math.min(Number(fd.get("fps")) || 24, fmt.id === "gif" ? GIF_MAX_FPS : 60);
  if (fd.has("speed")) s.speed = fd.get("speed") === "auto" ? "auto" : Number(fd.get("speed")) || 1;
  if (fd.has("colors")) s.colors = Number(fd.get("colors"));
  if (fd.has("quality")) s.quality = Number(fd.get("quality"));
  if (!f.elements.transparent.disabled) s.transparent = f.elements.transparent.checked;
  s.shadow = f.elements.shadow.checked;
  s.framing = fd.get("framing") || s.framing;
  if (fd.has("padding")) s.padding = Number(fd.get("padding"));
  if (fd.has("start")) {
    const d = lastInfo.duration;
    range.start = clamp(Number(fd.get("start")) || 0, 0, d);
    range.end = clamp(Number(fd.get("end")) || d, 0, d);
  }
  saveSettings(s);
  return s;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function outputSize(s, fmt) {
  const long = Math.min(fmt.anim ? s.sizeAnim : s.sizeStill, SIZE_CAP);
  const aspect = s.aspect === "viewport" ? lastInfo.viewportAspect : ASPECT_VALUE[s.aspect];
  let w = aspect >= 1 ? long : Math.round(long * aspect);
  let h = aspect >= 1 ? Math.round(long / aspect) : long;
  if (fmt.id === "webm") { w -= w % 2; h -= h % 2; }
  return { w: Math.max(2, w), h: Math.max(2, h) };
}

// 导出速度倍率：选了具体值就用它，auto 跟随当前播放速度
const exportSpeed = (s) => (s.speed === "auto" || !(Number(s.speed) > 0) ? lastInfo.speed : Number(s.speed));

// frame times: one loop of [start, end) at the chosen export speed
// 手机上内存和 CPU 都吃紧，帧数太多会长时间占着主线程、看起来像卡死。
const MOBILE_FRAME_CAP = 360;

function frameTimes(s) {
  const speed = exportSpeed(s);
  const span = Math.max(0, range.end - range.start);
  let n = Math.max(1, Math.round((span / speed) * s.fps));
  if (MOBILE && n > MOBILE_FRAME_CAP) n = MOBILE_FRAME_CAP;
  return Array.from({ length: n }, (_, i) => range.start + (i * speed) / s.fps);
}

function updateSummary() {
  const s = readForm();
  const fmt = FORMATS.find((x) => x.id === s.format);
  const { w, h } = outputSize(s, fmt);
  let text = `${w} × ${h} px`;
  if (fmt.anim) {
    const n = frameTimes(s).length;
    text += ` · ${n} frame${n === 1 ? "" : "s"} · ${(n / s.fps).toFixed(2)} s`;
    const speed = exportSpeed(s);
    if (speed !== 1) text += `（${speed}× ${speed < 1 ? "慢放" : "快放"}）`;
    const cap = s.format === "gif" ? GIF_MAX_FPS : 60;
    if (speed < 1 && s.fps < cap) text += `｜想更顺滑可把帧率调到 ${cap} fps`;
    if (MOBILE && n > 600) text += "｜手机上帧数太多会很慢，可以缩短时长或降帧率";
    if (MOBILE && n === MOBILE_FRAME_CAP) text += `｜手机上已自动截短到 ${MOBILE_FRAME_CAP} 帧`;
    if (range.end <= range.start) text = "结束时间必须晚于开始时间。";
  }
  dialog.querySelector(".export-summary").textContent = text;
  dialog.querySelector('[data-act="save"]').disabled = fmt.anim && range.end <= range.start;
}

function bindForm() {
  const f = dialog.querySelector("form");
  f.addEventListener("change", (e) => {
    if (e.target.name === "format") {
      settings.format = e.target.value;
      if (settings.format === "gif" && settings.fps > GIF_MAX_FPS) settings.fps = GIF_MAX_FPS;
      saveSettings(settings); renderForm(); return;
    }
    if (e.target.name === "framing") { readForm(); renderForm(); return; }
    updateSummary();
  });
  f.addEventListener("input", (e) => {
    if (e.target.name === "quality") dialog.querySelector(".q-val").textContent = e.target.value;
    if (e.target.type !== "radio") updateSummary();
  });
  f.addEventListener("submit", (e) => { e.preventDefault(); run("save"); });
  dialog.querySelectorAll('[data-act="close"]').forEach((b) => b.addEventListener("click", () => dialog.close()));
  dialog.querySelector('[data-act="copy"]')?.addEventListener("click", () => run("copy"));
  dialog.querySelector('[data-act="whole"]')?.addEventListener("click", () => {
    range = { start: 0, end: lastInfo.duration };
    f.elements.start.value = "0.00";
    f.elements.end.value = lastInfo.duration.toFixed(2);
    updateSummary();
  });
  dialog.onclick = (e) => { if (e.target === dialog && !abortCtl) dialog.close(); }; // click on backdrop
  dialog.oncancel = (e) => { if (abortCtl) { e.preventDefault(); abortCtl.abort(); } };
}

// ---------- running an export ----------
function showProgress(text) {
  dialog.innerHTML = `
  <div class="export-progress">
    <h2 id="export-title">正在导出…</h2>
    <p class="export-sub">${esc(lastInfo.base)}</p>
    <div class="bar"><div class="export-bar-fill"></div></div>
    <p class="export-status">${esc(text)}</p>
    <footer class="export-actions"><button type="button" class="btn subtle" data-act="abort">取消</button></footer>
  </div>`;
  dialog.querySelector('[data-act="abort"]').addEventListener("click", () => abortCtl?.abort());
}
function setProgress(frac, text) {
  const fill = dialog.querySelector(".export-bar-fill");
  if (fill) fill.style.width = `${Math.round(clamp(frac, 0, 1) * 100)}%`;
  const st = dialog.querySelector(".export-status");
  if (st && text) st.textContent = text;
}

// 手机上切到别的 App、或浏览器判定页面不可见时，rAF 会完全停下来。
// 导出循环如果一直等 rAF，就会卡在“正在导出”再也不动 —— 250ms 等不到就直接放行。
const yieldToUI = () => new Promise((resolve) => {
  let done = false;
  const go = () => { if (done) return; done = true; resolve(); };
  requestAnimationFrame(go);
  setTimeout(go, 250);
});
const aborted = (signal) => { if (signal.aborted) throw new DOMException("Cancelled", "AbortError"); };

async function run(mode) {
  const s = readForm();
  const fmt = FORMATS.find((x) => x.id === s.format);
  const { w, h } = outputSize(s, fmt);
  const transparent = s.transparent && alphaSupport(fmt.id, caps);
  abortCtl = new AbortController();
  const signal = abortCtl.signal;
  showProgress("准备中…");
  await yieldToUI();
  const fitTimes = fmt.anim ? frameTimes(s) : [lastInfo.time];
  renderer.begin({
    width: w, height: h, transparent, shadow: s.shadow,
    fit: s.framing === "fit", padding: s.padding / 100, times: fitTimes,
    samples: RT_SAMPLES,
  });
  let blob = null;
  try {
    if (fmt.id === "png") {
      setProgress(0.5, "渲染中…");
      blob = await rgbaToBlob(renderer.frame(lastInfo.time), w, h, "image/png");
    } else {
      const times = frameTimes(s);
      const encode = { apng: encodeAPNG, gif: encodeGIF, webp: encodeWebP, webm: encodeWebM }[fmt.id];
      blob = await encode({ times, w, h, s, transparent, signal });
    }
  } catch (e) {
    renderer.end();
    abortCtl = null;
    if (e.name === "AbortError") { renderForm(); return; }
    console.error(e);
    dialog.innerHTML = `<div class="export-progress"><h2 id="export-title">导出失败</h2>
      <p class="export-status">${esc(e.message || e)}</p>
      <footer class="export-actions"><button type="button" class="btn" data-act="back">返回</button></footer></div>`;
    dialog.querySelector('[data-act="back"]').addEventListener("click", renderForm);
    return;
  }
  renderer.end();
  abortCtl = null;
  if (mode === "copy") {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setProgress(1, "已复制到剪贴板。");
    } catch (e) {
      setProgress(1, `复制失败：${e.message}`);
    }
  } else {
    download(blob, `${lastInfo.base}.${fmt.ext}`);
    setProgress(1, `已保存 ${fmtSize(blob.size)}。`);
  }
  const actions = dialog.querySelector(".export-actions");
  actions.innerHTML = `<button type="button" class="btn subtle" data-act="again">再导出一个</button><button type="button" class="btn" data-act="done">完成</button>`;
  actions.querySelector('[data-act="again"]').addEventListener("click", renderForm);
  actions.querySelector('[data-act="done"]').addEventListener("click", () => dialog.close());
  dialog.querySelector("#export-title").textContent = mode === "copy" ? "已复制" : "已导出";
}

const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

let scratch = null;
function rgbaToBlob(px, w, h, type, quality) {
  scratch ??= document.createElement("canvas");
  scratch.width = w;
  scratch.height = h;
  scratch.getContext("2d").putImageData(new ImageData(px, w, h), 0, 0);
  return new Promise((res, rej) => scratch.toBlob((b) => (b ? res(b) : rej(new Error(`无法编码 ${type}。`))), type, quality));
}

// render every frame, reporting progress; calls onFrame(rgba, index)
// 只在需要重画进度条时才让出一帧：以前每渲一帧都 await requestAnimationFrame，
// 相当于给每帧强行加了 ~16ms 下限，600 帧的慢放导出光等就多花 10 秒。
async function renderFrames(times, signal, onFrame, from = 0, share = 1, label = "渲染帧") {
  const total = times.length;
  const started = performance.now();
  let painted = started;
  for (let i = 0; i < total; i++) {
    aborted(signal);
    await onFrame(renderer.frame(times[i]), i);
    const done = i + 1;
    const now = performance.now();
    if (now - painted < 70 && done < total) continue;
    let text = `${label} ${done} / ${total}`;
    if (done >= 6 && done < total) {
      const eta = ((now - started) / done) * (total - done);
      if (eta > 400) text += ` · 约剩 ${Math.ceil(eta / 1000)} 秒`;
    }
    setProgress(from + (share * done) / total, text);
    await yieldToUI();
    painted = performance.now();
  }
}

// ---------- CRC32 / binary helpers ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(...parts) {
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) c = CRC_TABLE[(c ^ p[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const ascii = (s) => new TextEncoder().encode(s);
const u32be = (v) => new Uint8Array([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const u16be = (v) => new Uint8Array([(v >>> 8) & 255, v & 255]);
function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- APNG ----------
function pngChunk(type, data) {
  const t = ascii(type);
  return concat([u32be(data.length), t, data, u32be(crc32(t, data))]);
}
async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function filterSub(px, w, h) {
  const row = w * 4, out = new Uint8Array((row + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (row + 1), r = y * row;
    out[o] = 1; // Sub
    for (let x = 0; x < row; x++) out[o + 1 + x] = (px[r + x] - (x >= 4 ? px[r + x - 4] : 0)) & 255;
  }
  return out;
}
async function encodeAPNG({ times, w, h, s, signal }) {
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
  parts.push(pngChunk("IHDR", concat([u32be(w), u32be(h), new Uint8Array([8, 6, 0, 0, 0])])));
  parts.push(pngChunk("acTL", concat([u32be(times.length), u32be(0)])));
  // 压缩跑在 CompressionStream 的线程里，和下一帧的渲染可以重叠；同时最多排队 3 帧，
  // 既不空转也不至于把大尺寸的过滤缓冲堆满内存。
  const deflated = new Array(times.length);
  const inflight = new Set();
  const LIMIT = 3;
  await renderFrames(times, signal, async (px, i) => {
    while (inflight.size >= LIMIT) await Promise.race(inflight);
    const job = deflate(filterSub(px, w, h)).then((d) => { deflated[i] = d; }).finally(() => inflight.delete(job));
    inflight.add(job);
  });
  await Promise.all([...inflight]);
  let seq = 0;
  for (let i = 0; i < times.length; i++) {
    aborted(signal);
    parts.push(pngChunk("fcTL", concat([
      u32be(seq++), u32be(w), u32be(h), u32be(0), u32be(0),
      u16be(1), u16be(s.fps), new Uint8Array([0, 0]), // delay 1/fps s; dispose none; blend source
    ])));
    parts.push(i === 0 ? pngChunk("IDAT", deflated[i]) : pngChunk("fdAT", concat([u32be(seq++), deflated[i]])));
  }
  parts.push(pngChunk("IEND", new Uint8Array(0)));
  return new Blob(parts, { type: "image/png" });
}

// ---------- GIF (gifenc) ----------
// 手机上把 LZW 编码放进 worker：主线程渲染下一帧时，编码线程并行压上一帧，
// 前两帧之外最多再压一帧（pending >= 2 才等），内存不会随帧数涨。
async function encodeGifInWorker({ times, w, h, s, palette, transparent, transparentIndex, mapFrame, signal }) {
  const worker = new Worker(new URL("./gif-worker.js", import.meta.url), { type: "module" });
  const acks = new Map();
  let fail = null;
  let readyResolve, readyReject, doneResolve, doneReject;
  const ready = new Promise((res, rej) => { readyResolve = res; readyReject = rej; });
  const done = new Promise((res, rej) => { doneResolve = res; doneReject = rej; });
  const abortAll = (err) => {
    fail = err;
    readyReject(err);
    doneReject(err);
    for (const res of acks.values()) res();
    acks.clear();
  };
  worker.onmessage = (event) => {
    const m = event.data;
    if (m.type === "ready") readyResolve();
    else if (m.type === "done") { const res = acks.get(m.frameIndex); acks.delete(m.frameIndex); if (res) res(); }
    else if (m.type === "blob") doneResolve(m.buffer);
    else if (m.type === "error") abortAll(new Error(m.message));
  };
  worker.onerror = (event) => abortAll(new Error(event.message || "GIF 编码线程出错"));
  try {
    worker.postMessage({ type: "init", width: w, height: h, transparent, transparentIndex, palette });
    await ready;
    const unit = 100 / s.fps; // 1/100 s
    const pending = [];
    await renderFrames(times, signal, (px, i) => {
      if (fail) throw fail;
      const index = mapFrame(px).slice(); // 映射结果会被下一帧复用，先拷一份再转移
      const delay = (Math.round((i + 1) * unit) - Math.round(i * unit)) * 10;
      const ack = new Promise((res) => acks.set(i, res));
      worker.postMessage({ type: "frame", index: index.buffer, frameIndex: i, delay }, [index.buffer]);
      pending.push(ack);
      return pending.length >= 2 ? pending.shift() : undefined;
    }, 0.15, 0.85);
    await Promise.all(pending);
    worker.postMessage({ type: "finish" });
    const buffer = await done;
    return new Blob([buffer], { type: "image/gif" });
  } finally {
    worker.terminate();
  }
}

async function encodeGIF({ times, w, h, s, transparent, signal }) {
  setProgress(0, "正在加载 GIF 编码器…");
  const { GIFEncoder, quantize } = await import(GIFENC);
  const format = transparent ? "rgba4444" : "rgb565";
  // one shared palette from several frames across the clip, so colours don't flicker between frames
  // 手机上少采样几帧、少采一些像素：调色板差别很小，但能省下大约一半的前期渲染时间
  const count = Math.min(MOBILE ? 6 : 10, times.length);
  const picks = [...new Set(Array.from({ length: count }, (_, k) =>
    Math.round((k * (times.length - 1)) / Math.max(1, count - 1))))];
  const samplePixels = MOBILE ? 140000 : 260000;
  const stride = Math.max(1, Math.round(Math.sqrt((w * h * picks.length) / samplePixels)));
  const samples = [];
  await renderFrames(picks.map((i) => times[i]), signal, (px) => {
    for (let y = 0; y < h; y += stride) for (let x = 0; x < w; x += stride) {
      const i = (y * w + x) * 4;
      samples.push(px[i], px[i + 1], px[i + 2], px[i + 3]);
    }
  }, 0, 0.15, "采样调色板");
  const palette = quantize(new Uint8Array(samples), s.colors, { format, oneBitAlpha: transparent, clearAlpha: transparent });
  const transparentIndex = transparent ? Math.max(0, palette.findIndex((c) => c[3] === 0)) : 0;
  const mapFrame = paletteMapper(palette, w * h, transparent, transparentIndex);
  if (typeof Worker !== "undefined") { // 有 Worker 就把 LZW 挪到后台线程（手写内联路径仍作兜底）
    try {
      return await encodeGifInWorker({ times, w, h, s, palette, transparent, transparentIndex, mapFrame, signal });
    } catch (e) {
      if (e.name === "AbortError") throw e;
      console.warn("GIF 编码线程不可用，改回主线程", e);
    }
  }
  const gif = GIFEncoder();
  const unit = 100 / s.fps; // in 1/100 s
  await renderFrames(times, signal, (px, i) => {
    const index = mapFrame(px);
    const delay = (Math.round((i + 1) * unit) - Math.round(i * unit)) * 10; // spread rounding, in ms
    gif.writeFrame(index, w, h, {
      palette: i === 0 ? palette : undefined, delay, repeat: 0,
      transparent, transparentIndex, dispose: transparent ? 2 : -1,
    });
  }, 0.15, 0.85);
  gif.finish();
  return new Blob([gif.bytes()], { type: "image/gif" });
}

// Maps frames to palette indices. Two things keep the animation from flickering:
//  - full-precision nearest colour (perceptually weighted RGB), rather than gifenc's 5-6 bit lookup,
//    whose coarse bands sat right inside the smooth shading;
//  - a temporal lock: a pixel keeps last frame's index until its colour has moved more than a few levels
//    away from the colour that index was picked for, so tiny frame-to-frame differences in smooth
//    gradients no longer flip pixels back and forth between two neighbouring palette entries.
function paletteMapper(palette, count, transparent, transparentIndex) {
  const LOCK = 10; // summed |dR|+|dG|+|dB| within which a pixel keeps its previous index
  const pr = [], pg = [], pb = [], idx = [];
  palette.forEach((c, i) => {
    if (transparent && i === transparentIndex) return;
    pr.push(c[0]); pg.push(c[1]); pb.push(c[2]); idx.push(i);
  });
  const cache = new Map();
  const search = (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    let best = cache.get(key);
    if (best !== undefined) return best;
    let bestD = Infinity;
    for (let k = 0; k < idx.length; k++) {
      const dr = r - pr[k], dg = g - pg[k], db = b - pb[k];
      const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (d < bestD) { bestD = d; best = idx[k]; }
    }
    if (cache.size > 1 << 20) cache.clear();
    cache.set(key, best);
    return best;
  };
  // 手机上逐像素做 256 次距离计算太慢：先在 32×32×32 的色格里各挑一次最近色（约 30ms 的一次性开销），
  // 之后每像素只查表。5 位量化带来的误差远小于调色板本身的色差，肉眼看不出来。
  let lut = null;
  if (MOBILE) {
    lut = new Uint8Array(32768);
    for (let i = 0; i < 32768; i++) {
      lut[i] = search(((i >> 10) & 31) * 8 + 4, ((i >> 5) & 31) * 8 + 4, (i & 31) * 8 + 4);
    }
  }
  const nearest = lut
    ? (r, g, b) => lut[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)]
    : search;
  const last = new Int16Array(count).fill(-1);
  const ref = new Uint8Array(count * 3);
  const out = new Uint8Array(count); // reused frame to frame: writeFrame 会立刻把它写进 LZW 流
  return (px) => {
    for (let p = 0, i = 0; p < count; p++, i += 4) {
      if (transparent && px[i + 3] < 128) { out[p] = transparentIndex; last[p] = -1; continue; }
      const r = px[i], g = px[i + 1], b = px[i + 2], o = p * 3;
      if (last[p] >= 0 && Math.abs(r - ref[o]) + Math.abs(g - ref[o + 1]) + Math.abs(b - ref[o + 2]) <= LOCK) {
        out[p] = last[p];
        continue;
      }
      const n = nearest(r, g, b);
      out[p] = n; last[p] = n;
      ref[o] = r; ref[o + 1] = g; ref[o + 2] = b;
    }
    return out;
  };
}

// ---------- animated WebP (browser-encoded frames, muxed here) ----------
function riffChunks(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  for (let o = 12; o + 8 <= bytes.length;) {
    const type = String.fromCharCode(...bytes.subarray(o, o + 4));
    const size = dv.getUint32(o + 4, true);
    out.push({ type, chunk: bytes.subarray(o, o + 8 + size + (size & 1)) });
    o += 8 + size + (size & 1);
  }
  return out;
}
function riff(type, data) {
  const head = new Uint8Array(8);
  head.set(ascii(type));
  new DataView(head.buffer).setUint32(4, data.length, true);
  return data.length & 1 ? concat([head, data, new Uint8Array(1)]) : concat([head, data]);
}
const u24le = (v) => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255]);
async function encodeWebP({ times, w, h, s, transparent, signal }) {
  const frames = [];
  let hasAlpha = transparent;
  const unit = 1000 / s.fps;
  // 注意：这里必须逐帧串行调用 toBlob。部分环境（无头/软件编码）同时发起两个 WebP
  // toBlob 会永久挂住，试过并行流水线反而会卡在「准备中…」，所以保持串行。
  await renderFrames(times, signal, async (px, i) => {
    const blob = await rgbaToBlob(px, w, h, "image/webp", s.quality / 100);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const data = riffChunks(bytes).filter((c) => ["ALPH", "VP8 ", "VP8L"].includes(c.type));
    if (!data.length) throw new Error("The browser produced an unexpected WebP frame.");
    if (data.some((c) => c.type === "ALPH" || c.type === "VP8L")) hasAlpha ||= data.some((c) => c.type === "ALPH");
    const duration = Math.round((i + 1) * unit) - Math.round(i * unit);
    frames.push(riff("ANMF", concat([
      u24le(0), u24le(0), u24le(w - 1), u24le(h - 1), u24le(duration),
      new Uint8Array([0b10]), // no blending (each frame fully replaces the last), no disposal
      ...data.map((c) => c.chunk),
    ])));
  });
  const vp8x = riff("VP8X", concat([new Uint8Array([0x02 | (hasAlpha ? 0x10 : 0), 0, 0, 0]), u24le(w - 1), u24le(h - 1)]));
  const anim = riff("ANIM", new Uint8Array([0, 0, 0, 0, 0, 0])); // background 0, loop forever
  const body = concat([ascii("WEBP"), vp8x, anim, ...frames]);
  const head = new Uint8Array(8);
  head.set(ascii("RIFF"));
  new DataView(head.buffer).setUint32(4, body.length, true);
  return new Blob([head, body], { type: "image/webp" });
}

// ---------- WebM (WebCodecs + a small EBML muxer) ----------
// Opaque video: one VP9/VP8 stream. Transparent video: a second stream carries the alpha mask (in its
// Y plane) attached to each frame as BlockAdditions (AlphaMode 1), the same layout Chrome records.
async function encodeWebM({ times, w, h, s, transparent, signal }) {
  const codec = caps.webm;
  const color = [], alpha = [];
  let failure = null;
  const make = (sink) => new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      sink.push({ data, key: chunk.type === "key", ts: chunk.timestamp });
    },
    error: (e) => { failure = e; },
  });
  const bpp = 0.03 + (s.quality / 100) * 0.22; // bits per pixel per frame
  const config = { codec, width: w, height: h, framerate: s.fps, bitrate: Math.round(w * h * s.fps * bpp) };
  const enc = make(color);
  enc.configure(config);
  const encA = transparent ? make(alpha) : null;
  encA?.configure({ ...config, bitrate: Math.round(config.bitrate / 3) });
  const step = 1e6 / s.fps;
  const ySize = w * h, cSize = (w / 2) * (h / 2);
  try {
    await renderFrames(times, signal, async (px, i) => {
      if (failure) throw failure;
      const timestamp = Math.round(i * step), duration = Math.round(step);
      const keyFrame = i % Math.max(1, s.fps * 2) === 0;
      const frame = new VideoFrame(px, { format: "RGBX", codedWidth: w, codedHeight: h, timestamp, duration });
      enc.encode(frame, { keyFrame });
      frame.close();
      if (encA) {
        const yuv = new Uint8Array(ySize + 2 * cSize);
        for (let p = 0; p < ySize; p++) yuv[p] = px[p * 4 + 3];
        yuv.fill(128, ySize);
        const af = new VideoFrame(yuv, { format: "I420", codedWidth: w, codedHeight: h, timestamp, duration });
        encA.encode(af, { keyFrame });
        af.close();
      }
      while (enc.encodeQueueSize > 4 || (encA && encA.encodeQueueSize > 4)) await new Promise((r) => setTimeout(r, 5));
    });
    setProgress(1, "正在完成视频…");
    await enc.flush();
    await encA?.flush();
    if (failure) throw failure;
  } finally {
    if (enc.state !== "closed") enc.close();
    if (encA && encA.state !== "closed") encA.close();
  }
  if (transparent && alpha.length !== color.length) throw new Error("The alpha stream came out a different length.");
  return muxWebM({ w, h, fps: s.fps, codecId: codec.startsWith("vp09") ? "V_VP9" : "V_VP8", color, alpha: transparent ? alpha : null });
}

// EBML helpers
function ebmlId(id) {
  const out = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) out.unshift(v & 255);
  return new Uint8Array(out);
}
function ebmlSize(n) {
  for (let len = 1; len <= 8; len++) {
    if (n < 2 ** (7 * len) - 1) {
      const out = new Uint8Array(len);
      let v = n;
      for (let i = len - 1; i >= 0; i--) { out[i] = v & 255; v = Math.floor(v / 256); }
      out[0] |= 1 << (8 - len);
      return out;
    }
  }
  throw new Error("EBML element too large");
}
const ebmlUint = (v) => {
  const out = [];
  do { out.unshift(v & 255); v = Math.floor(v / 256); } while (v > 0);
  return new Uint8Array(out);
};
const ebmlFloat = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); return b; };
const el = (id, data) => concat([ebmlId(id), ebmlSize(data.length), data]);
const elU = (id, v) => el(id, ebmlUint(v));
const elS = (id, str) => el(id, ascii(str));
const elM = (id, ...children) => el(id, concat(children));
const i16 = (v) => new Uint8Array([(v >> 8) & 255, v & 255]);

function muxWebM({ w, h, fps, codecId, color, alpha }) {
  const frameMs = 1000 / fps;
  const header = elM(0x1a45dfa3,
    elU(0x4286, 1), elU(0x42f7, 1), elU(0x42f2, 4), elU(0x42f3, 8),
    elS(0x4282, "webm"), elU(0x4287, 4), elU(0x4285, 2));
  const info = elM(0x1549a966,
    elU(0x2ad7b1, 1000000), elS(0x4d80, "ba-model-viewer"), elS(0x5741, "ba-model-viewer"),
    el(0x4489, ebmlFloat(color.length * frameMs)));
  const video = elM(0xe0, elU(0xb0, w), elU(0xba, h), ...(alpha ? [elU(0x53c0, 1)] : []));
  const tracks = elM(0x1654ae6b, elM(0xae,
    elU(0xd7, 1), elU(0x73c5, 1), elU(0x83, 1), elU(0x9c, 0), elS(0x86, codecId),
    ...(alpha ? [elU(0x55ee, 1)] : []), video));
  // one cluster per key frame (key frames come every 2 s, so relative times fit in 16 bits)
  const clusters = [];
  let cur = null;
  color.forEach((f, i) => {
    const ms = Math.round(f.ts / 1000);
    if (!cur || f.key) { cur = { start: ms, blocks: [] }; clusters.push(cur); }
    const rel = ms - cur.start;
    if (!alpha) {
      cur.blocks.push(el(0xa3, concat([new Uint8Array([0x81]), i16(rel), new Uint8Array([f.key ? 0x80 : 0]), f.data])));
    } else {
      const block = el(0xa1, concat([new Uint8Array([0x81]), i16(rel), new Uint8Array([0]), f.data]));
      const more = elM(0x75a1, elM(0xa6, elU(0xee, 1), el(0xa5, alpha[i].data)));
      const ref = f.key ? [] : [el(0xfb, i16(-Math.round(frameMs)))];
      cur.blocks.push(elM(0xa0, block, more, ...ref));
    }
  });
  const body = concat([info, tracks, ...clusters.map((c) => elM(0x1f43b675, elU(0xe7, c.start), ...c.blocks))]);
  return new Blob([header, el(0x18538067, body)], { type: "video/webm" });
}
