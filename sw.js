// 蔚蓝档案动作互换 · 离线壳缓存（Service Worker）
// 目标：第二次打开时页面外壳走本地缓存，秒开。
// 注意：three.js 那 2 MB 不在安装阶段下载（手机上会白占带宽、拖慢首屏），
// 改成第一次真正用到时再顺手缓存（见下面 /vendor/ 分支）。
const VERSION = "mx3i58uz";
const CACHE = "ba-shell-" + VERSION;

// 首屏真正用到的小文件，装 SW 时一次性拿下来（合计约 200 KB）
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

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone()).catch(() => {});
  return res;
}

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

  // three.js 之类的 vendor 大文件：用到才缓存，之后秒开
  if (url.pathname.includes("/vendor/")) {
    event.respondWith(cacheFirst(req));
    return;
  }

  // 图标：缓存优先，顺手补缓存
  if (url.pathname.includes("/icons/")) {
    event.respondWith(cacheFirst(req));
    return;
  }

  // 其他外壳资源：缓存优先（版本号变了才会换新）
  if (shellSet.has(url.href)) {
    event.respondWith(cacheFirst(req));
  }
});
