// 蔚蓝档案动作互换 · 离线壳缓存（Service Worker）
// 目标：第二次打开时页面外壳走本地缓存，秒开；同时保证「发布了新版本就一定能拿到」。
// 注意：three.js 那 2 MB 不在安装阶段下载（手机上会白占带宽、拖慢首屏），
// 改成第一次真正用到时再顺手缓存（见下面 /vendor/ 分支）。
const VERSION = "mx4usz0h";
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

const here = new URL(self.registration.scope);
// 用「路径」当键：index.html 里给 app.js 挂了 ?v=xxx 也能命中同一份缓存
const keyOf = (path) => new URL(path, here).href;
const SHELL_PATHS = new Set(SHELL.map((p) => new URL(p, here).pathname));
const keyFromPath = (pathname) => new URL(pathname, here).href;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map((p) =>
      fetch(new Request(keyOf(p), { cache: "no-cache" }))
        .then((res) => (res.ok ? cache.put(keyOf(p), res) : null))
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

async function cacheFirst(req, key) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(key ?? req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(key ?? req, res.clone()).catch(() => {});
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== here.origin) return;

  // 页面导航：网络优先，断网或 3 秒没回就吃缓存
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await Promise.race([
          fetch(req),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000)),
        ]);
        if (res && res.ok) cache.put(keyOf("./index.html"), res.clone()).catch(() => {});
        return res;
      } catch {
        return (await cache.match(keyOf("./index.html"))) || (await cache.match(keyOf("./"))) || Response.error();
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

  // 外壳小文件：网络优先（保证发版立刻生效），断网或 2.5 秒没回就吃缓存
  const key = SHELL_PATHS.has(url.pathname) ? keyFromPath(url.pathname) : null;
  if (key) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await Promise.race([
          fetch(req, { cache: "no-cache" }),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2500)),
        ]);
        if (res && res.ok) cache.put(key, res.clone()).catch(() => {});
        return res;
      } catch {
        return (await cache.match(key)) || Response.error();
      }
    })());
  }
});
