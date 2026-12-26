'use strict';

async function captureApprovedMcpWindow({ windowId, getSources, confirm, preparePreview, maxDataLength = 6 * 1024 * 1024, now = Date.now } = {}) {
  const targetId = String(windowId || '').trim().slice(0, 200);
  if (!/^window:\d+:/.test(targetId)) throw new Error('Choose an exact window ID returned by scold_list_windows.');
  if (typeof getSources !== 'function' || typeof confirm !== 'function' || typeof preparePreview !== 'function')
    throw new Error('Screenshot capture dependencies are unavailable.');
  const initial = (await getSources({ width: 320, height: 200 })).find(source => source.id === targetId);
  if (!initial || !initial.name || /Fluffy Scold/i.test(initial.name)) throw new Error('That app window is no longer available. List windows again.');
  if (!await confirm(String(initial.name).slice(0, 180))) return { cancelled: true };
  const source = (await getSources({ width: 1024, height: 640 })).find(item => item.id === targetId);
  if (!source || !source.name || source.name !== initial.name || /Fluffy Scold/i.test(source.name))
    throw new Error('That app window closed or changed. List windows again and request a fresh screenshot.');
  if (!source.thumbnail || source.thumbnail.isEmpty()) throw new Error('Windows did not return a screenshot for that app window.');
  const preview = preparePreview(source.thumbnail);
  const data = String(preview.dataUrl || '').replace(/^data:image\/jpeg;base64,/, '');
  if (!data || data.length > maxDataLength) throw new Error('That screenshot is too large or could not be encoded for the MCP client.');
  return { name: String(source.name).slice(0, 180), width: preview.width, height: preview.height,
    mimeType: 'image/jpeg', data, capturedAt: now() };
}

module.exports = { captureApprovedMcpWindow };
