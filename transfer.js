// Every operation owns its requests. A slow background prefetch cannot cancel a foreground load.
const cancelError = () => new DOMException("已取消", "AbortError");
export function checkAbort(signal) {
  if (signal?.aborted) throw cancelError();
}

function child(parent) {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  if (parent?.aborted) stop();
  else parent?.addEventListener("abort", stop, { once: true });
  return {
    signal: ctl.signal,
    close() { parent?.removeEventListener("abort", stop); stop(); },
  };
}

// The timeout must cover the body, not just the response headers. Convert local
// timeouts into ordinary errors, so only an explicit cancellation is silent.
async function request(url, { signal, range, timeout = 10000, idle = 12000 }, consume) {
  checkAbort(signal);
  const ctl = child(signal);
  let timer;
  const arm = ms => {
    clearTimeout(timer);
    timer = setTimeout(() => ctl.close(), ms);
  };
  try {
    arm(timeout);
    const response = await fetch(url, {
      signal: ctl.signal, headers: range ? { Range: "bytes=" + range } : {},
    });
    if (range ? response.status !== 206 : response.status !== 200) {
      throw new Error("HTTP " + response.status + (range ? "（需要分段响应 206）" : ""));
    }
    arm(idle);
    const value = await consume(response, () => arm(idle));
    checkAbort(signal);
    return value;
  } catch (err) {
    checkAbort(signal);
    if (ctl.signal.aborted || err.name === "AbortError") throw new Error("连接超时，请换线路重试。");
    throw err;
  } finally {
    clearTimeout(timer);
    ctl.close();
  }
}

// Check the GLB header even for cached files and for mirrors returning a 200 HTML error.
export function validateGlb(buffer, expected = 0) {
  if (!buffer || buffer.byteLength < 20 || (expected && buffer.byteLength !== expected)) {
    throw new Error("模型下载不完整");
  }
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== buffer.byteLength || view.getUint32(16, true) !== 0x4e4f534a ||
      view.getUint32(12, true) > buffer.byteLength - 20) {
    throw new Error("文件不是完整的 GLB 2.0 模型");
  }
  return buffer;
}

// The manifest contains Git blob identifiers. Also catch same-length stale
// mirror responses and mixed revisions before putting any bytes in the cache.
export async function verifyModel(buffer, entry) {
  validateGlb(buffer, entry.size);
  if (globalThis.crypto?.subtle && /^[a-f0-9]{40}$/i.test(entry.sha || "")) {
    const header = new TextEncoder().encode("blob " + buffer.byteLength + "\0");
    const bytes = new Uint8Array(header.length + buffer.byteLength);
    bytes.set(header);
    bytes.set(new Uint8Array(buffer), header.length);
    const id = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
    const hex = Array.from(id, b => b.toString(16).padStart(2, "0")).join("");
    if (hex !== entry.sha.toLowerCase()) throw new Error("模型版本与清单不一致");
  }
  return buffer;
}

export async function fetchWhole(url, { signal, total, onProgress, timeout, idle, patient = false } = {}) {
  return request(url, { signal, timeout, idle }, async (res, touch) => {
    const reader = res.body?.getReader();
    if (!reader) return res.arrayBuffer();
    const out = total ? new Uint8Array(total) : null;
    const parts = [];
    let got = 0;
    const start = performance.now();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      checkAbort(signal);
      if (!value.byteLength) continue;
      touch();
      if (out) {
        if (got + value.byteLength > total) throw new Error("响应超过清单大小");
        out.set(value, got);
      } else parts.push(value);
      got += value.byteLength;
      onProgress?.(got, total);
      if (!patient && performance.now() - start > 5000 && got < 120 * 1024 && total > 512 * 1024)
        throw new Error("当前线路过慢");
    }
    if (out && got !== total) throw new Error("响应中途截断");
    return out ? out.buffer : new Blob(parts).arrayBuffer();
  });
}

// Content-Range may be hidden by CORS. Validate it when exposed, and always
// check status, per-part bounds, final length and the manifest blob id.
function rangeCheck(res, begin, end, total) {
  const text = res.headers.get("Content-Range");
  if (!text) return;
  const m = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(text);
  if (!m || +m[1] !== begin || +m[2] !== end || +m[3] !== total) throw new Error("分片范围或版本不匹配");
}

async function probe(urls, total, signal) {
  const batch = child(signal);
  const found = [];
  let grace;
  try {
    await Promise.all(urls.map(async url => {
      try {
        await request(url, { signal:batch.signal, range:"0-0", timeout:3500 }, async res => {
          rangeCheck(res, 0, 0, total);
          if (res.body) void res.body.cancel().catch(() => {});
          found.push(url);
          if (found.length === 1) grace = setTimeout(() => batch.close(), 300);
          if (found.length === 3) batch.close();
        });
      } catch { /* Some mirrors support full responses only. */ }
    }));
    checkAbort(signal);
    return found;
  } finally { clearTimeout(grace); batch.close(); }
}

export async function fetchParts(urls, { total, signal, onProgress, workers = 6 }) {
  checkAbort(signal);
  if (!total || total < 512 * 1024) return null;
  const sources = await probe([...new Set(urls)], total, signal);
  if (!sources.length) return null;
  const batch = child(signal);
  const out = new Uint8Array(total);
  const size = total > 8 * 1024 * 1024 ? 384 * 1024 : 192 * 1024;
  const count = Math.ceil(total / size);
  let next = 0, got = 0;
  async function work() {
    while (next < count) {
      checkAbort(batch.signal);
      const i = next++;
      let pos = i * size;
      const end = Math.min(total, pos + size) - 1;
      for (let attempt = 0; pos <= end; attempt++) {
        const url = sources[(i + attempt) % sources.length];
        try {
          await request(url, { signal:batch.signal, range:pos + "-" + end, timeout:7500, idle:8000 }, async (res, touch) => {
            rangeCheck(res, pos, end, total);
            const reader = res.body.getReader();
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              checkAbort(batch.signal);
              if (!value.length) continue;
              if (pos + value.length > end + 1) throw new Error("响应越过分片边界");
              touch();
              out.set(value, pos);
              pos += value.length;
              got += value.length;
              onProgress?.(got, total);
            }
            if (pos <= end) throw new Error("分片中断");
          });
        } catch (error) {
          checkAbort(batch.signal);
          if (pos > end || attempt >= 2) throw error;
        }
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(count, Math.max(1, workers)) }, work));
    checkAbort(signal);
    if (got !== total) throw new Error("分片不完整");
    return { buffer:out.buffer, fastest:sources[0] };
  } finally {
    // Promise.all rejects before the remaining streams settle.
    batch.close();
  }
}

export function linkParams(hash) {
  const raw = String(hash || "").replace(/^#\??/, "")
    .replace(/(?:\\|%5c)+(?=&(?:amp;)?(?:model|motion|anim|furniture|with|env)=)/gi, "")
    .replace(/&amp;(?=(?:model|motion|anim|furniture|with|env)=)/gi, "&");
  const p = new URLSearchParams(raw);
  for (const key of ["model", "motion", "anim", "furniture", "with", "env"]) {
    const values = p.getAll(key);
    if (values.length > 1) p.set(key, values.filter(Boolean).pop() || "");
  }
  return p;
}

// Storage can be present but unavailable (quota, private mode, stalled I/O).
// Do not discard a valid cache entry just because its read took too long.
export async function cachedRead(read, timeout = 1800) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(read),
      new Promise(resolve => { timer = setTimeout(resolve, timeout); }),
    ]);
  } catch { return undefined; }
  finally { clearTimeout(timer); }
}

// One normal stream. If it stalls, let a second route compete. Reject HTML,
// partial responses and wrong model revisions *before* accepting the winner.
export async function fetchAvailable(urls, options, validate, delay = 800) {
  const {signal, onProgress, ...rest} = options;
  checkAbort(signal);
  const pending = [...new Set(urls)];
  if (!pending.length) throw new Error("没有可用的下载线路");
  const group = child(signal);
  let timer, best=0, lastError;
  const progress = (n,total) => {
    if (n > best && !group.signal.aborted) { best=n; onProgress?.(n,total); }
  };
  async function route() {
    while (pending.length) {
      checkAbort(group.signal);
      const url = pending.shift();
      try {
        const data = await fetchWhole(url, {...rest, signal:group.signal, onProgress:progress, patient:!pending.length});
        checkAbort(group.signal);
        const buffer = await validate(data);
        checkAbort(group.signal);
        return {url,buffer};
      } catch (e) { checkAbort(group.signal); lastError=e; }
    }
    throw lastError || new Error("所有线路均未能加载资源");
  }
  try {
    // Start the second worker only if the first is still waiting. Both
    // workers drain the same queue and stop immediately when one succeeds.
    const pair = pending.length > 1;
    const first = route();
    if (!pair) return await first;
    const other = new Promise((resolve,reject) => {
      const cancel = () => { clearTimeout(timer); reject(cancelError()); };
      group.signal.addEventListener("abort",cancel,{once:true});
      timer = setTimeout(() => {
        group.signal.removeEventListener("abort",cancel);
        resolve(route());
      },delay);
      first.catch(() => { clearTimeout(timer); reject(lastError || cancelError()); });
    });
    return await new Promise((resolve,reject) => {
      let errors=0;
      const fail = () => {
        if (++errors===2) reject(signal?.aborted ? cancelError() : lastError || new Error("下载失败"));
      };
      first.then(resolve,fail);
      other.then(resolve,fail);
    });
  } finally { clearTimeout(timer); group.close(); }
}
