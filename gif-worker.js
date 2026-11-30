// GIF 的 LZW 编码放到独立线程里跑：主线程只负责渲染 + 读回 + 调色板映射，
// 手机上就不会出现「渲染完一帧、页面卡一下、再渲染下一帧」的节奏。
// 消息协议：
//   init   { width, height, transparent, transparentIndex, palette }   → ready
//   frame  { index: ArrayBuffer, frameIndex, delay }                   → done { frameIndex }
//   finish {}                                                         → blob { buffer }
// 出错时统一回 error { message }。
import { GIFEncoder } from "./vendor/gifenc.esm.js";

let gif = null;
let meta = null;

self.onmessage = (event) => {
  const msg = event.data;
  try {
    if (msg.type === "init") {
      meta = {
        w: msg.width, h: msg.height, transparent: msg.transparent,
        transparentIndex: msg.transparentIndex, palette: msg.palette,
      };
      gif = GIFEncoder();
      self.postMessage({ type: "ready" });
      return;
    }
    if (msg.type === "frame") {
      gif.writeFrame(new Uint8Array(msg.index), meta.w, meta.h, {
        palette: msg.frameIndex === 0 ? meta.palette : undefined,
        delay: msg.delay,
        repeat: 0,
        transparent: meta.transparent,
        transparentIndex: meta.transparentIndex,
        dispose: meta.transparent ? 2 : -1,
      });
      self.postMessage({ type: "done", frameIndex: msg.frameIndex });
      return;
    }
    if (msg.type === "finish") {
      gif.finish();
      const bytes = gif.bytes();
      const copy = bytes.slice(); // 单独一份，才能安全地转移给主线程
      self.postMessage({ type: "blob", buffer: copy.buffer }, [copy.buffer]);
    }
  } catch (e) {
    self.postMessage({ type: "error", message: String((e && e.message) || e) });
  }
};
