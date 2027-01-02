import { DANCE_NAME, syncDance, prepareDance, danceEyeTracks } from "./dance.js?v=mxmyepbotf";
import { displayRatio, openWebGL, makeSoftwarePreview } from "./render-support.js?v=mxmyepbotf";
import { checkAbort, fetchParts, fetchAvailable, cachedRead, validateGlb, verifyModel, linkParams } from "./transfer.js?v=mxmyepbotf";
import { PUBLIC_SITE, LOOPBACK, DATA_ROOT, ICON_ROOT } from "./paths.js";
import * as THREE from "./vendor/three.module.min.js";
import { GLTFLoader } from "./vendor/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "./vendor/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "./vendor/addons/environments/RoomEnvironment.js";
import { zhClip, zhInteractionName, zhVictoryVariant, zhEnvName } from "./labels-zh.js?v=mxmyepbotf";
import {
  MX_DEFAULTS,
  mxSharedUniforms,
  updateMxLightDirection,
  resetMxUniforms,
  classifyMxPart,
  createMxMaterial,
  createMxOutlineMaterial,
  isSharedMxTexture,
} from "./mx-shaders.js";
import {
  LANGUAGES,
  getLang,
  getLangMeta,
  setLang,
  onLangChange,
  applyDomTranslations,
  t,
} from "./i18n.js";
import { analyse, buildTexture, deleteItem, DEFAULT_SETTINGS as BG_DEFAULTS, listItems, makePhotoBackdrop, makeThumb, MAX_ITEMS as BG_MAX_ITEMS, saveItem, sixFaces } from "./backgrounds.js";

const CACHE_NAME = "ba-models-v1";
// 给 index.html 里那段兜底脚本看：模块真的跑起来了（说明内核没被语法卡住）。
window.__baModuleLoaded = true;
const $ = (id) => document.getElementById(id);
const fmtMB = (b) => `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB`;

// ---------- storage (Cache Storage, with graceful fallback) ----------
let cachePromise = null;
function openCache() {
  if (!cachePromise) {
    cachePromise = ("caches" in window ? caches.open(CACHE_NAME) : Promise.reject(new Error("no Cache Storage")))
      .catch((e) => { console.warn("[cache] unavailable, models will not be kept:", e); return null; });
  }
  return cachePromise;
}
async function cacheGet(url) {
  try { const c = await openCache(); return c ? await c.match(url) : undefined; } catch { return undefined; }
}
async function cachePut(url, blob) {
  try {
    const c = await openCache();
    if (!c) return false;
    await c.put(url, new Response(blob, { headers: { "Content-Type": blob.type || "application/octet-stream" } }));
    return true;
  } catch (e) { console.warn("[cache] could not store", url, e); return false; }
}
async function cacheDelete(url) {
  try { const c = await openCache(); if (c) await c.delete(url); } catch {}
}
async function cachedUrls() {
  try { const c = await openCache(); return c ? (await c.keys()).map((r) => r.url) : []; } catch { return []; }
}
let askedPersist = false;
function requestPersist() {
  if (askedPersist) return;
  askedPersist = true;
  try { navigator.storage?.persist?.()?.catch(() => {}); } catch {}
}

// ---------- language menu & initial static i18n ----------
applyDomTranslations(document);
const langBtn = $("lang-btn");
const langMenu = $("lang-menu");
const langCodeEl = $("lang-code");

function syncLangMenuUi() {
  const cur = getLang();
  langCodeEl.textContent = getLangMeta(cur).short;
  for (const opt of langMenu.querySelectorAll(".lang-opt")) {
    opt.setAttribute("aria-checked", String(opt.dataset.lang === cur));
  }
}

function setLangMenuOpen(open) {
  langMenu.hidden = !open;
  langBtn.setAttribute("aria-expanded", String(open));
}

for (const l of LANGUAGES) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "lang-opt";
  b.setAttribute("role", "menuitemradio");
  b.dataset.lang = l.code;
  const name = document.createElement("span");
  name.textContent = l.label;
  const check = document.createElement("span");
  check.className = "lang-check";
  check.setAttribute("aria-hidden", "true");
  check.textContent = "✓";
  b.append(name, check);
  b.addEventListener("click", () => {
    setLang(l.code);
    setLangMenuOpen(false);
  });
  langMenu.append(b);
}
syncLangMenuUi();
onLangChange(syncLangMenuUi);

langBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  setLangMenuOpen(langMenu.hidden);
});
langBtn.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    setLangMenuOpen(true);
    (langMenu.querySelector('[aria-checked="true"]') ?? langMenu.querySelector(".lang-opt"))?.focus();
  }
});
langMenu.addEventListener("keydown", (e) => {
  const opts = [...langMenu.querySelectorAll(".lang-opt")];
  const idx = opts.indexOf(document.activeElement);
  if (e.key === "ArrowDown") {
    e.preventDefault();
    opts[(idx + 1) % opts.length]?.focus();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    opts[(idx - 1 + opts.length) % opts.length]?.focus();
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    setLangMenuOpen(false);
    langBtn.focus();
  }
});
document.addEventListener("click", (e) => {
  if (!langMenu.hidden && !e.target.closest(".lang-wrap")) setLangMenuOpen(false);
});

// ---------- theme: system / light / dark (the 3D background colour is separate) ----------
const THEME_KEY = "ba-viewer-theme";
const THEMES = ["system", "light", "dark"];
const THEME_ICON = { system: "◐", light: "☀", dark: "☾" };
const THEME_NAME = { system: "跟随系统", light: "浅色", dark: "深色" };
let theme = "system";
function setTheme(nextTheme, save = true) {
  theme = THEMES.includes(nextTheme) ? nextTheme : "system";
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  $("theme-toggle").textContent = THEME_ICON[theme];
  $("theme-toggle").title = t("theme.title", { theme: t(`theme.${theme}`) });
  if (save) try { theme === "system" ? localStorage.removeItem(THEME_KEY) : localStorage.setItem(THEME_KEY, theme); } catch {}
}
try { setTheme(localStorage.getItem(THEME_KEY) || "system", false); } catch { setTheme("system", false); }
const cycleTheme = () => setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]);
$("theme-toggle").addEventListener("click", cycleTheme);
onLangChange(() => setTheme(theme, false));

// phones / touch-only: no keyboard, so drop the "(/)" hint from the search box
const noKeyboard = matchMedia("(max-width: 720px), (hover: none) and (pointer: coarse)");
const syncKeyHints = () => { $("search").placeholder = noKeyboard.matches ? t("search.placeholder") : t("search.placeholderKey"); };
noKeyboard.addEventListener?.("change", syncKeyHints);
syncKeyHints();
onLangChange(syncKeyHints);

// ---------- manifest ----------
async function readJson(path, fallback) {
  const required = fallback === undefined;
  let last;
  for (let pass=0; pass < (required ? 3 : 2); pass++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), required ? 6500 : 2200);
    try {
      const url = pass ? path + "?retry=" + pass : path;
      const res = await fetch(url, {signal:ctl.signal,cache:pass ? "reload" : "default"});
      if (!res.ok) throw new Error(path + " HTTP " + res.status);
      const value = await res.json();
      if (required && (!Array.isArray(value?.models) || !value.models.length)) throw new Error("模型清单格式错误");
      return value;
    } catch (e) {
      last=e;
      if (required) $("list").textContent = "正在重新连接模型清单…";
    } finally { clearTimeout(timer); }
  }
  if (!required) return fallback;
  const warn = $("boot-warn");
  warn.querySelector("strong").textContent = "模型清单加载失败";
  warn.querySelector("p").textContent = "请检查网络或本地整合包中的 models.json。";
  warn.querySelectorAll("p")[1].textContent = last.message;
  warn.hidden = false;
  throw last;
}
const [manifest, namesZh, furnitureZh, schoolsZh, hostedList, furnitureNames, victoryData, fieldData] =
  await Promise.all([
    readJson("./models.json"),
    readJson("./names-zh.json", {}), readJson("./furniture-zh.json", {}),
    readJson("./schools-zh.json", {}), readJson("./models-hosted.json", []),
    readJson("./furniture-names.json", {}), readJson("./victory-interactions.json", []),
    readJson("./field-interactions.json", []),
  ]);
const models = manifest.models;
const byName = new Map(models.map((m) => [m.name, m]));
// pinned to the manifest's commit, so a cached copy is always the right version
const repoUrl = (path) =>
  `https://raw.githubusercontent.com/${manifest.repo}/${manifest.commit}/${path.split("/").map(encodeURIComponent).join("/")}`;
const modelUrl = (m) => repoUrl(m.file);
// 同一份文件的几种拿法：本机 /m/（有代理服务时最快）、直连 raw、jsDelivr、两个公共反代。
// 实测单连接 raw ≈ 60 KB/s、jsDelivr ≈ 48 KB/s、公共反代只有 3–11 KB/s，所以反代排最后。
const localUrl = (path) =>
  new URL(`./m/${path.split("/").map(encodeURIComponent).join("/")}`, import.meta.url).href;
const mirrorList = (path) => {
  const enc = path.split("/").map(encodeURIComponent).join("/");
  const raw = repoUrl(path);
  const gh = `https://cdn.jsdelivr.net/gh/${manifest.repo}@${manifest.commit}/${enc}`;
  // 国内能直连的几条：jsDelivr 的国内镜像站（jsdmirror / onmicrosoft）、jsDelivr 各节点、GitHub raw、两个反代。
  // 顺序只决定探测先后，真正用哪几条由 probeRange 的实测耗时决定（只有回 206 的才会被并行下载采用）。
  return [
    localUrl(path),
    gh.replace("cdn.jsdelivr.net", "cdn.jsdmirror.com"),
    gh,
    gh.replace("cdn.jsdelivr.net", "fastly.jsdelivr.net"),
    gh.replace("cdn.jsdelivr.net", "testingcf.jsdelivr.net"),
    gh.replace("cdn.jsdelivr.net", "gcore.jsdelivr.net"),
    gh.replace("https://cdn.jsdelivr.net/gh/", "https://jsd.onmicrosoft.cn/gh/"),
    raw,
    `https://gh-proxy.com/${raw}`,
    `https://ghproxy.net/${raw}`,
  ];
};
const hostedModels = new Set(Array.isArray(hostedList) ? hostedList : (hostedList?.files ?? []));
const SCHOOLS = [
  ["millennium", "千年"], ["trinity", "圣三一"], ["gehenna", "格黑娜"], ["abydos", "阿拜多斯"],
  ["hyakkiyako", "百鬼夜行"], ["shanhaijing", "山海经"], ["redwinter", "红冬"], ["valkyrie", "瓦尔基里"],
  ["srt", "SRT"], ["arius", "阿里乌斯"], ["hunting", "狂猎"], ["highlander", "海兰德"], ["odyssey", "奥德赛"],
  ["collab", "联动"], ["other", "其他"],
];
const SCHOOL_ZH = Object.fromEntries(SCHOOLS);
const schoolOf = (m) => schoolsZh[m?.base || m?.name] ?? "other";
const ZH_BASE = namesZh.bases || {};
const ZH_VARIANT = namesZh.variants || {};
const zhBase = (m) => ZH_BASE[m?.base] ?? m?.base ?? "";
const zhVariant = (v) => (v ? ZH_VARIANT[v] ?? v : "默认");
const title = (m) => (m?.display ? m.display : (m?.variant ? `${zhBase(m)}（${zhVariant(m.variant)}）` : zhBase(m)));
const SELF_CDN = "https://cdn.jsdmirror.com/gh/SANS-114514-520/ba-motion-swap@main";
const iconUrl = m => m?.icon != null ? ICON_ROOT + encodeURIComponent(m.icon) + ".webp" : null;
const brokenIcons = new Set();
function setIcon(img, entry, initials = false) {
  const url = iconUrl(entry);
  const fallback = () => {
    img.onerror = null;
    img.removeAttribute("src");
    if (!initials) return;
    const label = document.createElement("span");
    label.className = "thumb";
    label.textContent = zhBase(entry).slice(0, 2);
    img.replaceWith(label);
  };
  if (!url || brokenIcons.has(url)) { fallback(); return; }
  img.loading = "lazy";
  if (initials) img.fetchPriority = "low";
  img.decoding = "async";
  img.crossOrigin = "anonymous";
  img.onerror = () => {
    img.onerror = () => { brokenIcons.add(url); fallback(); };
    img.src = SELF_CDN + "/icons/" + encodeURIComponent(entry.icon) + ".webp";
  };
  img.src = url;
}
addEventListener("online", () => { brokenIcons.clear(); renderList(); });

// ---------- category search ----------
// "school trinity", "school:trinity", "role healer", "weapon sr"… filter by SchaleDB categories (student-info.json,
// names in every language), and a bare school or club name ("trinity", "トリニティ", "veritas") works too.
const SEARCH_KEYS = {
  school: "school", academy: "school", club: "club", type: "type", squad: "type", role: "role", class: "role",
  position: "position", pos: "position", attack: "attack", bullet: "attack", armor: "armor", armour: "armor",
  defense: "armor", defence: "armor", weapon: "weapon", gun: "weapon", star: "star", stars: "star", rarity: "star",
};
const CJK = /[぀-ヿ㐀-鿿가-힯]/; // kana, CJK ideographs, Hangul
const searchTags = new Map(); // model -> { category: [names in every language] }
const searchVocab = {}; // category -> every name of every value
// a name matches when it, or one of its words, starts with the text (CJK text: anywhere in it)
const nameHit = (n, v) => (CJK.test(v) ? n.includes(v) : n.startsWith(v) || n.split(/[\s\-&().,/]+/).some((w, i, ws) => ws.slice(i).join(" ").startsWith(v)));
const tagHit = (names, v) => !!names?.some((n) => nameHit(n, v));
fetch("./student-info.json").then((r) => (r.ok ? r.json() : null)).then((info) => {
  if (!info) return;
  for (const c of info.categories) searchVocab[c] = Object.values(info.values[c]).flat();
  for (const m of models) {
    const id = typeof m.icon === "number" ? String(m.icon) : info.npcs[m.name];
    const codes = id && info.students[id];
    if (!codes) continue;
    const tags = {};
    info.categories.forEach((c, i) => { if (codes[i] != null) tags[c] = info.values[c][codes[i]] ?? [codes[i].toLowerCase()]; });
    searchTags.set(m, tags);
  }
  if ($("search").value.trim()) renderList();
}).catch((e) => console.warn("[search] student-info.json unavailable, searching names only:", e));
// Splits a query into category terms and bare words. A keyword takes the words after it while they're part of some
// value of its category ("school red winter"); anything else is a bare word. A keyword with no value is a bare word
// too, so "Akane (School Uniform)" is still found by "school uniform".
function parseSearch(q) {
  const terms = [], bare = [];
  let cur = null;
  const drop = () => { if (cur && !cur.words.length) { terms.splice(terms.indexOf(cur), 1); bare.push(cur.key); } cur = null; };
  for (const tok of q.split(/\s+/).filter(Boolean)) {
    const kv = tok.match(/^([a-z]+):(.*)$/);
    const key = kv ? kv[1] : tok;
    if (SEARCH_KEYS[key]) {
      drop();
      cur = { cat: SEARCH_KEYS[key], key: tok, words: kv?.[2] ? [kv[2]] : [] };
      terms.push(cur);
      continue;
    }
    if (cur && searchVocab[cur.cat]?.some((n) => nameHit(n, [...cur.words, tok].join(" ")))) { cur.words.push(tok); continue; }
    drop();
    bare.push(tok);
  }
  drop();
  return { text: q, terms: terms.map((t) => ({ cat: t.cat, value: t.words.join(" ") })), bare };
}
function matchesSearch(m, s) {
  const name = m.name.toLowerCase(), shown = title(m).toLowerCase();
  const tags = searchTags.get(m);
  for (const t of s.terms) if (!tagHit(tags?.[t.cat], t.value)) return false;
  if (!s.bare.length) return true;
  const text = s.bare.join(" ");
  if (name.includes(text) || shown.includes(text)) return true;
  // each bare word: part of the name, or a category value ("trinity", "healer", "トリニティ")
  return s.bare.every((w) => name.includes(w) || shown.includes(w) || bareHit(tags, w));
}
// A bare word is a category value when it's a whole word of one (3+ letters), the start of one (4+ letters) or CJK
// text in one, so short name searches like "ari" don't pull in all of Arius. Keywords on their own ("school") aren't.
function bareHit(tags, w) {
  if (!tags || SEARCH_KEYS[w] || (w.length < 3 && !CJK.test(w))) return false;
  return Object.values(tags).some((names) => names.some((n) => CJK.test(w) ? n.includes(w)
    : n.split(/[\s\-&().,/]+/).some((x) => x === w || (w.length >= 4 && x.startsWith(w))) || (w.length >= 4 && n.startsWith(w))));
}


const cached = new Set(); // model names fully downloaded
let lastStorageUsage = null;

function syncStorageText() {
  let text = t("storage.downloaded", { n: cached.size });
  if (lastStorageUsage != null) text += ` · ${fmtMB(lastStorageUsage)}`;
  $("storage").textContent = text;
}

let cacheRefresh = 0;
async function refreshCacheState() {
  const seq = ++cacheRefresh;
  let urls = new Set();
  try { urls = new Set(await cachedUrls()); } catch {}
  if (seq !== cacheRefresh) return;
  const before = new Set(cached);
  cached.clear();
  for (const m of models) if (urls.has(modelUrl(m))) cached.add(m.name);
  try {
    const est = await navigator.storage?.estimate?.();
    if (est?.usage != null) lastStorageUsage = est.usage;
  } catch {}
  if (seq !== cacheRefresh) return;
  syncStorageText();
  if (before.size !== cached.size || [...cached].some(n => !before.has(n))) renderList();
}

// ---------- selection state ----------
let current = null;      // model entry being shown
let motionSrc = null;    // model entry whose animations are used (null = the model's own)
// Models without the students' humanoid skeleton: Rio's Bot (a robot dog's bones) and Kei (Prototype) (no
// bones at all). Their motions can't drive anyone else and nobody else's can drive them, so they never swap:
// not as model or motion, and not in another participant's part of an interaction.
const OWN_RIG = new Set(["Rio's Bot", "Kei (Prototype)"]);
const canPair = (a, b) => !a || !b || a === b || (!OWN_RIG.has(a.name) && !OWN_RIG.has(b.name));
let pickMode = "model";  // what a click in the list picks: "model", "motion" or "part:<i>" (a furniture participant)
let cafe = null;         // { it, host, clipName, furn: {p, action} | null, others: [participant] }
const partIndex = () => (pickMode.startsWith("part:") ? Number(pickMode.slice(5)) : -1);
let voiceTarget = null;  // the student picked in the voice tab (list highlight + dialog)

function syncPickHint() {
  const part = pickMode.startsWith("part:") ? cafe?.others[Number(pickMode.slice(5))] : null;
  $("pick-hint").textContent = part ? t("hint.pickPart", { name: title(part.orig) })
    : pickMode === "model" ? t("hint.pickModel")
    : pickMode === "voice" ? t("hint.pickVoice")
    : current ? t("hint.pickMotion", { name: title(current) })
    : t("hint.pickMotionGeneric");
}

function setPickMode(mode) {
  if (mode === "motion" && OWN_RIG.has(current?.name)) mode = "model";
  pickMode = mode;
  $("tab-model").setAttribute("aria-selected", String(mode === "model"));
  $("tab-motion").setAttribute("aria-selected", String(mode === "motion"));
  $("tab-voice").setAttribute("aria-selected", String(mode === "voice"));
  $("sidebar").classList.toggle("motion-mode", mode === "motion");
  $("sidebar").classList.toggle("voice-mode", mode === "voice");
  syncPickHint();
  renderList();
}
$("tab-model").addEventListener("click", () => setPickMode("model"));
$("tab-motion").addEventListener("click", () => setPickMode("motion"));
$("tab-voice").addEventListener("click", () => setPickMode("voice"));

// ---------- student list ----------
// ---------- list filters ----------
// Interaction tags per model file (furniture / victory / shared); filled in once the interaction data has loaded.
let modelTags = new Map();
const FILTER_KEY = "ba-viewer-filters";
const FILTER_BOXES = ["f-downloaded", "f-furniture", "f-victory", "f-shared", "f-extras"];
// a hand-saved icon means a character SchaleDB has no student for, except students too new for it (student: true)
const isNpc = (m) => !m.student && (typeof m.icon === "string" || /\((Boss|Raid)\)$|\bMob$/.test(m.name));
function filterState() {
  const s = Object.fromEntries(FILTER_BOXES.map((id) => [id, $(id).checked]));
  s.type = document.querySelector('input[name="f-type"]:checked')?.value ?? "all";
  s.sharedSize = Number($("f-shared-size").value) || 2;
  s.schools = [...document.querySelectorAll('input[name="f-school"]:checked')].map((el) => el.value);
  return s;
}
function passesFilters(m, f) {
  const tags = modelTags.get(m.file);
  if (f["f-downloaded"] && !cached.has(m.name)) return false;
  if (f["f-furniture"] && !tags?.furniture) return false;
  if (f["f-victory"] && !tags?.victory) return false;
  if (f["f-shared"] && !((tags?.shared ?? 0) >= f.sharedSize)) return false;
  if (f["f-extras"] && !m.extras?.length) return false;
  if (f.type === "student" && isNpc(m)) return false;
  if (f.type === "npc" && !isNpc(m)) return false;
  if (f.schools.length && !f.schools.includes(schoolOf(m))) return false;
  return true;
}
function syncFilterUi() {
  const f = filterState();
  const n = FILTER_BOXES.filter((id) => f[id]).length + (f.type !== "all" ? 1 : 0) + (f.schools.length ? 1 : 0);
  $("filter-count").textContent = String(n);
  $("filter-count").hidden = !n;
  $("filter-btn").classList.toggle("active", n > 0);
  $("filter-clear").disabled = !n;
  try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch {}
}
// 学院勾选项：按 SCHOOLS 的顺序生成，只保留真有学生的学院，并在名字后面标出数量
function buildSchoolBoxes() {
  const counts = {};
  for (const m of models) {
    if (m.mergedInto) continue;
    const k = schoolOf(m);
    counts[k] = (counts[k] || 0) + 1;
  }
  const box = $("f-schools");
  box.replaceChildren();
  for (const [key, zh] of SCHOOLS) {
    const n = counts[key] || 0;
    if (!n) continue;
    const label = document.createElement("label");
    label.className = "check small";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = "f-school";
    input.value = key;
    const span = document.createElement("span");
    span.className = "nowrap";
    span.textContent = `${zh} `;
    const num = document.createElement("span");
    num.className = "n";
    num.textContent = String(n);
    span.append(num);
    label.append(input, span);
    box.append(label);
  }
}
buildSchoolBoxes();
try {
  const saved = JSON.parse(localStorage.getItem(FILTER_KEY) || "null");
  if (saved) {
    for (const id of FILTER_BOXES) $(id).checked = !!saved[id];
    const r = document.querySelector(`input[name="f-type"][value="${saved.type}"]`);
    if (r) r.checked = true;
    if ([2, 3, 4].includes(saved.sharedSize)) $("f-shared-size").value = String(saved.sharedSize);
    for (const key of saved.schools || []) {
      const el = document.querySelector(`input[name="f-school"][value="${key}"]`);
      if (el) el.checked = true;
    }
  }
} catch {}

function renderList() {
  const q = $("search").value.trim().toLowerCase();
  const search = q ? parseSearch(q) : null;
  const filters = filterState();
  const filtered = FILTER_BOXES.some((id) => filters[id]) || filters.type !== "all" || filters.schools.length > 0;
  const list = $("list");
  const scroll = list.scrollTop;
  const frag = document.createDocumentFragment(); // 一次性插入，避免逐条 append 触发多次重排
  let shown = 0;
  const part = cafe?.others[partIndex()];
  const selected = part ? part.entry : pickMode === "model" ? current : pickMode === "voice" ? voiceTarget : (motionSrc ?? current);
  if (((pickMode === "motion" && current) || part) && !q) {
    const li = document.createElement("li");
    const own = document.createElement("button");
    own.className = "own";
    own.dataset.own = "1";
    own.setAttribute("aria-selected", String(part ? part.entry === part.orig : !motionSrc));
    own.textContent = part ? t("list.useOriginal", { name: title(part.orig) }) : t("list.useOwnMotions", { name: title(current) });
    li.append(own);
    frag.append(li);
  }
  let group = null, lastBase = null;
  for (const m of models) {
    if (search && !matchesSearch(m, search)) continue;
    if (!passesFilters(m, filters)) continue;
    if (m.mergedInto) continue; // same 3D model as another entry; its animations are merged into that one
    if (m.base !== lastBase) {
      lastBase = m.base;
      group = document.createElement("li");
      group.className = "group";
      const h = document.createElement("div");
      h.className = "base";
      h.textContent = zhBase(m);
      const tag = document.createElement("span");
      tag.className = "base-school";
      tag.textContent = SCHOOL_ZH[schoolOf(m)] ?? "";
      h.append(tag);
      group.append(h);
      frag.append(group);
    }
    const b = document.createElement("button");
    b.className = "item" + (m === current ? " is-model" : "");
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", String(selected === m && !(pickMode === "motion" && !motionSrc) && !(part && part.entry === part.orig)));
    b.dataset.name = m.name;
    const partner = part ? part.orig : pickMode === "motion" ? current : null;
    if (!canPair(m, partner)) {
      b.disabled = true;
      b.title = t("list.cantSwap", { name: title(OWN_RIG.has(m.name) ? m : partner) });
    }
    let thumb;
    if (iconUrl(m) && !brokenIcons.has(iconUrl(m))) {
      thumb = document.createElement("img");
      thumb.alt = "";
      setIcon(thumb, m, true);
    } else {
      thumb = document.createElement("span");
      thumb.textContent = zhBase(m).slice(0, 2);
    }
    thumb.className = "thumb";
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = m.variant ? zhVariant(m.variant) : t("list.defaultVariant");
    b.append(thumb, label);
    if (pickMode === "motion" && m === current) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = t("list.tagModel");
      b.append(tag);
    } else if (pickMode === "model" && m === motionSrc) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = t("list.tagMotion");
      b.append(tag);
    }
    const meta = document.createElement("span");
    meta.className = "meta" + (cached.has(m.name) ? " cached" : "");
    meta.textContent = m.localFile ? "本地" : cached.has(m.name) ? t("list.saved") : fmtMB(m.size);
    b.append(meta);
    group.append(b);
    shown++;
  }
  list.replaceChildren(frag);
  if (scroll) list.scrollTop = scroll;
  $("match-count").textContent = filtered || q ? t("list.shownCount", { n: shown }) : t("list.studentsCount", { n: shown });
  if (!shown) {
    const li = document.createElement("li");
    li.className = "muted";
    li.style.padding = "8px";
    const onlySaved = filters["f-downloaded"] && FILTER_BOXES.slice(1).every(k => !filters[k]) &&
      filters.type === "all" && !filters.schools.length;
    li.textContent = onlySaved && !q ? t("list.emptyDownloaded") : filtered ? t("list.emptyFiltered") : t("list.emptySearch");
    list.append(li);
  }
}
$("list").addEventListener("click", (e) => {
  const i = partIndex();
  if (e.target.closest("button.own")) {
    $("sidebar").classList.remove("open");
    if (i >= 0) { if (cafe?.others[i]) setParticipant(i, cafe.others[i].orig); setPickMode("model"); }
    else load(current, null);
    return;
  }
  const b = e.target.closest("button.item");
  if (!b) return;
  const m = byName.get(b.dataset.name);
  $("sidebar").classList.remove("open");
  if (i >= 0) { setParticipant(i, m); setPickMode("model"); }
  else if (pickMode === "voice") { voiceTarget = m; renderList(); openVoiceDialog(m); }
  else if (pickMode === "model") load(m, motionSrc);
  else load(current ?? m, m === current ? null : m);
});
// 搜索防抖：逐字输入时每 90ms 才过滤/重绘一次（420+ 条目的列表，手机上尤其明显）
let searchTimer = 0;
$("search").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { $("list").scrollTop = 0; renderList(); }, 90);
});
for (const id of [...FILTER_BOXES, "f-type-all", "f-type-student", "f-type-npc"]) $(id).addEventListener("change", () => { syncFilterUi(); renderList(); });
$("f-schools").addEventListener("change", () => { syncFilterUi(); renderList(); });
// picking a size turns the shared filter on
$("f-shared-size").addEventListener("change", () => { $("f-shared").checked = true; syncFilterUi(); renderList(); });
$("filter-btn").addEventListener("click", () => {
  const open = $("filter-pane").hidden;
  $("filter-pane").hidden = !open;
  $("filter-btn").setAttribute("aria-expanded", String(open));
});
$("filter-clear").addEventListener("click", () => {
  for (const id of FILTER_BOXES) $(id).checked = false;
  for (const el of document.querySelectorAll('input[name="f-school"]')) el.checked = false;
  $("f-type-all").checked = true;
  $("f-shared-size").value = "2";
  syncFilterUi();
  renderList();
});
syncFilterUi();
// Sidebar: a slide-over on phones ("open"); on wider screens it can be hidden ("side-hidden", remembered).
const SIDE_KEY = "ba-viewer-sidebar-hidden";
function setSidebar(show) {
  $("sidebar").classList.toggle("open", show);
  $("app").classList.toggle("side-hidden", !show);
  try { show ? localStorage.removeItem(SIDE_KEY) : localStorage.setItem(SIDE_KEY, "1"); } catch {}
}
try { if (localStorage.getItem(SIDE_KEY)) $("app").classList.add("side-hidden"); } catch {}
// Control panel: can be hidden to see the whole model (remembered).
const CONTROLS_KEY = "ba-viewer-controls-hidden";
function setControls(show) {
  $("app").classList.toggle("controls-hidden", !show);
  try { show ? localStorage.removeItem(CONTROLS_KEY) : localStorage.setItem(CONTROLS_KEY, "1"); } catch {}
}
try { if (localStorage.getItem(CONTROLS_KEY)) $("app").classList.add("controls-hidden"); } catch {}
$("hide-controls").addEventListener("click", () => setControls(false));
$("show-controls").addEventListener("click", () => setControls(true));
$("open-side").addEventListener("click", () => setSidebar(true));
$("close-side").addEventListener("click", () => setSidebar(false));
$("chip-model").addEventListener("click", () => { setPickMode("model"); setSidebar(true); $("search").focus(); });
$("chip-motion").addEventListener("click", () => { setPickMode("motion"); setSidebar(true); $("search").focus(); });
$("reset-motion").addEventListener("click", () => load(current, null));

// ---------- three.js scene ----------
const canvas = $("canvas");
// ---------- 设备档位 ----------
// 老手机（iQOO 10 这一代、4GB 内存的中端机）一打开就崩，基本是显存 / 内存被 MSAA、
// preserveDrawingBuffer、2048 阴影贴图和 4K 贴图一起压爆。这里按「触屏 or 小屏」和
// deviceMemory / CPU 核数分两档，自动降配；桌面完全不受影响。
// 触屏笔记本也有 pointer:coarse，但它带鼠标（hover:hover），不该按手机降配
const coarse = matchMedia("(pointer: coarse)").matches;
const canHover = matchMedia("(hover: hover)").matches;
const touchOnly = (coarse && !canHover) || (navigator.maxTouchPoints || 0) > 0 && !canHover;
const smallScreen = Math.min(innerWidth, innerHeight) <= 820;
const memGB = Number(navigator.deviceMemory) || 0;
const cores = Number(navigator.hardwareConcurrency) || 8;
const forcedLite = (() => { try { return localStorage.getItem("ba-lite") === "1"; } catch { return false; } })();
const MOBILE = touchOnly || smallScreen;
const LOW_POWER = forcedLite || (memGB > 0 && memGB <= 4) || cores <= 4 || (MOBILE && cores <= 6);
const DPR_CAP = LOW_POWER ? 1 : MOBILE ? 1.5 : 2;
const TEXTURE_CAP = LOW_POWER ? 1024 : MOBILE ? 2048 : 4096;
const SHADOW_SIZE = LOW_POWER ? 768 : MOBILE ? 1024 : 1536;
// 方便在真机 / 远程调试里确认自己落在哪一档
try { window.__tier = { MOBILE, LOW_POWER, forcedLite, DPR_CAP, TEXTURE_CAP, SHADOW_SIZE, memGB, cores }; } catch {}
const softCanvas = $("soft-canvas");
let gpu = openWebGL(canvas, THREE, !MOBILE && !LOW_POWER && devicePixelRatio <= 1 && innerWidth*innerHeight < 2200000, LOW_POWER);
let software = null;
const softwarePreview = () => software ?? (software = makeSoftwarePreview(softCanvas, THREE));
let renderer = gpu ?? softwarePreview();
let glLostCount = 0, recoveryTimer, resolutionScale = 1, firstFrame = true;
const glWarn = $("gl-warn");
function syncDisplay() {
  const soft = !!renderer.software;
  softCanvas.hidden = !soft;
  canvas.style.opacity = soft || firstFrame ? "0" : "1";
  $("display-mode").hidden = !soft;
  $("previews-btn").hidden = soft;
  for (const id of ["shader","outline","shadows","mx-tune-btn","export-btn","env-add","bg-add"]) {
    $(id).disabled = soft;
  }
  if (soft && window.__baBooted && previewsOpen()) setPreviewsOpen(false);
  if (window.__baBooted) syncMxUi();
  if (window.__tier) window.__tier.software = soft;
}
syncDisplay();
function changeDisplay(next) {
  if (!next || exporting) return;
  renderer = next;
  renderFault = false;
  firstFrame = true;
  glWarn.hidden = true;
  syncDisplay();
  resize();
  if (model) { applyLook(); step(0); }
}
function useSoftware() {
  if (exporting) { recoveryTimer = setTimeout(useSoftware, 250); return; }
  changeDisplay(softwarePreview());
}
canvas.addEventListener("webglcontextlost", e => {
  e.preventDefault();
  if (!gpu || renderer.software) return;
  glLostCount++;
  resolutionScale = Math.min(resolutionScale, .7);
  canvas.style.opacity = "0";
  glWarn.hidden = false;
  clearTimeout(recoveryTimer);
  recoveryTimer = setTimeout(useSoftware, 1000);
});
canvas.addEventListener("webglcontextrestored", () => {
  clearTimeout(recoveryTimer);
  // Run after Three has rebuilt its own context state. Avoid an endless
  // loss/restore cycle on devices that cannot sustain the GPU allocation.
  requestAnimationFrame(() => {
    if (gpu && !gpu.getContext().isContextLost() && glLostCount < 2) changeDisplay(gpu);
    else useSoftware();
  });
});
$("display-mode").onclick = () => {
  if (!gpu) gpu = openWebGL(canvas, THREE, false, true);
  if (!gpu || gpu.getContext().isContextLost()) {
    notice(t("notice.webglSoft"));
    return;
  }
  glLostCount = 0;
  changeDisplay(gpu);
};
$("gl-reload")?.addEventListener("click", () => location.reload());
if (!forcedLite && $("gl-lite")) $("gl-lite").hidden = false;
$("lite-toggle").checked = forcedLite;
$("lite-toggle").onchange = (e) => {
  try {
    if (e.target.checked) localStorage.setItem("ba-lite", "1");
    else localStorage.removeItem("ba-lite");
    location.reload();
  } catch { e.target.checked = forcedLite; notice(t("notice.liteSaveFail")); }
};
$("gl-lite")?.addEventListener("click", () => {
  try { localStorage.setItem("ba-lite", "1"); } catch {}
  location.reload();
});

const scene = new THREE.Scene();
// the 3D environment (a stage, a room…) the students stand in; see "3D environment" below
const envRoot = new THREE.Group();
envRoot.name = "environment";
scene.add(envRoot);
let env = null; // { key, name, content, mixer, action, puppet (game furniture), item (upload), place }
let envWanted = null, envReady = false; // the environment being loaded or shown; set up once the furniture list is known
const BG_KEY = "ba-viewer-bg";
const BG_DEFAULT = $("bg").defaultValue;
try {
  const saved = localStorage.getItem(BG_KEY);
  if (saved && /^#[0-9a-f]{6}$/i.test(saved)) $("bg").value = saved;
} catch {}
scene.background = new THREE.Color($("bg").value);
const PROPS_KEY = "ba-viewer-props";
try {
  const saved = localStorage.getItem(PROPS_KEY);
  if (["all", "noacc", "nofurn", "none"].includes(saved)) $("props").value = saved;
} catch {}
// Keep camera: switching to another student leaves the view as it is (only the first model is framed)
const KEEP_CAM_KEY = "ba-viewer-keep-camera";
try { if (localStorage.getItem(KEEP_CAM_KEY) === "0") $("keep-cam").checked = false; } catch {}
$("keep-cam").addEventListener("change", (e) => {
  try { e.target.checked ? localStorage.removeItem(KEEP_CAM_KEY) : localStorage.setItem(KEEP_CAM_KEY, "0"); } catch {}
});
let framedOnce = false;
const HALO_KEY = "ba-viewer-halo";
try {
  const saved = localStorage.getItem(HALO_KEY);
  if (["model", "motion", "off"].includes(saved)) $("halo").value = saved;
} catch {}
const HEADGEAR_KEY = "ba-viewer-headgear";
try {
  const saved = localStorage.getItem(HEADGEAR_KEY);
  if (["model", "motion", "off"].includes(saved)) $("headgear").value = saved;
} catch {}
const SHADER_KEY = "ba-viewer-shader";
try {
  const saved = localStorage.getItem(SHADER_KEY);
  if (["toon", "mx", "original"].includes(saved)) $("shader").value = saved;
} catch {}
const MX_KEY = "ba-viewer-mx";
const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
camera.position.set(0, 1, 4);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa6b8, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(1.5, 3, 2.5);
sun.castShadow = true;
sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

let sunRadius = 3.2;
const sunCenter = new THREE.Vector3(0, 1, 0);
const mxState = { ...MX_DEFAULTS };
try {
  const saved = JSON.parse(localStorage.getItem(MX_KEY) || "null");
  if (saved && typeof saved === "object") Object.assign(mxState, saved);
} catch {}
function syncSun() {
  const dir = updateMxLightDirection(mxState.lightAzimuth, mxState.lightElevation);
  sun.position.copy(sunCenter).addScaledVector(dir, sunRadius);
  sun.target.position.copy(sunCenter);
}
syncSun();

// polygon offset: drawn over a 3D environment's floor at the same height (the students' shadows always come
// from this plane, so they look the same on any surface and in every shader)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.18, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// Shadows: the sun's shadow map, cast on the ground plane and on furniture. Off: no shadow pass at all.
// (Exports have their own Ground shadow option.)
const SHADOWS_KEY = "ba-viewer-shadows";
function applyShadows() {
  sun.castShadow = ground.visible = $("shadows").checked;
  ground.material.opacity = env ? 0.35 : 0.18; // stronger over a 3D environment, whose floors are often dark
}
try { if (localStorage.getItem(SHADOWS_KEY) === "0") $("shadows").checked = false; } catch {}
applyShadows();
$("shadows").addEventListener("change", (e) => {
  applyShadows();
  try { e.target.checked ? localStorage.removeItem(SHADOWS_KEY) : localStorage.setItem(SHADOWS_KEY, "0"); } catch {}
});

const gradientMap = new THREE.DataTexture(new Uint8Array([110, 185, 255]), 3, 1, THREE.RedFormat);
gradientMap.minFilter = gradientMap.magFilter = THREE.NearestFilter;
gradientMap.needsUpdate = true;

const outlineUniforms = { uWidth: { value: 1.6 }, uRes: { value: new THREE.Vector2(1, 1) } };
// Lambert always computes (skinned) object normals, which the outline offset needs; black base + emissive = flat colour
const outlineMaterial = new THREE.MeshLambertMaterial({ color: 0x000000, emissive: 0x2a2228, side: THREE.BackSide });
outlineMaterial.onBeforeCompile = (shader) => {
  Object.assign(shader.uniforms, outlineUniforms);
  shader.vertexShader = shader.vertexShader
    .replace("void main() {", "uniform float uWidth;\nuniform vec2 uRes;\nvoid main() {")
    .replace("#include <project_vertex>", `#include <project_vertex>
      vec3 oN = normalize(normalMatrix * objectNormal);
      vec2 cN = (projectionMatrix * vec4(oN, 0.0)).xy;
      if (dot(cN, cN) > 1e-8) gl_Position.xy += normalize(cN) * (2.0 * uWidth / uRes) * gl_Position.w;`);
};

// The main view: the stage, minus the animation previews panel on its right while that's open (on narrow screens
// the panel covers the stage instead). The canvas always covers the whole stage; the main view is its left part.
function mainSize() {
  const stage = $("stage");
  const w = stage.clientWidth, h = stage.clientHeight;
  const side = previewsOpen() && !narrowStage() ? $("previews").offsetWidth : 0;
  return { w: Math.max(1, w - side), h: Math.max(1, h) };
}
const narrowStage = () => matchMedia("(max-width: 720px)").matches;
const previewsOpen = () => !$("previews").classList.contains("hidden");
let viewSize = { w:1, h:1 }, fitOnResize = false;
function resize() {
  const { clientWidth: sw, clientHeight: sh } = $("stage");
  const { w, h } = mainSize();
  const stageChanged = w !== viewSize.w || h !== viewSize.h;
  viewSize = { w, h };
  const panel = $("controls");
  const ph = panel.offsetHeight ? panel.offsetHeight + 12 : 0; // 0 while hidden
  camera.setViewOffset(w, h, 0, Math.round(ph / 2), w, h);
  if (sw > 0 && sh > 0) {
    const ratio = displayRatio(sw, sh, devicePixelRatio, MOBILE, LOW_POWER, renderer.software) *
      (renderer.software ? 1 : resolutionScale);
    const target = renderer.software ? softCanvas : canvas;
    const changed = Math.abs(renderer.getPixelRatio() - ratio) > 1e-6;
    if (changed) renderer.setPixelRatio(ratio);
    if (changed || firstFrame || target.width !== Math.floor(sw * ratio) || target.height !== Math.floor(sh * ratio))
      renderer.setSize(sw, sh, false);
  }
  camera.aspect = w / Math.max(h, 1);
  camera.updateProjectionMatrix();
  const pr = renderer.getPixelRatio();
  outlineUniforms.uRes.value.set(w * pr, h * pr);
  outlineUniforms.uWidth.value = 1.3 * pr;
  $("stage").style.setProperty("--previews-w", `${sw - w}px`);
  previewsDirty = true;
  if (stageChanged && window.__baBooted && model && !fitOnResize && !exporting && lastFraming) {
    const last = lastFraming, eps = last.dist * 0.002;
    if (camera.position.distanceTo(last.position) < eps && controls.target.distanceTo(last.target) < eps) {
      fitOnResize = true;
      requestAnimationFrame(() => {
        fitOnResize = false;
        if (lastFraming === last && model && !exporting && camera.position.distanceTo(last.position) < eps &&
            controls.target.distanceTo(last.target) < eps) frameModel(true, true);
      });
    }
  }
}
let previewsDirty = true; // the previews panel needs a full repaint
const ro = new ResizeObserver(resize);
ro.observe($("stage"));
ro.observe($("controls"));
ro.observe($("previews"));
resize();

// ---------- downloading ----------
let abortCtl = null;
const PROBE_KEY = "ba-fast-hosts";
function fastHosts() {
  try { const hosts = JSON.parse(localStorage.getItem(PROBE_KEY) || "[]"); return Array.isArray(hosts) ? hosts : []; } catch { return []; }
}
function noteFastHost(url) {
  try {
    const host = new URL(url).host;
    const list = fastHosts().filter((h) => h !== host);
    list.unshift(host);
    localStorage.setItem(PROBE_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {}
}

// Only successful writes count as offline downloads. Do not hold up rendering on
// cache writes, but let explicit offline/preload actions wait for confirmation.
const pendingWrites = new Map();
function storeModel(m, key, buffer) {
  const job = cachePut(key, new Blob([buffer], { type:"model/gltf-binary" }))
    .then(ok => {
      if (pendingWrites.get(key) === job) {
        pendingWrites.delete(key);
        if (ok) {
          cached.add(m.name);
          syncStorageText();
          if ($("f-downloaded").checked) renderList();
          for (const b of $("list").querySelectorAll("button.item")) if (b.dataset.name === m.name) {
            b.querySelector(".meta").classList.add("cached");
            b.querySelector(".meta").textContent = t("list.saved");
          }
        }
      }
      return ok;
    });
  pendingWrites.set(key, job);
  return job;
}
async function download(m, onProgress, signal, persist = false) {
  checkAbort(signal);
  if (m.localFile) return validateGlb(await m.localFile.arrayBuffer(), m.size);
  const key = modelUrl(m);
  const hit = await cachedRead(async () => (await cacheGet(key))?.arrayBuffer());
  checkAbort(signal);
  if (hit) {
    try { return await verifyModel(hit, m); }
    catch (err) { console.warn("[cache] 忽略损坏的模型", m.name, err); void cacheDelete(key); cached.delete(m.name); }
  }
  requestPersist();
  const encoded = m.file.split("/").map(encodeURIComponent).join("/");
  const bundled = new URL("./models/" + encoded, import.meta.url).href;
  const priority = [];
  if (LOOPBACK || hostedModels.has(m.file)) priority.push(bundled);
  if (LOOPBACK && hostedModels.has(m.file)) priority.push(PUBLIC_SITE + "models/" + encoded);
  if (hostedModels.has(m.file)) priority.push(SELF_CDN + "/models/" + encoded);
  const warm = fastHosts();
  const rank = url => { const n = warm.indexOf(new URL(url).host); return n < 0 ? 99 : n; };
  const mirrors = mirrorList(m.file).filter(url => url !== localUrl(m.file)).sort((a,b) => rank(a) - rank(b));
  let buf = null, lastError = null;
  const opts = { signal, total:m.size, onProgress };
  // A stalled local origin or a cached 404 should not serially block the
  // other hosted copies. Local assets still work in airplane mode.
  const preferred = navigator.onLine === false ? priority.filter(url=>url===bundled) : priority;
  if (preferred.length) {
    try {
      const hit = await fetchAvailable(preferred, { ...opts, timeout:4000, idle:8000 }, data=>verifyModel(data,m));
      buf = hit.buffer;
    } catch (e) { checkAbort(signal); lastError=e; }
  }
  if (!buf && navigator.onLine === false) throw new Error("当前离线，模型尚未保存。可从本机导入 GLB。");
  if (!buf) {
    try {
      const result = await fetchParts(mirrors, { ...opts, workers:persist ? 2 : LOW_POWER || renderer.software ? 3 : 5 });
      if (result) {
        buf = await verifyModel(result.buffer, m);
        noteFastHost(result.fastest);
      }
    } catch (e) { checkAbort(signal); lastError = e; }
  }
  if (!buf) {
    try {
      const best = await fetchAvailable(mirrors, { ...opts, timeout:4200, idle:8500 }, data=>verifyModel(data,m));
      noteFastHost(best.url);
      buf=best.buffer;
    } catch (e) { checkAbort(signal); lastError=e; }
  }
  checkAbort(signal);
  if (!buf) throw lastError || new Error("模型下载失败");
  const write = storeModel(m, key, buf);
  if (persist && !(await write)) throw new Error("浏览器无法保存模型，请检查存储空间或隐私设置");
  return buf;
}

// ---------- puppets: one loaded student model, prepared for display ----------
const PROP_NAME = /weapon|prop|gun|grenade|bomb|book|cake|gamepad|mouse|bag|food|shield|wheelchair|bike|cycle|mount|cockpit|bullet|brush|health|toggle|diary|flowerpot|balloon|parchment|pike|chain|dron|calculator|instrument|tank|truck|car_|drill|turret|rocket|firework|cheer|paper|letter|leaflet|pad|item|coin|ticket|punch|fist|stamp|candy|dessert|pie|milk|hotdog|corndog|hamburger|macaron|bowl|fish|cat|rabbit|telescope|spanner|shuriken|frypan|hipflask|firecracker|gohei|hagoita|dango|tube|tapwater|haniwa|pillow|parts|platform|map_|banana|seahouse|hive|magazine|amp|bass|mike|ex\d|trail|star/i;
const BODY_NAME = /body|face|hair|eyemouth|eyebrow|^mouth_|halo|_eye|_mesh$/i;
// "Mouth_401", and a second body's own set as "Mouth2_401" (Shigure (Hot Spring)'s cut-in body, Tsukuyo's disguise).
// Flipped shapes are "Mouth_603_Flipped", except Reisa (Magical)'s "Mouth_603_flip" (apparently a typo in the game's own files).
const MOUTH = /^Mouth\d*_(\d+(?:_Flipped|_flip)?)$/i;
// One spelling for both flips, and no leading zeros: Anna's, Tsumugi's and a few others' tiles are "Mouth_000" and
// "Mouth_004" where the motions ask for 0 and 4.
const mouthCode = (m) => m[1].replace(/_flip(ped)?$/i, "_Flipped").replace(/^0+(?=\d)/, "");

function isProp(o) {
  const mats = [o.material].flat().map((m) => m?.name ?? "").join(" ");
  if (MOUTH.test(o.name) || /halo/i.test(o.name)) return false;
  if (PROP_NAME.test(o.name) && !/body|face|hair/i.test(o.name)) return true;
  if (BODY_NAME.test(o.name + " " + mats)) return false;
  // a whole character mesh named only "<Name>_Mesh" (Masked Kyogeki): the material name follows the mesh name above,
  // so "_Mesh" isn't at the end there. Props named "..._Mesh" (Tsumugi's guitar, Iroha (Swimsuit)'s suitcase) never
  // move with the head, so only a mesh skinned to the head counts as body.
  if (/_mesh$/i.test(o.name) && o.isSkinnedMesh && bonesUsedBy(o).some((b) => /head$/i.test(b.name))) return false;
  return true;
}

// Some meshes have triangles wound against their own vertex normals (e.g. much of Saori (Dress)'s skirt).
// The game lights by the normals alone, but three.js flips the normal of a triangle seen from its back,
// so those triangles were lit from the inside and came out dark or flat. Turn them round to match.
const rewound = new WeakSet();
function matchWindingToNormals(geo) {
  const idx = geo.index, pos = geo.attributes.position, nrm = geo.attributes.normal;
  if (!idx || !nrm || rewound.has(geo)) return;
  rewound.add(geo);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3();
  let flipped = 0;
  for (let i = 0; i + 2 < idx.count; i += 3) {
    const i0 = idx.getX(i), i1 = idx.getX(i + 1), i2 = idx.getX(i + 2);
    a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
    const face = c.sub(b).cross(a.sub(b)); // (c - b) x (a - b): three.js's front-face normal
    n.fromBufferAttribute(nrm, i0).add(t.fromBufferAttribute(nrm, i1)).add(t.fromBufferAttribute(nrm, i2));
    if (face.dot(n) < 0) { idx.setX(i + 1, i2); idx.setX(i + 2, i1); flipped++; }
  }
  if (flipped) idx.needsUpdate = true;
}

// 手机上一张 4096×4096 的 RGBA 贴图就是 64MB 显存，几个角色叠起来直接把驱动打崩。
// 这里在模型建好之前把超限的贴图缩到 TEXTURE_CAP，并限制各向异性过滤。
function budgetTextures(root) {
  const compat = renderer.software;
  if (!root || (!MOBILE && !compat && !LOW_POWER)) return;
  const limit = compat ? 1024 : TEXTURE_CAP;
  const seen = new Set();
  const shrink = (t) => {
    if (!t || !t.isTexture || seen.has(t)) return;
    seen.add(t);
    try { t.anisotropy = Math.min(t.anisotropy || 1, LOW_POWER ? 1 : 2); } catch {}
    if (t.isCompressedTexture) return;
    const img = t.image;
    if (!img) return;
    const iw = img.width || img.videoWidth || 0;
    const ih = img.height || img.videoHeight || 0;
    const big = Math.max(iw, ih);
    if (!big || big <= limit) return;
    const k = limit / big;
    try {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(iw * k));
      c.height = Math.max(1, Math.round(ih * k));
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      t.image = c;
      t.mipmaps = [];
      t.needsUpdate = true;
    } catch {}
  };
  const scan = (m) => {
    if (!m) return;
    for (const key of Object.keys(m)) {
      const v = m[key];
      if (v && v.isTexture) shrink(v);
    }
  };
  root.traverse((o) => {
    if (Array.isArray(o.material)) o.material.forEach(scan);
    else if (o.material) scan(o.material);
    if (o.userData && o.userData.origMat) scan(o.userData.origMat);
  });
}

// The MX hair highlight is drawn as a band over the top of the head (the game takes it from a highlight mask the
// exported models don't have). Over hair whose texture holds a dark-roots gradient on the crown (Mami's bleached
// hair), that band paints the roots over; in the game they show, so these models get no band.
const NO_HAIR_RING = new Set(["Mami"]);
function makePuppet(gltf, entry) {
  const root = gltf.scene;
  budgetTextures(root);
  root.updateMatrixWorld(true);
  const bones = new Map(); // name -> joint or the biped's motion root
  const rest = new Map();  // bone -> rest transforms (local + world), captured before any animation
  const captureRest = () => {
    root.updateMatrixWorld(true);
    for (const o of bones.values()) {
      rest.set(o, {
        p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone(),
        wp: o.getWorldPosition(new THREE.Vector3()), wq: o.getWorldQuaternion(new THREE.Quaternion()),
        w: o.matrixWorld.clone(), pw: o.parent ? o.parent.matrixWorld.clone() : new THREE.Matrix4(),
      });
    }
  };
  root.traverse((o) => {
    if (!o.isBone || bones.has(o.name)) return;
    bones.set(o.name, o);
  });
  // GLTFLoader only marks skin joints as bones. Bip001 often has no weights
  // itself, but drives both the pelvis and sibling clothing / equipment chains.
  const motionRoot = bones.get("Bip001_Pelvis")?.parent;
  if (motionRoot?.name === "Bip001") bones.set(motionRoot.name, motionRoot);
  // Some unweighted joints (including both forearms on Yuuka Pajama)
  // are ordinary nodes. Include only the actual parent chain of each limb,
  // so an identically named prop or alternate body cannot drive it.
  for (const side of ["L", "R"]) for (const tip of ["Hand", "Foot"]) {
    const prefix = "Bip001_" + side + "_";
    for (let b = bones.get(prefix + tip)?.parent; b?.name.startsWith(prefix); b = b.parent) {
      if (!bones.has(b.name)) bones.set(b.name, b);
    }
  }
  captureRest();
  const head = bones.get("Bip001_Head");
  const feet = ["Bip001_L_Foot", "Bip001_R_Foot"].map((n) => bones.get(n)).filter(Boolean);
  let floor = feet.length ? Math.min(...feet.map((f) => rest.get(f).wp.y)) : 0;
  let height = head ? Math.max(0.01, rest.get(head).wp.y - floor) : 1;
  // A model whose file rest pose isn't standing (Reisa (Magical)'s nodes rest on her side: head 6 cm up, so
  // "height" 0.025) takes its skin's bind pose as the reference instead, which stands like everyone's. Motion swaps
  // scale and turn by this pose: lying, a student taking her place in a victory was thrown ~10 m away. Nodes
  // that aren't joints (her Bip001) are placed to fit the joints under them.
  if (head && height < 0.2) {
    // every skin's joints (her face skin holds the right eye's bones)
    const bind = new Map();
    root.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      o.skeleton.bones.forEach((b, i) => { if (!bind.has(b)) bind.set(b, o.bindMatrix.clone().multiply(o.skeleton.boneInverses[i].clone().invert())); });
    });
    // the bind pose is in the skin's own frame, z up (Unity's, as the exports' bone_root turns it -90 deg about x):
    // into the model's, y up (Aru's bind head (0, -0.01, 0.66) is his rest head (0, 0.66, 0.01))
    if (bind.has(head)) {
      const into = root.matrixWorld.clone().multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
      for (const [b, w] of bind) bind.set(b, into.clone().multiply(w));
      const saved = [];
      root.traverse((o) => saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
      const m = new THREE.Matrix4(), want = new THREE.Matrix4(), s = new THREE.Vector3();
      root.traverse((o) => {
        if (o === root || !o.parent) return;
        let w = bind.get(o);
        if (!w) { // not a joint: from a joint child's bind pose and its local offset
          const c = o.children.find((k) => bind.has(k));
          if (!c) return;
          w = bind.get(c).clone().multiply(m.compose(c.position, c.quaternion, c.scale).invert());
        }
        o.parent.updateWorldMatrix(true, false);
        want.copy(o.parent.matrixWorld).invert().multiply(w).decompose(o.position, o.quaternion, s);
        o.updateMatrixWorld(true);
      });
      root.updateMatrixWorld(true);
      for (const b of rest.keys()) {
        rest.set(b, {
          p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone(),
          wp: b.getWorldPosition(new THREE.Vector3()), wq: b.getWorldQuaternion(new THREE.Quaternion()),
          w: b.matrixWorld.clone(), pw: b.parent ? b.parent.matrixWorld.clone() : new THREE.Matrix4(),
        });
      }
      for (const [o, pp, q, sc] of saved) { o.position.copy(pp); o.quaternion.copy(q); o.scale.copy(sc); }
      root.updateMatrixWorld(true);
      floor = feet.length ? Math.min(...feet.map((f) => rest.get(f).wp.y)) : 0;
      height = Math.max(0.01, rest.get(head).wp.y - floor);
    }
  }


  // rest local scales of every node (bones and plain nodes some rigs hang parts off, e.g. Tank_Move):
  // applySwap compares world-space scale changes against them
  for (const [b, r] of rest) b.userData.restScale = r.s;
  root.traverse((o) => { if (!o.userData.restScale) o.userData.restScale = o.scale.clone(); });

  const p = { entry, root, bones, rest, height, floor, mixer: new THREE.AnimationMixer(root), clips: gltf.animations,
              toonables: [], outlines: [], props: [], mouths: new Map(), haloMeshes: [], haloRoots: [], optional: [],
              accessories: [],
              head, hips: bones.get("Bip001_Pelvis") };
  const meshes = [];
  const underHalo = (o) => { for (let a = o; a && a !== root; a = a.parent) if (/halo/i.test(a.name)) return true; return false; };
  root.traverse((o) => {
    if (o.isMesh) meshes.push(o);
    if (o.isMesh && !o.userData.isOutline && underHalo(o)) p.haloMeshes.push(o);
    // the top of each halo branch (usually a node hanging off the head bone)
    if (/halo/i.test(o.name) && !underHalo(o.parent) && !o.isSkinnedMesh) p.haloRoots.push({ obj: o, parent: o.parent });
  });
  for (const o of meshes) matchWindingToNormals(o.geometry);
  // alternate copies of body parts (e.g. Kisaki's Body02) stay hidden; drawing both breaks the model.
  // They still get materials and outlines, for clips that switch to them (see applyAlternates).
  p.alternates = hideAlternateParts(root, meshes);
  for (const o of [...meshes]) {
    if (MOUTH.test(o.name) || underHalo(o) || o.userData.alternate) continue;
    // props: only their equipment parts become accessories (Ui (Swimsuit)'s suitcase, not her mug)
    const fromProp = isProp(o);
    const acc = splitAccessories(o, fromProp, ACCESSORY_BONES[entry.name], ACCESSORY_WHOLE_PIECES.has(entry.name));
    // equipment cut from a prop (Serina (Christmas)'s gift bag, Ui (Swimsuit)'s suitcase) is still part
    // of that prop: in a motion swap it's hidden with the model's other props (see applyOptionalProps)
    if (acc) acc.userData.fromProp = fromProp;
    if (acc === o) p.accessories.push(o); // a whole mesh of equipment
    else if (acc) { meshes.push(acc); p.accessories.push(acc); }
  }
  p.headgear = [];
  for (const o of [...meshes]) {
    if (MOUTH.test(o.name) || underHalo(o) || o.userData.alternate || o.userData.accessory) continue;
    // a "prop" mesh that is all headgear is headgear (Eimi (Battle)'s goggles are CH0337_Prop_Outline)
    const hg = splitHeadgear(o, HEADGEAR_KEEP[entry.name], isProp(o));
    if (hg === o) p.headgear.push(o);
    else if (hg) { meshes.push(hg); p.headgear.push(hg); }
  }
  // the branches of the head that carry the headgear (bone_hat, Cap_Root, ...): moved onto another student's head
  // when that student borrows this one's headgear (see headgearFor)
  p.headgearRoots = [];
  for (const o of p.headgear) {
    for (const b of bonesUsedBy(o)) {
      let top = null, worn = false;
      for (let a = b; a && a !== head; a = a.parent) { top = a; worn ||= isHeadgearBone(a); }
      if (top?.parent === head && worn && !p.headgearRoots.some((r) => r.obj === top)) p.headgearRoots.push({ obj: top, parent: head });
    }
  }
  p.headSize = head ? headSize(head, meshes.filter((o) => o.isSkinnedMesh && !o.userData.headgear && !o.userData.accessory
    && !MOUTH.test(o.name) && !underHalo(o) && !isProp(o) && !o.userData.alternate)) : null;
  // how high each piece sits above the head bone (its middle, at rest): hats sit on top of the hair
  for (const r of p.headgearRoots) {
    const y0 = head.getWorldPosition(new THREE.Vector3()).y, v = new THREE.Vector3();
    const inRoot = (b) => { for (let a = b; a; a = a.parent) if (a === r.obj) return true; return false; };
    let sum = 0, n = 0;
    for (const o of p.headgear) {
      const g = o.geometry, si = g.attributes.skinIndex, sel = o.skeleton.bones.map(inRoot), used = drawnVertices(g);
      for (const i of used ?? []) {
        if (!sel[si.getComponent(i, 0)]) continue;
        v.fromBufferAttribute(g.attributes.position, i);
        o.applyBoneTransform(i, v);
        sum += v.applyMatrix4(o.matrixWorld).y - y0; n++;
      }
    }
    r.height = n ? sum / n : 0;
  }
  const mouthSets = new Map(); // "Mouth" / "Mouth2" -> code -> mesh
  for (const o of meshes) {
    o.castShadow = true;
    o.frustumCulled = false;
    const m = o.name.match(MOUTH);
    if (m && o.morphTargetInfluences) {
      const set = o.name.slice(0, o.name.indexOf("_"));
      if (!mouthSets.has(set)) mouthSets.set(set, new Map());
      mouthSets.get(set).set(mouthCode(m), o);
      // mouth quads lie exactly on the face, so whichever is drawn last wins; three.js orders them by
      // distance, which put Hasumi's face over her mouth. Always draw mouths after the face.
      o.renderOrder = 1;
    }
    else if (!o.userData.accessory && !o.userData.headgear && !o.userData.alternate && isProp(o)) p.props.push(o);
    const src = o.material;
    const isHalo = underHalo(o) || /halo/i.test(src.name + " " + o.name);
    const mxPart = classifyMxPart(o, src, Boolean(m), isHalo);
    o.userData.origMat = src;
    o.userData.toonMat = toonFor(src, isHalo);
    o.userData.mxPart = mxPart;
    o.userData.mxMat = createMxMaterial(src, mxPart);
    if (mxPart === "hair" && NO_HAIR_RING.has(entry?.name)) o.userData.mxMat.uniforms.uHairSpecLeveler = { value: 0 };
    p.toonables.push(o);
    const faceDetail = src.alphaTest > 0 || src.transparent || /eye|mouth|brow|halo/i.test(src.name + " " + o.name);
    if (!faceDetail) p.outlines.push(addOutline(o, src, mxPart));
  }
  // A model made of nothing but "props" (Rio's Bot's one mesh, UnderCover_InteractionObject_RiosBot; the Genbu Store
  // and Genryumon mobs, whose bodies are named Cook_GenbuStore_AR etc.): its biggest mesh is the character itself.
  // Keep that in framing and don't hide it with Props: None or in a motion swap; its weapons stay props.
  if (p.props.length && meshes.every((o) => p.props.includes(o) || MOUTH.test(o.name) || underHalo(o) || o.userData.isOutline)) {
    const body = p.props.reduce((a, b) => (b.geometry.attributes.position.count > a.geometry.attributes.position.count ? b : a));
    p.props.splice(p.props.indexOf(body), 1);
  }
  // Several mouth sets: each belongs to the body skinned to the same skeleton. The set on the shown body is the
  // main one (mouth menu, motion swap); the others follow the animation too and are hidden with their body.
  p.mouthExtras = [];
  if (mouthSets.size > 1) {
    const sameSkin = (a, b) => a.skeleton && b.skeleton && a.skeleton.bones.length === b.skeleton.bones.length &&
      a.skeleton.bones.every((x, i) => x === b.skeleton.bones[i]);
    const bodies = meshes.filter((b) => b.isSkinnedMesh && !MOUTH.test(b.name) && !b.userData.isOutline &&
      b.geometry.attributes.position.count > 500).sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count);
    let main = null;
    for (const set of mouthSets.values()) {
      const quad = set.values().next().value;
      const body = bodies.find((b) => sameSkin(b, quad)) ?? null;
      for (const o of set.values()) o.userData.mouthBody = body;
      if (!main && body && !body.userData.alternate) main = set;
    }
    main = main ?? mouthSets.values().next().value;
    p.mouths = main;
    for (const set of mouthSets.values()) if (set !== main) for (const [code, o] of set) p.mouthExtras.push([code, o]);
  } else if (mouthSets.size) p.mouths = mouthSets.values().next().value;

  // Optional props (marked in the GLB extras, e.g. Hoshino's shield) only appear while the playing
  // clip animates their own bones.
  for (const o of meshes) {
    if (o.userData.alternate) continue; // shown only by applyAlternates
    let optRoot = null;
    for (let a = o; a && a !== root; a = a.parent) if (a.userData?.optional) { optRoot = a; break; }
    if (!optRoot) continue;
    const targets = new Set();
    for (let a = o; a && a !== optRoot.parent; a = a.parent) if (a.name) targets.add(a.name);
    for (const b of o.skeleton?.bones ?? []) {
      for (let a = b; a?.isBone && !isBodyBone(a); a = a.parent) targets.add(a.name);
    }
    p.optional.push({ mesh: o, targets });
  }
  // A prop with bones of its own that a clip doesn't animate sits wherever the file left it: Otogi's bag, bullets
  // and drone on the floor in her Enemy_* clips, Saki's book at her feet in her battle clips, Niko's lunchbox by her
  // head in her Appear clip. Those clips weren't made with the prop, so it becomes optional too and shows only in
  // clips that move one of its own bones. (Props with no bones of their own, like most weapons, are left alone.)
  // Accessories made from a prop (the strap part of Otogi's bag) go with it; parts cut from a body mesh don't.
  const looseParts = [...p.props, ...p.accessories.filter((o) => o.userData.fromProp)];
  const bodyBones = new Set();
  for (const o of meshes) {
    if (o.isSkinnedMesh && !looseParts.includes(o) && !MOUTH.test(o.name) && !o.userData.isOutline) for (const b of bonesUsedBy(o)) bodyBones.add(b);
  }
  const trunk = new Set(); // body bones and everything above them (Bip001, bone_root, ...): every clip moves these
  for (const b of bodyBones) for (let a = b; a && a !== root && !trunk.has(a); a = a.parent) trunk.add(a);
  const already = new Set(p.optional.map((x) => x.mesh));
  for (const o of looseParts) {
    if (already.has(o) || o.userData.alternate) continue;
    const targets = new Set();
    for (const start of o.isSkinnedMesh ? bonesUsedBy(o) : [o]) {
      for (let a = start; a && a !== root && !trunk.has(a); a = a.parent) if (a.name) targets.add(a.name);
    }
    if (!targets.size) continue;
    const used = p.clips.filter((c) => { const n = nodesOf(c); for (const t of targets) if (n.has(t)) return true; return false; }).length;
    if (used > 0 && used < p.clips.length) p.optional.push({ mesh: o, targets });
  }
  p.squash = meshes.map(squashSwitch).filter(Boolean);
  p.switchParts = buildSwitchParts(root, meshes);
  // Cafe clips that belong to a separate cafe body: the game plays them on that "(Cafe)" model, but the main
  // file carries them too, and on the main body they break it (Saori (Dress)'s hips go through her dress).
  // They're dropped here; the "(Cafe)" model has them.
  if (CAFE_CLIPS_ELSEWHERE.has(entry.name)) p.clips = p.clips.filter((c) => !/^Cafe_/i.test(c.name));
  // "Recorded", "Recorded_1", ...: Unity recorder leftovers in some files (Himari (Battle), Takane, Arisu (Battle),
  // ...). They move no bones, only mouth shapes and the mesh node, so as animations they're a frozen rest pose.
  p.clips = p.clips.filter((c) => !/^Recorded(_\d+)?$/i.test(c.name));
  p.switchDefaults = new Map();
  const groups = p.switchParts.map(({ plain, full }) => [...plain.meshes, ...full.meshes]);
  const members = groups.flat();
  for (const group of groups) {
    // Only drive morphs for an unambiguous pair. Other switches keep their existing visibility rules.
    if (group.some((m) => members.indexOf(m) !== members.lastIndexOf(m))) continue;
    for (const mesh of group) {
      if (isCollapseSwitch(mesh)) p.switchDefaults.set(mesh, mesh.morphTargetInfluences[0]);
    }
  }
  // 静止姿态（未播放任何动作）下各网格的世界矩阵：动作互换时把自带枪械挂到手上要用到
  p.restWorld = new Map();
  root.traverse((o) => { if (o.isMesh) p.restWorld.set(o, o.matrixWorld.clone()); });
  return p;
}

// Some clips switch off part of a mesh with a morph target that squashes those triangles into one point
// (weight 1), e.g. Serika (New Year)'s Exs, Hoshino (Swimsuit)'s battle clips, Hatsune Miku's Vital_Retreat.
// Skinning then pulls the point apart again into long shards. Find those triangles once, and while their
// morph is fully on, leave them out of what's drawn (the outline shares the geometry, so it follows).
const squashed = new WeakSet();
function squashSwitch(o) {
  const geo = o.geometry, pos = geo.attributes.position, targets = geo.morphAttributes?.position, idx = geo.index;
  if (!idx || !targets?.length || !o.morphTargetInfluences || MOUTH.test(o.name) || squashed.has(geo)) return null;
  squashed.add(geo);
  const v = new THREE.Vector3(), b = new THREE.Vector3(), sets = [];
  targets.forEach((t, k) => {
    const keys = new Array(pos.count), count = new Map();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(t, i);
      b.fromBufferAttribute(pos, i);
      if (geo.morphTargetsRelative) { if (v.lengthSq() < 1e-12) continue; v.add(b); }
      else if (v.distanceToSquared(b) < 1e-12) continue; // not moved by this morph
      const key = `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
      keys[i] = key;
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    const tris = new Set();
    for (let i = 0; i + 2 < idx.count; i += 3) {
      const key = keys[idx.getX(i)];
      if (key && key === keys[idx.getX(i + 1)] && key === keys[idx.getX(i + 2)] && count.get(key) >= 12) tris.add(i / 3);
    }
    if (tris.size >= 10) sets.push({ k, tris });
  });
  if (!sets.length) return null;
  return { mesh: o, geo, sets, full: idx.array.slice(), cache: new Map(), state: "" };
}
// every frame: rewrite the index without the triangles whose switch is on (only when that changes)
function applySquash(p) {
  for (const s of p?.squash ?? []) {
    const w = s.mesh.morphTargetInfluences;
    let state = "";
    for (const { k } of s.sets) state += w[k] > 0.999 ? "1" : "0";
    if (state === s.state) continue;
    s.state = state;
    let kept = s.cache.get(state);
    if (!kept) {
      const off = s.sets.filter((_, i) => state[i] === "1");
      if (!off.length) kept = s.full;
      else {
        const list = [];
        for (let t = 0; t * 3 < s.full.length; t++) {
          if (!off.some((x) => x.tris.has(t))) list.push(s.full[t * 3], s.full[t * 3 + 1], s.full[t * 3 + 2]);
        }
        kept = new s.full.constructor(list);
      }
      s.cache.set(state, kept);
    }
    s.geo.index.array.set(kept);
    s.geo.index.needsUpdate = true;
    s.geo.setDrawRange(0, kept === s.full ? Infinity : kept.length);
  }
}

// ---------- per-animation body variants ----------
// Arisu (Battle) carries two whole bodies, both tagged "switchN": a plain one (CH0334_Body) and one with her
// battle gear (CH0334_Arms_Body). The game shows the plain body in cafe clips and the geared one in battle
// clips; drawn together they poke through each other. The files don't say which clip uses which, so:
// a switch part with no bones of its own that mostly sits on another switch part is the "plain" variant,
// shown alone in Cafe_* clips, hidden in battle clips (Normal_, Formation_, Exs…), and both are drawn in
// any other clip (e.g. the Carrier clips).
function buildSwitchParts(root, meshes) {
  const isSwitch = (o) => Object.keys(o.userData ?? {}).some((k) => /^switch\d+$/.test(k));
  const parts = [];
  root.traverse((node) => {
    if (!isSwitch(node)) return;
    const own = [];
    node.traverse((o) => { if (o.isSkinnedMesh && !o.userData.isOutline && !o.userData.alternate && !MOUTH.test(o.name)) own.push(o); });
    if (own.length) parts.push({ node, own, meshes: meshes.filter((m) => own.includes(m) || own.includes(m.userData.source)) });
  });
  // only whole-body alternates count: the geared partner must span most of the model's height (Arisu's
  // geared body does; Ibuki's two faces, also switch-marked, don't)
  const heightOf = (list) => {
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (const m of list) {
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
    }
    return box.isEmpty() ? 0 : box.max.y - box.min.y;
  };
  const modelHeight = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).y;
  const pairs = [];
  for (const plain of parts) {
    const mine = new Set(plain.own.flatMap(bonesUsedBy));
    for (const full of parts) {
      if (full === plain) continue;
      if (heightOf(full.own) < 0.6 * modelHeight) continue;
      const theirs = new Set(full.own.flatMap(bonesUsedBy));
      if ([...mine].some((b) => !theirs.has(b))) continue; // plain must use only bones the full one uses
      if (overlapShare(plain.own, full.own) >= 0.6) pairs.push({ plain, full });
    }
  }
  return pairs;
}
// share of a group's vertices (sampled) lying within 3 mm of another group's vertices, in rest pose
function overlapShare(group, others) {
  const CELL = 0.003, v = new THREE.Vector3(), grid = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  for (const m of others) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const k = key(Math.round(v.x / CELL), Math.round(v.y / CELL), Math.round(v.z / CELL));
      let list = grid.get(k);
      if (!list) grid.set(k, (list = []));
      list.push(v.x, v.y, v.z);
    }
  }
  let total = 0, near = 0;
  for (const m of group) {
    const pos = m.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(pos.count / 300));
    for (let i = 0; i < pos.count; i += stride) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      total++;
      const cx = Math.round(v.x / CELL), cy = Math.round(v.y / CELL), cz = Math.round(v.z / CELL);
      let hit = false;
      for (let dx = -1; dx <= 1 && !hit; dx++) for (let dy = -1; dy <= 1 && !hit; dy++) for (let dz = -1; dz <= 1 && !hit; dz++) {
        const list = grid.get(key(cx + dx, cy + dy, cz + dz));
        if (!list) continue;
        for (let q = 0; q < list.length; q += 3) {
          const ex = list[q] - v.x, ey = list[q + 1] - v.y, ez = list[q + 2] - v.z;
          if (ex * ex + ey * ey + ez * ez < CELL * CELL) { hit = true; break; }
        }
      }
      if (hit) near++;
    }
  }
  return total ? near / total : 0;
}
// A hidden alternate is shown while the playing clip drives its morph-target switch (weight 1 = collapsed),
// e.g. Tsukuyo's Victory_*_Random clips, which swap her body for her tree disguise. Outside those clips the
// game never shows it, and its unswitched morph would draw it on top of the model.
function applyAlternates() {
  const alts = model?.alternates ?? [];
  if (!alts.length) return;
  const driven = new Set();
  // with a motion swap the clip drives the other student's meshes, not these
  for (const t of (!swap && action?.getClip().tracks) || []) {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(t.name);
    if (propertyName === "morphTargetInfluences") driven.add(nodeName);
  }
  // (show/hide part tracks, rendererTracks, bind by uuid: Kisaki's Body02)
  for (const m of alts) m.userData.altDriven = driven.has(m.name) || driven.has(m.uuid);
  updateAlternates();
}
// every frame: a driven alternate is drawn only while its switch is on. Collapsed (weight 1), its vertices
// meet in the rest pose but skinning pulls them apart again into shards, so don't draw it at all.
function updateAlternates() {
  for (const m of model?.alternates ?? []) {
    const k = m.userData.collapseMorph ?? (m.userData.collapseMorph = collapsingMorph(m.geometry));
    m.visible = !!m.userData.altDriven && !(k >= 0 && m.morphTargetInfluences?.[k] > 0.999);
  }
}
// A single position morph can be a visibility switch: at weight 1 every vertex coincides.
// Leave expression and shape morphs under their normal animation controls.
function isCollapseSwitch(mesh) {
  const g = mesh.geometry, pos = g.attributes.position, targets = g.morphAttributes.position;
  if (mesh.morphTargetInfluences?.length !== 1 || targets?.length !== 1 || !pos ||
      pos.count < 3 || targets[0].count !== pos.count) return false;
  const span = new THREE.Box3().setFromBufferAttribute(pos).getSize(new THREE.Vector3()).length();
  if (!Number.isFinite(span) || span < 1e-5) return false;
  const limit = 1e-6 * Math.max(1, span);
  const box = new THREE.Box3(), v = new THREE.Vector3(), base = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(targets[0], i);
    if (g.morphTargetsRelative) v.add(base.fromBufferAttribute(pos, i));
    box.expandByPoint(v);
  }
  return box.getSize(v).length() <= limit;
}

function applySwitchParts() {
  const pairs = model?.switchParts ?? [];
  if (!pairs.length) return;
  const setHidden = (part, hide, selected) => {
    for (const m of part.meshes) {
      let hidden = hide;
      if (swap && model.switchDefaults.has(m)) {
        // The borrowed clip drives the donor. Use the source mesh's authored default for
        // unclassified clips, including on accessory geometry split from that mesh.
        const rest = model.switchDefaults.get(m.userData.source ?? m);
        if (rest !== undefined) {
          const weight = selected ? 0 : rest;
          m.morphTargetInfluences[0] = weight;
          hidden = hidden || Math.abs(weight - 1) < 1e-6;
        }
      }
      m.userData.switchHidden = hidden;
      m.visible = !hidden;
    }
  };
  // cafe clips: plain body only; battle clips: geared body only; anything else (e.g. the Carrier clips):
  // both, as their own file draws them
  const name = action ? action.getClip().name : "";
  const cafe = isCafePose(name);
  const battle = /^(Normal|Kneel|Stand|Move|Formation|Exs|Victory|Vital|Tactical)/i.test(name);
  for (const { plain, full } of pairs) { setHidden(plain, battle, cafe); setHidden(full, cafe, battle); }
  step(0);
}
const isBodyBone = (b) => /^Bip001/i.test(b.name) && !/weapon/i.test(b.name);

// Some models carry alternate copies of a body part (Kisaki's Body02 vs Body01, Niko's Hand02 vs Hand01, …).
// The game shows one or the other; the files only mark them with a "switchN" extra and don't say when.
// A switch-marked part that uses no bones of its own and sits on top of another part (>= 80% of its
// vertices within 3 mm of it) is such an alternate, so it's hidden. Returns the hidden meshes.
// "CH0139_Body02" and "CH0139_Body_3" (the loader's de-duplicated primitive) both -> "CH0139_Body"
function stemOf(o) {
  const n = (o.isMesh && o.parent && !o.parent.isBone && o.parent.type === "Group" && o.parent.name ? o.parent.name : o.name);
  return n.replace(/_\d+$/, "").replace(/\d+(?=(?:_Mesh|_Outline)?$)/i, "");
}
function partNumber(o) {
  const n = (o.isMesh && o.parent?.type === "Group" && o.parent.name && !o.parent.isBone ? o.parent.name : o.name).replace(/_\d+$/, "");
  const m = n.match(/(\d+)(?:_Mesh|_Outline)?$/i);
  return m ? Number(m[1]) : 0;
}
function hideAlternateParts(root, meshes) {
  const isSwitch = (o) => Object.keys(o.userData ?? {}).some((k) => /^switch\d+$/.test(k));
  const nodes = [];
  root.traverse((o) => { if (isSwitch(o)) nodes.push(o); });
  const hidden = [];
  const v = new THREE.Vector3();
  const usedBones = (ms) => {
    const set = new Set();
    for (const m of ms) {
      if (!m.isSkinnedMesh) continue;
      const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
      for (let i = 0; i < si.count; i++) {
        for (let c = 0; c < si.itemSize; c++) if (sw.getComponent(i, c) > 0.01) set.add(m.skeleton.bones[si.getComponent(i, c)]);
      }
    }
    return set;
  };
  const CELL = 0.003;
  const key = (x, y, z) => `${Math.round(x / CELL)},${Math.round(y / CELL)},${Math.round(z / CELL)}`;
  for (const node of nodes) {
    const group = [];
    node.traverse((o) => { if (o.isMesh && !MOUTH.test(o.name)) group.push(o); });
    if (!group.length) continue;
    const others = meshes.filter((m) => !group.includes(m) && !MOUTH.test(m.name));
    const mine = usedBones(group), theirs = usedBones(others);
    if ([...mine].some((b) => !theirs.has(b))) continue; // has bones of its own: a real part
    // its twin: same name apart from the number (Body02 ~ Body01, Hand02_Mesh ~ Hand01_Mesh, Face01_Outline ~ Face_Outline)
    // the alternate is the higher-numbered twin (Body02 over Body01, Face01_Outline over Face_Outline)
    const twins = others.filter((m) => stemOf(m) === stemOf(node));
    if (!twins.length || partNumber(node) <= Math.min(...twins.map(partNumber))) continue;
    // spatial hash of the other parts' vertices (cell = 3 mm), to measure real distances below
    const grid = new Map();
    for (const m of twins) {
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        const k = key(v.x, v.y, v.z);
        let list = grid.get(k);
        if (!list) grid.set(k, (list = []));
        list.push(v.x, v.y, v.z);
      }
    }
    let total = 0, near = 0;
    for (const m of group) {
      const pos = m.geometry.attributes.position;
      const stride = Math.max(1, Math.floor(pos.count / 300));
      for (let i = 0; i < pos.count; i += stride) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        total++;
        const cx = Math.round(v.x / CELL), cy = Math.round(v.y / CELL), cz = Math.round(v.z / CELL);
        let hit = false;
        for (let dx = -1; dx <= 1 && !hit; dx++) for (let dy = -1; dy <= 1 && !hit; dy++) for (let dz = -1; dz <= 1 && !hit; dz++) {
          const list = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!list) continue;
          for (let q = 0; q < list.length; q += 3) {
            const ex = list[q] - v.x, ey = list[q + 1] - v.y, ez = list[q + 2] - v.z;
            if (ex * ex + ey * ey + ez * ez < CELL * CELL) { hit = true; break; }
          }
        }
        if (hit) near++;
      }
    }
    if (total && near / total >= 0.8) {
      for (const m of group) { m.visible = false; m.userData.alternate = true; hidden.push(m); }
    }
  }
  // A few models contain a whole second body (Shigure (Hot Spring)'s cut-in body, Tsukuyo's tree disguise).
  // If more than one part carries a face plus hair/body, keep the plain "…_Body" one and hide the rest.
  const partOf = (m) => (m.parent?.type === "Group" && m.parent.name && !m.parent.isBone ? m.parent : m);
  const bodies = new Map();
  for (const m of meshes) {
    if (hidden.includes(m) || MOUTH.test(m.name)) continue;
    const part = partOf(m);
    const list = bodies.get(part) ?? [];
    list.push(m);
    bodies.set(part, list);
  }
  const vertsOf = (ms) => ms.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
  let full = [...bodies].filter(([, ms]) => {
    const mats = ms.map((m) => m.material?.name ?? "");
    return mats.some((n) => /_Face\d*$/i.test(n)) && mats.some((n) => /_(Hair|Body)\d*$/i.test(n));
  });
  // a second *body* is big and spans head to feet; face/hair pieces (e.g. Ibuki's face mesh) are ordinary parts
  const spansBody = (ms) => {
    const names = [...usedBones(ms)].map((b) => b.name);
    return names.some((n) => /head/i.test(n)) && names.some((n) => /foot/i.test(n));
  };
  const biggest = Math.max(0, ...full.map(([, ms]) => vertsOf(ms)));
  full = full.filter(([, ms]) => vertsOf(ms) >= biggest * 0.3 && spansBody(ms));
  if (full.length > 1) {
    const plain = (part) => /_Body$/i.test(stemOf(part)) && !/cut-?in/i.test(part.name);
    const keep = full.find(([part]) => plain(part)) ?? full[0];
    for (const [part, ms] of full) {
      if (part === keep[0]) continue;
      for (const m of ms) { m.visible = false; m.userData.alternate = true; hidden.push(m); }
    }
  }
  return hidden;
}

// Accessories baked into a body mesh (e.g. Shokuhou Misaki's bag): triangles skinned only to bones that
// hang off the model's root instead of the body skeleton. They're split into their own mesh so they can be
// hidden. Returns the new mesh, or null if the mesh has none.
// equipmentOnly (for props): only parts on equipment bones are taken, so a prop that shares a mesh with
// equipment keeps the rest (Ui (Swimsuit)'s mug stays a prop, her suitcase becomes an accessory)
// Extra bones that belong to a student's accessory though their names don't say so: Serina (Christmas)'s
// bell sits in her gift bag but hangs off its own bone_bell, beside bone_gift_bag.
const CAFE_CLIPS_ELSEWHERE = new Set(["Saori (Dress)"]);
const ACCESSORY_BONES = {
  "Serina (Christmas)": /^bone_bell/i,
};
// Students whose accessory pieces are only partly skinned to accessory bones: any piece of geometry that touches
// one goes with the accessory. Hare (Camping)'s shoulder straps are as much on her collarbones and jacket as on
// the strap bones (none of her jacket touches them).
const ACCESSORY_WHOLE_PIECES = new Set(["Hare (Camping)"]);
function splitAccessories(o, equipmentOnly = false, extra = null, wholePieces = false) {
  if (!o.isSkinnedMesh) return null;
  // clothing can also hang off the root (dress panels, coats, scarves, shoes): never treat it as an accessory.
  // bone_Hand_L/R_Acc_01 carry wrist wear (Seia (Swimsuit)'s sleeves, Kasumi's and Ibuki's cuffs). Body and
  // clothing bones can also sit under a node nothing is skinned to, which three.js doesn't make a bone, so the
  // walk up stops there: Hare (Camping)'s jacket hem (Bone_Jumper_*_01 under Bone_Jumper_*_00), Tsukuyo's
  // cardigan, chests and arm twist bones. Jackets worn over the shoulders hang off jacket_Root (Hina, Utaha).
  const CLOTHING = /dress|coat|scarf|shoe|skirt|cloth|cape|ribbon|tail|sleeve|hair|hood|collar|tie|hand_[lr]_acc|jumper|jacket|jaket|jarket|cardigan|shawl|sodetake|swimsuit|breast|twist|bone_hip_/i;
  // equipment worn on the body: bags/backpacks, a back rig like Arisu (Battle)'s gear (wings, cannons),
  // or Himari's wheelchair (bone_wheelchair, bone_wheel_L/R)
  const EQUIPMENT = /gearbody|backpack|bag|jetpack|wheelchair/i;
  // wheels go with the equipment in the same mesh (Himari's wheelchair, Niko (Field)'s trolley bag); anywhere
  // else they belong to the prop they're on (Seia (Swimsuit)'s car, Shiroko (Riding)'s bike, Saya (Casual)'s skateboard)
  const wheeled = bonesUsedBy(o).some((b) => { for (let a = b; a?.isBone; a = a.parent) if (EQUIPMENT.test(a.name) || extra?.test(a.name)) return true; return false; });
  const equipmentBone = (n) => EQUIPMENT.test(n) || !!extra?.test(n) || (wheeled && /wheel/i.test(n));
  const isEquipment = (b) => { for (let a = b; a?.isBone; a = a.parent) if (equipmentBone(a.name)) return true; return false; };
  const onHead = (b) => { for (let a = b; a; a = a.parent) if (/^Bip001_Head$/i.test(a.name)) return true; return false; };
  const detached = o.skeleton.bones.map((b) => {
    if (equipmentOnly) return isEquipment(b);
    for (let a = b; a?.isBone; a = a.parent) {
      if (equipmentBone(a.name)) return true; // first: "wheelchair" contains "hair"
      if (CLOTHING.test(a.name) || /weapon/i.test(a.name)) return false;
      // headgear on the head is handled by splitHeadgear; a branch under a plain node (Haruna (Sportswear)'s
      // Cap_Root, not a bone as nothing is skinned to it) would otherwise look like it hangs off the root
      if (isHeadgearBone(a) && onHead(a)) return false;
      if (/^Bip001/i.test(a.name)) return false;
    }
    return true;
  });
  if (!detached.some(Boolean)) return null;
  const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const onDetached = new Uint8Array(si.count), touches = new Uint8Array(si.count);
  for (let i = 0; i < si.count; i++) {
    let w = 0;
    for (let c = 0; c < si.itemSize; c++) if (detached[si.getComponent(i, c)]) w += sw.getComponent(i, c);
    onDetached[i] = w > 0.999 ? 1 : 0;
    touches[i] = w > 0.001 ? 1 : 0;
  }
  const index = g.index ? Array.from(g.index.array) : Array.from({ length: si.count }, (_, i) => i);
  // Where an accessory meets the body its vertices are blended with body bones (Hare (Camping)'s backpack
  // straps over her shoulders), so they'd stay behind. Take whole pieces of geometry (islands, joined across
  // UV seams) that are mostly on accessory bones.
  if (!equipmentOnly) growToIslands(index, g.attributes.position, onDetached, wholePieces ? touches : null);
  const keep = [], take = [];
  for (let t = 0; t + 2 < index.length; t += 3) {
    const tri = [index[t], index[t + 1], index[t + 2]];
    (tri.every((v) => onDetached[v]) ? take : keep).push(...tri);
  }
  if (!take.length) return null; // nothing to split
  if (!keep.length) {
    // the whole mesh is detached: a separate piece of equipment (Himari (Battle)'s wheelchair) becomes an
    // accessory as it is; anything else (weapons, props on their own bones) stays as it was
    const used = new Set();
    for (let i = 0; i < si.count; i++) for (let c = 0; c < si.itemSize; c++) if (sw.getComponent(i, c) > 0) used.add(si.getComponent(i, c));
    if (![...used].some((j) => isEquipment(o.skeleton.bones[j]))) return null;
    o.userData.accessory = true;
    return o;
  }
  const mesh = splitOff(o, take, keep, "_accessory");
  mesh.userData.accessory = true;
  return mesh;
}
// Marks every vertex of an island (triangles joined by shared vertices or by identical positions, i.e. across
// UV seams) when at least half its vertices are marked, or, given `touch`, when any vertex is touched.
function growToIslands(index, pos, mark, touch = null) {
  const n = pos.count, parent = new Int32Array(n).map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  for (let t = 0; t + 2 < index.length; t += 3) { join(index[t], index[t + 1]); join(index[t + 1], index[t + 2]); }
  const at = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    if (at.has(k)) join(i, at.get(k)); else at.set(k, i);
  }
  const total = new Map(), marked = new Map(), touched = new Set();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    total.set(r, (total.get(r) ?? 0) + 1);
    if (mark[i]) marked.set(r, (marked.get(r) ?? 0) + 1);
    if (touch?.[i]) touched.add(r);
  }
  for (let i = 0; i < n; i++) { const r = find(i); if ((marked.get(r) ?? 0) * 2 >= total.get(r) || touched.has(r)) mark[i] = 1; }
}
// A new skinned mesh drawing the triangles `take` of o (o keeps `keep`), on the same skeleton. It shares the
// morph weights, so clips that switch the source mesh off (weight 1 = collapsed) switch this too.
function splitOff(o, take, keep, suffix) {
  const g = o.geometry;
  const part = new THREE.BufferGeometry();
  for (const [k, v] of Object.entries(g.attributes)) part.setAttribute(k, v);
  part.morphAttributes = g.morphAttributes;
  part.morphTargetsRelative = g.morphTargetsRelative;
  part.setIndex(take);
  g.setIndex(keep);
  const mesh = new THREE.SkinnedMesh(part, o.material);
  mesh.name = o.name + suffix;
  mesh.bind(o.skeleton, o.bindMatrix);
  mesh.bindMode = o.bindMode;
  mesh.position.copy(o.position); mesh.quaternion.copy(o.quaternion); mesh.scale.copy(o.scale);
  if (o.morphTargetInfluences) { mesh.morphTargetInfluences = o.morphTargetInfluences; mesh.morphTargetDictionary = o.morphTargetDictionary; }
  mesh.userData.source = o;
  o.parent.add(mesh);
  return mesh;
}

// Headgear (the Headgear selector): hats, helmets, masks, glasses, goggles, headphones worn on the head. In the game
// files each is a separate piece of geometry rigged to its own bone under the head (bone_hat, bone_Mask,
// bone_glasses, bone_chinstrap, ...), usually inside the body mesh. A piece is cut out when its vertices largely
// follow those bones; pieces blended into hair or clothes (hoods, Atsuko's hat, Konoka's chin mask) stay.
// Some bones are misspelled in the game files: galasses (Kisaki (Swimsuit)), galsses (Ayane), Sunglas (Hoshino
// (Swimsuit)).
const HEADGEAR_WORD = /^(?:mask|helmet|hat|cap|suncap|ushanka|goggles?|swimminggoggle|glass(?:es)?|galasses|galsses|sunglass(?:es)?|sunglas|headglass|hmd|headphones?|headset|earmuffs?|visor|chinstrap)$/;
// headgear that stays: hats whose removal leaves a hole in the head (the scalp isn't modelled under them) or
// cut-off hair, and pieces only partly separate (most of Aoba's cap and Konoka's mask are blended into the hair)
const HEADGEAR_KEEP = {
  "Aoba": /cap/i,
  "Iroha": /hat/i,
  "Konoka": /mask/i,
  "Makoto": /hat/i,
  "Saki (Swimsuit)": /hat/i,
  "Saori": /head_hat/i, // her mask still comes off
  "Serina (Christmas)": /hat/i,
};
function isHeadgearBone(b) {
  return b.name.toLowerCase().split(/[_\s\d.]+/).some((w) => HEADGEAR_WORD.test(w));
}
function splitHeadgear(o, keepBones = null, wholeOnly = false) {
  if (!o.isSkinnedMesh || !o.geometry.attributes.skinIndex) return null;
  const sel = o.skeleton.bones.map((b) => {
    let hg = false;
    // not only bones: a branch's top node is a plain node when no mesh is skinned to it (Eimi (Battle)'s
    // bone_headglass_root)
    for (let a = b; a; a = a.parent) {
      if (isHeadgearBone(a) && !keepBones?.test(a.name)) hg = true;
      if (/^Bip001_Head$/i.test(a.name)) return hg; // worn on the head
    }
    return false;
  });
  if (!sel.some(Boolean)) return null;
  const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, pos = g.attributes.position, n = si.count;
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) for (let c = 0; c < si.itemSize; c++) if (sel[si.getComponent(i, c)]) w[i] += sw.getComponent(i, c);
  // connected pieces: vertices joined by triangles, or at the same spot (UV seams split vertices)
  const up = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x) => { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) up[a] = b; };
  const at = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
    const j = at.get(k);
    if (j === undefined) at.set(k, i); else join(i, j);
  }
  const index = g.index ? g.index.array : Uint32Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t + 2 < index.length; t += 3) { join(index[t], index[t + 1]); join(index[t], index[t + 2]); }
  const sum = new Map(), cnt = new Map();
  for (const v of index) { const r = find(v); sum.set(r, (sum.get(r) ?? 0) + w[v]); cnt.set(r, (cnt.get(r) ?? 0) + 1); }
  const keep = [], take = [];
  for (let t = 0; t + 2 < index.length; t += 3) {
    const r = find(index[t]);
    // 0.35, not 0.5: straps and frames are often blended half into the head (Eimi (Swimsuit)'s goggle strap,
    // Saori's and Meru's mask edges)
    (sum.get(r) / cnt.get(r) >= 0.35 ? take : keep).push(index[t], index[t + 1], index[t + 2]);
  }
  if (!take.length || (wholeOnly && keep.length)) return null;
  if (!keep.length) { o.userData.headgear = true; return o; } // a separate mesh (Karin (Bunny Girl)'s glasses)
  const mesh = splitOff(o, take, keep, "_headgear");
  mesh.userData.headgear = true;
  return mesh;
}
const clipNodes = new WeakMap();
function nodesOf(clip) {
  let set = clipNodes.get(clip);
  if (!set) {
    set = new Set(clip.tracks.map((t) => THREE.PropertyBinding.parseTrackName(t.name).nodeName));
    clipNodes.set(clip, set);
  }
  return set;
}
// A furniture clip has a translated name in the player and a temporary one
// in the preview grid. Use the active timeline, not the UI label or the
// furniture's visibility. Victory and field timelines also use this player.
function isCafePose(name = "") {
  return name === DANCE_NAME || /(?:^|_)Cafe(?:_|$)/i.test(name) ||
    (cafe?.clipName === name && cafe.it.kind !== "victory" && cafe.it.kind !== "field");
}

// Props option: "all", "noacc" (hide accessories like bags), "none" (also hide weapons/held props).
function applyOptionalProps() {
  const d = driver();
  if (!d) return;
  const clip = action?.getClip(), mode = propsMode();
  const showHand = !!clip && mode !== "none" && !isCafePose(clip.name);
  syncOwnWeaponClones(showHand);
  const borrowing = !!gunBorrow && document.body.classList.contains("lab");
  for (const o of gunDonorClones) o.visible = borrowing && showHand;
  const replaced = showHand && (ownWeaponClones.some(o => o.visible) || borrowing);
  propsFor(d, model, swap, mode, clip, replaced);
  if (clip?.name === DANCE_NAME) {
    // The dance has no prop tracks. Some files show all held props at rest.
    for (const o of d.props) o.visible = false;
    hideOwnWeapons();
  } else if (borrowing && (gunBorrow === "off" || gunDonorClones.length)) hideOwnWeapons();
  applyHeadgear();
}
// d = the puppet playing the clip, model = the one shown (the same without a swap)
function propsFor(d, model, swap, mode, clip, replaced = false) {
  const nodes = clip ? nodesOf(clip) : new Set();
  const optional = new Set(d.optional.map((x) => x.mesh));
  const unused = new Set(); // optional parts the playing clip doesn't move
  for (const o of d.props) if (!optional.has(o)) o.visible = mode !== "none" && !o.userData.switchHidden;
  for (const { mesh, targets } of d.optional) {
    const allowed = (!swap || d.props.includes(mesh)) && !(mode === "none" && d.props.includes(mesh));
    let hit = false;
    for (const n of targets) if (nodes.has(n)) { hit = true; break; }
    if (!hit) unused.add(mesh);
    mesh.visible = allowed && hit && !mesh.userData.switchHidden;
  }
  // 动作互换时隐藏动作来源的武器：模型自带的枪要么留在手上、要么被隐藏/换成别人的，避免同时出现两把枪
  if (swap) for (const o of d.props) if (looksLikeWeapon(o)) o.visible = false;
  // 主角的手持副本不应改变其他参与者或家具互动中的剧情道具。
  if (swap && replaced) for (const o of d.props) if (/skill.?prop/i.test(o.name || "")) o.visible = false;
  // the other student's motion can't hold the model's props, so prop-made accessories go with them;
  // the motion student's own prop-made accessories (Serina (Christmas)'s gift bag) come with its props
  for (const o of model.accessories) o.visible = mode === "all" && !o.userData.switchHidden && !(swap && o.userData.fromProp) && !unused.has(o);
  if (swap) for (const o of swap.donor.accessories) o.visible = mode === "all" && !!o.userData.fromProp && !o.userData.switchHidden && !unused.has(o);
}

// Eye bones (eyelids, eye shapes): their movement is mapped through head space and scaled by eye size.
const EYE_BONE = /^(?:bip001)?(?:eye[lr][12]?|boneeyed[lr](?:01|02)?)$/;
const normName = (n) => n.toLowerCase().replace(/[^a-z0-9]/g, "");
function eyeSize(p, side) {
  const inv = p.rest.get(p.head).w.clone().invert();
  const box = new THREE.Box3();
  for (const [name, b] of p.bones) {
    const n = normName(name);
    if (EYE_BONE.test(n) && new RegExp(`eyed?${side}`).test(n)) box.expandByPoint(p.rest.get(b).wp.clone().applyMatrix4(inv));
  }
  return box.isEmpty() ? null : box.getSize(new THREE.Vector3());
}

function toonFor(src, unlit) {
  const t = new (unlit ? THREE.MeshBasicMaterial : THREE.MeshToonMaterial)({
    map: src.map ?? null,
    color: src.color?.clone() ?? new THREE.Color(1, 1, 1),
    ...(unlit ? {} : { gradientMap }),
    side: src.side, transparent: src.transparent, alphaTest: src.alphaTest, depthWrite: src.depthWrite,
  });
  t.name = src.name;
  return t;
}

// Bones that actually move a skinned mesh's vertices.
function bonesUsedBy(m) {
  const set = new Set();
  const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
  if (!si || !sw) return [];
  for (let i = 0; i < si.count; i++) {
    for (let c = 0; c < si.itemSize; c++) if (sw.getComponent(i, c) > 0.01) set.add(m.skeleton.bones[si.getComponent(i, c)]);
  }
  return [...set];
}

// The game "hides" props in some clips by shrinking their bones to ~0 (e.g. Saten Ruiko's bat, phone and
// bread in her cafe animations). The mesh collapses to a point, but our outlines are pushed out by a fixed
// number of screen pixels, so a collapsed part still drew a small dark ring. Hide those outlines.
function hideCollapsedOutlines(p) {
  const show = $("outline").checked;
  for (const l of p.outlines) {
    const bones = l.userData.bones;
    if (!bones?.length) continue;
    let collapsed = bones.every((b) => b.matrixWorld.getMaxScaleOnAxis() < 0.05 * (b.userData.restScale || 1));
    const k = l.userData.collapseMorph;
    if (k >= 0 && l.morphTargetInfluences?.[k] > 0.999) collapsed = true;
    l.visible = show && !collapsed;
  }
}

// index of a morph target that squashes the whole mesh to a point (a show/hide switch), or -1
function collapsingMorph(geo) {
  const pos = geo.attributes.position, targets = geo.morphAttributes?.position;
  if (!targets) return -1;
  const box = new THREE.Box3(), v = new THREE.Vector3(), d = new THREE.Vector3();
  for (let k = 0; k < targets.length; k++) {
    box.makeEmpty();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(targets[k], i);
      if (geo.morphTargetsRelative) v.add(d.fromBufferAttribute(pos, i));
      box.expandByPoint(v);
    }
    if (box.getSize(v).length() < 0.002) return k;
  }
  return -1;
}

function addOutline(o, src, mxPart) {
  let line;
  if (o.isSkinnedMesh) {
    line = new THREE.SkinnedMesh(o.geometry, outlineMaterial);
    line.bind(o.skeleton, o.bindMatrix);
    line.bindMode = o.bindMode;
  } else {
    line = new THREE.Mesh(o.geometry, outlineMaterial);
  }
  if (o.morphTargetInfluences) line.morphTargetInfluences = o.morphTargetInfluences;
  line.userData.isOutline = true;
  // bones this part is skinned to, with their rest scale (see hideCollapsedOutlines)
  line.userData.bones = o.isSkinnedMesh ? bonesUsedBy(o) : [];
  for (const b of line.userData.bones) if (b.userData.restScale == null) b.userData.restScale = b.matrixWorld.getMaxScaleOnAxis();
  line.userData.collapseMorph = collapsingMorph(o.geometry);
  line.userData.stdMat = outlineMaterial;
  line.userData.mxMat = createMxOutlineMaterial(o, src, mxPart);
  line.frustumCulled = false;
  o.add(line);
  return line;
}

function disposePuppet(p) {
  if (!p) return;
  p.mixer.stopAllAction();
  p.mixer.uncacheRoot(p.root);
  p.root.removeFromParent();
  const mats = new Set(), texs = new Set(), skeletons = new Set();
  p.root.traverse((o) => {
    if (o.isSkinnedMesh && !o.userData.borrowed && o.skeleton) skeletons.add(o.skeleton);
    if (o.geometry && !o.userData.isOutline && !o.userData.borrowed) o.geometry.dispose();
    for (const m of [o.material, o.userData.origMat, o.userData.toonMat, o.userData.mxMat].flat()) {
      if (!m || m === outlineMaterial) continue;
      mats.add(m);
      if (!o.userData.borrowed) for (const v of Object.values(m)) if (v?.isTexture) texs.add(v);
    }
  });
  skeletons.forEach(s => s.dispose());
  mats.forEach((m) => m.dispose());
  texs.forEach((t) => t !== gradientMap && !isSharedMxTexture(t) && t.dispose());
}

// ---------- motion swap: the donor plays its own animation; its pose is copied onto the model ----------
// Rotations are transferred in world space relative to each skeleton's rest pose, so differing bone
// orientations and proportions both work. The donor's props (weapons etc.) are shown in place of the
// model's, and the model's mouth plays the donor's mouth timing using the donor's mouth textures.
const isUnder = (o, anc) => { for (let a = o.parent; a; a = a.parent) if (a === anc) return true; return false; };
// Maps a local offset in the donor bone's parent space into the model bone's parent space, via a
// reference bone (hips or head) and a scale between the two skeletons.
function positionBasis(tr, sr, tRefW, sRefW, scale) {
  const m = tr.pw.clone().invert()
    .multiply(tRefW)
    .multiply(new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z))
    .multiply(sRefW.clone().invert())
    .multiply(sr.pw);
  return new THREE.Matrix3().setFromMatrix4(m);
}

// Some actors enter or leave by collapsing their entire body while a separate prop stays on stage.
// Require a single tagged group containing the face and body. A live face or a second costume
// outside that group means we can't infer that the actor left (Miku's retreat, Tsukuyo's tree).
function actorExitParts(donor) {
  const parts = donor.toonables.filter((m) => !MOUTH.test(m.name) && !donor.haloMeshes.includes(m)
    && !donor.props.includes(m) && !m.userData.fromProp && !m.userData.source);
  const body = parts.find((m) => /_Body\d*$/i.test(m.userData.origMat.name));
  if (!body || !parts.some((m) => /_Face\d*$/i.test(m.userData.origMat.name))) return [];
  let group = body;
  while (group && !Object.keys(group.userData).some((k) => /^switch\d+$/.test(k) && group.userData[k] === true)) group = group.parent;
  if (!group || !parts.every((m) => (m === group || isUnder(m, group)) && isCollapseSwitch(m))) return [];
  const joints = new Set(bonesUsedBy(body).map((b) => normName(b.name)));
  return ["pelvis", "lhand", "rhand", "lfoot", "rfoot"].every((n) => joints.has("bip001" + n)) ? parts : [];
}

// Only follow an authored change of state in this clip. A default hidden mesh or a static
// outfit switch does not tell us to hide the student borrowing the motion.
function drivesActorExit(clip, parts) {
  const switched = new Set();
  for (const track of clip.tracks) {
    if (!track.name.endsWith(".morphTargetInfluences")) continue;
    const { nodeName } = THREE.PropertyBinding.parseTrackName(track.name);
    if (!parts.some((m) => m.name === nodeName)) continue;
    const sample = track.createInterpolant();
    let open = false, closed = false;
    for (const t of track.times) {
      const w = sample.evaluate(t)[0];
      open = open || w <= 0.001;
      closed = closed || w >= 0.999999;
      if (open && closed) { switched.add(nodeName); break; }
    }
  }
  return parts.every((m) => switched.has(m.name));
}

function setActorOffstage(exit, offstage) {
  if (!exit || exit.offstage === offstage) return;
  exit.offstage = offstage;
  // Keep ordinary visibility rules (selected outfit, mouth and outline) independent of the cue.
  for (const [mesh, mask] of exit.layers) mesh.layers.mask = offstage ? 0 : mask;
}

// Only chains attached directly to the head or trunk. Hair tails, earrings and prop bones
// can have similar names but should still follow the normal swap rules.
const EAR_JOINT = /^bone(?:(?:cat|mouse|bunny|rabbit)?ear[lr]\d*|[lr]ear\d*|(?:bunny|rabbit)ear)$/;
const TAIL_JOINT = /^(?:bone(?:hip|bunny)?tail|bip001tail|tailbone)(?:[lr]?\d*|end)$/;
function isEarOrTail(bone, model) {
  const name = normName(bone.name);
  const chain = EAR_JOINT.test(name) ? EAR_JOINT : TAIL_JOINT;
  if (!chain.test(name)) return false;
  let anchor = bone.parent;
  while (anchor?.isBone && chain.test(normName(anchor.name))) anchor = anchor.parent;
  if (!anchor?.isBone) return false;
  return chain === EAR_JOINT ? anchor === model.head : anchor === model.hips || /^bip001spine\d*$/.test(normName(anchor.name));
}

function bindSwap(model, donor) {
  const ratio = model.height / donor.height;
  const headW = [model.head && model.rest.get(model.head).w, donor.head && donor.rest.get(donor.head).w];
  const hipsW = [model.hips && model.rest.get(model.hips).w, donor.hips && donor.rest.get(donor.hips).w];
  const eyeRatio = {};
  for (const side of ["l", "r"]) {
    const a = model.head && eyeSize(model, side), b = donor.head && eyeSize(donor, side);
    eyeRatio[side] = new THREE.Vector3(1, 1, 1);
    if (a && b) for (const k of ["x", "y", "z"]) eyeRatio[side][k] = b[k] > 1e-5 ? THREE.MathUtils.clamp(a[k] / b[k], 0.25, 4) : 1;
  }
  const order = [];
  model.root.traverse((o) => {
    if (model.bones.get(o.name) !== o) return;
    const src = donor.bones.get(o.name);
    if (!src) { order.push({ t: o, src: null }); return; }
    const tr = model.rest.get(o), sr = donor.rest.get(src);
    const entry = { t: o, src, tr, sr, delta: sr.wq.clone().invert().multiply(tr.wq) }; // inv(srcRestW) * tgtRestW
    const eye = EYE_BONE.test(normName(o.name)) && model.head && donor.head;
    // Copy the shared motion root before solving the pelvis in world space.
    // Otherwise the model's idle holds e.g. Ichika's coat at the origin as
    // the pelvis moves to the sofa. Both solves are absolute, so the pelvis
    // doesn't receive the same displacement twice.
    if ((o === model.hips && donor.hips) ||
        (o.name === "Bip001" && o === model.hips?.parent && src === donor.hips?.parent)) entry.mode = "hips";
    else if (eye) entry.basis = positionBasis(tr, sr, headW[0], headW[1], eyeRatio[/eyed?l/.test(normName(o.name)) ? "l" : "r"]);
    else if (model.hips && donor.hips && isUnder(o, model.hips) && isUnder(src, donor.hips))
      entry.basis = positionBasis(tr, sr, hipsW[0], hipsW[1], new THREE.Vector3(ratio, ratio, ratio));
    order.push(entry);
  });

  const idle = idleClip(model.clips) ?? model.clips[0];
  const sharedTraits = order.filter((m) => m.src && idle && nodesOf(idle).has(m.t.name) && isEarOrTail(m.t, model));

  // Props: hide the model's, show only the donor's props (the donor's body stays hidden).
  for (const o of model.props) o.visible = false;
  donor.root.traverse((o) => { if (o.isMesh && !o.userData.isOutline) o.visible = false; });
  for (const o of donor.props) o.visible = true;
  scene.add(donor.root);

  // Mouths: one copy of the model's mouth quad per donor mouth shape, textured with the donor's texture.
  const mouths = [];
  const quad = model.mouths.values().next().value;
  if (quad && donor.mouths.size) {
    for (const o of model.mouths.values()) o.visible = false;
    for (const [, o] of model.mouthExtras ?? []) o.visible = false;
    for (const [code, dm] of donor.mouths) {
      const orig = quad.userData.origMat.clone();
      orig.map = dm.userData.origMat.map;
      const toon = quad.userData.toonMat.clone();
      toon.map = dm.userData.origMat.map;
      const mx = createMxMaterial(orig, "eyemouth");
      const mesh = new THREE.SkinnedMesh(quad.geometry, orig);
      mesh.bind(quad.skeleton, quad.bindMatrix);
      mesh.bindMode = quad.bindMode;
      mesh.position.copy(quad.position); mesh.quaternion.copy(quad.quaternion); mesh.scale.copy(quad.scale);
      mesh.morphTargetDictionary = quad.morphTargetDictionary;
      mesh.morphTargetInfluences = [1];
      mesh.name = "borrowed_Mouth_" + code;
      mesh.renderOrder = 1; // drawn after the face it lies on (see makePuppet)
      mesh.frustumCulled = false;
      mesh.userData = { borrowed: true, origMat: orig, toonMat: toon, mxMat: mx };
      quad.parent.add(mesh);
      mouths.push({ mesh, src: dm, code });
    }
  }
  const lids = buildLids(model, donor);
  const parts = actorExitParts(donor);
  let exit = null;
  if (parts.length) {
    const layers = new Map();
    for (const mesh of [...model.toonables, ...mouths.map((m) => m.mesh)]) {
      if (model.haloMeshes.includes(mesh) || model.props.includes(mesh)) continue;
      layers.set(mesh, mesh.layers.mask);
      for (const line of mesh.children) if (line.userData.isOutline) layers.set(line, line.layers.mask);
    }
    exit = { parts, layers, clip: null, driven: false, offstage: false };
  }
  return { donor, ratio, order, idle, idleClip: null, sharedTraits, mouths, lids, exit };
}

// Keep the model's idle for unmatched bones, and for shared ear/tail joints that this
// particular donor clip doesn't key. Even a single authored hold belongs to the donor.
function setSwapIdle(model, swap, clip) {
  if (!swap.idle) return;
  const driven = clip && nodesOf(clip);
  let changed = !swap.idleClip;
  for (const m of swap.sharedTraits) {
    const ownIdle = !!clip && !driven.has(m.src.name);
    if (ownIdle !== m.ownIdle) changed = true;
    m.ownIdle = ownIdle;
  }
  if (!changed) return;
  let time = 0;
  if (swap.idleClip) {
    time = model.mixer.existingAction(swap.idleClip).time;
    model.mixer.uncacheClip(swap.idleClip);
  }
  // A previous donor clip may have posed channels the model's idle never writes.
  for (const m of swap.sharedTraits) if (m.ownIdle) {
    m.t.position.copy(m.tr.p); m.t.quaternion.copy(m.tr.q); m.t.scale.copy(m.tr.s);
  }
  const matched = new Set(swap.order.filter((m) => m.src && !m.ownIdle).map((m) => m.t.name));
  const tracks = swap.idle.tracks.filter((t) => {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(t.name);
    return propertyName !== "morphTargetInfluences" && !matched.has(nodeName);
  });
  swap.idleClip = new THREE.AnimationClip("__idle", swap.idle.duration, tracks);
  model.mixer.clipAction(swap.idleClip).play().time = time;
}

// ---------- eyelids ----------
// Students' face rigs differ: some (e.g. Hoshino) close an eye by moving/rotating only the main lid bones,
// others also animate the lid's corner child bones. When the two rigs differ, each eye is mapped by how
// *closed* it is rather than by raw bone offsets:
//  - closure is measured on the actual eyelid vertices (how far they move toward closed, in head space);
//  - an eye = upper lid group (eye_X + corners) and lower lid group (bone_eye_D_X + corners);
//  - the donor's current closure is a fraction of its own most-closed pose (from its own clips), and the
//    model's lid bones are blended toward the model's own most-closed pose by the same amount, keeping
//    the donor's balance between upper and lower lid (so winks and smiling eyes still meet in the middle).
const EYES = [["Bip001_eye_L", "Bip001_bone_eye_D_L"], ["Bip001_eye_R", "Bip001_bone_eye_D_R"]];
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1), _lv = new THREE.Vector3();

// one lid group: bone + its child bones, with eyelid vertex samples and a closure function
function lidGroup(p, name, dir) {
  const bone = p.bones.get(name);
  if (!bone || !bone.parent?.isBone) return null;
  const head = bone.parent;
  const group = [bone, ...bone.children.filter((c) => c.isBone)];
  const headInv = p.rest.get(head).w.clone().invert();
  const restInv = group.map((b) => headInv.clone().multiply(p.rest.get(b).w).invert());
  const dirH = new THREE.Vector3(0, 1, 0).applyQuaternion(p.rest.get(head).wq.clone().invert()).multiplyScalar(dir);
  const samples = [];
  p.root.traverse((o) => {
    if (!o.isSkinnedMesh || o.userData.isOutline) return;
    const idx = group.map((b) => o.skeleton.bones.indexOf(b));
    if (idx.every((i) => i < 0)) return;
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    for (let i = 0; i < si.count; i++) {
      const ws = new Array(group.length).fill(0);
      let tot = 0;
      for (let c = 0; c < si.itemSize; c++) {
        const g = idx.indexOf(si.getComponent(i, c));
        if (g >= 0) { const w = sw.getComponent(i, c); ws[g] += w; tot += w; }
      }
      if (tot < 0.3) continue;
      _lv.fromBufferAttribute(o.geometry.attributes.position, i);
      o.applyBoneTransform(i, _lv); // rest pose == bind pose at load time
      samples.push({ v0: _lv.clone().applyMatrix4(o.matrixWorld).applyMatrix4(headInv), ws, tot });
    }
  });
  if (!samples.length) return null;
  samples.sort((a, b) => b.tot - a.tot);
  samples.length = Math.min(samples.length, 48);
  const cur = group.map(() => new THREE.Matrix4());
  const closure = (locals) => {
    cur[0].compose(locals[0].p, locals[0].q, _one);
    for (let k = 1; k < group.length; k++) cur[k].multiplyMatrices(cur[0], _m.compose(locals[k].p, locals[k].q, _one));
    let sum = 0;
    for (const { v0, ws } of samples) {
      for (let g = 0; g < group.length; g++) {
        if (!ws[g]) continue;
        sum += ws[g] * _lv.copy(v0).applyMatrix4(_m2.multiplyMatrices(cur[g], restInv[g])).sub(v0).dot(dirH);
      }
    }
    return sum / samples.length;
  };
  const rest = group.map((b) => ({ p: p.rest.get(b).p.clone(), q: p.rest.get(b).q.clone() }));
  return { group, rest, closure, current: () => closure(group.map((b) => ({ p: b.position, q: b.quaternion }))) };
}

// an eye (upper + lower lid) and its most-closed pose in this student's own clips
function eyeRig(p, [upperName, lowerName]) {
  const up = lidGroup(p, upperName, -1), lo = lidGroup(p, lowerName, 1);
  if (!up || !lo) return null;
  const groups = [up, lo];
  const peaks = []; // most-closed moment of each clip
  let kidsMove = false;
  for (const clip of p.clips) {
    let best = null;
    const evals = groups.map((g) => g.group.map((b) => ({
      p: clip.tracks.find((t) => t.name === `${b.name}.position`)?.createInterpolant(),
      q: clip.tracks.find((t) => t.name === `${b.name}.quaternion`)?.createInterpolant(),
    })));
    const times = new Set();
    for (const g of groups) for (const b of g.group) for (const t of clip.tracks) if (t.name.startsWith(b.name + ".")) t.times.forEach((x) => times.add(x));
    for (const time of times) {
      const locals = groups.map((g, gi) => g.group.map((b, k) => {
        const e = evals[gi][k];
        return {
          p: e.p ? new THREE.Vector3().fromArray(e.p.evaluate(time)) : g.rest[k].p.clone(),
          q: e.q ? new THREE.Quaternion().fromArray(e.q.evaluate(time)).normalize() : g.rest[k].q.clone(),
        };
      }));
      // do the upper lid's corner bones ever move on their own? (rig style)
      if (!kidsMove) kidsMove = locals[0].slice(1).some((l, k) => l.p.distanceTo(up.rest[k + 1].p) > 1e-4 || Math.abs(l.q.dot(up.rest[k + 1].q)) < 0.9999);
      const cu = up.closure(locals[0]), cl = lo.closure(locals[1]);
      if (!best || cu + cl > best.cu + best.cl) best = { cu, cl, locals };
    }
    if (best) peaks.push(best);
  }
  // reference "closed eye": the median of the clips' peaks (single extremes overshoot; blinks, winks and
  // smiling eyes typically land around the median)
  const top = Math.max(0, ...peaks.map((b) => b.cu + b.cl));
  if (top < 1e-4) return null;
  const real = peaks.filter((b) => b.cu + b.cl > top * 0.4).sort((a, b) => a.cu + a.cl - (b.cu + b.cl));
  const best = real[Math.floor(real.length / 2)];
  return { up, lo, closed: best.locals, cu: Math.max(best.cu, 1e-4), cl: Math.max(best.cl, 1e-4), kidsMove };
}

function buildLids(model, donor) {
  const eyes = [];
  for (const names of EYES) {
    const t = eyeRig(model, names), d = eyeRig(donor, names);
    if (!t || !d || t.kidsMove === d.kidsMove) continue; // same style of rig: the direct transfer is best
    eyes.push({ t, d });
  }
  return eyes;
}

function applyLids(swap) {
  for (const { t, d } of swap.lids) {
    const u = d.up.current(), l = d.lo.current();
    // overall closure of the donor's eye; visibly shut eyes measure ~0.8-0.9 of the reference, so a small
    // gain makes them read as fully shut on the model too
    const F = Math.min(1.1, ((u + l) / (d.cu + d.cl)) * 1.15);
    const ru = u / d.cu, rl = l / d.cl;          // per-lid closure relative to the donor's closed pose
    const denom = ru * t.cu + rl * t.cl;
    const k = Math.abs(denom) > 1e-6 ? (F * (t.cu + t.cl)) / denom : 0;
    const cap = 1.15;
    let fu = THREE.MathUtils.clamp(ru * k, -0.3, cap), fl = THREE.MathUtils.clamp(rl * k, -0.3, cap);
    // if one lid hit its limit, let the other one make up the rest so the eye still closes as much
    const missing = F * (t.cu + t.cl) - (fu * t.cu + fl * t.cl);
    if (missing > 0) {
      if (fl >= cap) fu = Math.min(cap, fu + missing / t.cu);
      else if (fu >= cap) fl = Math.min(cap, fl + missing / t.cl);
    }
    [[t.up, t.closed[0], fu], [t.lo, t.closed[1], fl]].forEach(([g, closed, f]) => {
      g.group.forEach((b, i) => {
        b.position.lerpVectors(g.rest[i].p, closed[i].p, f);
        b.quaternion.slerpQuaternions(g.rest[i].q, closed[i].q, Math.max(0, f));
      });
    });
  }
}

function unbindSwap(model, swap) {
  if (!swap) return;
  setActorOffstage(swap.exit, false);
  for (const [mesh, weight] of model.switchDefaults) mesh.morphTargetInfluences[0] = weight;
  for (const { obj, parent } of swap.donor.haloRoots) if (obj.parent !== parent) parent.add(obj);
  headgearFor(model, swap, "model");
  if (swap.idleClip) { model.mixer.uncacheAction(swap.idleClip); model.mixer.uncacheClip(swap.idleClip); }
  for (const { mesh } of swap.mouths) {
    mesh.removeFromParent();
    mesh.userData.origMat.dispose();
    mesh.userData.toonMat.dispose();
    mesh.userData.mxMat?.dispose();
  }
  for (const o of model.props) o.visible = true;
  for (const o of model.mouths.values()) o.visible = true;
  for (const [, o] of model.mouthExtras ?? []) o.visible = true;
  // put every bone back to rest so nothing the donor moved sticks once the model's own clips run
  for (const [bone, r] of model.rest) { bone.position.copy(r.p); bone.quaternion.copy(r.q); bone.scale.copy(r.s); }
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3();
function applySwap(model, swap, clip, time = 0) {
  const { donor, ratio, order } = swap;
  const exit = swap.exit;
  if (exit) {
    if (exit.clip !== clip) {
      exit.clip = clip;
      exit.driven = !!clip && drivesActorExit(clip, exit.parts);
    }
    setActorOffstage(exit, exit.driven && exit.parts.every((m) => m.morphTargetInfluences[0] >= 0.999999));
  }
  donor.root.updateMatrixWorld(true);
  model.root.updateMatrixWorld(true);
  // accumulated local-scale change (current ÷ rest) up a node's ancestor chain, cached for this frame.
  // Some rigs hide a vehicle by scaling an ancestor to ~0.0001 and scaling the character root up by
  // 100–10000 to compensate; copying the raw local scale onto another student would blow the model up,
  // so scales are compared in world space (the product up the chain).
  const AX = ["x", "y", "z"];
  const dScale = new Map(), mScale = new Map();
  const chainRatio = (cache, bone) => {
    if (!bone) return [1, 1, 1];
    const hit = cache.get(bone);
    if (hit) return hit;
    const p = chainRatio(cache, bone.parent);
    const rs = bone.userData.restScale;
    const r = [p[0], p[1], p[2]];
    if (rs) for (let k = 0; k < 3; k++) if (Math.abs(rs[AX[k]]) > 1e-6) r[k] = p[k] * (bone.scale[AX[k]] / rs[AX[k]]);
    cache.set(bone, r);
    return r;
  };
  const wq = new Map();
  for (const m of order) {
    const t = m.t;
    let parentWQ = wq.get(t.parent);
    if (!parentWQ) { parentWQ = t.parent.getWorldQuaternion(new THREE.Quaternion()); wq.set(t.parent, parentWQ); }
    if (!m.src || m.ownIdle) { wq.set(t, parentWQ.clone().multiply(t.quaternion)); continue; }
    // rotation: donor's world-space change from rest, applied to the model's rest orientation
    const w = m.src.getWorldQuaternion(new THREE.Quaternion()).multiply(m.delta);
    wq.set(t, w);
    t.quaternion.copy(_q.copy(parentWQ).invert().multiply(w));
    // translation: hips follow the donor's movement scaled to the model's height; other body and eye
    // bones take the donor's offset from rest, mapped into the model's space; the rest keep their rest offset
    if (m.mode === "hips") {
      // Hips are mapped from the donor's root origin, not from its rest-pose hips: some rigs rest off to one
      // side (Sena, Cherino (Hot Spring), Iroha have their rest hips 0.25–0.74 m from the origin), which used
      // to push the shown model sideways. Height is measured from each puppet's rest height above its own
      // floor, so a donor whose rest pose is raised (Hifumi (Swimsuit) in her tank) or whose floor differs
      // still lands the model on the ground.
      const hipsWorld = m.src.getWorldPosition(_v);
      const dLocal = donor.root.worldToLocal(hipsWorld.clone());
      const y = (dLocal.y - (m.sr.wp.y - (donor.floor ?? 0))) * ratio + (m.tr.wp.y - (model.floor ?? 0));
      _v.set(dLocal.x * ratio, y, dLocal.z * ratio).applyQuaternion(model.root.quaternion).add(model.root.position);
      t.parent.updateWorldMatrix(true, false);
      t.position.copy(t.parent.worldToLocal(_v));
    } else if (m.basis) {
      t.position.copy(_v.copy(m.src.position).sub(m.sr.p).applyMatrix3(m.basis)).add(m.tr.p);
    } else {
      t.position.copy(m.tr.p);
    }
    // scale: relative to rest, in world space (the game hides/shows parts by scaling bones); a part the donor
    // keeps hidden by a tiny rest scale stays hidden, one it shows at normal size shows at normal size
    const dParent = chainRatio(dScale, m.src.parent);
    const mParent = chainRatio(mScale, t.parent);
    for (let k = 0; k < 3; k++) {
      const ax = AX[k];
      const rest = m.sr.s[ax], cur = m.src.scale[ax], own = m.tr.s[ax];
      // 隐藏用的小 rest 缩放（0.001 的弹匣/眼睛等）：两边都是同一套约定时按原比例还原（弹匣露出来），
      // 只有一边是小缩放时按「显示=正常大小 / 隐藏=极小」处理，避免 1000 倍以上的拉伸
      const tinyRest = Math.abs(rest) < 0.05, tinyCur = Math.abs(cur) < 0.05, tinyOwn = Math.abs(own) < 0.05;
      const lr = !tinyRest ? cur / rest : tinyCur ? (tinyOwn ? cur / rest : 0.001) : (tinyOwn ? cur / rest : 1);
      const want = dParent[k] * lr;
      const base = Math.abs(mParent[k]) > 1e-6 ? want / mParent[k] : lr;
      t.scale[ax] = THREE.MathUtils.clamp(own * base, -50, 50);
    }
    mScale.delete(t);
  }
  applyLids(swap);
  if (clip && clip === donor.dance) {
    // The same dance is available on both students. Use the displayed
    // student's own blink poses even if both rigs have the same bone names.
    // Only override channels that the normal swap rewrites on the next pose.
    if (!swap.danceEyes) {
      const mapped = new Set(order.filter(m => m.src && !m.ownIdle).map(m => m.t));
      swap.danceEyes = [];
      for (const track of danceEyeTracks(model)) {
        const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
        const bone = model.bones.get(nodeName);
        if (mapped.has(bone)) swap.danceEyes.push([bone[propertyName], track.createInterpolant()]);
      }
    }
    for (const [field, sample] of swap.danceEyes) field.fromArray(sample.evaluate(time));
  }
  for (const { mesh, src } of swap.mouths) {
    const w = src.morphTargetInfluences[0];
    mesh.morphTargetInfluences[0] = w;
  }
}

// ---------- state ----------
let model = null;   // puppet being shown
let swap = null;    // { donor, ... } when another student's motion is used
let action = null;  // the playing AnimationAction (on the donor when swapping)
let playing = true;
let loadToken = 0;
let localSerial = 0;
$("import-glb").onclick = () => $("local-glb").click();
async function importLocalFiles(files) {
  let first, invalid = 0;
  for (const f of files) {
    try {
      if (f.size < 20 || f.size > 128 * 1024 * 1024) throw new Error("文件大小超出支持范围");
      const head = new DataView(await f.slice(0, 20).arrayBuffer());
      if (head.getUint32(0,true) !== 0x46546c67 || head.getUint32(4,true) !== 2 ||
          head.getUint32(8,true) !== f.size || head.getUint32(16,true) !== 0x4e4f534a) throw new Error("文件格式不正确");
      const base = f.name.replace(/\.glb$/i, "") || "未命名";
      const n = ++localSerial;
      const m = { name:"本地 " + n + " · " + base, base, file:"local/" + n + ".glb",
        variant:"本地文件 " + n, display:base, size:f.size, localFile:f };
      models.unshift(m);
      byName.set(m.name, m);
      first ??= m;
    } catch { ++invalid; }
  }
  if (first) {
    $("search").value = "";
    $("filter-clear").click();
    setPickMode("model");
    $("list").scrollTop = 0;
    $("sidebar").classList.remove("open");
    void load(first, null, undefined, false);
  }
  notice(invalid ? t("notice.importSkipped", { n: invalid }) : t("notice.imported"));
}
$("local-glb").onchange = async e => {
  const files = [...e.target.files];
  e.target.value = "";
  await importLocalFiles(files);
};
const driver = () => swap?.donor ?? model;

let loadingPair = false, toastTimer, reconnectLoad = null;
addEventListener("online", () => {
  const pending = reconnectLoad;
  reconnectLoad = null;
  if (pending && !loadingPair && pending.token === loadToken && !$("error").classList.contains("hidden")) pending.retry();
});
function notice(message) {
  const node = $("notice");
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 3800);
}
function failLoad(message, retry) {
  $("error").textContent = message;
  const actions = document.createElement("div");
  actions.className = "load-actions";
  const button = (label, fn, cls) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.className = "btn small " + cls;
    b.onclick = fn;
    actions.append(b);
  };
  if (retry) button("重试", retry, "retry");
  button("选择模型", () => { show(model ? null : "empty"); setPickMode("model"); setSidebar(true); }, "subtle");
  if (model) button("返回预览", () => { show(null); updateHash(); }, "subtle");
  $("error").append(actions);
  show("error");
}
function restorePair() {
  loadingPair = false;
  current = model?.entry ?? null;
  motionSrc = swap?.donor.entry ?? null;
  setPickMode(pickMode);
  if (model) updateChips();
  $("cancel-load").hidden = true;
}
$("cancel-load").onclick = () => {
  if (!loadingPair) return;
  ++loadToken;
  abortCtl?.abort();
  restorePair();
  show(model ? null : "empty");
  if (model) updateHash();
  else history.replaceState(history.state, "", location.pathname + location.search);
};
function show(id) {
  $("cancel-load").hidden = id !== "loading" || !loadingPair;
  for (const x of ["empty", "loading", "error"]) $(x).classList.toggle("hidden", x !== id);
}

async function parseModel(entry, signal, progress) {
  const buf = await download(entry, progress, signal);
  checkAbort(signal);
  const loader = new GLTFLoader();
  if (entry.localFile) {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(url => {
      if (/^(?:blob:|data:)/i.test(url)) return url;
      throw new Error("本地模型必须内嵌所有贴图和缓冲区。");
    });
    loader.manager = manager;
  }
  if (!document.hidden) {
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    checkAbort(signal);
  }
  const gltf = await loader.parseAsync(buf, "");
  // merged duplicates: same model, extra animations -> add their clips, labelled "Clip (Label)"
  for (const { name, label } of entry.extras ?? []) {
    const extra = byName.get(name);
    if (!extra) continue;
    try {
      $("loading-text").textContent = t("loading.extraAnims", { label: zhClip(label) });
      const eb = await download(extra, null, signal);
      const eg = await new GLTFLoader().parseAsync(stripGlb(eb), "");
      const nodes = new Map();
      gltf.scene.traverse((o) => o.name && !nodes.has(o.name) && nodes.set(o.name, o));
      const fits = (t) => {
        const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(t.name);
        const node = nodes.get(nodeName);
        return node && (propertyName !== "morphTargetInfluences" || node.morphTargetInfluences);
      };
      // Some models use a morph target as an on/off switch for a mesh (weight 1 = collapsed), e.g. Arisu
      // (Battle)'s geared body. Where the extra file's copy of a mesh has no morph target, its clips never
      // set it, so pin it to 0 (shown), the state those clips were made for.
      const unswitched = [];
      gltf.scene.traverse((o) => {
        if (!o.isMesh || !o.morphTargetInfluences || /^Mouth/i.test(o.name)) return;
        const twin = eg.scene.getObjectByName(o.name);
        if (twin?.isMesh && !twin.morphTargetInfluences) {
          unswitched.push(new THREE.NumberKeyframeTrack(`${o.name}.morphTargetInfluences`, [0], o.morphTargetInfluences.map(() => 0)));
        }
      });
      for (const clip of eg.animations) {
        const tracks = clip.tracks.filter(fits);
        gltf.animations.push(new THREE.AnimationClip(`${clip.name} (${label})`, clip.duration, [...tracks, ...unswitched]));
      }
      eg.scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    } catch (e) {
      if (e.name === "AbortError") throw e;
      console.warn(`[merge] couldn't load animations from ${name}:`, e);
    }
  }
  await applyTextureFixes(entry, gltf, signal);
  return gltf;
}

// Meshes the source files give a wrong material, with where the right texture lives.
// Saori (Dress)'s guns point at a see-through body material, so they were invisible; the same
// rifle (identical UVs) in "Saori (Dress) (Cafe)" carries the proper weapon texture.
const TEXTURE_FIXES = {
  "Saori (Dress)": [{ meshes: /^Saori_Original_(Weapon|Handgun)/, from: "Saori (Dress) (Cafe)", image: "Saori_Original_Weapon" }],
};
async function applyTextureFixes(entry, gltf, signal) {
  for (const fix of TEXTURE_FIXES[entry.name] ?? []) {
    try {
      const src = byName.get(fix.from);
      if (!src) continue;
      const map = await textureFromGlb(await download(src, null, signal), fix.image);
      if (!map) continue;
      gltf.scene.traverse((o) => {
        if (!o.isMesh || !fix.meshes.test(o.name)) return;
        const mat = o.material.clone();
        Object.assign(mat, { map, transparent: false, opacity: 1, depthWrite: true, alphaTest: 0, name: fix.image });
        o.material = mat;
      });
    } catch (e) {
      if (e.name === "AbortError") throw e;
      console.warn(`[texture fix] ${entry.name}:`, e);
    }
  }
}
// pull one embedded image out of a GLB by name, as a texture set up the way GLTFLoader does
async function textureFromGlb(buf, imageName) {
  const jsonLen = new DataView(buf).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const img = json.images?.find((i) => i.name === imageName);
  const view = img && json.bufferViews[img.bufferView];
  if (!view) return null;
  const binStart = 20 + jsonLen + 8;
  const bytes = new Uint8Array(buf, binStart + (view.byteOffset ?? 0), view.byteLength);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: img.mimeType || "image/png" }));
  const tex = new THREE.Texture(bitmap);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.name = imageName;
  tex.needsUpdate = true;
  return tex;
}

// Remove images/materials from a GLB so it parses fast when only its animations are needed.
function stripGlb(buf) {
  const jsonLen = new DataView(buf).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  for (const k of ["images", "textures", "samplers", "materials"]) delete json[k];
  for (const mesh of json.meshes ?? []) for (const p of mesh.primitives) delete p.material;
  let text = JSON.stringify(json);
  while (new TextEncoder().encode(text).length % 4) text += " ";
  const jsonBytes = new TextEncoder().encode(text);
  const rest = new Uint8Array(buf, 20 + jsonLen);
  const out = new Uint8Array(20 + jsonBytes.length + rest.length);
  const dv = new DataView(out.buffer);
  out.set(new Uint8Array(buf, 0, 12));
  dv.setUint32(8, out.length, true);
  dv.setUint32(12, jsonBytes.length, true);
  dv.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(jsonBytes, 20);
  out.set(rest, 20 + jsonBytes.length);
  return out.buffer;
}

// Load a model and/or a motion source; keeps the current animation name when possible.
async function load(modelEntry, motionEntry, wantAnim, preserveInteraction = true) {
  if (!modelEntry) return;
  // Changing the model during a furniture interaction keeps the interaction: its student's motion now
  // drives the new model (motion swap), and the other participants stay as picked.
  let keepCafe = null;
  if (preserveInteraction && cafe) {
    keepCafe = { id: cafe.it.id, picks: cafePicks() };
    if (modelEntry !== current && (motionEntry ?? null) === motionSrc) motionEntry = cafe.host.entry;
    wantAnim = undefined;
  }
  if (motionEntry === modelEntry) motionEntry = null;
  if (!canPair(modelEntry, motionEntry)) {
    // e.g. picking Rio's Bot as the model while another student's motion (or interaction part) is in use
    motionEntry = null;
    keepCafe = null;
    wantAnim = undefined;
  }
  if (wantAnim == null) wantAnim = action?.getClip().name;
  reconnectLoad = null;
  renderFault = false;
  mainFrames = 0;
  const token = ++loadToken;
  ++cafeToken;
  cafeCtl?.abort();
  loadingPair = true;
  abortCtl?.abort();
  abortCtl = new AbortController();
  const signal = abortCtl.signal;
  current = modelEntry;
  motionSrc = motionEntry;
  setPickMode(pickMode);
  const progressModel = (label) => (got, total) => {
    if (token !== loadToken) return;
    $("bar-fill").style.width = `${Math.min(100, (got / total) * 100)}%`;
    $("loading-text").textContent = t("loading.downloadingProgress", { label, got: fmtMB(got), total: fmtMB(total) });
  };
  const progressMotion = (name) => (got, total) => {
    if (token !== loadToken) return;
    $("bar-fill").style.width = `${Math.min(100, (got / total) * 100)}%`;
    $("loading-text").textContent = t("loading.downloadingMotionsProgress", { name, got: fmtMB(got), total: fmtMB(total) });
  };
  const begin = (text) => {
    $("bar-fill").style.width = "0";
    $("loading-text").textContent = text;
    show("loading");
  };
  let newModel = null, newDonor = null;
  try {
    if (model?.entry !== modelEntry) {
      begin(cached.has(modelEntry.name) ? t("loading.model", { name: title(modelEntry) }) : t("loading.downloading", { name: title(modelEntry) }));
      newModel = makePuppet(await parseModel(modelEntry, signal, progressModel(title(modelEntry))), modelEntry);
      if (token !== loadToken) return;
    }
    const keepDonor = motionEntry && swap?.donor.entry === motionEntry;
    if (motionEntry && !keepDonor) {
      begin(cached.has(motionEntry.name) ? t("loading.motionsFrom", { name: title(motionEntry) }) : t("loading.downloadingMotionsFrom", { name: title(motionEntry) }));
      newDonor = makePuppet(await parseModel(motionEntry, signal, progressMotion(title(motionEntry))), motionEntry);
      if (token !== loadToken) return;
    }

    // tear down the old pairing, then build the new one
    const oldDonor = swap?.donor;
    ++haloDonorToken;
    ++gunDonorToken;
    clearHaloDonorClones();
    clearGunDonorClones();
    clearOwnWeaponClones();
    clearCafe();
    if (model) unbindSwap(model, swap);
    swap = null;
    action = null;
    if (newModel) { disposePuppet(model); model = newModel; scene.add(model.root); model.needsFraming = true; }
    else model.mixer.stopAllAction();
    const donor = motionEntry ? (keepDonor ? oldDonor : newDonor) : null;
    if (oldDonor && oldDonor !== donor) disposePuppet(oldDonor);
    if (donor) { donor.mixer.stopAllAction(); swap = bindSwap(model, donor); }

    loadingPair = false;
    $("controls").classList.remove("hidden");
    setupMouthMenu();
    syncHaloOptions();
    syncHeadgearOptions();
    applyLook();
    // 换了学生，之前借来的武器已经从旧骨架上拆掉了，重新按当前选择搬一次
    gunWeaponCache = { model: null, list: [] };
    if (document.body.classList.contains("lab") && gunBorrow) {
      const sel = $("gun-src");
      if (sel) sel.value = gunBorrow;
      applyGunDonor();
    }
    setClips(wantAnim);
    syncCafeOptions();
    $("retarget-note").classList.add("hidden");
    updateChips();
    show(null);
    void refreshCacheState();
    if (keepCafe && token === loadToken) await loadCafe(keepCafe.id, keepCafe.picks);
    newModel = newDonor = null;
    return token === loadToken;
  } catch (e) {
    if (token !== loadToken || signal.aborted) return false;
    console.warn("[model]", e);
    restorePair();
    const retry = () => {
      const params=linkParams(location.hash);
      if (!preserveInteraction && params.get("model") === modelEntry.name &&
          (params.has("furniture") || params.has("env"))) followLink();
      else load(modelEntry, motionEntry, wantAnim, preserveInteraction);
    };
    reconnectLoad = {token,retry};
    failLoad(t("error.load", { err:e.message }), retry);
    return false;
  } finally {
    if (newModel && newModel !== model) disposePuppet(newModel);
    if (newDonor && newDonor !== swap?.donor) disposePuppet(newDonor);
  }
}

// the clip a model starts on: students' cafe idle, else a battle idle; enemy models name theirs after the prefab
// ("Soldier_Helmet_AR_Normal_Idle"), so the suffix counts too
const IDLES = ["Cafe_Idle", "Normal_Idle", "Formation_Idle"];
function idleClip(clips) {
  return IDLES.map((n) => clips.find((c) => c.name === n)).find(Boolean)
    ?? IDLES.map((n) => clips.find((c) => c.name.endsWith("_" + n))).find(Boolean);
}
function setClips(wantAnim) {
  syncDance(driver(), current, motionSrc);
  const clips = driver().clips;
  const sel = $("anim");
  sel.replaceChildren(...clips.map((c) => new Option(zhClip(c.name, furnitureZh), c.name)));
  if (!clips.length) sel.append(new Option(t("controls.noAnimations"), ""));
  sel.disabled = !clips.length;
  const pick = (wantAnim && clips.some((c) => c.name === wantAnim) ? wantAnim : null) ?? idleClip(clips)?.name;
  playClip(pick ?? clips[0]?.name);
  rebuildPreviews();
  if (model.needsFraming) {
    if (!framedOnce || !$("keep-cam").checked) frameModel();
    framedOnce = true;
    model.needsFraming = false;
  }
}

function setupMouthMenu() {
  const codes = swap?.mouths.length ? swap.mouths.map((m) => m.code) : [...model.mouths.keys()];
  $("mouth").replaceChildren(new Option(t("mouth.animated"), ""), ...codes.map((c) => new Option(c.replace("_Flipped", ` (${t("mouth.flipped")})`), c)));
  $("mouth").disabled = !codes.length;
  $("mouth").value = "";
}

function updateChips() {
  const setChip = (id, entry, text) => {
    const img = $(id).querySelector("img");
    setIcon(img, entry);
    $(id).querySelector("b").textContent = text;
  };
  setChip("chip-model", current, title(current) ?? "—");
  setChip("chip-motion", motionSrc ?? current, motionSrc ? title(motionSrc) : t("controls.ownMotions"));
  $("delete-model").hidden = !!current?.localFile;
  $("share-link").disabled = !!(current?.localFile || motionSrc?.localFile);
  $("reset-motion").classList.toggle("hidden", !motionSrc);
  $("swap-pair").disabled = !motionSrc;
  const fixed = OWN_RIG.has(current?.name);
  $("chip-motion").disabled = $("tab-motion").disabled = fixed;
  $("chip-motion").title = fixed ? t("list.cantSwap", { name: title(current) }) : t("controls.changeMotion");
}

function syncMxUi() {
  const isMx = !renderer.software && $("shader").value === "mx";
  $("mx-tune-btn").classList.toggle("hidden", !isMx);
  if (!isMx) {
    $("mx-panel").classList.add("hidden");
    $("mx-tune-btn").setAttribute("aria-expanded", "false");
  }
}

function applyLook() {
  syncMxUi();
  if (!model) return;
  const mode = $("shader").value;
  const all = [...model.toonables, ...(swap ? swap.donor.toonables : []), ...(swap ? swap.mouths.map((m) => m.mesh) : []), ...cafeLook().meshes];
  for (const o of all) {
    o.material = mode === "mx" && o.userData.mxMat ? o.userData.mxMat
      : mode === "toon" && o.userData.toonMat ? o.userData.toonMat
      : o.userData.origMat;
  }
  const showOutline = $("outline").checked;
  for (const l of [...model.outlines, ...(swap ? swap.donor.outlines : []), ...cafeLook().outlines]) {
    l.visible = showOutline;
    if (mode === "mx" && l.userData.mxMat) l.material = l.userData.mxMat;
    else if (l.userData.stdMat) l.material = l.userData.stdMat;
  }
  // re-apply right away: while paused, step() doesn't run to hide collapsed props' outlines
  hideCollapsedOutlines(model);
  if (swap) hideCollapsedOutlines(swap.donor);
  for (const p of cafeLook().puppets) hideCollapsedOutlines(p);
  applyEnvLook();
  applyHalo();
}

// ---------- 实验区：借用别的学生的光环 ----------
const LAB_PASS = "114514";
const LAB_KEY = "ba-lab-unlocked";
function setLab(on) {
  document.body.classList.toggle("lab", !!on);
  $("lab-dialog")?.close();
  try { if (on) localStorage.setItem(LAB_KEY, "1"); else localStorage.removeItem(LAB_KEY); } catch {}
  if (on && model) { fillHaloDonors(); fillGunDonors(); }
  if (!on) {
    ++gunDonorToken;
    clearGunDonorClones();
    gunBorrow = "";
    try { localStorage.removeItem(GUN_KEY); } catch {}
    $("halo-src").value = $("gun-src").value = "";
    if (model) { applyHalo(); applyOptionalProps(); }
  }
}
// 换父节点但保持世界变换不变（否则遇到父级带缩放的骨骼，光环会被放大成巨型圆环）
function reparentKeepWorld(obj, newParent) {
  if (obj.parent === newParent) return;
  obj.updateWorldMatrix(true, false);
  const world = obj.matrixWorld.clone();
  newParent.updateWorldMatrix(true, false);
  newParent.add(obj);
  new THREE.Matrix4().copy(newParent.matrixWorld).invert().multiply(world)
    .decompose(obj.position, obj.quaternion, obj.scale);
  obj.updateMatrix();
}
function nodeNamed(root, re) {
  let hit = null;
  root.traverse((o) => { if (!hit && re.test(o.name)) hit = o; });
  return hit;
}
function fillHaloDonors() {
  const sel = $("halo-src");
  if (!sel) return;
  const keep = sel.value;
  sel.replaceChildren(
    new Option("跟随上面的光环设置", ""),
    new Option("隐藏光环", "off"),
    ...[...models].sort((a, b) => title(a).localeCompare(title(b), "zh-Hans-CN")).map((m) => new Option(title(m), m.name)),
  );
  sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
}
const haloDonorPuppets = new Map();
async function haloDonorPuppet(entry) {
  let job = haloDonorPuppets.get(entry.file);
  if (!job) {
    job = (async () => {
      const gltf = await parseModel(entry);
      return { root: gltf.scene ?? gltf.scenes?.[0] ?? gltf };
    })().catch((e) => { haloDonorPuppets.delete(entry.file); throw e; });
    haloDonorPuppets.set(entry.file, job);
  }
  return job;
}
let haloDonorClones = [], haloDonorToken = 0;
function clearHaloDonorClones() {
  for (const c of haloDonorClones) c.parent?.remove(c);
  haloDonorClones = [];
}
async function applyHaloDonor() {
  const sel = $("halo-src");
  const pick = sel?.value ?? "";
  const token = ++haloDonorToken;
  clearHaloDonorClones();
  if (!model) return;
  // 「隐藏」交给下面的 haloFor("off") 统一处理
  if (!pick || pick === "off") return;
  const entry = byName.get(pick);
  if (!entry) return;
  // Retain the normal halo until the requested replacement is ready.
  haloFor(model, swap, $("halo").value);
  const donor = await haloDonorPuppet(entry).catch((e) => { console.warn("借用光环失败", e); return null; });
  if (!donor || token !== haloDonorToken || !model) return;
  donor.root.updateMatrixWorld(true);
  const srcHead = nodeNamed(donor.root, /head/i) ?? donor.root;
  const meshes = [];
  donor.root.traverse((o) => { if (o.isMesh && /halo/i.test(o.name)) meshes.push(o); });
  if (!meshes.length || !model.head) return;
  haloFor(model, swap, "off");
  const inv = new THREE.Matrix4().copy(srcHead.matrixWorld).invert();
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const clone = new THREE.Mesh(m.geometry, m.material);
    clone.name = m.name;
    clone.frustumCulled = false;
    new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)
      .decompose(clone.position, clone.quaternion, clone.scale);
    clone.matrixAutoUpdate = true;
    model.head.add(clone);
    haloDonorClones.push(clone);
  }
}
// ---------- 实验区：借用别的学生的武器（把对方的武器网格搬到自己的持枪骨骼上） ----------
const GUN_KEY = "ba-gun-src";
let gunBorrow = (() => { try { return localStorage.getItem(GUN_KEY) || ""; } catch { return ""; } })();
let gunDonorClones = [];
let gunDonorToken = 0;
let gunWeaponCache = { model: null, list: [] };
let gunDiag = "";
const vmGun = (k) => { gunDiag = k; console.warn("[gun]", k); };

function weaponBoneOf(root) {
  if (!root) return null;
  let bone = null;
  // Bip001_Weapon, Weapon, Weapon_R/L, Bip001_Weapon_01 / Bip001_Weapon01 / Bip001_Weapon02 (Neru, Akemi, Ibuki…)
  const wbRe = /^(?:bip0*1)?weapon(?:\d+)?[lr]?$/i;
  root.traverse((o) => {
    if (bone || !o.isBone) return;
    if (wbRe.test(normName(o.name))) bone = o;
  });
  if (!bone) bone = nodeNamed(root, /^bip0*1?_?weapon(?:_?\d+)?$/i) ?? null;
  if (!bone) {
    root.traverse((o) => {
      if (!bone && o.isBone && /(?:^|_)(?:hand|weapon)(?:_?[rl])?(?:_?\d+)?$/i.test(o.name)) bone = o;
    });
  }
  return bone;
}

// 武器 = 名字像枪炮/刀剑，且不是身体、光环；有些武器部件自带 _Outline 网格（柚子的长枪、泳装纱织的水炮），也算武器
function looksLikeWeapon(o) {
  if (!o?.isMesh || o.userData.isOutline) return false;
  if (/halo/i.test(o.name)) return false;
  return /weapon|rifle|pistol|handgun|launcher|sniper|shotgun|smg|grenade|bazooka|cannon|sword|blade|spear|pike|bow/i.test(o.name) || /(?:^|_)gun(?:_|\d|$)/i.test(o.name);
}

function ownWeaponMeshes() {
  if (!model) return [];
  if (gunWeaponCache.model === model) return gunWeaponCache.list;
  const bone = weaponBoneOf(model.root);
  const list = [];
  const add = (o) => { if (o && !list.includes(o)) list.push(o); };
  for (const o of model.props) if (looksLikeWeapon(o)) add(o);
  // 挂在持枪骨骼下的附件（弹匣、瞄准镜、枪身分包）一并算作武器
  if (bone) {
    bone.traverse((o) => {
      if (o.isMesh && !o.userData.isOutline && !/halo|outline/i.test(o.name)) add(o);
    });
  }
  gunWeaponCache = { model, list };
  return list;
}

function hideOwnWeapons() {
  for (const o of ownWeaponMeshes()) o.visible = false;
}

function clearGunDonorClones() {
  for (const c of gunDonorClones) c.parent?.remove(c);
  gunDonorClones = [];
}

// ---------- 动作互换时保留模型自带的枪械 ----------
// 互换动作后，模型的武器骨骼（Bip001_Weapon）不在动作来源的骨骼表里，自带武器要么停在胯部、
// 要么被 bindSwap 隐藏掉。这里按「实验区借枪」的同一套手骨挂载，把自带武器副本钉到模型右手上。
let ownWeaponClones = [];
function clearOwnWeaponClones() {
  for (const c of ownWeaponClones) c.parent?.remove(c);
  ownWeaponClones = [];
}
function attachOwnWeaponToHand() {
  const hand = handBoneOf(model.root);
  const handRest = hand && model.rest.get(hand)?.w;
  if (!handRest) return;
  const from = handRest.clone().invert();
  const meshes = ownWeaponMeshes().filter((o) => o.geometry);
  for (const m of meshes) {
    const rw = model.restWorld?.get(m) ?? m.matrixWorld;
    const clone = new THREE.Mesh(m.geometry, m.material);
    clone.userData.weaponSource = m;
    clone.name = m.name ? `${m.name}_hand` : "own-weapon";
    clone.frustumCulled = false;
    clone.visible = true;
    new THREE.Matrix4().multiplyMatrices(from, rw).decompose(clone.position, clone.quaternion, clone.scale);
    // 与实验区借枪相同的握持修正：位置钉在手掌中心附近，只保留相对手的朝向
    clone.position.set(0, -0.05, 0.03);
    clone.rotateZ(Math.PI / 2);
    clone.updateMatrix();
    hand.add(clone);
    ownWeaponClones.push(clone);
  }
  if (meshes.length) vmGun(`own:${meshes.length}:${hand.name || hand.type}`);
}

// 只在需要手持武器的动作里创建副本。预览格来回切换时复用副本，
// 选择新模型、动作来源或借用武器时再清理。
function syncOwnWeaponClones(showHand) {
  const enabled = showHand && !!swap && !gunBorrow;
  if (enabled && !ownWeaponClones.length && ownWeaponMeshes().length) attachOwnWeaponToHand();
  for (const o of ownWeaponClones) {
    const src = o.userData.weaponSource;
    o.visible = enabled && !src.userData.switchHidden;
    o.material = src.material;
  }
}

function fillGunDonors() {
  const sel = $("gun-src");
  if (!sel) return;
  const keep = sel.value;
  sel.replaceChildren(
    new Option("模型自带", ""),
    new Option("隐藏枪械", "off"),
    ...[...models].sort((a, b) => title(a).localeCompare(title(b), "zh-Hans-CN")).map((m) => new Option(title(m), m.name)),
  );
  sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
  // 刷新清单后把上次选的武器来源恢复回去
  if (!keep && gunBorrow && [...sel.options].some((o) => o.value === gunBorrow)) sel.value = gunBorrow;
}

// 持枪的手：BA 的骨架里武器挂在独立的 Bip001_Weapon 上，直接跟 Weapon 骨骼走会贴在胯部，
// 所以优先挂到右手骨骼上，让它跟着动画里真正的手走。
function handBoneOf(root) {
  if (!root) return null;
  const bones = [];
  root.traverse((o) => { if (o.isBone && /hand/i.test(o.name) && !/finger|thumb|index|middle|ring|pinky/i.test(o.name)) bones.push(o); });
  if (!bones.length) return null;
  // 优先右手
  return bones.find((b) => /(?:^|_)(?:r|right)(?:_|$)|right/i.test(b.name)) ?? bones[0];
}

async function applyGunDonor() {
  const sel = $("gun-src");
  const pick = sel?.value ?? "";
  const token = ++gunDonorToken;
  clearGunDonorClones();
  clearOwnWeaponClones();
  gunBorrow = pick;
  if (!model) return;
  if (!pick || pick === "off") { applyOptionalProps(); return; }
  const entry = byName.get(pick);
  if (!entry) { gunBorrow = ""; applyOptionalProps(); return; }
  // 借来的枪真正挂上之前先留着自带枪：加载失败、对方没有枪骨或没有武器网格时不会两手空空
  const donor = await haloDonorPuppet(entry).catch((e) => { console.warn("借用枪械失败", e); return null; });
  if (token !== gunDonorToken || !model) return;
  if (!donor) { applyOptionalProps(); return; }
  donor.root.updateMatrixWorld(true);
  const srcBone = weaponBoneOf(donor.root);
  if (!srcBone) { vmGun("no-donor-bone"); applyOptionalProps(); return; }
  const dstBone = weaponBoneOf(model.root) ?? model.head;
  if (!dstBone) { vmGun("no-target-bone"); applyOptionalProps(); return; }
  const srcAnchor = handBoneOf(donor.root) ?? srcBone;
  const dstAnchor = handBoneOf(model.root) ?? dstBone;
  const from = srcAnchor.matrixWorld.clone().invert();
  const meshes = [];
  srcBone.traverse((o) => { if (looksLikeWeapon(o)) meshes.push(o); });
  // 兜底：有些模型把枪放在 Weapon 骨骼的兄弟节点上，按名字再扫一遍
  if (!meshes.length) donor.root.traverse((o) => { if (looksLikeWeapon(o)) meshes.push(o); });
  let attached = 0;
  for (const m of meshes) {
    if (!m.geometry) continue;
    m.updateWorldMatrix(true, false);
    const clone = new THREE.Mesh(m.geometry, m.material);
    clone.name = m.name || "borrowed-weapon";
    clone.frustumCulled = false;
    clone.visible = true;
    new THREE.Matrix4().multiplyMatrices(from, m.matrixWorld)
      .decompose(clone.position, clone.quaternion, clone.scale);
    // 位置钉在手掌中心附近，只保留「相对手的朝向」：跨骨架直接搬绝对偏移会飞到地上
    clone.position.set(0, -0.05, 0.03);
    clone.rotateZ(Math.PI / 2);
    clone.updateMatrix();
    dstAnchor.add(clone);
    gunDonorClones.push(clone);
    attached++;
  }
  if (!attached) { vmGun("no-weapon"); applyOptionalProps(); return; }
  applyOptionalProps();
  vmGun(`ok:${attached}:${dstAnchor.name || dstAnchor.type}`);
}
// 真机 / 远程调试用：确认枪械借用状态
try {
  window.__gun = () => ({
    borrow: gunBorrow,
    clones: gunDonorClones.length,
    cloneNames: gunDonorClones.map((c) => c.name).slice(0, 8),
    ownVisible: ownWeaponMeshes().filter((o) => o.visible).length,
    ownTotal: ownWeaponMeshes().length,
    diag: gunDiag,
    detail: gunDonorClones.map((c) => {
      const g = c.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox;
      c.updateWorldMatrix(true, false);
      return {
        name: c.name,
        scale: c.scale.toArray().map((v) => +v.toFixed(3)),
        world: [c.matrixWorld.elements[12], c.matrixWorld.elements[13], c.matrixWorld.elements[14]].map((v) => +v.toFixed(3)),
        size: [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z].map((v) => +v.toFixed(3)),
        visible: c.visible,
        mat: (() => {
          const m = Array.isArray(c.material) ? c.material[0] : c.material;
          return m ? { type: m.type, transparent: m.transparent, opacity: m.opacity, hasMap: !!m.map, side: m.side, depthWrite: m.depthWrite } : null;
        })(),
      };
    }),
    ownClones: ownWeaponClones.length,
    ownClonesVisible: ownWeaponClones.filter((o) => o.visible).length,
    ownCloneNames: ownWeaponClones.map((c) => c.name).slice(0, 8),
    donorProps: swap ? { total: swap.donor.props.length, visible: swap.donor.props.filter((o) => o.visible).map((o) => o.name).slice(0, 8) } : null,
  });
} catch {}

function wireLab() {
  // 实验区没解锁时，上次留下的枪械选择不能生效，否则自带枪会被每帧隐藏
  try {
    if (localStorage.getItem(LAB_KEY) === "1") document.body.classList.add("lab");
    else { gunBorrow = ""; localStorage.removeItem(GUN_KEY); }
  } catch {}
  try { fillHaloDonors(); } catch (e) { console.warn("光环来源清单初始化失败", e); }
  try { fillGunDonors(); } catch (e) { console.warn("枪械来源清单初始化失败", e); }
  const btn = $("lab-btn"), dlg = $("lab-dialog"), form = $("lab-form"), pass = $("lab-pass"), msg = $("lab-msg");
  if (!btn || !dlg || !form) return;
  btn.addEventListener("click", () => { msg.textContent = ""; pass.value = ""; dlg.showModal(); pass.focus(); });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (pass.value.trim() === LAB_PASS) { msg.textContent = ""; setLab(true); }
    else { msg.textContent = "密码不对，再试试。"; pass.select(); }
  });
  $("lab-lock")?.addEventListener("click", () => setLab(false));
  $("halo-src")?.addEventListener("change", applyHalo);
  $("gun-src")?.addEventListener("change", () => {
    const v = $("gun-src").value;
    gunBorrow = v;
    try { if (v) localStorage.setItem(GUN_KEY, v); else localStorage.removeItem(GUN_KEY); } catch {}
    applyGunDonor();
  });
}

wireLab();

// Halo: the model's own, the motion student's (moved onto the model's head), or none.
function applyHalo() {
  const sel = $("halo-src");
  if (!model) return;
  if (sel?.value && sel.value !== "off") { void applyHaloDonor(); return; }
  ++haloDonorToken;
  clearHaloDonorClones();
  haloFor(model, swap, sel?.value === "off" ? "off" : $("halo").value);
}
function haloFor(model, swap, mode) {
  const borrowed = !!(swap && mode === "motion" && model.head);
  for (const h of model.haloMeshes) h.visible = mode === "model" || (mode === "motion" && !borrowed);
  if (!swap) return;
  for (const { obj, parent } of swap.donor.haloRoots) {
    const target = borrowed && obj.parent === parent && parent?.isBone && /head/i.test(parent.name) ? model.head : parent;
    if (borrowed && target === model.head) model.head.add(obj); // keeps its head-relative offset & animation
    else if (!borrowed && obj.parent !== parent) parent.add(obj);
  }
  for (const h of swap.donor.haloMeshes) h.visible = borrowed && h.parent !== null && isUnder(h, model.root);
}
// Headgear (hats, masks, glasses, ...; see splitHeadgear): the model's own, the motion student's, or none.
// Borrowed headgear is the motion student's own mesh, rebound to a skeleton of its own: the headgear bones
// move onto the model's head (keeping their head-relative offset and animation, like a borrowed halo), and the
// few vertices also weighted to the head or hair follow the model's bones of the same name (else its head).
function applyHeadgear() { if (model) headgearFor(model, swap, $("headgear").value); }
function headgearFor(model, swap, mode) {
  const borrowed = !!(swap && mode === "motion" && model.head);
  for (const o of model.headgear) o.visible = (mode === "model" || (mode === "motion" && !borrowed)) && !o.userData.switchHidden;
  if (!swap) return;
  const donor = swap.donor;
  if (borrowed && !swap.headgear) swap.headgear = borrowHeadgear(model, donor);
  for (const r of donor.headgearRoots) {
    const fit = swap.headgear?.fits.get(r);
    if (fit) { if (borrowed) model.head.add(fit); else fit.removeFromParent(); }
    const target = borrowed && fit ? fit : r.parent;
    if (r.obj.parent !== target) target.add(r.obj);
  }
  for (const { mesh, own, lent } of swap.headgear?.parts ?? []) {
    for (const o of [mesh, ...mesh.children.filter((c) => c.userData.isOutline)]) o.bind(borrowed ? lent : own, o.bindMatrix);
    mesh.visible = borrowed && !mesh.userData.switchHidden;
  }
}
// Size of the head with its hair, at rest: the part above the head bone (long hair hanging lower is left out),
// as its width, depth and height. Borrowed headgear is scaled by the ratio, so a hat sits on bigger hair. The
// height is where most of the hair ends (a percentile), so an ahoge, ears or horns don't count.
function headSize(head, meshes) {
  const inHead = (b) => { for (let a = b; a; a = a.parent) { if (a === head) return true; if (isHeadgearBone(a)) return false; } return false; };
  const y0 = head.getWorldPosition(new THREE.Vector3()).y, box = new THREE.Box3(), v = new THREE.Vector3(), ys = [];
  for (const o of meshes) {
    const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    if (!si) continue;
    const sel = o.skeleton.bones.map(inHead), used = drawnVertices(g), count = used ? used.length : si.count;
    const stride = Math.max(1, Math.floor(count / 4000));
    for (let k = 0; k < count; k += stride) {
      const i = used ? used[k] : k;
      let w = 0;
      for (let c = 0; c < si.itemSize; c++) if (sel[si.getComponent(i, c)]) w += sw.getComponent(i, c);
      if (w < 0.5) continue;
      v.fromBufferAttribute(g.attributes.position, i);
      o.applyBoneTransform(i, v); // rest pose == bind pose at load time
      v.applyMatrix4(o.matrixWorld);
      if (v.y >= y0) { box.expandByPoint(v); ys.push(v.y - y0); }
    }
  }
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  ys.sort((a, b) => a - b);
  size.y = ys[Math.floor(ys.length * 0.9)];
  return size;
}
function borrowHeadgear(model, donor) {
  const carried = new Set();
  for (const { obj } of donor.headgearRoots) obj.traverse((b) => carried.add(b));
  const parts = donor.headgear.map((mesh) => {
    const own = mesh.skeleton;
    const bones = own.bones.map((b) => (carried.has(b) ? b : model.bones.get(b.name) ?? model.head));
    return { mesh, own, lent: new THREE.Skeleton(bones, own.boneInverses.map((m) => m.clone())) };
  });
  // each headgear branch hangs off a node on the model's head, scaled to its head size; a hat (a piece in the
  // top part of the head) is also raised or lowered to the top of the model's hair
  const a = model.headSize, b = donor.headSize;
  let scale = 1;
  if (a && b) {
    const r = (k) => (b[k] > 1e-4 ? a[k] / b[k] : 1);
    scale = THREE.MathUtils.clamp((r("x") + r("y") + r("z")) / 3, 0.75, 1.5);
  }
  const rest = model.rest.get(model.head);
  const fits = new Map(donor.headgearRoots.map((r) => {
    const fit = new THREE.Object3D();
    fit.name = "borrowed_headgear";
    fit.scale.setScalar(scale);
    if (a && b && r.height > 0.6 * b.y) {
      const lift = new THREE.Vector3(0, a.y - b.y * scale, 0); // world up, into the head's rest space
      fit.position.copy(lift.applyQuaternion(rest.wq.clone().invert())).divideScalar(new THREE.Vector3().setFromMatrixScale(rest.w).x || 1);
    }
    return [r, fit];
  }));
  return { parts, fits };
}
function syncHeadgearOptions() {
  const opt = $("headgear").querySelector('option[value="motion"]');
  opt.disabled = !swap;
  opt.textContent = swap ? t("headgear.from", { name: title(swap.donor.entry) }) : t("headgear.motion");
}
function syncHaloOptions() {
  const opt = $("halo").querySelector('option[value="motion"]');
  opt.disabled = !swap;
  opt.textContent = swap ? t("halo.from", { name: title(swap.donor.entry) }) : t("halo.motion");
}

// Mouth shapes are separate quads collapsed by a morph weight: 1 = hidden, 0 = shown.
// Present the selected shape without changing the pose that the animation mixer will see next.
// A mixer may skip writing a weight if its sampled value hasn't changed.
function withSelectedMouth(readScene) {
  const selected = $("mouth").value;
  if (!selected || !model) return readScene();
  const borrowed = swap?.mouths.length;
  const mouths = borrowed ? swap.mouths.map(({ code, mesh }) => [code, mesh]) : [...model.mouths, ...model.mouthExtras];
  const saved = mouths.map(([, mesh]) => [mesh, mesh.morphTargetInfluences[0], mesh.visible]);
  try {
    for (const [code, mesh] of mouths) {
      mesh.morphTargetInfluences[0] = code === selected ? 0 : 1;
      if (borrowed) mesh.visible = code === selected;
    }
    return readScene();
  } finally {
    for (const [mesh, weight, visible] of saved) {
      mesh.morphTargetInfluences[0] = weight;
      mesh.visible = visible;
    }
  }
}
// With several mouth sets, a set is shown only while its own body is (and never during a motion swap,
// where the borrowed mouths take over).
function syncMouthBodies(p, swapped) {
  if (!p.mouthExtras?.length) return;
  for (const o of [...p.mouths.values(), ...p.mouthExtras.map(([, m]) => m)]) {
    const body = o.userData.mouthBody;
    o.visible = !swapped && (!body || body.visible);
  }
}
function syncMouthVisibility() {
  if (!swap) return;
  for (const { mesh } of swap.mouths) mesh.visible = mesh.morphTargetInfluences[0] < 0.99999;
}

function playClip(name) {
  if (!model) return;
  if (cafeCtl && !cafeCtl.signal.aborted) {
    ++cafeToken;
    cafeCtl.abort();
    if (!loadingPair) show(null);
  }
  if (cafe && name !== cafe.clipName) { clearCafe(); fillAnimOptions(); syncCafeOptions(); }
  const d = driver();
  if (action) action.stop();
  action = null;
  const clip = d.clips.find((c) => c.name === name);
  prepareDance(d, clip);
  if (swap) setSwapIdle(model, swap, clip);
  $("anim").value = clip ? name : "";
  if (clip) {
    action = d.mixer.clipAction(clip);
    action.reset();
    action.setLoop($("loop").checked ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.clampWhenFinished = true;
    action.play();
  }
  d.mixer.removeEventListener("finished", onFinished);
  d.mixer.addEventListener("finished", onFinished);
  playing = true;
  step(0);
  applySwitchParts();
  applyAlternates();
  syncPlayButton();
  updateHash();
  markCurrentPreview(true);
}
function onFinished() { playing = false; syncPlayButton(); }

// advance the animation by dt seconds (0 = just re-evaluate)
function step(dt) {
  if (!model) return;
  if (swap) {
    swap.donor.mixer.update(dt);
    model.mixer.update(dt);
    applySwap(model, swap, action?.getClip(), action?.time);
  } else {
    model.mixer.update(dt);
  }
  stepCafe(dt);
  syncMouthVisibility();
  applyOptionalProps();
  updateAlternates();
  syncMouthBodies(model, !!swap);
  applySquash(model);
  if (swap) applySquash(swap.donor);
  model.root.updateMatrixWorld(true);
  hideCollapsedOutlines(model);
  if (swap) { swap.donor.root.updateMatrixWorld(true); hideCollapsedOutlines(swap.donor); }
}

// Posed vertices (world space) of everything currently shown (model, borrowed props/halo), a sample of each mesh.
// withScene: also the other students and furniture of an interaction
function forShownPoints(fn, perMesh = 1500, withScene = false) {
  const v = new THREE.Vector3();
  const shown = (o) => { for (let a = o; a; a = a.parent) if (!a.visible) return false; return true; };
  const roots = [model.root, ...(swap ? [swap.donor.root] : []), ...(withScene ? cafeLook().puppets.map((p) => p.root) : [])];
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh || o.userData.isOutline || !o.layers.test(camera.layers) || !shown(o)) return;
      if (o.morphTargetInfluences?.length === 1 && o.morphTargetInfluences[0] > 0.999) return; // collapsed mouth
      const pos = o.geometry.attributes.position, used = drawnVertices(o.geometry), count = used ? used.length : pos.count;
      const stride = Math.max(1, Math.floor(count / perMesh));
      for (let k = 0; k < count; k += stride) {
        const i = used ? used[k] : k;
        v.fromBufferAttribute(pos, i);
        if (o.isSkinnedMesh) o.applyBoneTransform(i, v);
        fn(v.applyMatrix4(o.matrixWorld));
      }
    });
  }
}
// The vertices a mesh's triangles use. Parts split off a mesh (accessories, headgear) share its vertex buffer, so
// the whole buffer would also count the rest of the body (or, for borrowed headgear, the other student's body).
const drawnCache = new WeakMap();
function drawnVertices(g) {
  if (!g.index) return null;
  let used = drawnCache.get(g);
  if (!used || used.version !== g.index.version || used.source !== g.index) {
    const seen = new Uint8Array(g.attributes.position.count);
    for (const i of g.index.array) seen[i] = 1;
    const list = [];
    for (let i = 0; i < seen.length; i++) if (seen[i]) list.push(i);
    used = { list: Uint32Array.from(list), version: g.index.version, source: g.index };
    drawnCache.set(g, used);
  }
  return used.list;
}
// Bounding box of everything currently shown.
function shownBox(box = new THREE.Box3()) {
  forShownPoints((p) => box.expandByPoint(p));
  return box;
}

// ---------- export: crop to the model ----------
// The "Model" aspect: the image is exactly the model's outline as the camera sees it (over every exported
// frame), plus its outline and padding. The camera keeps its angle; a view offset crops its projection to that
// window. Measuring every vertex of every frame would be slow, so: a sample of frames and vertices aims the
// camera; every frame (up to CROP_FRAMES) with a sample of vertices finds the frames that reach furthest out
// on each side; and only those frames are measured with every vertex.
const CROP_SAMPLES = 60, CROP_FRAMES = 480;
const spread = (times, n) => (times.length ? times.filter((_, i) => i % Math.max(1, Math.ceil(times.length / n)) === 0) : [null]);
// Calls fn with the shown vertices at each of the given clip times (null: as posed now), and where they cast a
// shadow on the ground; onFrame(t) runs before each time's vertices.
function forCropPoints(picks, shadow, perMesh, fn, onFrame) {
  const sunDir = sun.position.clone().sub(sun.target.position).normalize();
  const groundY = ground.position.y, q = new THREE.Vector3();
  const add = (p) => {
    fn(p);
    if (shadow && sunDir.y > 0.05) fn(q.copy(p).addScaledVector(sunDir, -(p.y - groundY) / sunDir.y));
  };
  for (const t of picks) {
    if (t != null && action) { action.paused = false; action.enabled = true; action.time = t; }
    step(0);
    onFrame?.(t);
    withSelectedMouth(() => forShownPoints(add, perMesh, true));
  }
}
// The crop for the current view: camera placement plus the window in that square frame's NDC.
let cropCache = null;
function cropFor(times, padding, shadow) {
  const key = JSON.stringify([current?.name, motionSrc?.name, action?.getClip().name, times.length, times[0], times[times.length - 1],
    shadow, camera.matrixWorld.elements, outlineUniforms.uWidth.value, outlineUniforms.uRes.value.y, $("outline").checked, $("shader").value]);
  if (cropCache?.key !== key) cropCache = { key, ...measureCrop(times, shadow) };
  return cropWindowFor(cropCache, padding);
}
// the slow part, independent of padding: aim the camera and measure the window the model covers
function measureCrop(times, shadow) {
  const savedTime = action?.time;
  const cam = camera.clone();
  cam.clearViewOffset();
  cam.aspect = 1;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  const right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3();
  cam.matrixWorld.extractBasis(right, up, fwd);
  fwd.negate(); // camera looks down -Z
  const pts = [];
  forCropPoints(spread(times, CROP_SAMPLES), shadow, 1500, (p) => pts.push(p.clone()));
  const center = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3());
  const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), r = new THREE.Vector3();
  let d = 0;
  for (const p of pts) {
    r.copy(p).sub(center);
    d = Math.max(d, Math.max(Math.abs(r.dot(up)), Math.abs(r.dot(right))) / tan - r.dot(fwd));
  }
  d = d * 1.25 + 1e-3; // room for vertices the light pass skipped
  cam.position.copy(center).addScaledVector(fwd, -d);
  cam.near = Math.max(0.001, d / 100);
  cam.far = d * 50;
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  const ndc = new THREE.Box3(), q = new THREE.Vector3();
  // every frame, a sample of vertices: keep the two frames reaching furthest on each side
  const frames = [];
  let cur = null;
  forCropPoints(spread(times, CROP_FRAMES), shadow, 300, (p) => { q.copy(p).project(cam); ndc.expandByPoint(q); cur.box.expandByPoint(q); },
    (t) => frames.push((cur = { t, box: new THREE.Box3() })));
  const extremes = new Set();
  for (const [k, sign] of [["x", -1], ["x", 1], ["y", -1], ["y", 1]]) {
    const edge = (f) => (sign < 0 ? -f.box.min[k] : f.box.max[k]);
    for (const f of [...frames].sort((a, b) => edge(b) - edge(a)).slice(0, 2)) extremes.add(f.t);
  }
  // those frames, every vertex
  forCropPoints([...extremes], shadow, Infinity, (p) => ndc.expandByPoint(q.copy(p).project(cam)));
  if (action && savedTime != null) action.time = savedTime;
  step(0);
  return { ndc, d, tan, cam: { position: cam.position.clone(), near: cam.near, far: cam.far } };
}
// the MX outline pushes each part out by at most uOutlineWidth * uOutlineScale * 0.1 * uModelScale (world units)
function mxOutlineWorld() {
  let w = 0;
  for (const l of [...model.outlines, ...(swap ? swap.donor.outlines : []), ...cafeLook().outlines]) {
    const u = l.userData.mxMat?.uniforms;
    if (u?.uOutlineWidth) w = Math.max(w, u.uOutlineWidth.value * u.uOutlineScale.value * 0.1 * Math.max(0.01, mxSharedUniforms.uModelScale.value));
  }
  return w;
}
function cropWindowFor(c0, padding) {
  const { ndc, d, tan } = c0;
  // outlines are drawn uWidth px outside the vertices (uWidth scales with the image height), plus a pixel of
  // anti-aliasing; as a share of the image height that's f, the same NDC margin on every side
  const lines = $("outline").checked;
  const mx = $("shader").value === "mx";
  const f = (lines && !mx ? outlineUniforms.uWidth.value / Math.max(1, outlineUniforms.uRes.value.y) : 0) + 0.004;
  const size = ndc.getSize(new THREE.Vector3()), c = ndc.getCenter(new THREE.Vector3());
  const hy = size.y / (1 - 2 * f);
  let m = (hy - size.y) / 2;
  if (lines && mx) m += (mxOutlineWorld() / (d * tan)) * 1.2; // NDC spans 2 over the frame height 2 * d * tan at distance d
  const grow = 1 / Math.max(0.05, 1 - padding);
  const sx = ((size.x + 2 * m) * grow) / 2, sy = (hy * grow) / 2;
  return { win: { x0: c.x - sx, x1: c.x + sx, y0: c.y - sy, y1: c.y + sy }, cam: c0.cam,
    aspect: Math.max(0.1, Math.min(10, sx / Math.max(1e-6, sy))) };
}

// "What's in view": the camera stays exactly as on screen and the image is the part of the model visible
// there (over every exported frame), so a close-up of the head exports just the head. Windows are in the
// screen camera's NDC; the visible part is the canvas above the controls panel.
function visibleNdc() {
  const { h } = mainSize();
  const ph = $("controls").offsetHeight ? $("controls").offsetHeight + 12 : 0;
  return { x0: -1, x1: 1, y0: 1 - (2 * Math.max(1, h - ph)) / h, y1: 1 };
}
let viewCropCache = null;
function viewCropFor(times, padding, shadow) {
  const key = JSON.stringify([current?.name, motionSrc?.name, action?.getClip().name, times.length, times[0], times[times.length - 1],
    shadow, camera.matrixWorld.elements, camera.projectionMatrix.elements, visibleNdc()]);
  if (viewCropCache?.key !== key) {
    const savedTime = action?.time;
    camera.updateMatrixWorld(true);
    const vis = visibleNdc(), ndc = new THREE.Box3(), q = new THREE.Vector3(), vz = new THREE.Vector3();
    const frames = [];
    let cur = null;
    const take = (box) => (p) => {
      if (vz.copy(p).applyMatrix4(camera.matrixWorldInverse).z > -camera.near) return; // behind the camera
      q.copy(p).project(camera);
      if (q.x < vis.x0 || q.x > vis.x1 || q.y < vis.y0 || q.y > vis.y1) return; // off screen
      ndc.expandByPoint(q);
      box?.expandByPoint(q);
    };
    forCropPoints(spread(times, CROP_FRAMES), shadow, 300, (p) => take(cur.box)(p), (t) => frames.push((cur = { t, box: new THREE.Box3() })));
    const extremes = new Set();
    for (const [k, sign] of [["x", -1], ["x", 1], ["y", -1], ["y", 1]]) {
      const edge = (f) => (f.box.isEmpty() ? -Infinity : sign < 0 ? -f.box.min[k] : f.box.max[k]);
      for (const f of [...frames].sort((a, b) => edge(b) - edge(a)).slice(0, 2)) extremes.add(f.t);
    }
    forCropPoints([...extremes], shadow, Infinity, take(null));
    if (action && savedTime != null) action.time = savedTime;
    step(0);
    viewCropCache = { key, ndc, vis };
  }
  const { ndc, vis } = viewCropCache;
  const { w, h } = mainSize();
  let win;
  if (ndc.isEmpty()) win = { ...vis }; // nothing of the model in view: the whole visible area
  else {
    // outline (screen px) and anti-aliasing margin, then padding; never past the edges of the view
    const lines = $("outline").checked, mx = $("shader").value === "mx";
    const px = (lines && !mx ? outlineUniforms.uWidth.value / renderer.getPixelRatio() : 0) + 1.5;
    // MX outlines are a world-space width: in NDC, about w / (distance * tan(fov / 2)) at the model
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.zoom;
    const mxNdc = lines && mx ? (mxOutlineWorld() / (camera.position.distanceTo(controls.target) * tan)) * 1.2 : 0;
    const mx0 = (2 * px) / w + mxNdc * (h / w), my0 = (2 * px) / h + mxNdc;
    const c = ndc.getCenter(new THREE.Vector3()), sz = ndc.getSize(new THREE.Vector3());
    const grow = 1 / Math.max(0.05, 1 - padding);
    const hx = ((sz.x / 2 + mx0) * grow), hy = ((sz.y / 2 + my0) * grow);
    win = { x0: Math.max(vis.x0, c.x - hx), x1: Math.min(vis.x1, c.x + hx), y0: Math.max(vis.y0, c.y - hy), y1: Math.min(vis.y1, c.y + hy) };
  }
  const aspect = ((win.x1 - win.x0) * w) / Math.max(1e-6, (win.y1 - win.y0) * h);
  return { win, aspect: Math.max(0.1, Math.min(10, aspect)) };
}

// Keep the camera's viewing angle, but centre on the model and move in/out so that its bounds over the
// given clip times fit the frame with some padding.
function fitCamera(cam, times, padding) {
  const box = new THREE.Box3();
  const picks = times.length ? times.filter((_, i) => i % Math.max(1, Math.ceil(times.length / 24)) === 0) : [null];
  for (const t of picks) {
    if (t != null && action) { action.paused = false; action.enabled = true; action.time = t; }
    step(0);
    withSelectedMouth(() => shownBox(box));
  }
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3();
  cam.matrixWorld.extractBasis(right, up, fwd);
  fwd.negate(); // camera looks down -Z
  const tanY = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * (1 - padding);
  const tanX = tanY * cam.aspect;
  let d = 0;
  const r = new THREE.Vector3();
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    r.set(x, y, z).sub(center);
    const depth = r.dot(fwd);
    d = Math.max(d, Math.abs(r.dot(up)) / tanY - depth, Math.abs(r.dot(right)) / tanX - depth);
  }
  cam.position.copy(center).addScaledVector(fwd, -d);
  cam.near = Math.max(0.001, d / 100);
  cam.far = d * 50;
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
}

// moveCamera = false: only fit the ground, shadow and light to the scene (Keep camera)
// steady (the Reset camera button): the framing follows the pose on screen, so while a clip plays each click
// would land slightly differently (breathing, a walk cycle). If the camera is still where the last framing put
// it and the new framing is within STEADY of it, the camera stays; bigger changes (Malkuth's PhaseChange_03
// pulling in from wide to close) still re-frame, and so does any click after the camera was moved (#4).
const STEADY = 0.05; // of the camera's distance, for both the distance and the centre
let lastFraming = null; // { target, position, dist } the camera was last framed to
function frameModel(moveCamera = true, steady = false) {
  if (!model) return;
  step(0);
  withSelectedMouth(() => framePosedModel(moveCamera, steady));
}
// Where the camera starts: in front (+Z), unless the face points well away from it, as enemy models do in their
// battle idles (side-on, aiming): then in front of the face. The head bone's +Y is its forward.
const FACE_TURN = THREE.MathUtils.degToRad(30);
function faceYaw() {
  const head = model.root.getObjectByName("Bip001_Head");
  if (!head) return 0;
  head.updateWorldMatrix(true, false);
  const f = new THREE.Vector3(0, 1, 0).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
  if (Math.hypot(f.x, f.z) < 0.3) return 0; // looking straight up or down
  const yaw = Math.atan2(f.x, f.z);
  return Math.abs(yaw) > FACE_TURN ? yaw : 0;
}
function framePosedModel(moveCamera, steady) {
  model.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const frameRoots = [model.root, ...cafeLook().puppets.map((p) => p.root).filter((r) => r.visible)];
  // 背景 3D 场景 / 游戏家具也参与取景：只按学生取景时，沙发这类大件会把镜头挤到脸前、只露出局部
  if (env?.content) frameRoots.push(env.content);
  // 互动场景里的家具 / 其他学生刚加载时骨骼的 matrixWorld 还没刷新，直接按蒙皮顶点采样会把包围盒
  // 算飞（相机被拉到极远、人物缩成小点、整体错位）——先把每棵树的矩阵刷新一遍再量
  for (const fr of frameRoots) fr.updateMatrixWorld(true);
  for (const fr of frameRoots) fr.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline || !o.visible || model.props.includes(o)) return;
    const pos = o.geometry.attributes.position, used = drawnVertices(o.geometry), count = used ? used.length : pos.count;
    const stride = Math.max(1, Math.floor(count / 2000));
    for (let k = 0; k < count; k += stride) {
      const i = used ? used[k] : k;
      v.fromBufferAttribute(pos, i);
      if (o.isSkinnedMesh) o.applyBoneTransform(i, v);
      box.expandByPoint(v.applyMatrix4(o.matrixWorld));
    }
  });
  if (box.isEmpty()) box.setFromObject(model.root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const h = Math.max(size.y, Math.max(size.x, size.z) * 0.8, 0.1);
  const yaw = cafe ? 0 : faceYaw();
  const panel = $("controls").offsetHeight ? $("controls").offsetHeight + 12 : 0;
  const usable = Math.max(0.35, 1 - panel / mainSize().h);
  // 竖屏时横向视野窄得多，只按高度算距离会把宽场景（家具互动、多人胜利）裁掉
  const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
  const hHalf = Math.atan(Math.tan(vHalf) * Math.max(0.2, camera.aspect));
  const dist = Math.max(size.y / 2 / Math.tan(vHalf) / usable, size.x / 2 / Math.tan(hHalf), 0.01) * 1.15;
  const last = lastFraming, tol = last && last.dist * 0.002;
  const untouched = last && camera.position.distanceTo(last.position) < tol && controls.target.distanceTo(last.target) < tol;
  const close = untouched && Math.abs(dist / last.dist - 1) < STEADY && center.distanceTo(last.target) < STEADY * last.dist;
  if (moveCamera && !(steady && close)) {
    controls.target.copy(center);
    camera.position.set(center.x + Math.sin(yaw) * dist, center.y + h * 0.05, center.z + Math.cos(yaw) * dist);
    camera.near = dist / 100;
    camera.far = Math.max(dist * 20, envReach());
    camera.updateProjectionMatrix();
    controls.update();
    lastFraming = { target: controls.target.clone(), position: camera.position.clone(), dist };
  }
  ground.position.set(center.x, box.min.y, center.z);
  ground.scale.setScalar(h * 6);
  const s = sun.shadow.camera;
  s.left = s.bottom = -h * 1.5; s.right = s.top = h * 1.5; s.near = 0.01; s.far = h * 10;
  s.updateProjectionMatrix();
  sunCenter.copy(center);
  sunRadius = h * 1.85;
  mxSharedUniforms.uModelScale.value = Math.max(0.01, (model.height || h) / 1.25);
  syncSun();
}

// ---------- controls ----------
function syncPlayButton() {
  $("play").textContent = playing ? "❚❚" : "▶";
  $("play").setAttribute("aria-label", playing ? t("controls.pauseAria") : t("controls.playAria"));
}
function togglePlay() {
  if (!action) return;
  if (!playing && action.loop === THREE.LoopOnce && action.time >= action.getClip().duration - 1e-3) action.reset().play();
  action.paused = false;
  playing = !playing;
  syncPlayButton();
}
$("play").addEventListener("click", togglePlay);

// Frame stepping: pauses and moves by whole frames (the game's clips are 30 fps).
const FRAME = 1 / 30;
function stepFrames(n) {
  if (!action) return;
  const dur = action.getClip().duration;
  if (!(dur > 0)) return;
  playing = false;
  syncPlayButton();
  action.paused = false;
  action.enabled = true;
  const t = Math.round(action.time / FRAME + n) * FRAME;
  action.time = $("loop").checked ? ((t % dur) + dur) % dur : Math.min(dur, Math.max(0, t));
  step(0);
  syncTime();
}
$("step-back").addEventListener("click", (e) => stepFrames(e.shiftKey ? -10 : -1));
$("step-fwd").addEventListener("click", (e) => stepFrames(e.shiftKey ? 10 : 1));
function syncTime() {
  if (!action) return;
  const dur = action.getClip().duration || 1;
  const t = action.time % (dur + 1e-6);
  if (!scrubbing) $("scrub").value = String(t / dur);
  $("time").textContent = `${t.toFixed(2)} / ${dur.toFixed(2)} s`;
}

// Face close-up: keep the viewing direction, centre on the head.
function frameFace() {
  if (!model?.head) return frameModel();
  model.root.updateMatrixWorld(true);
  const h = model.height;
  const target = model.head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, h * 0.12, 0));
  const dir = camera.position.clone().sub(controls.target).normalize();
  const dist = (h * 0.8) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  controls.target.copy(target);
  camera.position.copy(target).addScaledVector(dir, dist);
  controls.update();
}
let scrubbing = false;
$("scrub").addEventListener("input", () => {
  if (!action) return;
  scrubbing = true;
  action.paused = false;
  action.enabled = true;
  action.time = Number($("scrub").value) * action.getClip().duration;
  step(0);
});
$("scrub").addEventListener("change", () => { scrubbing = false; });
$("anim").addEventListener("change", (e) => playClip(e.target.value));
$("mouth").addEventListener("change", () => step(0));
$("loop").addEventListener("change", () => action && playClip(action.getClip().name));
for (const id of ["shader", "outline", "halo"]) $(id).addEventListener("change", applyLook);
$("headgear").addEventListener("change", (e) => {
  try { localStorage.setItem(HEADGEAR_KEY, e.target.value); } catch {}
  applyHeadgear();
});
$("shader").addEventListener("change", (e) => {
  try { localStorage.setItem(SHADER_KEY, e.target.value); } catch {}
});
$("halo").addEventListener("change", (e) => {
  try { localStorage.setItem(HALO_KEY, e.target.value); } catch {}
});

function applyMxState(save = false) {
  $("mx-az").value = String(mxState.lightAzimuth);
  $("mx-az-val").textContent = `${mxState.lightAzimuth}°`;
  $("mx-el").value = String(mxState.lightElevation);
  $("mx-el-val").textContent = `${mxState.lightElevation}°`;
  $("mx-thresh").value = String(mxState.shadowThreshold);
  $("mx-thresh-val").textContent = mxState.shadowThreshold.toFixed(2);
  $("mx-sharp").value = String(mxState.lightSharpness);
  $("mx-sharp-val").textContent = mxState.lightSharpness.toFixed(3);
  $("mx-rim").value = String(mxState.rimStrength);
  $("mx-rim-val").textContent = mxState.rimStrength.toFixed(2);
  $("mx-spec").value = String(mxState.hairSpec);
  $("mx-spec-val").textContent = mxState.hairSpec.toFixed(2);
  $("mx-outline").value = String(mxState.outlineScale);
  $("mx-outline-val").textContent = `${mxState.outlineScale.toFixed(2)}×`;
  $("mx-dither").value = String(mxState.dither);
  $("mx-dither-val").textContent = mxState.dither.toFixed(2);

  syncSun();
  mxSharedUniforms.uShadowThreshold.value = mxState.shadowThreshold;
  mxSharedUniforms.uLightSharpness.value = mxState.lightSharpness;
  mxSharedUniforms.uRimStrength.value = mxState.rimStrength;
  mxSharedUniforms.uHairSpecLeveler.value = mxState.hairSpec;
  mxSharedUniforms.uOutlineScale.value = mxState.outlineScale;
  mxSharedUniforms.uDitherThreshold.value = mxState.dither;
  if (save) try { localStorage.setItem(MX_KEY, JSON.stringify(mxState)); } catch {}
}
for (const [id, key] of [
  ["mx-az", "lightAzimuth"], ["mx-el", "lightElevation"],
  ["mx-thresh", "shadowThreshold"], ["mx-sharp", "lightSharpness"],
  ["mx-rim", "rimStrength"], ["mx-spec", "hairSpec"],
  ["mx-outline", "outlineScale"], ["mx-dither", "dither"],
]) {
  $(id).addEventListener("input", (e) => { mxState[key] = Number(e.target.value); applyMxState(true); });
}
const setMxPanel = (open) => {
  if (open) setBgPanel(false); // they share the corner
  $("mx-panel").classList.toggle("hidden", !open);
  $("mx-tune-btn").setAttribute("aria-expanded", String(open));
};
$("mx-tune-btn").addEventListener("click", () => setMxPanel($("mx-panel").classList.contains("hidden")));
$("mx-close").addEventListener("click", () => setMxPanel(false));
$("mx-reset").addEventListener("click", () => {
  Object.assign(mxState, MX_DEFAULTS);
  resetMxUniforms();
  try { localStorage.removeItem(MX_KEY); } catch {}
  applyMxState(false);
});
applyMxState(false);
syncMxUi();
$("props").addEventListener("change", (e) => {
  try { localStorage.setItem(PROPS_KEY, e.target.value); } catch {}
  const hadFurniture = cafe?.furn?.p.root.visible;
  applyFurniture();
  step(0);
  if (cafe?.furn && cafe.furn.p.root.visible !== hadFurniture) frameModel(false); // refit the ground, leave the camera
});
// ---------- background: colour, or an image from the viewer's own library ----------
// Photos are drawn by a screen-filling backdrop quad (fitted to each viewport); photospheres and skyboxes are
// scene.background, so they turn with the camera. The colour stays underneath: it shows in preview tiles, around a
// "whole image" photo, and whenever no image is picked.
const bgColour = scene.background; // the THREE.Color the colour picker edits
const backdrop = makePhotoBackdrop();
scene.add(backdrop.quad);
const BG_PICK_KEY = "ba-viewer-bg-pick";
let bgItems = [];            // the library, oldest first
let bgPicked = null;         // the item shown, or null for the colour
let bgTexture = null;        // its texture
let bgToken = 0;
const bgSession = !("indexedDB" in window); // nothing to remember items in: they last until reload
function setBackground(value, save = true) {
  $("bg").value = value;
  bgColour.set(value);
  backdrop.uniforms.uColor.value.set(value);
  try {
    if (save && value !== BG_DEFAULT) localStorage.setItem(BG_KEY, value);
    else localStorage.removeItem(BG_KEY);
  } catch {}
  syncBgButton();
}
backdrop.uniforms.uColor.value.set($("bg").value);
// what's drawn: the picked item's texture with its settings, or the colour
function applyBackground() {
  const it = bgPicked, st = { ...BG_DEFAULTS, ...(it?.settings ?? {}) };
  const photo = !!(it && bgTexture && it.kind === "photo");
  const env = !!(it && bgTexture && it.kind !== "photo");
  backdrop.quad.visible = photo;
  if (photo) {
    backdrop.uniforms.uMap.value = bgTexture;
    backdrop.uniforms.uImgAspect.value = bgTexture.userData.aspect || 1;
    backdrop.uniforms.uContain.value = st.fit === "contain" ? 1 : 0;
    backdrop.uniforms.uIntensity.value = st.brightness;
    backdrop.uniforms.uBias.value = st.blur * 8;
  }
  scene.background = env ? bgTexture : bgColour;
  scene.backgroundIntensity = env ? st.brightness : 1;
  scene.backgroundBlurriness = env ? st.blur : 0;
  scene.backgroundRotation.set(0, env ? THREE.MathUtils.degToRad(st.rotation) : 0, 0);
  syncBgButton();
}
async function pickBackground(item, save = true) {
  if (item && renderer.software) { notice(t("notice.bgNeedsWebgl")); return; }
  const token = ++bgToken;
  bgMessage("");
  if (save) try { item ? localStorage.setItem(BG_PICK_KEY, item.id) : localStorage.removeItem(BG_PICK_KEY); } catch {}
  let tex = null;
  if (item) {
    try {
      const built = await buildTexture(item, Math.min(renderer.capabilities.maxTextureSize, 8192));
      tex = built.texture;
      tex.userData.aspect = built.aspect;
    } catch (e) {
      console.error(e);
      if (token === bgToken) bgMessage(t("bg.loadFailed", { name: item.name }));
      item = null;
    }
  }
  if (token !== bgToken) { tex?.dispose(); return; }
  const old = bgTexture;
  bgPicked = item;
  bgTexture = tex;
  applyBackground();
  old?.dispose();
  renderBgPanel();
}
function bgMessage(text) {
  $("bg-msg").textContent = text;
  $("bg-msg").classList.toggle("hidden", !text);
}
function syncBgButton() {
  const sw = $("bg-swatch");
  sw.style.background = $("bg").value;
  const thumb = bgPicked && bgThumbUrl(bgPicked);
  sw.style.backgroundImage = thumb ? `url("${thumb}")` : "";
}
const bgThumbUrls = new Map(); // item id -> object URL of its thumbnail
function bgThumbUrl(item) {
  if (!item.thumb) return null;
  if (!bgThumbUrls.has(item.id)) bgThumbUrls.set(item.id, URL.createObjectURL(item.thumb));
  return bgThumbUrls.get(item.id);
}
function renderBgPanel() {
  const grid = $("bg-grid");
  grid.replaceChildren();
  const tile = (label, selected, onPick, extra) => {
    const b = document.createElement("div");
    b.className = "bg-tile";
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", String(selected));
    b.tabIndex = 0;
    b.title = label;
    b.addEventListener("click", onPick);
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(); } });
    extra(b);
    grid.append(b);
  };
  tile(t("bg.colour"), !bgPicked, () => pickBackground(null), (b) => {
    b.classList.add("bg-tile-colour");
    b.style.background = $("bg").value;
  });
  for (const it of bgItems.filter((x) => x.kind !== "scene")) {
    tile(it.name, bgPicked?.id === it.id, () => bgPicked?.id !== it.id && pickBackground(it), (b) => {
      const url = bgThumbUrl(it);
      if (url) b.style.backgroundImage = `url("${url}")`;
      const badge = document.createElement("span");
      badge.className = "bg-badge";
      badge.textContent = t(`bg.kind.${it.kind}.short`);
      const del = document.createElement("button");
      del.type = "button";
      del.className = "bg-del";
      del.textContent = "✕";
      del.title = del.ariaLabel = t("bg.remove", { name: it.name });
      del.addEventListener("click", (e) => { e.stopPropagation(); removeBackground(it); });
      b.append(badge, del);
    });
  }
  // settings of the picked image
  const it = bgPicked, st = { ...BG_DEFAULTS, ...(it?.settings ?? {}) };
  $("bg-settings").classList.toggle("hidden", !it);
  if (it) {
    $("bg-kind").value = it.kind;
    // a single image can be read as a photo, a photosphere or a cross skybox; six faces only as a skybox
    for (const op of $("bg-kind").options) op.disabled = it.files.length === 6 && op.value !== "skybox";
    $("bg-fit-row").classList.toggle("hidden", it.kind !== "photo");
    $("bg-rot-row").classList.toggle("hidden", it.kind === "photo");
    $("bg-fit").value = st.fit;
    $("bg-rot").value = st.rotation;
    $("bg-bright").value = st.brightness;
    $("bg-blur").value = st.blur;
  }
  syncBgLabels();
  renderBgRecent();
}
function syncBgLabels() {
  $("bg-rot-val").textContent = `${Math.round($("bg-rot").value)}°`;
  $("bg-bright-val").textContent = `${Math.round($("bg-bright").value * 100)}%`;
  $("bg-blur-val").textContent = Number($("bg-blur").value).toFixed(2);
}
async function persistBg(item) {
  if (bgSession) return true;
  try { await saveItem(item); return true; }
  catch (e) {
    console.warn("[backgrounds] couldn't save:", e);
    bgMessage(t(e?.name === "QuotaExceededError" ? "bg.quota" : "bg.saveFailed"));
    return false;
  }
}
// adds files from the file picker or a drop: six named faces become one skybox, anything else one item per image
async function addBackgroundFiles(fileList) {
  const scenes = [...fileList].filter(isGlb);
  if (scenes.length) await addEnvFiles(scenes);
  const files = [...fileList].filter((f) => f.type.startsWith("image/"));
  if (!files.length) return;
  const faces = sixFaces(files);
  const groups = faces ? [faces] : files.map((f) => [f]);
  if (bgItems.length + groups.length > BG_MAX_ITEMS) { bgMessage(t("bg.full", { n: BG_MAX_ITEMS })); return; }
  let last = null;
  for (const g of groups) {
    try {
      const kind = faces ? "skybox" : (await analyse(g[0])).kind;
      const item = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        name: faces ? g[0].name.replace(/[_\-. ]*(px|posx|pos_x|right|rt)?\.[^.]+$/i, "") || "天空盒" : g[0].name.replace(/\.[^.]+$/, ""),
        kind, files: g.map((f) => new Blob([f], { type: f.type })), thumb: await makeThumb(faces ? g[4] : g[0]),
        settings: { ...BG_DEFAULTS }, added: Date.now(),
      };
      if (!(await persistBg(item))) break;
      bgItems.push(item);
      last = item;
    } catch (e) {
      console.error(e);
      bgMessage(t("bg.loadFailed", { name: g[0].name }));
    }
  }
  renderBgPanel();
  if (last) await pickBackground(last);
}
async function removeBackground(item) {
  await deleteItem(item.id);
  bgItems = bgItems.filter((x) => x !== item);
  const url = bgThumbUrls.get(item.id);
  if (url) { URL.revokeObjectURL(url); bgThumbUrls.delete(item.id); }
  if (bgPicked?.id === item.id) await pickBackground(null);
  else renderBgPanel();
}
// a setting of the picked image changed: show it now, save it shortly after
let bgSaveTimer = 0;
function setBgSetting(key, value) {
  if (!bgPicked) return;
  bgPicked.settings = { ...BG_DEFAULTS, ...bgPicked.settings, [key]: value };
  applyBackground();
  syncBgLabels();
  clearTimeout(bgSaveTimer);
  const it = bgPicked;
  bgSaveTimer = setTimeout(() => persistBg(it), 300);
}
// recent colours: the last few picked, newest first (the native picker keeps no history in most browsers)
const BG_RECENT_KEY = "ba-viewer-bg-recent", BG_RECENT_MAX = 8;
let bgRecent = [];
try {
  const saved = JSON.parse(localStorage.getItem(BG_RECENT_KEY) || "[]");
  if (Array.isArray(saved)) bgRecent = saved.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, BG_RECENT_MAX);
} catch {}
function rememberColour(value) {
  value = value.toLowerCase();
  bgRecent = [value, ...bgRecent.filter((c) => c !== value)].slice(0, BG_RECENT_MAX);
  try { localStorage.setItem(BG_RECENT_KEY, JSON.stringify(bgRecent)); } catch {}
  renderBgRecent();
}
function renderBgRecent() {
  const row = $("bg-recent");
  row.replaceChildren(...bgRecent.map((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "bg-recent-swatch";
    b.style.background = c;
    b.title = b.ariaLabel = c;
    b.setAttribute("aria-pressed", String(!bgPicked && c === $("bg").value.toLowerCase()));
    // a recent colour is a colour background: it also leaves any picked image
    b.addEventListener("click", () => {
      setBackground(c);
      rememberColour(c);
      if (bgPicked) pickBackground(null);
      else renderBgPanel();
    });
    return b;
  }));
  row.classList.toggle("hidden", !bgRecent.length);
}
$("bg").addEventListener("input", (e) => { setBackground(e.target.value); renderBgPanel(); });
$("bg").addEventListener("change", (e) => rememberColour(e.target.value)); // the picker closed on a colour
$("bg-reset").addEventListener("click", () => { setBackground(BG_DEFAULT, false); renderBgPanel(); });
$("bg-fit").addEventListener("change", (e) => { setBgSetting("fit", e.target.value); });
$("bg-rot").addEventListener("input", (e) => setBgSetting("rotation", Number(e.target.value)));
$("bg-bright").addEventListener("input", (e) => setBgSetting("brightness", Number(e.target.value)));
$("bg-blur").addEventListener("input", (e) => setBgSetting("blur", Number(e.target.value)));
$("bg-kind").addEventListener("change", async (e) => {
  const it = bgPicked;
  if (!it) return;
  it.kind = e.target.value;
  persistBg(it);
  await pickBackground(it);
});
function setBgPanel(open) {
  if (open) setMxPanel(false);
  $("bg-panel").classList.toggle("hidden", !open);
  $("bg-btn").setAttribute("aria-expanded", String(open));
  if (open) renderBgPanel();
}
$("bg-btn").addEventListener("click", () => setBgPanel($("bg-panel").classList.contains("hidden")));
$("bg-close").addEventListener("click", () => setBgPanel(false));
$("bg-add").addEventListener("click", () => $("bg-file").click());
$("bg-file").addEventListener("change", async (e) => {
  await addBackgroundFiles(e.target.files);
  e.target.value = "";
});
// dropping images anywhere on the view adds them
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
$("stage").addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  $("stage").classList.add("bg-drop");
});
$("stage").addEventListener("dragleave", (e) => { if (!$("stage").contains(e.relatedTarget)) $("stage").classList.remove("bg-drop"); });
$("stage").addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  $("stage").classList.remove("bg-drop");
  const dropped = [...e.dataTransfer.files];
  // 拖进来的全是 .glb 就当作本地模型导入（与「导入 GLB」按钮共用 importLocalFiles）
  if (dropped.length && dropped.every((f) => /\.glb$/i.test(f.name))) {
    importLocalFiles(dropped);
    return;
  }
  if (renderer.software) { notice(t("notice.bgNeedsWebgl")); return; }
  setBgPanel(true);
  addBackgroundFiles(e.dataTransfer.files);
});
// restore the library and the last pick
const bgLoaded = listItems().then((items) => {
  bgItems = items;
  let id = null;
  try { id = localStorage.getItem(BG_PICK_KEY); } catch {}
  const it = id && items.find((x) => x.id === id && x.kind !== "scene");
  if (it && !renderer.software) pickBackground(it, false);
  else renderBgPanel();
});
syncBgButton();
$("reset-cam").addEventListener("click", () => frameModel(true, true));
// ---------- export ----------
// Off-screen renderer used by export.js: poses the model at exact clip times and reads frames back at any
// size, optionally with a transparent background.
let exporting = false;
const exportRenderer = {
  info() {
    const clip = action?.getClip();
    const motion = motionSrc ? ` + ${title(motionSrc)}` : "";
    return {
      ready: !!model && !loadingPair,
      clip: zhClip(clip?.name ?? "", furnitureZh),
      duration: clip?.duration ?? 0,
      time: action ? Math.min(action.time, clip.duration || 0) : 0,
      speed: Number($("speed").value) || 1,
      viewportAspect: mainSize().w / mainSize().h,
      base: `${title(current) ?? "模型"}${motion}${clip ? " - " + zhClip(clip.name, furnitureZh) : ""}`,
    };
  },
  // width / height for the "Model" aspect
  cropAspect({ times = [], padding = 0.08, shadow = true, crop = "model" }) {
    if (!model) return 1;
    return (crop === "view" ? viewCropFor(times, padding, shadow) : cropFor(times, padding, shadow)).aspect;
  },
  begin({ width, height, transparent, shadow, fit = false, crop = false, padding = 0.08, times = [] }) {
    if (renderer.software || renderer.getContext().isContextLost()) throw new Error(t("export.needsWebgl"));
    const saved = {
      playing, time:action?.time, paused:action?.paused, enabled:action?.enabled, background:scene.background, backdrop:backdrop.quad.visible, env:envRoot.visible, envTime:env?.action?.time, ground:ground.visible, castShadow:sun.castShadow,
      uRes: outlineUniforms.uRes.value.clone(), uWidth: outlineUniforms.uWidth.value,
      clearColor: renderer.getClearColor(new THREE.Color()), clearAlpha: renderer.getClearAlpha(),
    };
    exporting = true;
    this.state = { saved, rt:null };
    playing = false;
    syncPlayButton();
    // 手机上不开 MSAA：4× 采样在移动 GPU 上会直接把导出速度砍半
    const mobileExport = matchMedia("(pointer: coarse)").matches || innerWidth <= 720;
    const rt = new THREE.WebGLRenderTarget(width, height, { samples: mobileExport ? 0 : 4 });
    this.state.rt = rt;
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const cam = camera.clone();
    cam.clearViewOffset();
    cam.aspect = width / height;
    cam.updateProjectionMatrix();
    let lineScale = height / Math.max(1, saved.uRes.y); // outline px: same share of the image height as on screen
    if (crop === "view") {
      // the screen camera as it is, its view offset narrowed to the window: full frame = the canvas, scaled
      const { win } = viewCropFor(times, padding, shadow);
      const { w: sw, h: sh } = mainSize(), v = camera.view;
      const k = height / (((win.y1 - win.y0) / 2) * sh);
      cam.aspect = camera.aspect;
      cam.setViewOffset(v.fullWidth * k, v.fullHeight * k, (v.offsetX + ((win.x0 + 1) / 2) * sw) * k, (v.offsetY + ((1 - win.y1) / 2) * sh) * k, width, height);
      cam.updateProjectionMatrix();
      lineScale = k / renderer.getPixelRatio(); // keep outlines as thick, relative to the model, as on screen
    } else if (crop) {
      // square frustum aimed at the model; the view offset renders just the model's window of it
      const { win, cam: at } = cropFor(times, padding, shadow);
      cam.aspect = 1;
      cam.position.copy(at.position); cam.near = at.near; cam.far = at.far;
      cam.updateMatrixWorld(true);
      const full = height / ((win.y1 - win.y0) / 2);
      cam.setViewOffset(full, full, ((win.x0 + 1) / 2) * full, ((1 - win.y1) / 2) * full, width, height);
      cam.updateProjectionMatrix();
    } else if (fit) fitCamera(cam, times, padding);
    // keep outlines the same thickness relative to the image as on screen
    outlineUniforms.uRes.value.set(width, height);
    outlineUniforms.uWidth.value = saved.uWidth * lineScale;
    if (transparent) { scene.background = null; backdrop.quad.visible = false; envRoot.visible = false; renderer.setClearColor(0x000000, 0); }
    ground.visible = sun.castShadow = shadow;
    this.state = {
      saved, rt, cam, width, height, transparent,
      buf: new Uint8Array(width * height * 4),
      // 逐帧复用的输出缓冲：编码器都是同步读走这一帧的数据，不需要每帧再分配一块
      out: new Uint8ClampedArray(width * height * 4),
    };
  },
  frame(t) {
    if (renderer.getContext().isContextLost()) throw new Error("图形加速已中断，导出已停止。");
    const { rt, cam, width: w, height: h, transparent, buf, out } = this.state;
    if (action) { action.paused = false; action.enabled = true; action.time = t; }
    step(0);
    if (env?.action) { env.action.time = t % (env.action.getClip().duration || 1); env.mixer.update(0); } // animated environments match the frame
    renderer.setRenderTarget(rt);
    renderer.clear();
    withSelectedMouth(() => renderer.render(scene, cam));
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    renderer.setRenderTarget(null);
    const row = w * 4;
    for (let y = 0; y < h; y++) out.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    if (transparent) {
      // anti-aliased edges against a transparent clear come out premultiplied; undo that
      for (let i = 0; i < out.length; i += 4) {
        const a = out[i + 3];
        if (a > 0 && a < 255) {
          const k = 255 / a;
          out[i] = Math.min(255, out[i] * k); out[i + 1] = Math.min(255, out[i + 1] * k); out[i + 2] = Math.min(255, out[i + 2] * k);
        }
      }
    }
    return out;
  },
  end() {
    const st = this.state;
    if (!st) return;
    const { saved, rt } = st;
    this.state = null;
    exporting = false;
    renderer.setRenderTarget(null);
    rt?.dispose();
    scene.background = saved.background;
    backdrop.quad.visible = saved.backdrop;
    envRoot.visible = saved.env;
    if (env?.action && saved.envTime != null) { env.action.time = saved.envTime; env.mixer.update(0); }
    ground.visible = saved.ground;
    sun.castShadow = saved.castShadow;
    renderer.setClearColor(saved.clearColor, saved.clearAlpha);
    outlineUniforms.uRes.value.copy(saved.uRes);
    outlineUniforms.uWidth.value = saved.uWidth;
    if (action && saved.time != null) {
      action.time = saved.time;
      action.paused = saved.paused;
      action.enabled = saved.enabled;
    }
    playing = saved.playing;
    step(0);
    syncPlayButton();
    clock.getDelta();
    resize();
  },
};
$("export-btn").addEventListener("click", async () => {
  if (!model || renderer.software) return;
  try {
    const { openExport } = await import("./export.js");
    await openExport(exportRenderer);
  } catch (e) {
    console.warn("[export]", e);
    notice(t("notice.exportFail"));
  }
});
// ---------- random pick & swap ----------
// Picks from the students currently listed (so search and "Downloaded only" narrow it down).
function randomPick() {
  const shown = [...document.querySelectorAll("#list button.item")].map((b) => byName.get(b.dataset.name));
  const pool = shown.filter(m => m && m !== current && m !== motionSrc &&
    (pickMode !== "motion" || canPair(m, current)) && (partIndex() < 0 || canPair(m, cafe?.others[partIndex()]?.orig)));
  if (!pool.length) notice(t("notice.noMoreRandom"));
  if (!pool.length) return;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  if (partIndex() >= 0 && cafe?.others[partIndex()]) { setParticipant(partIndex(), pick); setPickMode("model"); }
  else if (pickMode === "voice") { voiceTarget = pick; renderList(); openVoiceDialog(pick); }
  else if (pickMode === "motion" && current) load(current, pick);
  else load(pick, motionSrc === pick ? null : motionSrc);
}
$("random-btn").addEventListener("click", randomPick);
$("empty-random").addEventListener("click", () => {
  const all = models.filter((m) => !m.mergedInto);
  load(all[Math.floor(Math.random() * all.length)], null);
});
function swapPair() {
  if (current && motionSrc) load(motionSrc, current);
}
$("swap-pair").addEventListener("click", swapPair);

// ---------- keyboard shortcuts ----------
const shortcuts = $("shortcuts-dialog");

const toggleShortcuts = () => (shortcuts.open ? shortcuts.close() : shortcuts.showModal());
$("shortcuts-btn").addEventListener("click", toggleShortcuts);
$("close-shortcuts").addEventListener("click", () => shortcuts.close());
shortcuts.addEventListener("click", (e) => { if (e.target === shortcuts) shortcuts.close(); });
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!langMenu.hidden && e.key === "Escape") {
    e.preventDefault();
    setLangMenuOpen(false);
    langBtn.focus();
    return;
  }
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
    if (e.key === "Escape") document.activeElement.blur();
    return;
  }
  if ($("export-dialog").open) return;
  if ($("voice-dialog")?.open) return;
  if (e.key === "?") { e.preventDefault(); toggleShortcuts(); return; }
  if (shortcuts.open) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const act = {
    "/": () => { setSidebar(true); $("search").focus(); },
    m: () => { setSidebar(true); setPickMode(pickMode === "model" ? "motion" : pickMode === "motion" ? "voice" : "model"); },
    s: () => {
      // phones: the sidebar is a slide-over ("open"); wider screens: it's hidden via "side-hidden"
      const shown = innerWidth <= 720 ? $("sidebar").classList.contains("open") : !$("app").classList.contains("side-hidden");
      setSidebar(!shown);
    },
    h: () => setControls($("app").classList.contains("controls-hidden")),
    t: cycleTheme,
    n: randomPick,
    p: () => setPreviewsOpen(!previewsOpen()),
    b: () => $("bg-btn").click(),
    d: () => togglePerf(),
  }[k] ?? (model && {
    " ": togglePlay,
    ArrowLeft: () => stepFrames(e.shiftKey ? -10 : -1),
    ArrowRight: () => stepFrames(e.shiftKey ? 10 : 1),
    ",": () => stepFrames(-1),
    ".": () => stepFrames(1),
    l: () => { $("loop").checked = !$("loop").checked; $("loop").dispatchEvent(new Event("change")); },
    r: () => frameModel(true, true),
    f: frameFace,
    x: swapPair,
    e: () => $("export-btn").click(),
  }[k]);
  if (!act) return;
  e.preventDefault();
  act();
});

$("delete-model").addEventListener("click", async () => {
  if (!current) return;
  const key = modelUrl(current);
  await pendingWrites.get(key);
  await cacheDelete(key);
  resetOfflineMark();
  await refreshCacheState();
});
$("clear-all").addEventListener("click", async () => {
  await Promise.allSettled([...pendingWrites.values()]);
  try { await caches.delete(CACHE_NAME); } catch {}
  resetOfflineMark();
  cachePromise = null;
  await refreshCacheState();
});

// ---------- deep links ----------
function updateHash() {
  if (!current || loadingPair) return;
  const privatePair = !!(current.localFile || motionSrc?.localFile || cafe?.others.some(o => o.entry.localFile));
  $("share-link").disabled = privatePair;
  if (privatePair) {
    if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
    return;
  }
  const p = new URLSearchParams({ model: current.name });
  if (motionSrc) p.set("motion", motionSrc.name);
  if (cafe) {
    p.set("furniture", cafe.it.id);
    const picks = [...cafePicks()].map(([track, e]) => `${track}:${e.name}`);
    if (picks.length) p.set("with", picks.join("|"));
  }
  else if (action) p.set("anim", action.getClip().name);
  if (env?.key.startsWith("furn:")) p.set("env", env.key.slice(5)); // uploaded environments are local files
  if (location.hash !== "#" + p.toString()) history.replaceState(history.state, "", "#" + p.toString());
}
let linkRevision = 0;
async function fromHash() {
  const revision = ++linkRevision;
  const p = linkParams(location.hash);
  const resolve = (n) => { const e = byName.get(n ?? ""); return e?.mergedInto ? byName.get(e.mergedInto) : e; };
  const m = resolve(p.get("model"));
  const mo = resolve(p.get("motion")) ?? null;
  const fu = p.get("furniture");
  const picks = new Map();
  for (const w of (p.get("with") ?? "").split("|")) {
    const k = w.indexOf(":"), e = k > 0 && resolve(w.slice(k + 1));
    if (e) picks.set(w.slice(0, k), e);
  }
  const ev = p.get("env"), anim = p.get("anim");
  if (!m) {
    if (p.has("model")) notice(t("notice.linkModelMissing"));
    return;
  }
  if (loadingPair || model?.entry !== m || (swap?.donor.entry ?? null) !== mo) {
    if (!await load(m, mo, anim, false)) return;
  } else if (!fu) {
    if (anim && driver().clips.some(c => c.name === anim)) playClip(anim);
    else if (anim || cafe) { clearCafe(); setClips(); syncCafeOptions(); }
    else updateHash();
  }
  const token = loadToken, before = action, interaction = cafeToken;
  if ((ev && !furnitureEnvs.some(f => f.id === ev)) || (fu && !cafeData.interactions.some(it => it.id === fu))) {
    await interactionsReady;
  }
  if (revision !== linkRevision || token !== loadToken || action !== before || interaction !== cafeToken) return;
  if (ev && envWanted !== "furn:" + ev && envReady) void pickEnv("furn:" + ev);
  if (fu) {
    if (!cafeData.interactions.some(it => it.id === fu)) notice(t("notice.cafeUnavailable"));
    else await loadCafe(fu, picks);
  }
}
function followLink() { fromHash().catch(e => { console.warn("[link]", e); notice(t("notice.linkLoadFail")); }); }
$("share-link").onclick = async () => {
  if (!current || loadingPair || current.localFile || motionSrc?.localFile) return;
  updateHash();
  if ($("share-link").disabled) return;
  const url = (LOOPBACK ? PUBLIC_SITE : location.origin + location.pathname) + location.hash;
  try { await navigator.clipboard.writeText(url); notice(t("notice.linkCopied")); }
  catch { window.prompt("复制当前组合链接", url); }
};


// ---------- cafe furniture interactions ----------
// furniture/cafe_interactions.json describes each interaction as a looping timeline: clip segments for the
// furniture and for each student slot, plus mouth-change events. The segments are spliced into one clip per
// puppet, so the usual play/scrub controls drive everything; furniture and other students follow the model's time.
// Keep bundled field and victory interactions available even when every mirror is offline.
const cafeData = { interactions: [] };
let interactionsReady = Promise.resolve();
const byFile = new Map(models.map((m) => [m.file, m]));
// in-game furniture names (SchaleDB; fandom wiki for the one SchaleDB lacks), keyed by furniture id
// "Together" interactions: the game plays a piece's MakeTrack groups (each student's own seat) and its
// RequiredTrack + AddTrack groups side by side when those students are all in the cafe, but the export lists
// each group separately (e.g. the Tea Party Table: Seia + Mika, and Nagisa). Combine the groups that fit
// (same length, different students; the biggest groups first) into one extra interaction.
function addTogether(items) {
  const grouped = new Map();
  for (const it of items) {
    if (!grouped.has(it.furnitureId)) grouped.set(it.furnitureId, []);
    grouped.get(it.furnitureId).push(it);
  }
  for (const [fid, list] of grouped) {
    const groups = list.filter((it) => /__(Make|Required|Add)Track_/.test(it.id))
      .sort((a, b) => b.studentSlots.length - a.studentSlots.length);
    const picked = [], used = new Set();
    for (const it of groups) {
      const files = it.studentSlots.map((sl) => sl.studentGlb);
      if (files.some((f) => used.has(f)) || (picked.length && Math.abs(it.duration - picked[0].duration) > 0.05)) continue;
      picked.push(it);
      files.forEach((f) => used.add(f));
    }
    if (picked.length < 2) continue;
    // the furniture's own motion: prefer a group that animates it (not just its Idle clip)
    const moving = picked.find((it) => it.furnitureTracks.some((t) => t.segments.some((g) => !/_Idle$/i.test(g.clip)))) ?? picked[0];
    items.push({
      id: `${fid}__Together`, furnitureId: fid, furnitureGlb: picked[0].furnitureGlb,
      duration: Math.max(...picked.map((it) => it.duration)), loop: true, multiStudent: true,
      furnitureTracks: moving.furnitureTracks, studentSlots: picked.flatMap((it) => it.studentSlots),
    });
  }
}
// Victory interactions (CharacterVictoryInteractionExcel): students in neighbouring lineup slots play
// paired Victory_Start/End_Interaction clips from their own models. Start plays once, then End loops.
// The clips already hold each student's place in the formation (offsets from one shared centre, e.g.
// Reisa (Magical) starts behind Suzumi to peek over her shoulder), so everyone stands at the origin,
// apart from a few slots that need a measured "offset" (Kei held by Arisu (Battle)).
// The game's victory stage (Timeline_Victory.prefab, as its timeline places the slots at runtime): slots 1-4
// stand in a shallow arc, left to right from the camera, each turned slightly inward; Special slots 5 and 6
// share slots 2 and 3. Each victory clip plays relative to its own slot. Unity -> viewer: z negated
// (the victory camera looks along +z in Unity), yaw = 180 deg - Unity yaw.
const stageSlot = (x, z, unityYaw) => ({ position: [x, 0, -z], yaw: THREE.MathUtils.degToRad(180 - unityYaw) });
const VICTORY_STAGE = {
  1: stageSlot(-1.0, 0.0, 160), 2: stageSlot(-0.37, 0.41, 175), 3: stageSlot(0.37, 0.41, 185),
  4: stageSlot(1.0, 0.0, 200), 5: stageSlot(-0.37, 0.41, 175), 6: stageSlot(0.37, 0.41, 185),
};
for (const g of victoryData) {
  const total = Math.max(...g.slots.map((sl) => sl.startDur)) + 2 * Math.max(...g.slots.map((sl) => sl.endDur));
  const studentSlots = g.slots.map((sl) => {
    const segments = [{ clip: sl.start, start: 0, duration: sl.startDur, clipIn: 0, timeScale: 1 }];
    for (let t = sl.startDur; t < total - 1e-3; t += sl.endDur) {
      segments.push({ clip: sl.end, start: t, duration: Math.min(sl.endDur, total - t), clipIn: 0, timeScale: 1 });
    }
    const slot = g.layout === "stage" ? VICTORY_STAGE[sl.position] : null;
    const anchor = slot ? { position: slot.position, yaw: slot.yaw } : { position: sl.offset ?? [0, 0, 0] };
    return { trackName: String(sl.position), studentGlb: sl.file, segments, events: [], anchor };
  });
  cafeData.interactions.push({ id: g.id, kind: "victory", variant: g.variant ?? null, furnitureId: null, furnitureGlb: null,
    furnitureTracks: [], duration: total, loop: true, multiStudent: true, studentSlots });
}
// Field interactions (field-interactions.json): story-map props (Seia's gym ball, Hina (Pajama)'s bed, ...)
// whose clips are named after the student clip they go with. Both are authored around the same origin.
// Each entry is a list of steps played in order (Start, the Ing part repeated, End), then looped.
for (const g of fieldData) {
  const studentSegs = g.students.map(() => []), furnSegs = [];
  let t = 0;
  for (const st of g.steps) {
    for (let k = 0; k < st.repeat; k++, t += st.duration) {
      st.students.forEach((clip, i) => studentSegs[i].push({ clip, start: t, duration: st.duration, clipIn: 0, timeScale: 1 }));
      if (st.furniture) furnSegs.push({ clip: st.furniture, start: t, duration: st.duration, clipIn: 0, timeScale: 1 });
    }
  }
  cafeData.interactions.push({ id: g.id, kind: "field", name: g.name, furnitureId: g.furnitureId,
    furnitureGlb: g.furnitureGlb, duration: t, loop: true, multiStudent: g.students.length > 1,
    furnitureTracks: furnSegs.length ? [{ segments: furnSegs }] : [],
    studentSlots: g.students.map((file, i) => ({ trackName: String(i), studentGlb: file, segments: studentSegs[i], events: [], anchor: { position: [0, 0, 0] } })) });
}
const cafeByFile = new Map();
function indexInteractions() {
  cafeByFile.clear();
  modelTags.clear();
  for (const it of cafeData.interactions) {
    for (const s of it.studentSlots) {
      if (!cafeByFile.has(s.studentGlb)) cafeByFile.set(s.studentGlb, []);
      const list = cafeByFile.get(s.studentGlb);
      if (!list.includes(it)) list.push(it);
    }
  }
  for (const [file, list] of cafeByFile) {
    modelTags.set(file, {
      furniture: list.some((it) => it.kind !== "victory"),
      victory: list.some((it) => it.kind === "victory"),
      shared: Math.max(0, ...list.map((it) => it.studentSlots.length).filter((n) => n > 1)), // largest shared group
    });
  }
}
indexInteractions();
const assetUrl = repoUrl;
async function fetchAsset(path, signal) {
  const key = repoUrl(path);
  const isJson = path.endsWith(".json");
  function validate(data) {
    if (isJson) {
      const json = JSON.parse(new TextDecoder().decode(data));
      if (path === "furniture/cafe_interactions.json" && !Array.isArray(json.interactions)) throw new Error("互动清单格式有误");
    } else if (/\.glb$/i.test(path)) validateGlb(data);
    return data;
  }
  const hit = await cachedRead(async () => (await cacheGet(key))?.arrayBuffer());
  checkAbort(signal);
  if (hit) {
    try { return validate(hit); } catch { void cacheDelete(key); }
  }
  const local = localUrl(path);
  const targets = mirrorList(path).filter(u => u !== local);
  if (LOOPBACK) targets.unshift(local);
  const candidates=navigator.onLine === false ? targets.filter(u=>u===local) : targets;
  if (!candidates.length) throw new Error("资源未缓存，请先联网。");
  const {buffer} = await fetchAvailable(candidates, { signal, timeout:isJson ? 3000 : 5500, idle:10000 },validate);
  checkAbort(signal);
  void cachePut(key, new Blob([buffer], { type:isJson ? "application/json" : "model/gltf-binary" }));
  return buffer;
}

// ---------- 3D environment ----------
// A scene the students stand in: one of the fork's furniture pieces (stages, pools, the Gehenna balcony…) or a GLB
// from the viewer's own computer, kept in the background library (IndexedDB). It sits under the image background
// (both can be used), shows the students' shadows (the ground plane, drawn over its floor), and is placed with scale,
// rotation, offsets and height ("Snap to floor" puts the surface under the students at their feet). Game furniture
// follows the shader and outline settings like interaction furniture; uploads keep their own materials, with a
// neutral studio reflection so metal doesn't go black (on their materials only: the students' look is unchanged).
const ENV_PICK_KEY = "ba-viewer-env-pick", ENV_PLACE_KEY = "ba-viewer-env-place";
const ENV_PLACE_DEFAULT = { scale: 1, rotation: 0, x: 0, z: 0, y: 0 };
let envToken = 0;
let roomEnvMap = null;
function isGlb(f) { return /\.glb$/i.test(f.name) || f.type === "model/gltf-binary"; }
// every furniture piece the interaction data uses, by display name
function buildFurnitureEnvs() {
  const byId = new Map();
  for (const it of cafeData?.interactions ?? []) {
    if (it.furnitureId && it.furnitureGlb && !byId.has(it.furnitureId)) {
      const en = it.name ?? furnitureNames[it.furnitureId] ?? it.furnitureId.replace(/^my_/, "").replace(/_/g, " ");
      byId.set(it.furnitureId, { id: it.furnitureId, glb: it.furnitureGlb, name: zhInteractionName(it, furnitureZh, furnitureNames), en });
    }
  }
  const sorted = (list) => list.sort((a, b) => a.name.localeCompare(b.name));
  // after the furniture: models that only make sense as scenery (most bosses, background NPCs, summons),
  // listed in models.json as { id, name, file, kind, clip? }
  const extra = (manifest.environments ?? []).filter((e) => e?.id && e.file)
    .map((e) => ({ id: e.id, glb: e.file, name: zhEnvName(e), en: e.name ?? e.id, kind: e.kind ?? "", clip: e.clip ?? null }));
  const kinds = ["boss", "npc", "summon"], rank = (e) => (kinds.indexOf(e.kind) + 1 || kinds.length + 1);
  return [...sorted([...byId.values()]), ...sorted(extra).sort((a, b) => rank(a) - rank(b))];
}
let furnitureEnvs = buildFurnitureEnvs();
// how far the camera must see to take in the whole environment (0: none)
function envReach() {
  if (!env) return 0;
  const sphere = new THREE.Box3().setFromObject(envRoot).getBoundingSphere(new THREE.Sphere());
  return camera.position.distanceTo(sphere.center) + sphere.radius * 1.2;
}
function fitEnvRange() {
  const far = envReach();
  if (far > camera.far) { camera.far = far; camera.updateProjectionMatrix(); }
}
function furnPlaces() {
  try { return JSON.parse(localStorage.getItem(ENV_PLACE_KEY) || "{}") || {}; } catch { return {}; }
}
function applyEnvPlace() {
  if (!env) return;
  const pl = env.place;
  envRoot.position.set(pl.x, pl.y, pl.z);
  envRoot.rotation.set(0, THREE.MathUtils.degToRad(pl.rotation), 0);
  envRoot.scale.setScalar(pl.scale);
  envRoot.updateMatrixWorld(true);
  fitEnvRange();
}
let envSaveTimer = 0;
function saveEnvPlace() {
  clearTimeout(envSaveTimer);
  const e = env;
  envSaveTimer = setTimeout(() => {
    if (!e) return;
    if (e.item) { e.item.settings = { ...e.place }; persistBg(e.item); }
    else {
      const all = furnPlaces();
      all[e.key.slice(5)] = e.place;
      try { localStorage.setItem(ENV_PLACE_KEY, JSON.stringify(all)); } catch {}
    }
  }, 300);
}
// the surface under the students: cast down from their hips, so a floor is found under a roof (world y, or null)
function envFloorHit() {
  const feet = ground.position.y, hips = feet + Math.max(0.3, (model?.height || 1.2) * 0.5);
  const ray = new THREE.Raycaster(new THREE.Vector3(ground.position.x, hips, ground.position.z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(env.content, true).find((h) => !h.object.userData.isOutline && h.object.visible);
  return hit ? hit.point.y : null;
}
// Snap to floor: move the environment up or down so that surface meets the students' feet
function snapEnvToFloor() {
  if (!env) return;
  const feet = ground.position.y;
  env.place.y = 0;
  applyEnvPlace();
  const hit = envFloorHit();
  if (hit != null) env.place.y = feet - hit;
  else {
    const box = new THREE.Box3().setFromObject(env.content);
    if (!box.isEmpty()) env.place.y = feet - box.min.y; // nothing under the students: stand on its lowest point
  }
  applyEnvPlace();
  syncEnvUi();
  saveEnvPlace();
}
// First placement of a game furniture piece: where the game puts it (on the cafe floor, students at its origin),
// stepping the students up onto a surface just under them (a stage, a platform). When its origin is inside it
// with no such surface (a wall piece like the Gehenna balcony), it's moved back to stand behind the students.
function placeFurnitureDefault() {
  const feet = ground.position.y;
  env.place = { ...ENV_PLACE_DEFAULT };
  applyEnvPlace();
  const hit = envFloorHit();
  if (hit != null && Math.abs(hit - feet) <= 0.6) env.place.y = feet - hit;
  else {
    const box = new THREE.Box3().setFromObject(env.content), gx = ground.position.x, gz = ground.position.z;
    if (!box.isEmpty() && gx > box.min.x && gx < box.max.x && gz > box.min.z && gz < box.max.z) env.place.z = gz - 0.3 - box.max.z;
  }
  applyEnvPlace();
  // 背景家具默认摆到学生身后：学生站位和家具重叠时，把家具整体往后退，别把学生埋在沙发里
  {
    const box = new THREE.Box3().setFromObject(env.content), gx = ground.position.x, gz = ground.position.z;
    const clear = Math.max(0.45, (model?.height || 1.2) * 0.5);
    if (!box.isEmpty() && box.min.x < gx + clear && box.max.x > gx - clear && box.min.z < gz + clear && box.max.z > gz - clear) {
      env.place.z += gz - clear - box.max.z;
      applyEnvPlace();
    }
  }
  saveEnvPlace();
}
function disposeEnvContent(root) {
  const mats = new Set();
  root.traverse((o) => {
    o.geometry?.dispose();
    for (const m of [o.material, o.userData.origMat, o.userData.toonMat, o.userData.mxMat, o.userData.stdMat].flat()) if (m) mats.add(m);
  });
  for (const m of mats) {
    for (const v of Object.values(m)) if (v?.isTexture && v !== roomEnvMap) v.dispose();
    m.dispose?.();
  }
}
function clearEnv() {
  if (!env) return;
  env.mixer?.stopAllAction();
  envRoot.remove(env.content);
  disposeEnvContent(env.content);
  env = null;
  envRoot.position.set(0, 0, 0); envRoot.rotation.set(0, 0, 0); envRoot.scale.setScalar(1);
}
// an uploaded GLB: its own materials, no lights or cameras of its own
async function sceneFromGlb(blob) {
  const gltf = await new GLTFLoader().parseAsync(await blob.arrayBuffer(), "");
  const root = gltf.scene;
  const extra = [];
  root.traverse((o) => { if (o.isLight || o.isCamera) extra.push(o); });
  for (const o of extra) o.removeFromParent();
  if (!roomEnvMap && !renderer.software) {
    const pm = new THREE.PMREMGenerator(renderer);
    roomEnvMap = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
  }
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [o.material].flat()) if (m?.isMeshStandardMaterial && !m.envMap) { m.envMap = roomEnvMap; m.envMapIntensity = 0.6; m.needsUpdate = true; }
  });
  return { root, clips: gltf.animations };
}
// key: "furn:<furniture id>", "up:<library id>" or null for none
async function pickEnv(key, save = true) {
  const token = ++envToken;
  envWanted = key;
  if (save) try { key ? localStorage.setItem(ENV_PICK_KEY, key) : localStorage.removeItem(ENV_PICK_KEY); } catch {}
  if (!key) {
    clearEnv();
    applyShadows();
    syncEnvUi();
    updateHash();
    if (model) frameModel(); // 去掉场景后把镜头拉回学生
    return;
  }
  const furn = key.startsWith("furn:") ? furnitureEnvs.find((f) => f.id === key.slice(5)) : null;
  const item = key.startsWith("up:") ? bgItems.find((x) => x.id === key.slice(3) && x.kind === "scene") : null;
  if (!furn && !item) { if (token === envToken) { envWanted = env?.key ?? null; syncEnvUi(); } return; }
  const name = furn?.name ?? item.name;
  bgMessage(t("env.loading", { name }));
  let next;
  try {
    if (furn) {
      const gltf = await new GLTFLoader().parseAsync(await fetchAsset(furn.glb), "");
      const p = furniturePuppet(gltf, furn.id);
      next = { key, name, content: p.root, puppet: p, clips: p.clips, place: { ...ENV_PLACE_DEFAULT, ...(furnPlaces()[furn.id] ?? {}) }, fresh: !furnPlaces()[furn.id] };
    } else {
      const sc = await sceneFromGlb(item.files[0]);
      next = { key, name, content: sc.root, item, clips: sc.clips, place: { ...ENV_PLACE_DEFAULT, ...(item.settings ?? {}) }, fresh: !item.settings };
    }
  } catch (e) {
    console.error(e);
    if (token === envToken) { bgMessage(t("env.loadFailed", { name, err: e.message })); envWanted = env?.key ?? null; syncEnvUi(); }
    return;
  }
  if (token !== envToken) { disposeEnvContent(next.content); return; }
  clearEnv();
  bgMessage("");
  env = next;
  // the students' shadows fall on the ground plane, drawn over the environment's floor; shadows on the
  // environment itself would barely show on dark furniture and not at all in the MX shader, and doubled up with it
  env.content.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = false; });
  envRoot.add(env.content);
  // the clip the entry names (a background NPC's file holds every crowd motion), else furniture's idle loop
  // if it has one; uploads: their first animation
  const clip = env.clips.find((c) => c.name === furn?.clip) ?? env.clips.find((c) => /_Idle$/i.test(c.name)) ?? env.clips[0];
  if (clip) {
    env.mixer = env.puppet?.mixer ?? new THREE.AnimationMixer(env.content);
    env.action = env.mixer.clipAction(clip);
    env.action.play();
    env.mixer.update(0);
  }
  applyEnvPlace();
  if (env.fresh) env.puppet ? placeFurnitureDefault() : snapEnvToFloor();
  applyShadows();
  applyLook();
  syncEnvUi();
  updateHash();
  if (model) frameModel(); // 新场景/家具放入后重新取景：让镜头同时收下学生和整个场景
}
async function addEnvFiles(files) {
  const free = BG_MAX_ITEMS - bgItems.length;
  if (free <= 0) { bgMessage(t("bg.full", { n: BG_MAX_ITEMS })); return; }
  let last = null;
  for (const f of files.slice(0, free)) {
    try {
      const blob = new Blob([f], { type: "model/gltf-binary" });
      const sc = await sceneFromGlb(blob); // check it loads, and render its thumbnail
      const thumb = await envThumb(sc.root);
      disposeEnvContent(sc.root);
      const item = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, name: f.name.replace(/\.glb$/i, ""), kind: "scene", files: [blob], thumb, settings: null, added: Date.now() };
      if (!(await persistBg(item))) break;
      bgItems.push(item);
      last = item;
    } catch (e) {
      console.error(e);
      bgMessage(t("env.loadFailed", { name: f.name, err: e.message }));
    }
  }
  if (files.length > free) bgMessage(t("bg.full", { n: BG_MAX_ITEMS }));
  syncEnvUi();
  if (last) await pickEnv(`up:${last.id}`);
}
// a 160×120 picture of a scene, from the front and a little above, for its library tile
async function envThumb(root) {
  const w = 160, h = 120, sc = new THREE.Scene();
  sc.background = new THREE.Color($("bg").value);
  sc.add(new THREE.HemisphereLight(0xffffff, 0x9aa6b8, 1.6));
  const light = new THREE.DirectionalLight(0xffffff, 2.2);
  light.position.set(1.5, 3, 2.5);
  sc.add(light, root);
  root.updateMatrixWorld(true);
  const sphere = new THREE.Box3().setFromObject(root).getBoundingSphere(new THREE.Sphere());
  const cam = new THREE.PerspectiveCamera(40, w / h, Math.max(0.01, sphere.radius / 100), sphere.radius * 10 + 1);
  const d = sphere.radius / Math.sin(THREE.MathUtils.degToRad(20)) || 1;
  cam.position.copy(sphere.center).add(new THREE.Vector3(0, 0.45, 1).normalize().multiplyScalar(d));
  cam.lookAt(sphere.center);
  const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  renderer.setRenderTarget(rt);
  renderer.render(sc, cam);
  const buf = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
  renderer.setRenderTarget(null);
  rt.dispose();
  sc.remove(root);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const img = c.getContext("2d").createImageData(w, h);
  for (let y = 0; y < h; y++) img.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  c.getContext("2d").putImageData(img, 0, 0);
  return new Promise((resolve) => c.toBlob((b) => resolve(b), "image/jpeg", 0.8));
}
async function removeEnvItem(item) {
  await deleteItem(item.id);
  bgItems = bgItems.filter((x) => x !== item);
  const url = bgThumbUrls.get(item.id);
  if (url) { URL.revokeObjectURL(url); bgThumbUrls.delete(item.id); }
  if (envWanted === `up:${item.id}`) await pickEnv(null);
  else syncEnvUi();
}
// The environment's shader: "match" follows the students (Shader setting and outlines), "own" keeps the GLB's
// materials with no outlines, "toon" / "mx" always use that one. Furniture defaults to match, uploads to their own.
const envShader = (e) => e.place.shader ?? (e.puppet ? "match" : "own");
// toon / MX materials and outlines for an uploaded scene, made the first time it's drawn with them
function ensureEnvLook(e) {
  if (e.toonables) return;
  if (e.puppet) { e.toonables = e.puppet.toonables; e.outlines = e.puppet.outlines; return; }
  e.toonables = []; e.outlines = [];
  const meshes = [];
  e.content.traverse((o) => { if (o.isMesh && !o.userData.isOutline) meshes.push(o); });
  for (const o of meshes) {
    const src = o.material;
    o.userData.origMat = src;
    if (Array.isArray(src)) {
      o.userData.toonMat = src.map((m) => toonFor(m, false));
      o.userData.mxMat = src.map((m) => createMxMaterial(m, "body"));
    } else {
      o.userData.toonMat = toonFor(src, false);
      o.userData.mxMat = createMxMaterial(src, "body");
      if (!(src.alphaTest > 0 || src.transparent)) e.outlines.push(addOutline(o, src, "body"));
    }
    e.toonables.push(o);
  }
}
function applyEnvLook() {
  if (!env) return;
  const s = envShader(env);
  if (s === "own" && !env.toonables && !env.puppet) return; // an upload still on its own materials
  ensureEnvLook(env);
  const mode = s === "match" ? $("shader").value : s;
  for (const o of env.toonables) {
    o.material = mode === "mx" && o.userData.mxMat ? o.userData.mxMat
      : mode === "toon" && o.userData.toonMat ? o.userData.toonMat
      : o.userData.origMat;
  }
  const show = s !== "own" && $("outline").checked;
  for (const l of env.outlines) {
    l.visible = show;
    if (mode === "mx" && l.userData.mxMat) l.material = l.userData.mxMat;
    else if (l.userData.stdMat) l.material = l.userData.stdMat;
  }
}
$("env-shader").addEventListener("change", (e) => {
  if (!env) return;
  env.place.shader = e.target.value;
  saveEnvPlace();
  applyEnvLook();
});
// the panel's environment section
function syncEnvUi() {
  const grid = $("env-grid");
  grid.replaceChildren();
  const tile = (label, selected, onPick, extra) => {
    const b = document.createElement("div");
    b.className = "bg-tile";
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", String(selected));
    b.tabIndex = 0;
    b.title = label;
    b.addEventListener("click", onPick);
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(); } });
    extra?.(b);
    grid.append(b);
  };
  tile(t("env.none"), !envWanted, () => envWanted && pickEnv(null), (b) => b.classList.add("bg-tile-colour", "env-none"));
  for (const it of bgItems.filter((x) => x.kind === "scene")) {
    tile(it.name, envWanted === `up:${it.id}`, () => envWanted !== `up:${it.id}` && pickEnv(`up:${it.id}`), (b) => {
      const url = bgThumbUrl(it);
      if (url) b.style.backgroundImage = `url("${url}")`;
      const badge = document.createElement("span");
      badge.className = "bg-badge";
      badge.textContent = t("env.badge");
      const del = document.createElement("button");
      del.type = "button";
      del.className = "bg-del";
      del.textContent = "✕";
      del.title = del.ariaLabel = t("bg.remove", { name: it.name });
      del.addEventListener("click", (e) => { e.stopPropagation(); removeEnvItem(it); });
      b.append(badge, del);
    });
  }
  syncFurnGrid();
  $("env-place").classList.toggle("hidden", !env);
  if (env) {
    const pl = env.place;
    $("env-scale").value = Math.log10(pl.scale);
    $("env-rot").value = pl.rotation;
    $("env-x").value = pl.x;
    $("env-z").value = pl.z;
    $("env-y").value = pl.y;
    $("env-shader").value = envShader(env);
  }
  syncEnvLabels();
}
// Game furniture: a grid of SchaleDB's icons (icons/furniture/<id>.webp; the name where there's none), filtered by
// the search box. Built once; picking a tile loads it, picking the current one again clears it.
function syncFurnGrid() {
  const grid = $("env-furn-grid");
  if (!grid.childElementCount) {
    for (const f of furnitureEnvs) {
      const b = document.createElement("div");
      b.className = "bg-tile furn-tile";
      b.setAttribute("role", "option");
      b.tabIndex = 0;
      b.title = f.name;
      b.dataset.id = f.id;
      b.dataset.search = `${f.name} ${f.en ?? ""} ${f.id} ${f.kind ?? ""}`.toLowerCase();
      const img = document.createElement("img");
      img.loading = "lazy";
      img.alt = "";
      img.crossOrigin = "anonymous";
      img.src = ICON_ROOT + "furniture/" + encodeURIComponent(f.id) + ".webp";
      img.addEventListener("error", () => { img.remove(); b.classList.add("no-icon"); });
      const name = document.createElement("span");
      name.className = "bg-badge";
      name.textContent = f.name;
      b.append(img, name);
      const pick = () => pickEnv(envWanted === `furn:${f.id}` ? null : `furn:${f.id}`);
      b.addEventListener("click", pick);
      b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
      grid.append(b);
    }
  }
  const cur = envWanted?.startsWith("furn:") ? envWanted.slice(5) : null;
  const q = $("env-furn-search").value.trim().toLowerCase();
  for (const b of grid.children) {
    b.setAttribute("aria-selected", String(b.dataset.id === cur));
    b.hidden = !!q && !q.split(/\s+/).every((w) => b.dataset.search.includes(w));
  }
}
let furnSearchTimer = 0;
$("env-furn-search").addEventListener("input", () => {
  clearTimeout(furnSearchTimer);
  furnSearchTimer = setTimeout(syncFurnGrid, 90);
});
function syncEnvLabels() {
  if (!env) return;
  const pl = env.place;
  $("env-scale-val").textContent = `${pl.scale.toFixed(pl.scale < 1 ? 2 : 1)}×`;
  $("env-rot-val").textContent = `${Math.round(pl.rotation)}°`;
  $("env-x-val").textContent = `${pl.x.toFixed(2)} m`;
  $("env-z-val").textContent = `${pl.z.toFixed(2)} m`;
  $("env-y-val").textContent = `${pl.y.toFixed(2)} m`;
}
const envSlider = (id, key, toValue = Number) => $(id).addEventListener("input", (e) => {
  if (!env) return;
  env.place[key] = toValue(e.target.value);
  applyEnvPlace();
  syncEnvLabels();
  saveEnvPlace();
});
envSlider("env-scale", "scale", (v) => 10 ** Number(v));
envSlider("env-rot", "rotation");
envSlider("env-x", "x");
envSlider("env-z", "z");
envSlider("env-y", "y");
$("env-snap").addEventListener("click", snapEnvToFloor);
$("env-add").addEventListener("click", () => $("env-file").click());
$("env-file").addEventListener("change", async (e) => {
  await addEnvFiles([...e.target.files]);
  e.target.value = "";
});
// restore: a linked furniture environment, else the last one picked (uploads need the library loaded)
envReady = true;
bgLoaded.then(() => {
  const linked = linkParams(location.hash).get("env");
  let key = linked ? `furn:${linked}` : null;
  if (!key) try { key = localStorage.getItem(ENV_PICK_KEY); } catch {}
  syncEnvUi();
  if (key && envWanted !== key) pickEnv(key, !!linked);
});
// Pieces that play a song (Hina (Dress)'s Grand Piano, Saori (Swimsuit)'s DJ table, the idol stage) have two
// interactions for the same students: the BgmTrack performance and an idle loop between songs.
const songFurniture = new Set();
let interactionStatus = "pending";
async function loadRemoteInteractions() {
  interactionStatus = "pending";
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 18000);
  try {
    const buf = await fetchAsset("furniture/cafe_interactions.json", ctl.signal);
    const extras = JSON.parse(new TextDecoder().decode(buf)).interactions;
    if (!Array.isArray(extras) || extras.some(i => !i || !Array.isArray(i.studentSlots) || !Array.isArray(i.furnitureTracks)))
      throw new Error("互动清单格式有误");
    addTogether(extras);
    cafeData.interactions.unshift(...extras);
    for (const it of extras) if (/__BgmTrack_/.test(it.id)) songFurniture.add(it.furnitureId);
    indexInteractions();
    furnitureEnvs = buildFurnitureEnvs();
    $("env-furn-grid").replaceChildren();
    syncEnvUi();
    if (model && !loadingPair) { syncCafeOptions(); if (previewsOpen()) rebuildPreviews(); }
    if (["f-furniture", "f-victory", "f-shared"].some(id => $(id).checked)) renderList();
    let saved;
    try { saved = localStorage.getItem(ENV_PICK_KEY); } catch {}
    if (saved?.startsWith("furn:") && !envWanted && !linkParams(location.hash).has("env")) void pickEnv(saved, false);
    interactionStatus = "ready";
  } catch (err) {
    interactionStatus = "failed";
    console.warn("[cafe] 家具清单未加载，本地动作仍可使用", err);
  } finally { clearTimeout(timer); }
}
function cafeLabel(it, file) {
  let name = it.kind === "victory" ? t("cafe.victoryName", { variant: zhVictoryVariant(it.variant) }) : zhInteractionName(it, furnitureZh, furnitureNames);
  if (/__BgmTrack_/.test(it.id)) name = t("cafe.performance", { name });
  else if (songFurniture.has(it.furnitureId) && it.studentSlots.every((sl) => sl.segments.every((g) => /Idle/i.test(g.clip)))) name = t("cafe.idle", { name });
  const seq = it.id.match(/__seq(\d+)$/);
  const base = seq ? t("cafe.partSeq", { name, n: Number(seq[1]) + 1 }) : name;
  const others = it.studentSlots.filter((s) => s.studentGlb !== file).map((s) => title(byFile.get(s.studentGlb)) ?? s.studentGlb);
  return others.length ? t("cafe.withOthers", { base, others: others.join(", ") }) : base;
}
const cafeClipLabel = (it, file) => `${it.kind === "victory" ? "🏆" : "☕"} ${cafeLabel(it, file)}`;
// The names a track binds to under root: none for bones/nodes the model doesn't have. Motion files (furniture
// interactions) switch body parts by mesh name, but in the model three.js may have renamed that mesh: when an
// empty node shares its name it becomes CH0123_CutIn_Body_1, and a mesh with several materials is a group of
// parts (CH0123_CutIn_Body_2…7). Such a morph track goes to every part (Shigure (Hot Spring)'s bathtub clip
// switching her to her towel body).
function fitsUnder(root) {
  const nodes = new Map(), parts = new Map();
  const base = (n) => n?.replace(/_\d+$/, "");
  root.traverse((o) => {
    if (o.name && !nodes.has(o.name)) nodes.set(o.name, o);
    if (o.isMesh && o.morphTargetInfluences?.length && o.name) {
      for (const k of new Set([base(o.name), base(o.parent?.name)])) if (k) parts.set(k, [...(parts.get(k) ?? []), o]);
    }
  });
  return (t) => {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(t.name);
    const node = nodes.get(nodeName);
    if (propertyName !== "morphTargetInfluences") return node ? [t.name] : [];
    if (node?.morphTargetInfluences) return [t.name];
    return [...new Set(parts.get(nodeName) ?? [])].map((c) => t.name.replace(nodeName, c.name));
  };
}
// Splice timeline segments ({clip, start, duration, clipIn, timeScale}) into one track set.
function spliceTracks(clips, segments, fits, acc = new Map()) {
  const src = new Map(clips.map((c) => [c.name, c]));
  for (const seg of [...segments].sort((a, b) => a.start - b.start)) {
    const clip = src.get(seg.clip);
    if (!clip) { console.warn(`[cafe] clip not found: ${seg.clip}`); continue; }
    const ts = seg.timeScale || 1, a = seg.clipIn || 0, b = a + seg.duration * ts;
    for (const tr of clip.tracks) {
      const names = fits ? fits(tr) : [tr.name];
      if (!names.length) continue;
      const ip = tr.createInterpolant();
      const sample = [a];
      for (const t of tr.times) if (t > a && t < b) sample.push(t);
      sample.push(b);
      for (const name of names) {
        let e = acc.get(name);
        if (!e) acc.set(name, (e = { ctor: tr.constructor, interp: tr.getInterpolation(), times: [], values: [] }));
        for (const t of sample) {
          let out = seg.start + (t - a) / ts - (t === b ? 1e-4 : 0);
          const last = e.times[e.times.length - 1];
          if (last !== undefined && out <= last) out = last + 1e-5;
          e.times.push(out);
          for (const v of ip.evaluate(t)) e.values.push(v);
        }
      }
    }
  }
  return acc;
}
const toTracks = (acc) => [...acc].map(([n, e]) => new e.ctor(n, e.times, e.values, e.interp));
// Mouth shapes from the slot's SetMouthTile events, as discrete morph tracks (0 = shown, 1 = hidden).
function mouthTracks(p, slot) {
  if (!p.mouths.size) return [];
  const codes = [...p.mouths.keys()];
  const def = codes.find((c) => p.mouths.get(c).morphTargetInfluences[0] < 0.5) ?? (p.mouths.has("101") ? "101" : codes.sort()[0]);
  const evs = [], seen = new Set();
  for (const seg of slot.segments) {
    const ts = seg.timeScale || 1, a = seg.clipIn || 0, b = a + seg.duration * ts;
    for (const e of slot.events ?? []) {
      if (e.clip !== seg.clip || e.time < a - 1e-6 || e.time >= b) continue;
      const code = e.function === "SetMouthTile" ? String(e.intParam)
        : e.function === "SetHorizontallyFlippedMouthTile" ? `${e.intParam}_Flipped`
        : e.function === "SetMouthTileToDefault" ? def : null;
      if (code == null) continue;
      const t = seg.start + (e.time - a) / ts;
      const k = `${t.toFixed(4)}|${code}`;
      if (!seen.has(k)) { seen.add(k); evs.push({ t, code }); }
    }
  }
  evs.sort((x, y) => x.t - y.t);
  // a code past a 4x4 mouth sheet (Izuna's, Hina's) wraps round it as the game's repeating texture does: Koyuki
  // (Pajama)'s 305 is 301
  const grid = codes.every((c) => parseInt(c, 10) % 100 < 4 && parseInt(c, 10) < 400) ? 4 : 8;
  const wrap = (code) => {
    const n = parseInt(code, 10), rest = code.replace(/^\d+/, "");
    return `${(Math.floor(n / 100) % grid) * 100 + (n % 100) % grid}${rest}`;
  };
  const times = [0], shown = [def];
  for (const { t, code: asked } of evs) {
    const code = p.mouths.has(asked) ? asked : wrap(asked);
    const c = p.mouths.has(code) ? code : shown[shown.length - 1]; // shape missing from this model: keep the last one
    if (t <= times[times.length - 1] + 1e-6) shown[shown.length - 1] = c;
    else { times.push(t); shown.push(c); }
  }
  return [...p.mouths, ...(p.mouthExtras ?? [])].map(([code, mesh]) => new THREE.NumberKeyframeTrack(
    `${mesh.name}.morphTargetInfluences`, times, shown.map((c) => (c === code ? 0 : 1)), THREE.InterpolateDiscrete));
}
// Parts shown and hidden by the slot's AniEvt_Enable/DisableChildRenderer events (the export names the part:
// rendererName), e.g. Chiaki's "><" face (CH0238_Face02) for her flowers on the noticeboard, Kisaki's second body.
// A part with the models' hide morph (weight 1 = hidden) gets a morph track like the mouths; one without, a visibility
// track. three.js may have renamed the mesh (CH0238_Face01_1 next to an empty node of that name; a mesh with several
// materials loads as parts _1, _2…), so its parts are found by name.
function rendererTracks(p, slot) {
  const evs = [];
  for (const seg of slot.segments) {
    const ts = seg.timeScale || 1, a = seg.clipIn || 0, b = a + seg.duration * ts;
    for (const e of slot.events ?? []) {
      if (!e.rendererName || e.clip !== seg.clip || e.time < a - 1e-6 || e.time >= b) continue;
      const on = e.function === "AniEvt_EnableChildRenderer" ? true : e.function === "AniEvt_DisableChildRenderer" ? false : null;
      if (on != null) evs.push({ t: seg.start + (e.time - a) / ts, name: e.rendererName, on });
    }
  }
  if (!evs.length) return [];
  evs.sort((x, y) => x.t - y.t);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tracks = [];
  for (const name of new Set(evs.map((e) => e.name))) {
    const re = new RegExp(`^${esc(name)}(_\\d+)?$`);
    const parts = [];
    p.root.traverse((o) => { if (o.isMesh && !o.userData.isOutline && (re.test(o.name) || re.test(o.parent?.name ?? ""))) parts.push(o); });
    if (!parts.length) { console.debug("[cafe] part not found:", name); continue; }
    for (const o of parts) {
      const morph = o.morphTargetInfluences?.length > 0;
      // before its first event a part keeps the model's own state
      const times = [0], vals = [morph ? o.morphTargetInfluences[0] < 0.5 : o.visible];
      for (const e of evs) {
        if (e.name !== name) continue;
        if (e.t <= times[times.length - 1] + 1e-6) vals[vals.length - 1] = e.on;
        else { times.push(e.t); vals.push(e.on); }
      }
      tracks.push(morph
        ? new THREE.NumberKeyframeTrack(`${o.uuid}.morphTargetInfluences`, times, vals.map((v) => (v ? 0 : 1)), THREE.InterpolateDiscrete)
        : new THREE.BooleanKeyframeTrack(`${o.uuid}.visible`, times, vals));
    }
  }
  return tracks;
}
function furniturePuppet(gltf, id) {
  const root = gltf.scene;
  budgetTextures(root);
  const p = { entry: { name: id }, root, mixer: new THREE.AnimationMixer(root), clips: gltf.animations, toonables: [], outlines: [] };
  const meshes = [];
  root.traverse((o) => o.isMesh && meshes.push(o));
  for (const o of meshes) {
    matchWindingToNormals(o.geometry);
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    const src = o.material;
    o.userData.origMat = src;
    o.userData.toonMat = toonFor(src, false);
    o.userData.mxMat = createMxMaterial(src, "body");
    p.toonables.push(o);
    if (!(src.alphaTest > 0 || src.transparent)) p.outlines.push(addOutline(o, src, "body"));
  }
  return p;
}

// Props "No furniture" (and "None"): hide the piece an interaction is played on; students stay where the
// timeline puts them. Hidden furniture isn't drawn, casts no shadow and is left out of framing and the export
// crop. "No furniture" can only be picked while an interaction has furniture; otherwise it shows everything.
function applyFurniture() {
  const opt = $("props").querySelector('option[value="nofurn"]');
  opt.disabled = !cafe?.furn;
  opt.title = cafe?.furn ? "" : t("props.nofurnDisabled");
  if (cafe?.furn) cafe.furn.p.root.visible = !["nofurn", "none"].includes($("props").value);
}
// the Props value for the students' own props and accessories ("No furniture" leaves those all shown)
function propsMode() {
  return $("props").value === "nofurn" ? "all" : $("props").value;
}
let cafeToken = 0, cafeCtl = null;
// Other students in a shared interaction. The slot's own student (donor) always plays the slot's motion;
// when a different model is picked for the slot, that model is shown and copies the donor's pose (motion swap).
async function buildOther(it, clipName, slot, anims, entry, signal) {
  const orig = byFile.get(slot.studentGlb);
  $("loading-text").textContent = t("loading.model", { name: title(orig) });
  const donor = makePuppet(await parseModel(orig, signal, null), orig);
  let shown = donor;
  if (entry && entry !== orig) {
    try {
      $("loading-text").textContent = t("loading.model", { name: title(entry) });
      shown = makePuppet(await parseModel(entry, signal, null), entry);
    } catch (e) { disposePuppet(donor); throw e; }
  }
  const clip = new THREE.AnimationClip(clipName, it.duration,
    [...toTracks(spliceTracks(anims ?? donor.clips, slot.segments, fitsUnder(donor.root))), ...(it.kind === "victory" || it.kind === "field" ? [] : [...mouthTracks(donor, slot), ...rendererTracks(donor, slot)])]);
  const a = donor.mixer.clipAction(clip);
  a.setLoop(THREE.LoopRepeat, Infinity);
  a.play();
  return { slot, anims, orig, entry: shown.entry, donor, shown, action: a, swap: null, halo: "model", headgear: "model", props: "all", open: false };
}
// put a participant at its slot (the shown model and the hidden motion student alike)
function placeAt(p, pos, yaw = 0) { p.root.position.fromArray(pos ?? [0, 0, 0]); p.root.rotation.set(0, yaw ?? 0, 0); p.root.updateMatrixWorld(true); }
function placeMain(pos, yaw) { placeAt(model, pos, yaw); if (swap) placeAt(swap.donor, pos, yaw); }
function attachOther(o) {
  for (const p of otherPuppets(o)) placeAt(p, o.slot.anchor?.position, o.slot.anchor?.yaw);
  if (o.shown === o.donor) scene.add(o.donor.root);
  else {
    scene.add(o.shown.root);
    o.swap = bindSwap(o.shown, o.donor); // adds the (hidden) donor
    setSwapIdle(o.shown, o.swap, o.action.getClip());
  }
  applyOtherHalo(o);
  applyOtherHeadgear(o);
}
function applyOtherHalo(o) {
  haloFor(o.shown, o.swap, o.halo === "motion" && !o.swap ? "model" : o.halo);
}
function applyOtherHeadgear(o) {
  headgearFor(o.shown, o.swap, o.headgear === "motion" && !o.swap ? "model" : o.headgear);
}
function disposeOther(o) {
  disposePuppet(o.donor);
  if (o.shown !== o.donor) disposePuppet(o.shown);
}
const otherPuppets = (o) => (o.shown === o.donor ? [o.donor] : [o.donor, o.shown]);
function cafeLook() {
  if (!cafe) return { puppets: [], meshes: [], outlines: [] };
  const puppets = [cafe.furn?.p, ...cafe.others.flatMap(otherPuppets)].filter(Boolean);
  return {
    puppets,
    meshes: [...puppets.flatMap((p) => p.toonables), ...cafe.others.flatMap((o) => (o.swap ? o.swap.mouths.map((m) => m.mesh) : []))],
    outlines: puppets.flatMap((p) => p.outlines),
  };
}
// picks for the other slots, keyed by the slot's track name (only slots showing a different model)
function cafePicks() {
  const m = new Map();
  for (const o of cafe?.others ?? []) if (o.entry !== o.orig) m.set(o.slot.trackName, o.entry);
  return m;
}
function syncCafeOptions() {
  const src = motionSrc ?? current; // with a motion swap, the motion student's interactions
  const list = (src && cafeByFile.get(src.file)) ?? [];
  const group = (label, items) => {
    if (!items.length) return [];
    const g = document.createElement("optgroup");
    g.label = label;
    g.append(...items.map((it) => new Option(cafeLabel(it, src.file), it.id)).sort((a, b) => a.text.localeCompare(b.text)));
    return [g];
  };
  $("cafe").replaceChildren(new Option(list.length ? t("cafe.noneAvailable", { n: list.length }) : t("cafe.noneForStudent"), ""),
    ...group(t("cafe.groupFurniture"), list.filter((it) => it.kind !== "victory")), ...group(t("cafe.groupVictory"), list.filter((it) => it.kind === "victory")));
  $("cafe").disabled = !list.length;
  $("cafe").value = cafe?.it.id ?? "";
  syncCafeWith();
}
function syncCafeWith() {
  applyFurniture();
  const box = $("cafe-with");
  box.replaceChildren();
  // a part nobody else can play (Rio's Bot under Seia) gets no chip: there'd be nothing to pick, nor halo/props to set
  const shown = (cafe?.others ?? []).filter((o) => !OWN_RIG.has(o.orig.name));
  box.classList.toggle("hidden", !shown.length);
  if (partIndex() >= 0 && !cafe?.others[partIndex()]) setPickMode("model");
  for (const [i, o] of (cafe?.others ?? []).entries()) {
    if (!shown.includes(o)) continue;
    const chip = document.createElement("button");
    chip.className = "chip";
    chip.title = t("cafe.changePartTitle", { name: title(o.orig) });
    const img = document.createElement("img");
    img.alt = "";
    setIcon(img, o.entry);
    const text = document.createElement("span");
    text.className = "chip-text";
    const small = document.createElement("small");
    small.textContent = o.entry === o.orig ? t("cafe.with") : t("cafe.asOrig", { name: title(o.orig) });
    const name = document.createElement("b");
    name.textContent = title(o.entry);
    text.append(small, name);
    chip.append(img, text);
    chip.addEventListener("click", () => { setPickMode(`part:${i}`); setSidebar(true); $("search").focus(); });
    box.append(chip);
    const gear = document.createElement("button");
    gear.className = "icon-btn small-icon";
    gear.textContent = "⚙";
    gear.title = gear.ariaLabel = t("cafe.partGear", { name: title(o.entry) });
    gear.setAttribute("aria-expanded", String(o.open));
    gear.addEventListener("click", () => { o.open = !o.open; syncCafeWith(); });
    box.append(gear);
    if (o.entry !== o.orig) {
      const x = document.createElement("button");
      x.className = "icon-btn";
      x.textContent = "✕";
      x.title = x.ariaLabel = t("cafe.putBack", { name: title(o.orig) });
      x.addEventListener("click", () => setParticipant(i, o.orig));
      box.append(x);
    }
  }
  // per-participant halo / props (the main model uses the Halo and Props controls below)
  const opts = $("cafe-opts");
  opts.replaceChildren();
  for (const o of cafe?.others ?? []) {
    if (!o.open) continue;
    const row = document.createElement("div");
    row.className = "row wrap part-opts";
    const who = document.createElement("b");
    who.textContent = title(o.entry);
    const field = (labelText, values, value, onChange) => {
      const label = document.createElement("label");
      label.className = "field inline";
      const sel = document.createElement("select");
      for (const [v, txt, disabled] of values) { const op = new Option(txt, v); op.disabled = !!disabled; sel.append(op); }
      sel.value = value;
      sel.addEventListener("change", () => onChange(sel.value));
      label.append(labelText, sel);
      return label;
    };
    row.append(who,
      field(t("controls.halo"), [["model", t("halo.own")], ["motion", t("halo.from", { name: title(o.orig) }), !o.swap], ["off", t("halo.off")]],
        o.halo === "motion" && !o.swap ? "model" : o.halo, (v) => { o.halo = v; applyOtherHalo(o); step(0); }),
      field(t("controls.headgear"), [["model", t("headgear.own")], ["motion", t("headgear.from", { name: title(o.orig) }), !o.swap], ["off", t("headgear.off")]],
        o.headgear === "motion" && !o.swap ? "model" : o.headgear, (v) => { o.headgear = v; applyOtherHeadgear(o); step(0); }),
      field(t("controls.props"), [["all", t("props.all")], ["noacc", t("props.noacc")], ["none", t("props.none")]], o.props, (v) => { o.props = v; step(0); }));
    opts.append(row);
  }
  opts.classList.toggle("hidden", !opts.childElementCount);
}
async function setParticipant(i, entry) {
  if (!cafe || !entry) return;
  const c = cafe, o = c.others[i];
  if (!o || o.entry === entry || !canPair(o.orig, entry)) return;
  const token = ++cafeToken;
  cafeCtl?.abort();
  cafeCtl = new AbortController();
  const signal = cafeCtl.signal;
  $("bar-fill").style.width = "0";
  show("loading");
  try {
    const n = await buildOther(c.it, c.clipName, o.slot, o.anims, entry, signal);
    if (cafe !== c || token !== cafeToken || signal.aborted) { disposeOther(n); return; }
    Object.assign(n, { halo: o.halo, headgear: o.headgear, props: o.props, open: o.open });
    disposeOther(o);
    c.others[i] = n;
    attachOther(n);
    applyLook();
    step(0);
    updateHash();
    show(null);
  } catch (e) {
    if (signal.aborted || token !== cafeToken || cafe !== c) return;
    failLoad(t("error.loadNamed", { name: title(entry), err: e.message }), () => setParticipant(i, entry));
  }
  syncCafeWith();
}
function fillAnimOptions() {
  const clips = driver().clips;
  const sel = $("anim");
  sel.replaceChildren(...clips.map((c) => {
    const label = cafe && c.name === cafe.clipName ? cafeClipLabel(cafe.it, cafe.host.entry.file) : zhClip(c.name, furnitureZh);
    return new Option(label, c.name);
  }));
  if (!clips.length) sel.append(new Option(t("controls.noAnimations"), ""));
  sel.disabled = !clips.length;
  sel.value = action ? action.getClip().name : "";
  rebuildPreviews();
}
function clearCafe() {
  if (!cafe) return false;
  if (model) placeMain(null);
  if (cafe.furn) disposePuppet(cafe.furn.p);
  cafe.others.forEach(disposeOther);
  const host = cafe.host;
  const clip = host.clips.find((c) => c.name === cafe.clipName);
  if (clip) { host.mixer.uncacheClip(clip); host.clips.splice(host.clips.indexOf(clip), 1); }
  cafe = null;
  return true;
}
async function loadCafe(id, picks = new Map()) {
  const token = ++cafeToken;
  cafeCtl?.abort();
  cafeCtl = new AbortController();
  const signal = cafeCtl.signal;
  const it = cafeData.interactions.find(x => x.id === id);
  if (!it || !model) {
    if (clearCafe() && model) setClips();
    syncCafeOptions();
    if (!loadingPair) show(model ? null : "empty");
    updateHash();
    return;
  }
  // the clip goes on the puppet that drives the animation: the motion student when swapping,
  // whose pose (and mouth timing) is then copied onto the model as usual
  const host = driver(), file = host.entry.file;
  const mainSlot = it.studentSlots.find((s) => s.studentGlb === file);
  if (!mainSlot) { if (!loadingPair) show(null); updateHash(); return; }
  $("bar-fill").style.width = "0";
  show("loading");
  let furn = null;
  const others = [];
  try {
    const motions = async (slot) => {
      if (!slot.motionGlb) return null; // victory: the student's own clips
      $("loading-text").textContent = t("loading.model", { name: slot.motionGlb.split("/").pop() });
      return (await new GLTFLoader().parseAsync(await fetchAsset(slot.motionGlb, signal), "")).animations;
    };
    const mainAnims = (await motions(mainSlot)) ?? [...host.clips];
    if (it.furnitureGlb) {
      $("loading-text").textContent = t("loading.model", { name: zhInteractionName(it, furnitureZh, furnitureNames) || it.furnitureId });
      furn = furniturePuppet(await new GLTFLoader().parseAsync(await fetchAsset(it.furnitureGlb, signal), ""), it.furnitureId);
    }
    const clipName = cafeClipLabel(it, file);
    for (const slot of it.studentSlots) {
      if (slot === mainSlot) continue;
      if (!byFile.get(slot.studentGlb)) { console.warn(`[cafe] no model for ${slot.studentGlb}`); continue; }
      const pick = picks.get(slot.trackName);
      others.push(await buildOther(it, clipName, slot, await motions(slot), canPair(byFile.get(slot.studentGlb), pick) ? pick : undefined, signal));
    }
    if (token !== cafeToken || driver() !== host) throw Object.assign(new Error("superseded"), { name: "AbortError" });

    clearCafe();
    host.clips.push(new THREE.AnimationClip(clipName, it.duration,
      [...toTracks(spliceTracks(mainAnims, mainSlot.segments, fitsUnder(host.root))), ...(it.kind === "victory" || it.kind === "field" ? [] : [...mouthTracks(host, mainSlot), ...rendererTracks(host, mainSlot)])]));
    placeMain(mainSlot.anchor?.position, mainSlot.anchor?.yaw);
    let furnRun = null;
    if (furn) {
      const acc = new Map();
      const fits = fitsUnder(furn.root);
      for (const tr of it.furnitureTracks) spliceTracks(furn.clips, tr.segments, fits, acc);
      const a = furn.mixer.clipAction(new THREE.AnimationClip(it.furnitureId, it.duration, toTracks(acc)));
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.play();
      scene.add(furn.root);
      furnRun = { p: furn, action: a };
    }
    others.forEach(attachOther);
    cafe = { it, host, clipName, furn: furnRun, others };

    applyFurniture();
    applyLook();
    fillAnimOptions();
    cafeCtl = null;
    playClip(clipName);
    const reframe = !framedOnce || !$("keep-cam").checked; // like switching students: Keep camera leaves the view alone
    framedOnce = true;
    if (it.kind === "victory" && action) {
      // victory clips often start mid-jump (Eimi (Battle) leaps onto Himari's bike): frame a settled pose
      action.time = it.duration * 0.5;
      frameModel(reframe);
      action.time = 0;
      step(0);
    } else frameModel(reframe);
    syncCafeOptions();
    show(null);
  } catch (e) {
    if (cafe?.others === others) { clearCafe(); setClips(); }
    else { if (furn) disposePuppet(furn); others.forEach(disposeOther); }
    if (signal.aborted || token !== cafeToken || driver() !== host) return;
    failLoad(t("error.loadInteraction", { err: e.message }), () => loadCafe(id, picks));
  }
}
function stepCafe(dt) {
  if (!cafe) return;
  const t = action && action.getClip().name === cafe.clipName ? action.time : 0;
  if (cafe.furn) {
    const { p, action: a } = cafe.furn;
    a.time = t;
    p.mixer.update(0);
    p.root.updateMatrixWorld(true);
    hideCollapsedOutlines(p);
  }
  for (const o of cafe.others) {
    o.action.time = t;
    o.donor.mixer.update(0);
    if (o.swap) {
      o.shown.mixer.update(dt); // the model's own idle, for bones the donor doesn't have
      applySwap(o.shown, o.swap, o.action.getClip());
      for (const { mesh } of o.swap.mouths) mesh.visible = mesh.morphTargetInfluences[0] < 0.99999;
    }
    propsFor(o.donor, o.shown, o.swap, o.props, o.action.getClip());
    applyOtherHeadgear(o);
    if (!o.swap) syncMouthBodies(o.shown, false);
    for (const p of otherPuppets(o)) {
      applySquash(p);
      p.root.updateMatrixWorld(true);
      hideCollapsedOutlines(p);
    }
  }
}
$("cafe").addEventListener("change", (e) => loadCafe(e.target.value));

// ---------- animation previews (issue #3) ----------
// A panel of live previews, one tile per clip of whoever drives the motion (so a motion swap previews the
// borrowed motion on this model). Nothing is pre-rendered and nothing is loaded twice: just before a tile is
// drawn the same puppet is posed to that tile's clip and time through the normal step(), rendered by the main
// renderer and copied into the tile's own canvas, then the main pose is put back. Only the tiles that are due
// are redrawn each frame, within a time budget.
const PREVIEWS_KEY = "ba-viewer-previews";
const PREVIEW_FPS = 15, PREVIEW_BUDGET_MS = 5;
const PREVIEW_FAMILIES = [
  ["all", "previews.familyAll", () => true],
  ["cafe", "previews.familyCafe", (n) => /^(Cafe|Field|Public|Lobby)/i.test(n)],
  ["battle", "previews.familyBattle", (n) => /^(Normal|Stand|Kneel|Move|Enemy|Sit|Ground|Fly|Ride|Riding)_/i.test(n)],
  ["ex", "previews.familyEx", (n) => /^Exs/i.test(n)],
  ["victory", "previews.familyVictory", (n) => /^(Victory|Formation)/i.test(n)],
  ["vital", "previews.familyVital", (n) => /^Vital/i.test(n)],
];
const previewFamily = (name) => PREVIEW_FAMILIES.slice(1).find(([, , test]) => test(name))?.[0] ?? "other";
// Interactions (furniture, victory, field) come after the animations in All, and have their own filter. Each one
// needs its furniture, motion file and partner students, so it's only built (in the background, hidden) once its
// tile is in view, one at a time, and kept until the model or motion changes.
let previewTiles = [];       // { kind: "clip" | "it", key, clip | it, el, view, status, drawnAt }
const previewInteractions = new Map(); // interaction id -> built preview | { loading } | { error }
let previewFilter = "all";
let previewFramingKey = "";  // model + motion the cached framings belong to
const previewFraming = new Map(); // clip name -> { center, dist }
const previewCam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
const previewStart = performance.now();
try {
  if (!renderer.software && !LOW_POWER && localStorage.getItem(PREVIEWS_KEY) === "1") { $("previews").classList.remove("hidden"); $("stage").classList.add("previews-on"); }
} catch {}
$("previews-btn").setAttribute("aria-expanded", String(previewsOpen()));
resize(); // the panel may have been restored open

function setPreviewsOpen(open) {
  if (open && renderer.software) return;
  $("previews").classList.toggle("hidden", !open);
  $("stage").classList.toggle("previews-on", open);
  $("previews-btn").setAttribute("aria-expanded", String(open));
  try { open ? localStorage.setItem(PREVIEWS_KEY, "1") : localStorage.removeItem(PREVIEWS_KEY); } catch {}
  resize();
  rebuildPreviews();
  if (open) markCurrentPreview(true, "instant"); // straight to what's playing (picked while the panel was closed)
}
$("previews-btn").addEventListener("click", () => setPreviewsOpen(true));
$("previews-close").addEventListener("click", () => setPreviewsOpen(false));
$("previews-list").addEventListener("click", (e) => {
  const tile = e.target.closest(".preview-tile");
  if (!tile || !model) return;
  if (tile.dataset.interaction) { if (tile.dataset.interaction !== cafe?.it.id) loadCafe(tile.dataset.interaction); }
  else playClip(tile.dataset.clip);
});
$("previews-filters").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-family]");
  if (!b) return;
  previewFilter = b.dataset.family;
  rebuildPreviews();
});
// anything that changes how the model looks (shader, outlines, halo, props, background, MX sliders, theme)
const lookChanged = () => {
  previewsDirty = true;
  for (const pc of previewInteractions.values()) if (pc.it) pc.lookStale = true;
};
for (const id of ["controls", "mx-panel", "bg-panel"]) {
  $(id).addEventListener("input", lookChanged);
  $(id).addEventListener("change", lookChanged);
}
new MutationObserver(() => { previewsDirty = true; }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { previewsDirty = true; });
document.addEventListener("visibilitychange", () => { previewsDirty = true; });
queueMicrotask(rebuildPreviews); // after the rest of the module has set up (the empty-state note)

// Rebuild the tiles for the current clip list (after loading, a motion change, or entering/leaving an interaction).
function rebuildPreviews() {
  const list = $("previews-list"), note = $("previews-note");
  previewsDirty = true;
  if (!previewsOpen()) return;
  const key = `${current?.name}|${motionSrc?.name}`;
  const newList = key !== previewFramingKey; // another model or motion
  if (newList) {
    previewFramingKey = key;
    previewFraming.clear();
    disposePreviewInteractions();
  }
  // during an interaction the driver's clips include its spliced timeline: that one's an interaction tile instead
  const clips = model ? driver().clips.filter((c) => c.name !== cafe?.clipName) : [];
  const src = motionSrc ?? current; // like the Interaction menu: with a motion swap, the motion student's
  const its = model ? (cafeByFile.get(src?.file) ?? []) : [];
  const why = !model ? t("previews.emptyNoModel") : !clips.length && !its.length ? t("previews.emptyNoAnims") : "";
  note.textContent = why;
  note.classList.toggle("hidden", !why);
  // filter chips: only the kinds this clip list has
  const families = new Set(clips.map((c) => previewFamily(c.name)));
  if (its.length) families.add("interactions");
  if (previewFilter !== "all" && !families.has(previewFilter)) previewFilter = "all";
  const chips = [...PREVIEW_FAMILIES.map(([id, labelKey]) => [id, t(labelKey)]), ["other", t("previews.familyOther")], ["interactions", t("previews.familyInteractions", { n: its.length })]]
    .filter(([id]) => id === "all" || families.has(id));
  $("previews-filters").replaceChildren(...(clips.length ? chips : []).map(([id, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.family = id;
    b.textContent = label;
    b.setAttribute("aria-pressed", String(id === previewFilter));
    return b;
  }));
  const itItems = its.map((it) => ({ kind: "it", key: `it:${it.id}`, it, label: cafeClipLabel(it, src.file) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const clipItems = clips.filter((c) => previewFilter === "all" || previewFamily(c.name) === previewFilter)
    .map((clip) => ({ kind: "clip", key: clip.name, clip, label: zhClip(clip.name, furnitureZh) }));
  const items = previewFilter === "interactions" ? itItems : previewFilter === "all" ? [...clipItems, ...itItems] : clipItems;
  const total = clips.length + its.length;
  $("previews-count").textContent = clips.length || its.length ? (items.length !== total ? t("previews.countOf", { shown: items.length, total }) : String(items.length)) : "";
  previewTiles = items.map((item) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "preview-tile";
    if (item.kind === "clip") el.dataset.clip = item.clip.name;
    else el.dataset.interaction = item.it.id;
    el.title = item.kind === "clip" ? t("previews.playTile", { label: item.label }) : t("previews.openTile", { label: item.label });
    const view = document.createElement("span");
    view.className = "preview-view";
    const cv = document.createElement("canvas");
    const status = document.createElement("span");
    status.className = "preview-status";
    if (item.kind === "it") {
      const state = previewInteractions.get(item.it.id);
      if (state?.loading) status.textContent = t("previews.loading");
      else if (state?.error) status.textContent = t("previews.loadFailed");
    }
    view.append(cv, status);
    const name = document.createElement("span");
    name.className = "preview-name";
    name.textContent = item.label;
    el.append(view, name);
    return { ...item, el, view, canvas: cv, ctx: cv.getContext("2d"), status, drawnAt: -Infinity };
  });
  list.replaceChildren(...previewTiles.map((t) => t.el));
  markCurrentPreview(newList, "instant"); // a new model's list opens on what's playing
}
// Highlight the playing animation's tile; reveal: also scroll it into view — when the animation changes (e.g. from
// the Animation menu), the model or motion changes, or the panel opens (on phones it covers that menu, so it's
// closed while picking). Not on other rebuilds (a filter change keeps the scroll position).
function markCurrentPreview(reveal = false, behavior = "smooth") {
  const name = action?.getClip().name;
  let cur = null;
  for (const t of previewTiles) {
    const on = t.kind === "clip" ? t.clip.name === name : cafe?.it.id === t.it.id;
    t.el.setAttribute("aria-current", String(on));
    if (on) cur = t;
  }
  if (!reveal || !cur || !previewsOpen()) return;
  const list = $("previews-list"), lr = list.getBoundingClientRect(), r = cur.el.getBoundingClientRect();
  if (r.top >= lr.top && r.bottom <= lr.bottom) return; // already in view
  // centre it in the list (only the list scrolls, never the page)
  list.scrollTo({ top: list.scrollTop + (r.top - lr.top) - (lr.height - r.height) / 2, behavior });
}

// Build an interaction for previewing: the same parts loadCafe builds (the student's part spliced onto whoever
// drives the motion, the furniture's animation, the other students), added to the scene but hidden. Nothing
// global changes; enterPreviewInteraction makes it the current interaction only while its tile is drawn.
async function buildPreviewInteraction(it) {
  const host = driver(), file = host.entry.file;
  const mainSlot = it.studentSlots.find((sl) => sl.studentGlb === file);
  if (!mainSlot) throw new Error("not this student's interaction");
  const motions = async (slot) => (slot.motionGlb ? (await new GLTFLoader().parseAsync(await fetchAsset(slot.motionGlb), "")).animations : null);
  const clipName = `preview: ${it.id}`;
  let furn = null;
  const others = [];
  try {
    const mainAnims = (await motions(mainSlot)) ?? [...host.clips];
    if (it.furnitureGlb) furn = furniturePuppet(await new GLTFLoader().parseAsync(await fetchAsset(it.furnitureGlb), ""), it.furnitureId);
    for (const slot of it.studentSlots) {
      if (slot === mainSlot || !byFile.get(slot.studentGlb)) continue;
      others.push(await buildOther(it, clipName, slot, await motions(slot)));
    }
    const clip = new THREE.AnimationClip(clipName, it.duration,
      [...toTracks(spliceTracks(mainAnims, mainSlot.segments, fitsUnder(host.root))), ...(it.kind === "victory" || it.kind === "field" ? [] : [...mouthTracks(host, mainSlot), ...rendererTracks(host, mainSlot)])]);
    let furnRun = null;
    if (furn) {
      const acc = new Map(), fits = fitsUnder(furn.root);
      for (const tr of it.furnitureTracks) spliceTracks(furn.clips, tr.segments, fits, acc);
      const a = furn.mixer.clipAction(new THREE.AnimationClip(it.furnitureId, it.duration, toTracks(acc)));
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.play();
      scene.add(furn.root);
      furnRun = { p: furn, action: a };
    }
    others.forEach(attachOther);
    const pc = { it, host, clipName, clip, mainSlot, furn: furnRun, others, lookStale: true };
    pc.roots = [furnRun?.p.root, ...others.flatMap(otherPuppets).map((p) => p.root)].filter(Boolean);
    for (const r of pc.roots) r.visible = false;
    return pc;
  } catch (e) {
    if (furn) disposePuppet(furn);
    others.forEach(disposeOther);
    throw e;
  }
}
// Make pc the current interaction (its parts shown, the student at its slot); returns the undo.
function enterPreviewInteraction(pc) {
  const saved = cafe;
  cafe = pc;
  for (const r of pc.roots) r.visible = true;
  if (pc.furn) pc.furn.p.root.visible = !["nofurn", "none"].includes($("props").value);
  placeMain(pc.mainSlot.anchor?.position, pc.mainSlot.anchor?.yaw);
  if (pc.lookStale) { applyLook(); pc.lookStale = false; } // shader / outlines / halo on its parts
  return () => {
    for (const r of pc.roots) r.visible = false;
    placeMain(null);
    cafe = saved;
  };
}
function disposePreviewInteractions() {
  for (const pc of previewInteractions.values()) {
    if (!pc.it) continue; // still loading (it's dropped when it finishes) or failed
    if (pc.furn) disposePuppet(pc.furn.p);
    pc.others.forEach(disposeOther);
  }
  previewInteractions.clear();
}
// Load one interaction at a time, for a tile in view; its tile is redrawn when it's ready.
let previewLoading = false;
function loadPreviewInteraction(tile) {
  if (previewLoading || previewInteractions.has(tile.it.id)) return;
  previewLoading = true;
  const key = previewFramingKey, id = tile.it.id;
  previewInteractions.set(id, { loading: true });
  tile.status.textContent = t("previews.loading");
  buildPreviewInteraction(tile.it).then((pc) => {
    if (key !== previewFramingKey || previewInteractions.get(id)?.loading !== true) {
      // the model or motion changed meanwhile
      if (pc.furn) disposePuppet(pc.furn.p);
      pc.others.forEach(disposeOther);
      return;
    }
    previewInteractions.set(id, pc);
    for (const pt of previewTiles) if (pt.kind === "it" && pt.it.id === id) { pt.status.textContent = ""; pt.drawnAt = -Infinity; }
  }, (e) => {
    console.warn(`[previews] ${id}: ${e.message}`);
    if (key === previewFramingKey) previewInteractions.set(id, { error: true });
    for (const pt of previewTiles) if (pt.kind === "it" && pt.it.id === id) pt.status.textContent = t("previews.loadFailed");
  }).finally(() => { previewLoading = false; });
}
// While an interaction is open in the main view, tiles are drawn without it: its parts are hidden and the student
// is back at the origin for the tiles, then everything is put back for the main view.
function suspendCafe() {
  if (!cafe) return null;
  const roots = cafeLook().puppets.map((p) => p.root);
  const s = { cafe, roots, visible: roots.map((r) => r.visible), pos: model.root.position.toArray(), yaw: model.root.rotation.y };
  for (const r of roots) r.visible = false;
  placeMain(null);
  cafe = null;
  return s;
}
function resumeCafe(s) {
  if (!s) return;
  cafe = s.cafe;
  s.roots.forEach((r, i) => { r.visible = s.visible[i]; });
  placeMain(s.pos, s.yaw);
}
// Pose a tile (a clip, or a built interaction) at time t; returns the undo (then step(0) re-poses the main view).
function poseTile(tile, t) {
  if (tile.kind === "clip") return posePreview(tile.clip, t);
  const pc = previewInteractions.get(tile.it.id);
  const leave = enterPreviewInteraction(pc);
  const restore = posePreview(pc.clip, t);
  return () => { restore(); leave(); };
}
const tileDuration = (tile) => (tile.kind === "clip" ? tile.clip.duration : tile.it.duration) || 0;

// Pose everything (model, motion donor, borrowed props, mouths) as clip at time t; returns a function that puts
// the main animation back (call step(0) afterwards to re-pose it).
function posePreview(clip, t) {
  const main = action;
  const saved = main && { time: main.time, enabled: main.enabled, paused: main.paused };
  prepareDance(driver(), clip);
  const tileAction = driver().mixer.clipAction(clip);
  if (tileAction !== main) {
    if (main) main.enabled = false;
    tileAction.setLoop(THREE.LoopRepeat, Infinity);
    tileAction.play();
    tileAction.setEffectiveWeight(1);
  }
  tileAction.enabled = true;
  tileAction.paused = false;
  tileAction.time = t;
  action = tileAction;
  step(0);
  return () => {
    if (tileAction !== main) tileAction.enabled = false;
    action = main;
    if (main) Object.assign(main, saved);
  };
}
// Front view framing a tile's whole motion (sampled at a few points), like Reset camera's straight-on view.
function previewFramingFor(tile) {
  let f = previewFraming.get(tile.key);
  if (f) return f;
  // the student only, like Reset camera: props are left out (some clips park a hidden weapon tens of metres
  // away, e.g. Hoshino's Victory clips)
  const box = new THREE.Box3(), dur = tileDuration(tile), v = new THREE.Vector3();
  const shown = (o) => { for (let a = o; a; a = a.parent) if (!a.visible) return false; return true; };
  for (const s of dur > 0 ? [0, 0.2, 0.4, 0.6, 0.8, 0.97] : [0]) {
    const restore = poseTile(tile, dur * s);
    // interactions: the other students and furniture too
    const puppets = [model, ...(swap ? [swap.donor] : []), ...cafeLook().puppets];
    const props = new Set(puppets.flatMap((p) => p.props ?? []));
    const body = (o) => o.isMesh && !o.userData.isOutline && !props.has(o) && o.layers.test(camera.layers)
      && !(o.morphTargetInfluences?.length === 1 && o.morphTargetInfluences[0] > 0.999) && shown(o);
    for (const root of [model.root, ...cafeLook().puppets.map((p) => p.root)]) root.traverse((o) => {
      if (!body(o)) return;
      const pos = o.geometry.attributes.position, used = drawnVertices(o.geometry), count = used ? used.length : pos.count;
      const stride = Math.max(1, Math.floor(count / 800));
      for (let k = 0; k < count; k += stride) {
        const i = used ? used[k] : k;
        v.fromBufferAttribute(pos, i);
        if (o.isSkinnedMesh) o.applyBoneTransform(i, v);
        box.expandByPoint(v.applyMatrix4(o.matrixWorld));
      }
    });
    restore();
  }
  if (box.isEmpty()) box.setFromObject(model.root);
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const tan = Math.tan(THREE.MathUtils.degToRad(previewCam.fov / 2));
  const dist = (Math.max(size.y, size.x, 0.1) / 2 / tan) * 1.12 + size.z / 2;
  f = { center, dist };
  previewFraming.set(tile.key, f);
  return f;
}
function freshSkeletons() {
  const done = new Set();
  for (const p of [model, ...(swap ? [swap.donor] : []), ...cafeLook().puppets]) {
    p.root.traverse((o) => {
      if (o.isSkinnedMesh && !done.has(o.skeleton)) { o.skeleton.update(); done.add(o.skeleton); }
    });
  }
}
// Draw the panel's tiles: called every frame before the main view is drawn; leaves the main pose as it found it.
// Each tile has its own small 2D canvas inside the panel, so tiles scroll with the panel natively (on phones the
// browser scrolls it without waiting for the page). A tile is rendered by the main renderer into a scratch corner
// of the main canvas that the (solid) panel covers, then copied into the tile's canvas. Scrolling draws nothing.
function drawPreviews(now) {
  if (!previewsOpen() || exporting || document.hidden) return;
  if (previewsDirty) { for (const t of previewTiles) t.drawnAt = -Infinity; previewsDirty = false; } // redraw them all
  if (!model || !previewTiles.length) return;
  const lr = $("previews-list").getBoundingClientRect();
  const visible = previewTiles.filter((t) => {
    const r = t.view.getBoundingClientRect();
    return r.bottom > lr.top && r.top < lr.bottom && r.width > 0;
  });
  perf.inView = visible.length; // every tile in view animates; the frame budget below keeps the main view smooth
  // interactions in view that aren't built yet: start loading one; they're drawn once ready
  const ready = (t) => t.kind === "clip" || previewInteractions.get(t.it.id)?.it;
  const waiting = visible.find((t) => !ready(t) && !previewInteractions.has(t.it.id));
  if (waiting) loadPreviewInteraction(waiting);
  // never-drawn tiles first (just scrolled into view), then the most overdue
  const due = visible.filter((t) => ready(t) && (t.drawnAt === -Infinity || now - t.drawnAt >= 1000 / PREVIEW_FPS))
    .sort((a, b) => a.drawnAt - b.drawnAt);
  if (!due.length) return;
  const cr = canvas.getBoundingClientRect(), pr = $("previews").getBoundingClientRect();
  const savedRes = outlineUniforms.uRes.value.clone(), savedWidth = outlineUniforms.uWidth.value;
  const savedGround = ground.visible, savedShadowUpdate = renderer.shadowMap.autoUpdate;
  const savedBackground = scene.background, savedBackdrop = backdrop.quad.visible, savedEnv = envRoot.visible;
  scene.background = bgColour;           // tiles keep the plain background colour (no image, no environment),
  backdrop.quad.visible = false;
  envRoot.visible = false;
  ground.visible = false;                // no ground shadow in the tiles,
  renderer.shadowMap.autoUpdate = false; // and no shadow pass per tile
  const speed = Number($("speed").value) || 1, px = renderer.getPixelRatio();
  renderer.setScissorTest(true);
  const start = performance.now();
  const real = suspendCafe();
  let drawn = 0;
  for (const t of due) {
    if (drawn && performance.now() - start > PREVIEW_BUDGET_MS) break; // the rest next frame
    const vr = t.view.getBoundingClientRect(), w = vr.width, h = vr.height;
    const cw = Math.max(1, Math.round(w * px)), ch = Math.max(1, Math.round(h * px));
    if (t.canvas.width !== cw || t.canvas.height !== ch) { t.canvas.width = cw; t.canvas.height = ch; }
    const dur = tileDuration(t);
    const time = dur > 0 ? (((now - previewStart) / 1000) * speed) % dur : 0;
    const f = previewFramingFor(t);
    const restore = poseTile(t, time);
    // scratch box: the panel's top-left corner of the main canvas (canvas px from the bottom for the viewport)
    const x = pr.left - cr.left, top = pr.top - cr.top, y = cr.height - top - h;
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    previewCam.aspect = w / Math.max(1, h);
    previewCam.near = f.dist / 100;
    previewCam.far = f.dist * 20;
    previewCam.position.set(f.center.x, f.center.y + f.dist * 0.04, f.center.z + f.dist);
    previewCam.lookAt(f.center);
    previewCam.updateProjectionMatrix();
    outlineUniforms.uRes.value.set(w * px, h * px);
    outlineUniforms.uWidth.value = savedWidth * 0.75;
    // three.js refreshes a skeleton's bone matrices at most once per render frame it counts, and the main
    // view's render (with its shadow pass) can leave them marked fresh with the main pose: without this the
    // first tile drawn after it showed the main animation. Refresh them for this tile's pose.
    freshSkeletons();
    withSelectedMouth(() => renderer.render(scene, previewCam));
    t.ctx.drawImage(canvas, x * px, top * px, w * px, h * px, 0, 0, cw, ch);
    restore();
    t.drawnAt = now;
    drawn++;
    if (perf.on) perf.tiles.push({ now, v: 1 });
  }
  resumeCafe(real);
  outlineUniforms.uRes.value.copy(savedRes);
  outlineUniforms.uWidth.value = savedWidth;
  ground.visible = savedGround;
  scene.background = savedBackground;
  backdrop.quad.visible = savedBackdrop;
  envRoot.visible = savedEnv;
  renderer.shadowMap.autoUpdate = savedShadowUpdate;
  renderer.setScissorTest(false);
  step(0); // the main pose back
  freshSkeletons(); // and its bone matrices, for the main view's render right after
}

// ---------- performance overlay (D) ----------
// Frame rate and where the time goes over the last second: the main view (posing + drawing it) and the previews
// panel (posing + drawing tiles). Times are CPU time on this thread; GPU work they queue isn't included, but
// shows up as a lower frame rate.
const PERF_KEY = "ba-viewer-perf";
const perf = { on: false, frames: [], main: [], previews: [], tiles: [], inView: 0, shown: 0, calls: 0, triangles: 0 };
// Off by default; D turns it on or off, and that's remembered.
function togglePerf(on = !perf.on) {
  perf.on = on;
  $("perf").classList.toggle("hidden", !on);
  try { on ? localStorage.setItem(PERF_KEY, "1") : localStorage.removeItem(PERF_KEY); } catch {}
}
let perfSaved = null;
try { perfSaved = localStorage.getItem(PERF_KEY); } catch {}
togglePerf(perfSaved === "1");
// no D key on phones: tapping the time readout toggles it too (it isn't otherwise interactive)
$("time").addEventListener("click", () => togglePerf());
const lastSecond = (arr, now) => { while (arr.length && now - arr[0].now > 1000) arr.shift(); return arr; };
function perfFrame(now, mainMs, previewsMs) {
  if (!perf.on) return;
  perf.frames.push({ now, v: 0 });
  perf.main.push({ now, v: mainMs });
  perf.previews.push({ now, v: previewsMs });
  for (const a of [perf.frames, perf.main, perf.previews, perf.tiles]) lastSecond(a, now);
  if (now - perf.shown < 250) return; // refresh the text 4 times a second
  perf.shown = now;
  const f = perf.frames, n = f.length;
  const gaps = f.slice(1).map((x, i) => x.now - f[i].now);
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const ms = (a) => avg(a.map((x) => x.v)).toFixed(1);
  const fps = n > 1 ? ((n - 1) * 1000) / Math.max(1, f[n - 1].now - f[0].now) : 0;
  const lines = [
    `${fps.toFixed(0).padStart(3)} fps   frame ${avg(gaps).toFixed(1)} ms, slowest ${Math.max(0, ...gaps).toFixed(1)} ms`,
    `main      ${ms(perf.main)} ms/frame   ${perf.calls} draws, ${(perf.triangles / 1000).toFixed(0)}k tris`,
  ];
  if (previewsOpen()) lines.push(`previews  ${ms(perf.previews)} ms/frame   ${perf.tiles.length} tiles/s   ${perf.inView} in view`);
  $("perf").textContent = lines.join("\n");
}

// ---------- render loop ----------
const clock = new THREE.Clock();
let uiTick = 0;
document.addEventListener("visibilitychange", () => { clock.getDelta(); });
let lastDraw = -Infinity, slowFrames = 0, mainFrames = 0, renderFault = false;
function drawFrame(now) {
  requestAnimationFrame(drawFrame);
  if (exporting || document.hidden || renderFault) return;
  if (!renderer.software && renderer.getContext().isContextLost()) return;
  const interval = renderer.software ? 1000/18 : LOW_POWER ? 1000/30 : 1000/60;
  if (now-lastDraw < interval-1 || (!model && !env && !bgTexture && !firstFrame && now-lastDraw<250)) return;
  if (!firstFrame && model && playing && !renderer.software && !previewsOpen()) {
    slowFrames = now-lastDraw > 60 ? slowFrames+1 : Math.max(0, slowFrames-1);
    if (slowFrames >= 10 && resolutionScale > .65) {
      resolutionScale = Math.max(.65,resolutionScale*.8);
      slowFrames = 0;
      resize();
    }
  }
  lastDraw = now;
  try {
    drawStage();
  } catch (err) {
    console.error("[display]", err);
    if (!renderer.software) { useSoftware(); return; }
    renderFault = true;
    failLoad("当前预览遇到问题，可重试或选择其他模型。", () => { renderFault=false; show(null); });
  }
}
function drawStage() {
  const dt = Math.min(clock.getDelta(), 0.15);
  const t0 = performance.now();
  if (model) {
    if (playing && !scrubbing) step(dt * Number($("speed").value));
    if (playing && env?.mixer) env.mixer.update(dt * Number($("speed").value));
    if (action && ++uiTick % 4 === 0) {
      const dur = action.getClip().duration || 1;
      const t = action.time % (dur + 1e-6);
      if (!scrubbing) $("scrub").value = String(t / dur);
      $("time").textContent = `${t.toFixed(2)} / ${dur.toFixed(2)} s`;
    }
  }
  controls.update();
  const t1 = performance.now();
  if (!renderer.software && model && ++mainFrames > 2) drawPreviews(t1);
  const t2 = performance.now();
  // the main view: the stage left of the previews panel (all of it when the panel is closed); on narrow screens an
  // open panel covers the stage, so the main view isn't drawn under it
  if (!(previewsOpen() && narrowStage())) {
    const { w, h } = viewSize;
    if (renderer.software) {
      withSelectedMouth(() => renderer.render(scene, camera));
    } else {
      renderer.setScissorTest(true);
      renderer.setViewport(0, 0, w, h);
      renderer.setScissor(0, 0, w, h);
      try { withSelectedMouth(() => renderer.render(scene, camera)); }
      finally { renderer.setScissorTest(false); }
    }
    if (firstFrame) {
      firstFrame = false;
      canvas.style.opacity = renderer.software ? "0" : "1";
    }
    perf.calls = renderer.info.render.calls;
    perf.triangles = renderer.info.render.triangles;
  }
  const t3 = performance.now();
  perfFrame(t3, t1 - t0 + (t3 - t2), t2 - t1);
}
requestAnimationFrame(drawFrame);

onLangChange(() => {
  syncPickHint();
  syncPlayButton();
  syncStorageText();
  renderList();
  if ($("voice-dialog")?.open) renderVoiceDialog();
  applyFurniture();
  if (model) {
    const prevMouth = $("mouth").value;
    setupMouthMenu();
    if ([...$("mouth").options].some((o) => o.value === prevMouth)) $("mouth").value = prevMouth;
    syncHaloOptions();
    syncHeadgearOptions();
    updateChips();
    fillAnimOptions();
    syncCafeOptions();
  } else if (previewsOpen()) {
    rebuildPreviews();
  }
});

// Paint the catalog and start resolving the current URL before optional metadata
// or origin storage estimates settle. Reconnects may refresh the optional data.
// fromHash calls setPickMode synchronously for a known model. Avoid rebuilding
// the full 420-entry list twice on every direct link.
if (!byName.has(linkParams(location.hash).get("model"))) renderList();
void refreshCacheState().catch(e => console.warn("[cache]", e));
interactionsReady = loadRemoteInteractions();
addEventListener("online", () => {
  if (interactionStatus === "failed") interactionsReady = loadRemoteInteractions();
});
addEventListener("hashchange", followLink);
followLink();
window.__baBooted = true;
$("boot-warn").hidden = true;

// ---------- 预下载常用学生 ----------
// 常见角色（罗马音 base 名），只取默认形态，命中不到就跳过，不硬凑。
const POPULAR = ["Arisu", "Shiroko", "Hoshino", "Aru", "Yuuka", "Mika", "Hina", "Asuna", "Azusa", "Koharu"];
const POPULAR_LIMIT = 10;

function popularList() {
  const out = [];
  for (const base of POPULAR) {
    const list = models.filter(m => !m.localFile && m.base === base);
    if (!list.length) continue;
    const pick = list.find((m) => !m.variant) ?? list[0];
    if (!out.includes(pick)) out.push(pick);
    if (out.length >= POPULAR_LIMIT) break;
  }
  return out;
}

const prefetchBtn = $("prefetch");
if (prefetchBtn) {
  let prefetching = false;
  prefetchBtn.addEventListener("click", async () => {
    if (prefetching) return;
    const label = prefetchBtn.textContent;
    const list = popularList();
    if (!list.length) return;
    prefetching = true;
    prefetchBtn.disabled = true;
    try {
      let urls = new Set();
      try { urls = new Set(await cachedUrls()); } catch {}
      const todo = list.filter((m) => !urls.has(modelUrl(m)));
      if (!todo.length) {
        prefetchBtn.textContent = "常用学生都已下载";
        setTimeout(() => { prefetchBtn.textContent = label; }, 4000);
        return;
      }
      let next = 0, done = 0, finished = 0;
      const total = todo.length;
      const worker = async () => {
        for (;;) {
          const i = next++;
          if (i >= total) return;
          const m = todo[i];
          try {
            await download(m, null, undefined, true);
            done++;
          } catch (e) {
            console.warn("预下载失败：", m.name, e);
          }
          finished++;
          prefetchBtn.textContent = `预下载中 ${finished}/${total}`;
        }
      };
      // 两条连接够了，别把带宽全占满，老师还要正常看模型。
      await Promise.all([worker(), worker()]);
      await refreshCacheState();
      prefetchBtn.textContent = `已预下载 ${done} 个`;
      setTimeout(() => { prefetchBtn.textContent = label; }, 5000);
    } finally {
      prefetching = false;
      prefetchBtn.disabled = false;
    }
  });
}


// ---------- 离线版（Service Worker + 全站缓存） ----------
// 第一次打开时注册 SW，外壳（HTML/JS/CSS/JSON）自动进缓存，之后断网也能打开；
// 「离线保存」再把 vendor、全部图标抓全，并标记「离线可用」。
const OFFLINE_FLAG = "ba-offline-ready";
const BUILD_ID = new URL(import.meta.url).searchParams.get("v") || "";
function resetOfflineMark() {
  try { localStorage.removeItem(OFFLINE_FLAG); } catch {}
  if ($("offline-save")) $("offline-save").textContent = t("offline.button");
}
const swReady = (async () => {
  if (!("serviceWorker" in navigator)) return null;
  // Keep the first model ahead of a bulk offline install on an empty cache.
  await new Promise(done => setTimeout(done, 1500));
  try {
    return await navigator.serviceWorker.register("./sw.js" + (BUILD_ID ? "?v=" + BUILD_ID : ""), { scope: "./", type:"module", updateViaCache:"none" });
  } catch (e) {
    console.warn("离线功能不可用（Service Worker 注册失败）：", e);
    return null;
  }
})();

const offlineBtn = $("offline-save");
if (offlineBtn) {
  const label = offlineBtn.textContent;
  const setLabel = (text) => { offlineBtn.textContent = text; };
  let labelTimer;
  function later(text, delay) {
    clearTimeout(labelTimer);
    labelTimer = setTimeout(() => {
      if (text !== t("offline.ready")) return setLabel(text);
      try { if (localStorage.getItem(OFFLINE_FLAG) === BUILD_ID) setLabel(text); } catch { setLabel(label); }
    }, delay);
  }
  let marked = false;
  try { marked = !!BUILD_ID && localStorage.getItem(OFFLINE_FLAG) === BUILD_ID; } catch {}
  if (marked) setLabel(t("offline.ready"));

  offlineBtn.addEventListener("click", async () => {
    if (offlineBtn.disabled) return;
    clearTimeout(labelTimer);
    offlineBtn.disabled = true;
    try {
      const reg = await swReady;
      if (!reg) { setLabel(t("offline.unsupported")); later(label, 4000); return; }
      let sw = reg.installing || reg.waiting || reg.active;
      if (!sw) {
        try { await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(r, 12000))]); } catch {}
        sw = reg.active;
      }
      if (!sw) { setLabel(t("offline.unsupported")); later(label, 4000); return; }
      // 新 SW 还在安装/等待时先等它激活，避免把 cache-all 发给旧版本 SW（旧版会把已缓存图标再拉一遍）
      if (sw.state !== "activated") {
        const candidate = sw;
      sw = await new Promise((resolve) => {
          const finish = value => { clearTimeout(timer); candidate.removeEventListener("statechange", check); resolve(value); };
        const timer = setTimeout(() => finish(null), 30000);
          const check = () => {
            if (candidate.state === "activated") finish(candidate);
            else if (candidate.state === "redundant") finish(null);
          };
          candidate.addEventListener("statechange", check);
          check();
        });
      }
      if (!sw) { setLabel(t("offline.unsupported")); later(label, 4000); return; }
      // ① 外壳 + vendor + 全部图标（SW 里并发抓，已有的会跳过）
      const res = await new Promise((resolve) => {
        const channel = new MessageChannel();
        let idle = null;
        const done = result => { clearTimeout(idle); channel.port1.close(); resolve(result); };
        const arm = () => { clearTimeout(idle); idle = setTimeout(() => done({ failed: 1 }), 30000); };
        arm();
        channel.port1.onmessage = ({ data }) => {
          if (!data) return;
          if (data.type === "progress") { arm(); setLabel(t("offline.doing", { done: data.done, total: data.total })); }
          else if (data.type === "done") done(data);
        };
        sw.postMessage({ type: "cache-all" }, [channel.port2]);
      });
      // ② 常用学生（10 个默认形态）也一起存下来，断网就能直接看热门角色
      let urls = new Set();
      try { urls = new Set(await cachedUrls()); } catch {}
      const todo = popularList().filter((m) => !urls.has(modelUrl(m)));
      let failedModels = 0;
      if (todo.length) {
        let next = 0, finished = 0;
        const total = todo.length;
        const worker = async () => {
          for (;;) {
            const i = next++;
            if (i >= total) return;
            const m = todo[i];
            try {
              await download(m, null, undefined, true);
            } catch (e) {
              failedModels++;
              console.warn("离线保存常用学生失败：", m.name, e);
            }
            finished++;
            setLabel(t("offline.models", { done: finished, total }));
          }
        };
        // 两条连接，别把带宽全占满（和「预下载常用」一致）
        await Promise.all([worker(), worker()]);
        await refreshCacheState();
      }
      const failed = (res.failed || 0) + failedModels;
      if (failed) {
        resetOfflineMark();
        setLabel(t("offline.failed", { failed }));
        later(label, 6000);
        return;
      }
      setLabel(t("offline.done"));
      try { localStorage.setItem(OFFLINE_FLAG, BUILD_ID); } catch {}
      later(t("offline.ready"), 4000);
    } catch (e) {
      console.warn("离线保存失败：", e);
      setLabel(label);
    } finally {
      offlineBtn.disabled = false;
    }
  });
}


// ---------- 语音（古书馆 kivo.wiki） ----------
// 站点里只放清单 voices.json 和 voices/<id>.json；音频按需从 static.kivo.wiki 拉取，
// GitHub Pages 等站点走 ba-motion-swap.pages.dev 的 /voice 代理（同源 pages.dev 直连）。
// 「安装语音」把这位学生两种语言的语音全部存进 Cache Storage（ba-voices-v1），断网也能听，可随时删除。
const VOICE_CACHE = "ba-voices-v1";
const VOICE_PREFIX = "https://static.kivo.wiki/voices/students/";
const VOICE_CATS = ["lobby", "battle", "cafe", "growup", "formation", "event", "other"];
let voicesManifest = null;         // { modelName: kivoId }
let voicesManifestPromise = null;
let voicesManifestError = false;
const voiceDataCache = new Map();  // kivoId -> data
const voiceDataError = new Set();
const voiceCachedSet = new Set();  // 已安装（缓存）的原链 URL
let voiceLang = "jp";              // "jp" | "cn"
let voiceCat = "all";
let voiceCachePromise = null;
let voiceAudioObjUrl = null;
let voiceBusy = false;
let voiceFallbackTimer = 0, voiceRevision = 0;

function voiceProxyBase() {
  const h = location.hostname;
  if (h.endsWith(".pages.dev")) return "";
  return "https://ba-motion-swap.pages.dev";
}
const voiceUrl = (rel) => VOICE_PREFIX + rel;
const voiceProxyUrl = (u) => `${voiceProxyBase()}/voice?u=${encodeURIComponent(u)}`;

function openVoiceCache() {
  if (!voiceCachePromise) {
    voiceCachePromise = ("caches" in window ? caches.open(VOICE_CACHE) : Promise.reject(new Error("no Cache Storage")))
      .catch(() => null);
  }
  return voiceCachePromise;
}
async function refreshVoiceCachedSet() {
  const c = await openVoiceCache();
  if (!c) return;
  voiceCachedSet.clear();
  try { for (const req of await c.keys()) voiceCachedSet.add(req.url); } catch {}
}

function loadVoicesManifest() {
  if (voicesManifest) return Promise.resolve(voicesManifest);
  if (!voicesManifestPromise) {
    voicesManifestPromise = fetch("./voices.json?v=mxmyepbotf")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`voices.json ${r.status}`))))
      .then((j) => (voicesManifest = j?.models ?? j ?? {}))
      .catch((e) => { voicesManifestError = true; console.warn("语音清单加载失败：", e); return (voicesManifest = {}); });
  }
  return voicesManifestPromise;
}
function loadVoiceData(id) {
  if (voiceDataCache.has(id)) return Promise.resolve(voiceDataCache.get(id));
  const url = DATA_ROOT + "voices/" + encodeURIComponent(id) + ".json";
  const cacheKey = new URL(`./voices/${id}.json`, location.href).href;
  return (async () => {
    let data = null;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`voices/${id}.json ${r.status}`);
      data = await r.json();
      const c = await openVoiceCache();
      if (c) {
        try { await c.put(cacheKey, new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } })); } catch {}
      }
    } catch (e) {
      const c = await openVoiceCache();
      const hit = c ? await c.match(cacheKey) : null;
      if (!hit) throw e;
      data = await hit.json();
    }
    voiceDataCache.set(id, data);
    return data;
  })();
}

function voiceEntries(data, lang) {
  if (lang === "cn") return (data.cn || []).map((e) => ({ cat: e[0], title: e[3] || "", text: e[1] || "", orig: "", rel: e[2] }));
  return (data.jp || []).map((e) => ({ cat: e[0], title: e[1] || "", text: e[2] || e[3] || "", orig: e[3] || "", rel: e[4] }));
}
function voiceCatsFor(data) {
  const have = new Set();
  for (const e of data.jp || []) have.add(e[0]);
  for (const e of data.cn || []) have.add(e[0]);
  return VOICE_CATS.filter((c) => have.has(c));
}
function voiceAllUrls(data) {
  const urls = [];
  for (const e of data.jp || []) urls.push(voiceUrl(e[4]));
  for (const e of data.cn || []) urls.push(voiceUrl(e[2]));
  return [...new Set(urls)];
}

function stopVoiceAudio() {
  ++voiceRevision;
  clearTimeout(voiceFallbackTimer);
  const audio = $("voice-audio");
  if (audio) {
    try { audio.pause(); } catch {}
    audio.onended = null;
    audio.onerror = null;
    audio.removeAttribute("src");
    try { audio.load(); } catch {}
  }
  if (voiceAudioObjUrl) { try { URL.revokeObjectURL(voiceAudioObjUrl); } catch {} voiceAudioObjUrl = null; }
  for (const el of document.querySelectorAll("#voice-list .voice-row.is-playing")) el.classList.remove("is-playing");
}

async function toggleVoicePlay(row, btn, url) {
  const audio = $("voice-audio");
  if (!audio) return;
  if (row.classList.contains("is-playing")) { stopVoiceAudio(); return; }
  stopVoiceAudio();
  const revision = voiceRevision;
  row.classList.add("is-playing");
  let src = url;
  const c = await openVoiceCache();
  if (c && voiceCachedSet.has(url)) {
    try {
      const hit = await c.match(url);
      if (hit) {
        const blob = await hit.blob();
        if (revision !== voiceRevision) return;
        voiceAudioObjUrl = URL.createObjectURL(blob);
        src = voiceAudioObjUrl;
      }
    } catch {}
  }
  if (revision !== voiceRevision || !row.isConnected) return;
  audio.onended = () => { clearTimeout(voiceFallbackTimer); row.classList.remove("is-playing"); };
  audio.onerror = () => {
    // 直连原站失败（被拦/跨域）就退回代理；代理也放不了就停下
    if (audio.dataset.proxied !== "1" && src === url) {
      audio.dataset.proxied = "1";
      audio.src = voiceProxyUrl(url);
      audio.play().catch(() => row.classList.remove("is-playing"));
    } else {
      row.classList.remove("is-playing");
    }
  };
  audio.dataset.proxied = "";
  audio.src = src;
  // 直连原站如果迟迟没有数据（网络慢/被拦），几秒后自动改走代理
  if (src === url && voiceProxyBase() !== "") {
    clearTimeout(voiceFallbackTimer);
    voiceFallbackTimer = setTimeout(() => {
      if (revision === voiceRevision && audio.readyState < 2 && audio.dataset.proxied !== "1") {
        audio.dataset.proxied = "1";
        audio.src = voiceProxyUrl(url);
        audio.play().catch(() => row.classList.remove("is-playing"));
      }
    }, 6000);
  }
  try { await audio.play(); } catch { row.classList.remove("is-playing"); }
}

function renderVoiceDialog() {
  const dlg = $("voice-dialog");
  if (!dlg) return;
  const m = voiceTarget;
  stopVoiceAudio();
  const body = document.createElement("div");
  body.className = "voice-body";

  const head = document.createElement("header");
  head.className = "export-head";
  const h2 = document.createElement("h2");
  h2.id = "voice-title";
  h2.textContent = t("voice.title");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "icon-btn";
  close.textContent = "✕";
  close.setAttribute("aria-label", t("common.close"));
  close.addEventListener("click", () => dlg.close());
  head.append(h2, close);
  body.append(head);

  const who = document.createElement("p");
  who.className = "voice-who";
  who.textContent = m ? title(m) : "";
  body.append(who);

  const audio = document.createElement("audio");
  audio.id = "voice-audio";
  audio.preload = "auto";
  body.append(audio);

  if (!m) { dlg.replaceChildren(body); return; }
  const id = voicesManifest?.[m.name];
  const data = id ? voiceDataCache.get(id) : null;
  if (!id || !data) {
    const p = document.createElement("p");
    p.className = "voice-empty";
    p.textContent = !id ? (voicesManifest ? t("voice.none") : t("voice.loading"))
      : (voiceDataError.has(id) ? t("voice.none") : t("voice.loading"));
    body.append(p);
    dlg.replaceChildren(body);
    return;
  }
  if (data.cv) {
    const cv = document.createElement("small");
    cv.textContent = t("voice.cv", { name: data.cv });
    who.append(cv);
  }
  if (data.cvc && Array.isArray(data.cn) && data.cn.length) {
    const cvc = document.createElement("small");
    cvc.className = "voice-cv-cn";
    cvc.textContent = t("voice.cvCn", { name: data.cvc });
    who.append(cvc);
  }

  const toolbar = document.createElement("div");
  toolbar.className = "voice-toolbar";
  const langs = document.createElement("div");
  langs.className = "voice-langs";
  for (const [code, label] of [["jp", t("voice.jp")], ["cn", t("voice.cn")]]) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.setAttribute("aria-pressed", String(voiceLang === code));
    b.addEventListener("click", () => { if (voiceLang !== code && !voiceBusy) { voiceLang = code; renderVoiceDialog(); } });
    langs.append(b);
  }
  toolbar.append(langs);
  const cats = document.createElement("div");
  cats.className = "voice-cats";
  const catList = ["all", ...voiceCatsFor(data)];
  if (!catList.includes(voiceCat)) voiceCat = "all";
  for (const c of catList) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = c === "all" ? t("voice.catAll") : t("voice.cat." + c);
    b.setAttribute("aria-pressed", String(voiceCat === c));
    b.addEventListener("click", () => { if (!voiceBusy) { voiceCat = c; renderVoiceDialog(); } });
    cats.append(b);
  }
  toolbar.append(cats);
  body.append(toolbar);

  const list = document.createElement("ul");
  list.id = "voice-list";
  const rows = voiceEntries(data, voiceLang).filter((e) => voiceCat === "all" || e.cat === voiceCat);
  if (!rows.length) {
    const li = document.createElement("li");
    li.className = "voice-empty";
    li.textContent = t("voice.empty");
    list.append(li);
  }
  for (const e of rows) {
    const url = voiceUrl(e.rel);
    const li = document.createElement("li");
    li.className = "voice-row";
    const play = document.createElement("button");
    play.type = "button";
    play.className = "voice-play" + (voiceCachedSet.has(url) ? " saved" : "");
    play.textContent = "▶";
    play.dataset.url = url;
    play.setAttribute("aria-label", t("voice.play"));
    play.addEventListener("click", () => { toggleVoicePlay(li, play, url); });
    const box = document.createElement("div");
    box.className = "voice-text";
    // 三行结构固定（标题/译文/原文），行的对齐与高度才能整齐一致
    const s = document.createElement("span");
    s.className = "voice-title";
    s.textContent = e.title || "";
    const p = document.createElement("p");
    p.textContent = e.text || "";
    const o = document.createElement("span");
    o.className = "voice-orig";
    o.textContent = e.orig && e.orig !== e.text ? e.orig : "";
    box.append(s, p, o);
    box.title = [e.title, e.text, e.orig].filter(Boolean).join("\n");
    li.append(play, box);
    list.append(li);
  }
  body.append(list);

  const uniq = voiceAllUrls(data);
  const foot = document.createElement("div");
  foot.className = "voice-foot";
  const install = document.createElement("button");
  install.type = "button";
  install.id = "voice-install";
  install.className = "btn small";
  install.textContent = t("voice.install");
  install.title = t("voice.installTip");
  const remove = document.createElement("button");
  remove.type = "button";
  remove.id = "voice-remove";
  remove.className = "btn small subtle";
  remove.textContent = t("voice.remove");
  const status = document.createElement("span");
  status.className = "voice-status";
  status.id = "voice-status";
  status.textContent = t("voice.installed", { done: uniq.filter((u) => voiceCachedSet.has(u)).length, total: uniq.length });
  install.disabled = voiceBusy;
  remove.disabled = voiceBusy || uniq.every((u) => !voiceCachedSet.has(u));

  install.addEventListener("click", async () => {
    if (voiceBusy) return;
    voiceBusy = true;
    install.disabled = true;
    remove.disabled = true;
    const setStatus = (s) => { const el = $("voice-status"); if (el) el.textContent = s; };
    const c = await openVoiceCache();
    const todo = c ? uniq.filter((u) => !voiceCachedSet.has(u)) : [];
    if (!c || !todo.length) { voiceBusy = false; renderVoiceDialog(); return; }
    let next = 0, done = 0, failed = 0;
    const total = todo.length;
    setStatus(t("voice.installing", { done: 0, total }));
    const worker = async () => {
      for (;;) {
        const i = next++;
        if (i >= total) return;
        const u = todo[i];
        try {
          const r = await fetch(voiceProxyUrl(u));
          if (!r.ok) throw new Error(`http ${r.status}`);
          const blob = await r.blob();
          await c.put(u, new Response(blob, { headers: { "Content-Type": "audio/ogg" } }));
          voiceCachedSet.add(u);
        } catch (e) {
          failed++;
          console.warn("语音保存失败：", u, e);
        }
        done++;
        setStatus(t("voice.installing", { done, total }));
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    voiceBusy = false;
    if ($("voice-dialog")?.open) renderVoiceDialog();
    const el = $("voice-status");
    if (el) el.textContent = failed
      ? t("voice.failed", { n: failed })
      : t("voice.installed", { done: uniq.filter((u) => voiceCachedSet.has(u)).length, total: uniq.length });
  });
  remove.addEventListener("click", async () => {
    if (voiceBusy) return;
    voiceBusy = true;
    const c = await openVoiceCache();
    if (c) {
      for (const u of uniq) {
        try { await c.delete(u); } catch {}
        voiceCachedSet.delete(u);
      }
    }
    voiceBusy = false;
    if ($("voice-dialog")?.open) renderVoiceDialog();
  });
  foot.append(install, remove, status);
  if (uniq.length) body.append(foot);

  const source = document.createElement("p");
  source.className = "voice-source";
  source.textContent = t("voice.source");
  body.append(source);
  dlg.replaceChildren(body);
}

async function openVoiceDialog(m) {
  const dlg = $("voice-dialog");
  if (!dlg) return;
  voiceTarget = m;
  renderVoiceDialog();
  if (!dlg.open) { try { dlg.showModal(); } catch {} }
  await refreshVoiceCachedSet();
  if (!voicesManifest) await loadVoicesManifest();
  if (voiceTarget !== m || !dlg.open) return;
  renderVoiceDialog();
  const id = voicesManifest?.[m.name];
  if (!id || voiceDataCache.has(id)) return;
  try {
    await loadVoiceData(id);
  } catch (e) {
    voiceDataError.add(id);
    console.warn("语音数据加载失败：", e);
  }
  if (voiceTarget === m && dlg.open) renderVoiceDialog();
}

{
  const dlg = $("voice-dialog");
  if (dlg) {
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", () => stopVoiceAudio());
  }
}
