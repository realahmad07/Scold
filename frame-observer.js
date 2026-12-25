'use strict';
// Small local samples are used only to detect changes in an already selected window.
function frameSignature(image) {
  if (!image || image.isEmpty?.()) return null;
  const bytes = image.resize({ width: 32, height: 20, quality: 'good' }).toBitmap();
  if (bytes.length < 32 * 20 * 4) return null;
  return Array.from({ length: 32 * 20 }, (_, i) => Math.round((bytes[i * 4] + bytes[i * 4 + 1] + bytes[i * 4 + 2]) / 3));
}
function frameDifference(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return null;
  let changed = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 20) changed++;
  return changed / a.length;
}
function watchSelectedFrame(initial, read, onChange, intervalMs = 1800) {
  if (!initial) return () => {};
  let stopped = false, busy = false, changes = 0;
  const timer = setInterval(async () => {
    if (stopped || busy) return;
    busy = true;
    try {
      const diff = frameDifference(initial, await read());
      if (stopped) return;
      changes = diff != null && diff > 0.06 ? changes + 1 : 0;
      if (changes >= 2) { stopped = true; clearInterval(timer); onChange(); }
    } catch {} finally { busy = false; }
  }, intervalMs);
  return () => { stopped = true; clearInterval(timer); };
}
module.exports = { frameSignature, frameDifference, watchSelectedFrame };
