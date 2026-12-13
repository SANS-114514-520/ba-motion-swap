// 蔚蓝档案动作互换 · 离线壳（Service Worker）
// 三件事：
//   1. 装 SW 时把「外壳」小文件缓存下来（约 200 KB），断网也能打开界面；
//   2. vendor（three.js）和图标第一次用到时再顺手缓存，之后秒开；
//   3. 用户点「离线保存」时，把 vendor + 全部图标 + 外壳一次性抓全，之后整个站可离线使用。
// 版本号由构建脚本替换（mxlvwc9h），发新版时 activate 会清掉旧缓存。
const VERSION = "mxlvwc9h";
const CACHE = "ba-shell-" + VERSION;
const META = "ba-offline-meta";

// 首屏真正用到的小文件
const CORE = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./export.js",
  "./mx-shaders.js",
  "./labels-zh.js",
  "./gif-worker.js",
  "./i18n.js",
  "./backgrounds.js",
  "./models.json",
  "./models-hosted.json",
  "./names-zh.json",
  "./furniture-zh.json",
  "./schools-zh.json",
  "./student-info.json",
  "./furniture-names.json",
  "./victory-interactions.json",
  "./field-interactions.json",
];

const VENDOR = [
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

async function put(cache, path, res) {
  if (res && res.ok) {
    try { await cache.put(keyOf(path), res.clone()); } catch {}
  }
  return res;
}

async function fetchInto(cache, path) {
  // no-cache：别被 HTTP 缓存里的旧版本糊弄
  const res = await fetch(new Request(keyOf(path), { cache: "no-cache" })).catch(() => null);
  if (!res || !res.ok) return false;
  try { await cache.put(keyOf(path), res.clone()); } catch { return false; }
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map((p) => fetchInto(cache, p).catch(() => false)));
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith("ba-shell-") && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// 并发受限的全量抓取（图标有三百多个，一次全放出去会拖死手机）
async function fetchMany(paths, cache, onProgress) {
  let cursor = 0, done = 0, failed = 0;
  const workers = Array.from({ length: 6 }, async () => {
    while (cursor < paths.length) {
      const path = paths[cursor++];
      const ok = await fetchInto(cache, path).catch(() => false);
      if (!ok) failed++;
      done++;
      if (onProgress) onProgress(done, failed);
    }
  });
  await Promise.all(workers);
  return { done, failed, total: paths.length };
}

async function iconPaths() {
  try {
    const cache = await caches.open(CACHE);
    const hit = (await cache.match(keyOf("./models.json"), { ignoreSearch: true })) ||
      (await fetch(keyOf("./models.json")));
    const data = await hit.json();
    const ids = [...new Set((data.models ?? []).map((m) => m.icon).filter((n) => typeof n === "number"))];
    return ids.map((id) => `./icons/${id}.webp`);
  } catch {
    return [];
  }
}

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "cache-all") return;
  const port = event.ports?.[0];
  const send = (msg) => (port ? port.postMessage(msg) : event.source?.postMessage(msg));
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const icons = await iconPaths();
    const all = [...VENDOR, ...icons];
    send({ type: "progress", done: 0, failed: 0, total: all.length + CORE.length });
    let base = 0;
    await fetchMany(CORE, cache, (d, f) => send({ type: "progress", done: d, failed: f, total: all.length + CORE.length }));
    base = CORE.length;
    const res = await fetchMany(all, cache, (d, f) => send({ type: "progress", done: base + d, failed: f, total: CORE.length + all.length }));
    try {
      const meta = await caches.open(META);
      await meta.put(keyOf("./ready"), new Response(JSON.stringify({ at: Date.now(), icons: icons.length, failed: res.failed }), { headers: { "content-type": "application/json" } }));
    } catch {}
    send({ type: "done", done: CORE.length + res.done, failed: res.failed, total: CORE.length + all.length });
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== here.origin) return; // CDN 镜像不归 SW 管

  // 页面导航：断网直接吃缓存；在线网络优先 3 秒回退缓存
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = () => cache.match(keyOf("./index.html")) || cache.match(keyOf("./"));
      if (self.navigator.onLine === false) {
        const hit = await cached();
        if (hit) return hit;
      }
      try {
        const res = await Promise.race([
          fetch(req),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000)),
        ]);
        if (res && res.ok) put(cache, "./index.html", res);
        return res;
      } catch {
        return (await cached()) || Response.error();
      }
    })());
    return;
  }

  // 模型 / 图标 / vendor / 场景资源：缓存优先，顺手补缓存
  const p = url.pathname;
  const isAsset = /\/vendor\//.test(p) || /\/icons\//.test(p) || /\/models\//.test(p) || /\/m\//.test(p) || /\/furniture\//.test(p);
  if (isAsset) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && res.ok && res.status !== 206) {
          try { await cache.put(req, res.clone()); } catch {}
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
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const key = keyOf(p);
      try {
        const res = await Promise.race([
          fetch(new Request(req, { cache: "no-cache" })),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2500)),
        ]);
        if (res && res.ok) {
          try { await cache.put(key, res.clone()); } catch {}
        }
        return res;
      } catch {
        return (await cache.match(key)) || (await cache.match(key, { ignoreSearch: true })) || Response.error();
      }
    })());
  }
});
