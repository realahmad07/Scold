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
// A compact change can matter even when most of the window stays unchanged.
// Require a dense neighborhood to ignore isolated sampling noise.
function meaningfulFrameChange(a, b, threshold = 0.035) {
  const difference = frameDifference(a, b);
  if (difference == null) return null;
  if (difference > threshold) return true;
  if (a.length !== 640) return false;
  const changed = a.map((value, i) => value != null && b[i] != null && Math.abs(value - b[i]) > 20);
  for (let y = 0; y < 18; y++) for (let x = 0; x < 30; x++) {
    let count = 0, valid = 0;
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
      const i = (y + dy) * 32 + x + dx;
      if (a[i] == null || b[i] == null) continue;
      valid++; if (changed[i]) count++;
    }
    if (valid >= 7 && count >= 6 && count / valid >= 2 / 3) return true;
  }
  return false;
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
function watchSelectedFrame(initial, read, onChange, intervalMs = 650, changeThreshold = 0.035, readTimeoutMs = 4000) {
  if (!initial) return () => {};
  const threshold = Number.isFinite(Number(changeThreshold)) ? Math.max(0, Number(changeThreshold)) : 0.035;
  let stopped = false, changes = 0, missing = 0, idle = 0, timer, readTimer, activeRead;
  const finish = reason => {
    if (stopped) return;
    stopped = true; clearTimeout(timer); clearTimeout(readTimer); activeRead?.abort(); onChange(reason);
  };
  const schedule = () => {
    // Back off stable screens. Confirm a potential change promptly.
    const delay = intervalMs < 100 ? intervalMs : changes || missing ? Math.min(intervalMs, 250)
      : Math.min(1800, intervalMs + Math.floor(idle / 3) * 250);
    timer = setTimeout(sample, delay);
  };
  async function sample() {
    if (stopped) return;
    const controller = new AbortController(); activeRead = controller;
    const timeout = Symbol('timeout');
    try {
      const frame = await Promise.race([
        Promise.resolve().then(() => read(controller.signal)),
        new Promise(resolve => { readTimer = setTimeout(() => resolve(timeout), Math.max(1, readTimeoutMs)); })
      ]);
      if (stopped) return;
      if (frame === timeout) { finish('unavailable'); return; }
      const changed = meaningfulFrameChange(initial, frame, threshold);
      missing = changed == null ? missing + 1 : 0;
      changes = changed === true ? changes + 1 : 0;
      idle = changes || missing ? 0 : Math.min(30, idle + 1);
      if (changes >= 2 || missing >= 2) {
        finish(missing >= 2 ? 'unavailable' : 'changed'); return;
      }
    } catch {
      if (stopped) return;
      changes = 0; idle = 0;
      if (++missing >= 2) { finish('unavailable'); return; }
    } finally {
      clearTimeout(readTimer);
      if (activeRead === controller) activeRead = null;
    }
    if (!stopped) schedule();
  }
  schedule();
  return () => { stopped = true; clearTimeout(timer); clearTimeout(readTimer); activeRead?.abort(); };
}
// Renderer previews use a local sample to detect changes after input. It must be fine
// enough that one typed character or a ticked checkbox still counts as a change.
const PREVIEW_WIDTH = 256, PREVIEW_HEIGHT = 160;
async function previewSignature(dataUrl) {
  if (typeof Image === 'undefined' || !dataUrl) return null;
  try {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = PREVIEW_WIDTH; canvas.height = PREVIEW_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
    const bytes = ctx.getImageData(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT).data;
    return Array.from({ length: PREVIEW_WIDTH * PREVIEW_HEIGHT }, (_, i) => Math.round((bytes[i * 4] + bytes[i * 4 + 1] + bytes[i * 4 + 2]) / 3));
  } catch { return null; }
}
const frameTools = { frameSignature, frameDifference, meaningfulFrameChange, maskFrameSignature, watchSelectedFrame, previewSignature };
if (typeof module === 'object' && module.exports) module.exports = frameTools;
else globalThis.ScoldFrames = frameTools;
