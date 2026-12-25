'use strict';

const PREVIEW_MAX_WIDTH = 1024;
const PREVIEW_MAX_HEIGHT = 640;
const PREVIEW_JPEG_QUALITY = 70;

function preparePreview(image) {
  const original = image.getSize();
  if (!(original.width > 0 && original.height > 0)) throw new Error('The preview has no usable dimensions.');
  const scale = Math.min(1, PREVIEW_MAX_WIDTH / original.width, PREVIEW_MAX_HEIGHT / original.height);
  const preview = scale < 1 ? image.resize({ width: Math.max(1, Math.round(original.width * scale)),
    height: Math.max(1, Math.round(original.height * scale)), quality: 'good' }) : image;
  const { width, height } = preview.getSize();
  const dataUrl = typeof preview.toJPEG === 'function'
    ? 'data:image/jpeg;base64,' + preview.toJPEG(PREVIEW_JPEG_QUALITY).toString('base64') : preview.toDataURL();
  return { width, height, dataUrl };
}

// Discover windows with small thumbnails. Capture the chosen window at its native
// size, and request large thumbnails only if native capture is unavailable.
async function captureWindowPreview(sourceId, { listWindows, captureNative, hasDetail }) {
  const sources = await listWindows({ width: 320, height: 200 });
  let source = sources.find(item => item.id === String(sourceId));
  if (!source) throw new Error('That window closed. Refresh the window list and choose it again.');
  const handle = String(sourceId).match(/^window:(\d+):/);
  let thumbnail;
  try {
    if (!handle) throw new Error('No window handle.');
    thumbnail = await captureNative(handle[1]);
  } catch {
    const full = await listWindows({ width: PREVIEW_MAX_WIDTH, height: PREVIEW_MAX_HEIGHT });
    source = full.find(item => item.id === String(sourceId));
    if (!source || !hasDetail(source.thumbnail)) throw new Error('That window could not be previewed. Restore it and choose it again.');
    return { source, thumbnail: source.thumbnail, frameSource: 'thumbnail' };
  }
  return { source, thumbnail, frameSource: hasDetail(source.thumbnail) ? 'thumbnail' : 'native' };
}

module.exports = { captureWindowPreview, preparePreview, PREVIEW_MAX_WIDTH, PREVIEW_MAX_HEIGHT, PREVIEW_JPEG_QUALITY };
