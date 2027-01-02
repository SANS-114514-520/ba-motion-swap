// The script, exporter and renderer are one versioned package. Do not replace
// a working installation if an essential file could not be downloaded.
import { ICON_ROOT } from "./paths.js";
const VERSION = "mxmyepbotf";
const SHELL_PREFIX = "ba-motion-shell:" + self.registration.scope + ":";
const CACHE = SHELL_PREFIX + VERSION;
const ASSETS = "ba-assets-v1";
const META = "ba-offline-meta";

// 首屏真正用到的小文件
const CORE = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./paths.js",
  "./transfer.js",
  "./render-support.js",
  "./dance.js",
  "./export.js",
  "./mx-shaders.js",
  "./labels-zh.js",
  "./gif-worker.js",
  "./i18n.js",
  "./backgrounds.js",
  "./models.json",
  "./models-hosted.json",
  "./voices.json",
  "./names-zh.json",
  "./furniture-zh.json",
  "./schools-zh.json",
  "./student-info.json",
  "./furniture-names.json",
  "./victory-interactions.json",
  "./field-interactions.json",
];

const VENDOR = [
  "./vendor/gifenc.esm.js",
  "./vendor/three.module.min.js",
  "./vendor/three.core.min.js",
  "./vendor/addons/loaders/GLTFLoader.js",
  "./vendor/addons/controls/OrbitControls.js",
  "./vendor/addons/utils/BufferGeometryUtils.js",
  "./vendor/addons/environments/RoomEnvironment.js",
];

const here = new URL(self.registration.scope);
const keyOf = (path) => new URL(path, here).href;
const CORE_PATHS = new Set(CORE.map((p) => new URL(p, here).pathname));

// A busy or disabled CacheStorage must not block the document or its
// imports. Network responses are returned before their cache writes finish.
async function readShell(name, key) {
  let timer;
  try {
    return await Promise.race([
      caches.open(name).then(c=>c.match(key, { ignoreSearch:true })),
      new Promise(resolve=>{ timer=setTimeout(resolve,800); }),
    ]);
  } catch { return undefined; }
  finally { clearTimeout(timer); }
}
function remember(event, name, key, response) {
  const copy = response.clone();
  const job = caches.open(name).then(c=>c.put(key,copy)).catch(()=>{});
  event.waitUntil(job);
  return response;
}

async function fetchInto(cache, path, skipExisting = false) {
  const key = keyOf(path);
  if (skipExisting) {
    try { if (await cache.match(key, { ignoreSearch: true })) return true; } catch {}
  }
  // no-cache：别被 HTTP 缓存里的旧版本糊弄
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const url = /\/(app|dance|render-support|transfer|labels-zh)\.js$|\/style\.css$/.test(key) ? key+"?v="+VERSION : key;
    const res = await fetch(new Request(url, { cache:"no-cache", signal:ctl.signal }));
    if (!res.ok || res.status === 206 || (key.endsWith(".webp") && !res.headers.get("content-type")?.startsWith("image/"))) return false;
    await cache.put(key, res);
    return true;
  } catch { return false; }
  finally { clearTimeout(timer); }
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const todo = [...CORE, ...VENDOR];
    const results = await Promise.all(Array.from({length:4}, async () => {
      while (todo.length) {
        const path = todo.shift();
        if (!await fetchInto(cache, path) && !await fetchInto(cache, path)) return false;
      }
      return true;
    }));
    if (results.includes(false)) throw new Error("离线文件不完整，继续使用上一版。");
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith(SHELL_PREFIX) && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// 并发受限的全量抓取（图标有三百多个，一次全放出去会拖死手机；桌面端可以多来几条）
async function fetchMany(items, onProgress) {
  let cursor = 0, done = 0, failed = 0;
  const conc = (self.navigator?.hardwareConcurrency || 4) >= 8 ? 12 : 8;
  const workers = Array.from({ length: Math.min(conc, items.length) }, async () => {
    while (cursor < items.length) {
      const it = items[cursor++];
      const ok = await fetchInto(it.cache, it.path, true).catch(() => false);
      if (!ok) failed++;
      done++;
      if (onProgress && (done % 4 === 0 || done === items.length)) onProgress(done, failed);
    }
  });
  await Promise.all(workers);
  return { done, failed, total: items.length };
}

async function iconPaths() {
  const cache = await caches.open(CACHE);
  const response = await cache.match(keyOf("./models.json")) || await fetch(keyOf("./models.json"));
  const data = await response.json();
  const ids = [...new Set(data.models.map(m => m.icon).filter(n => n != null))];
  return ids.map(id => ICON_ROOT + encodeURIComponent(id) + ".webp");
}

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "cache-all") return;
  const port = event.ports?.[0];
  const send = (msg) => (port ? port.postMessage(msg) : event.source?.postMessage(msg));
  event.waitUntil((async () => {
    const shell = await caches.open(CACHE);
    const assets = await caches.open(ASSETS);
    const icons = await iconPaths();
    const items = [
      ...CORE.map((path) => ({ cache: shell, path })),
      ...VENDOR.map((path) => ({ cache: shell, path })),
      ...icons.map((path) => ({ cache: assets, path })),
    ];
    const total = items.length;
    send({ type: "progress", done: 0, failed: 0, total });
    const res = await fetchMany(items, (d, f) => send({ type: "progress", done: d, failed: f, total }));
    try {
      const meta = await caches.open(META);
      await meta.put(keyOf("./ready"), new Response(JSON.stringify({ at: Date.now(), icons: icons.length, failed: res.failed }), { headers: { "content-type": "application/json" } }));
    } catch {}
    send({ type: "done", done: res.done, failed: res.failed, total });
  })().catch(() => send({ type:"done", done:0, failed:1, total:1 })));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const isIcon = url.href.startsWith(ICON_ROOT) && url.pathname.endsWith(".webp");
  if (!isIcon && (url.origin !== here.origin || !url.pathname.startsWith(here.pathname))) return;

  // 页面导航：断网直接吃缓存；在线网络优先 3 秒回退缓存
  if (req.mode === "navigate") {
    if (url.pathname !== here.pathname && url.pathname !== new URL("index.html", here).pathname) return;
    event.respondWith((async () => {
      const cached = async () => (await readShell(CACHE,keyOf("./index.html"))) || readShell(CACHE,keyOf("./"));
      if (self.navigator.onLine === false) {
        const hit = await cached();
        if (hit) return hit;
      }
      try {
        const res = await Promise.race([
          fetch(req),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000)),
        ]);
        if (res?.ok) return remember(event, CACHE, keyOf("./index.html"), res);
        return (await cached()) || res;
      } catch {
        return (await cached()) || Response.error();
      }
    })());
    return;
  }

  const p = url.pathname;
  // 模型文件：交给 app.js 的 ba-models-v1 缓存，不在 SW 里再存一份
  if (/\/models\//.test(p) || /\/m\//.test(p)) return;

  // 图标：跨版本保留的持久缓存；vendor / 家具：跟着外壳版本走
  const isOther = /\/vendor\//.test(p) || /\/furniture\//.test(p);
  if (isIcon || isOther) {
    const cacheName = isIcon ? ASSETS : CACHE;
    event.respondWith((async () => {
      const hit = await readShell(cacheName,req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && res.ok && res.status !== 206 && (!isIcon || res.headers.get("content-type")?.startsWith("image/"))) {
          remember(event,cacheName,req,res);
        }
        return res;
      } catch (e) {
        return hit || Response.error();
      }
    })());
    return;
  }

  // 外壳小文件：网络优先（发版立刻生效），断网/2.5 秒回退缓存
  if (CORE_PATHS.has(p)) {
    // Versioned modules must match their page. During deployment a previous
    // worker must never substitute its own app or CSS for a newer request.
    const build = url.searchParams.get("v");
    if (build && build !== VERSION) return;
    event.respondWith((async () => {
      const key = keyOf(p);
      const cached = () => readShell(CACHE,key);
      if (build === VERSION && !url.searchParams.has("retry")) {
        const hit = await cached();
        if (hit) return hit;
      }
      if (!self.navigator.onLine) {
        const hit = await cached();
        if (hit) return hit;
      }
      try {
        const res = await Promise.race([
          fetch(new Request(req, { cache: "no-cache" })),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2500)),
        ]);
        if (res && res.ok) {
          remember(event,CACHE,key,res);
        }
        return res.ok ? res : (await cached()) || res;
      } catch {
        return (await cached()) || Response.error();
      }
    })());
  }
});
