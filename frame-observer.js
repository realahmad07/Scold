'use strict';
// Small local samples are used only to detect changes in an already selected window.
function frameSignature(image) {
  if (!image || image.isEmpty?.() || typeof image.resize !== 'function') return null;
  const bytes = image.resize({ width: 32, height: 20, quality: 'good' }).toBitmap();
  if (bytes.length < 32 * 20 * 4) return null;
  return Array.from({ length: 32 * 20 }, (_, i) => Math.round((bytes[i * 4] + bytes[i * 4 + 1] + bytes[i * 4 + 2]) / 3));
}
function frameDifference(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return null;
  let changed = 0, compared = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] == null || b[i] == null) continue;
    compared++;
    if (Math.abs(a[i] - b[i]) > 20) changed++;
  }
  return compared ? changed / compared : null;
}
// Ignore the agent's own windows when observing an entire display.
function maskFrameSignature(signature, windows, display) {
  if (!signature || signature.length !== 640 || !display?.width || !display?.height) return signature;
  return signature.map((value, i) => {
    const x = display.x + ((i % 32) + .5) * display.width / 32;
    const y = display.y + (Math.floor(i / 32) + .5) * display.height / 20;
    return windows.some(w => x >= w.x && y >= w.y && x < w.x + w.width && y < w.y + w.height) ? null : value;
  });
}
function watchSelectedFrame(initial, read, onChange, intervalMs = 650, changeThreshold = 0.035) {
  if (!initial) return () => {};
  const threshold = Number.isFinite(Number(changeThreshold)) ? Math.max(0, Number(changeThreshold)) : 0.035;
  let stopped = false, changes = 0, missing = 0, idle = 0, timer;
  const schedule = () => {
    // Back off stable screens. Confirm a potential change promptly.
    const delay = intervalMs < 100 ? intervalMs : changes || missing ? Math.min(intervalMs, 250)
      : Math.min(1800, intervalMs + Math.floor(idle / 3) * 250);
    timer = setTimeout(sample, delay);
  };
  async function sample() {
    if (stopped) return;
    try {
      const frame = await read();
      if (stopped) return;
      const diff = frameDifference(initial, frame);
      missing = frame == null ? missing + 1 : 0;
      changes = diff != null && diff > threshold ? changes + 1 : 0;
      idle = changes || missing ? 0 : Math.min(30, idle + 1);
      if (changes >= 2 || missing >= 2) {
        stopped = true; onChange(missing >= 2 ? 'unavailable' : 'changed'); return;
      }
    } catch {}
    if (!stopped) schedule();
  }
  schedule();
  return () => { stopped = true; clearTimeout(timer); };
}
// Renderer previews use a small local sample to detect changes after input.
async function previewSignature(dataUrl) {
  if (typeof Image === 'undefined' || !dataUrl) return null;
  try {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 40;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, 64, 40);
    const bytes = ctx.getImageData(0, 0, 64, 40).data;
    return Array.from({ length: 2560 }, (_, i) => Math.round((bytes[i * 4] + bytes[i * 4 + 1] + bytes[i * 4 + 2]) / 3));
  } catch { return null; }
}
const frameTools = { frameSignature, frameDifference, maskFrameSignature, watchSelectedFrame, previewSignature };
if (typeof module === 'object' && module.exports) module.exports = frameTools;
else globalThis.ScoldFrames = frameTools;
