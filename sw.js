// 蔚蓝档案动作互换 · 离线壳缓存（Service Worker）
// 目标：第二次打开时页面外壳（HTML/CSS/JS/vendor）全部走本地缓存，秒开；
// 模型 GLB 由 app.js 自己写 Cache Storage，这里不重复管。
const VERSION = "mx3ew8za";
const CACHE = "ba-shell-" + VERSION;

// 首屏需要的东西，装 SW 时一次性拿下来
const SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./export.js",
  "./mx-shaders.js",
  "./labels-zh.js",
  "./gif-worker.js",
  "./models.json",
  "./names-zh.json",
  "./furniture-zh.json",
  "./furniture-names.json",
  "./victory-interactions.json",
  "./vendor/three.module.js",
  "./vendor/three.core.js",
  "./vendor/addons/loaders/GLTFLoader.js",
  "./vendor/addons/controls/OrbitControls.js",
  "./vendor/addons/utils/BufferGeometryUtils.js",
  "./vendor/gifenc.esm.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 单个文件失败不要拖垮整个安装
    await Promise.all(SHELL.map((url) =>
      fetch(new Request(url))
        .then((res) => (res.ok ? cache.put(url, res) : null))
        .catch(() => null)
    ));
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

const shellSet = new Set(SHELL.map((u) => new URL(u, self.location).href));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 页面导航：网络优先，断网或 3 秒没回就吃缓存
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await Promise.race([
          fetch(req),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000)),
        ]);
        if (res && res.ok) cache.put("./index.html", res.clone()).catch(() => {});
        return res;
      } catch {
        return (await cache.match("./index.html")) || (await cache.match("./")) || Response.error();
      }
    })());
    return;
  }

  // 图标：缓存优先，顺手补缓存
  if (url.pathname.includes("/icons/")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }

  // 外壳资源：缓存优先（版本号变了才会换新）
  if (shellSet.has(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    })());
  }
});
