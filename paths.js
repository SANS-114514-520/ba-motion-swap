// This package keeps the application local and loads the original project's
// thumbnails and voice indexes on demand. Set USE_PACK_ASSETS to false when
// deploying alongside your own icons/ and voices/ directories.
export const PUBLIC_SITE = "https://sans-114514-520.github.io/ba-motion-swap/";
export const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
// 本站在线 / 本地都自带 icons/ 与 voices/，始终同源读取
const USE_PACK_ASSETS = false;
export const SITE_ROOT = new URL("./", import.meta.url).href;
export const DATA_ROOT = USE_PACK_ASSETS ? PUBLIC_SITE : SITE_ROOT;
export const ICON_ROOT = DATA_ROOT + "icons/";
