'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { preparePreview, captureWindowPreview, PREVIEW_JPEG_QUALITY } = require('../window-preview');

function image(width, height, calls = []) {
  return { getSize: () => ({ width, height }), resize: size => {
    calls.push(['resize', size]); return image(size.width, size.height, calls);
  }, toJPEG: quality => { calls.push(['jpeg', quality]); return Buffer.from('preview'); } };
}

test('desktop previews cap dimensions, preserve aspect ratio and encode at reduced quality', () => {
  const calls = [], preview = preparePreview(image(1920, 1080, calls));
  assert.deepEqual([preview.width, preview.height], [1024, 576]);
  assert.equal(preview.dataUrl, 'data:image/jpeg;base64,cHJldmlldw==');
  assert.deepEqual(calls[1], ['jpeg', PREVIEW_JPEG_QUALITY]);
  const small = [];
  assert.deepEqual([preparePreview(image(400, 300, small)).width, small.length], [400, 1]);
  assert.throws(() => preparePreview(image(0, 0)), /dimensions/);
});

test('window discovery uses small thumbnails and requests a larger fallback only on failure', async () => {
  const sizes = [], source = { id: 'window:123:0', thumbnail: { usable: true } }, native = {};
  const options = { listWindows: async size => { sizes.push(size); return [source]; },
    captureNative: async handle => { assert.equal(handle, '123'); return native; }, hasDetail: x => !!x?.usable };
  const result = await captureWindowPreview(source.id, options);
  assert.equal(result.thumbnail, native);
  assert.equal(result.frameSource, 'thumbnail');
  assert.deepEqual(sizes, [{ width: 320, height: 200 }]);
  sizes.length = 0;
  const fallback = await captureWindowPreview(source.id, { ...options, captureNative: async () => { throw Error('unavailable'); } });
  assert.equal(fallback.thumbnail, source.thumbnail);
  assert.deepEqual(sizes, [{ width: 320, height: 200 }, { width: 1024, height: 640 }]);
  await assert.rejects(captureWindowPreview('window:456:0', options), /closed/);
});
