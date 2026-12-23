const { app, dialog, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const sizes = {
  small: { width: 116, height: 140 },
  normal: { width: 154, height: 184 },
  large: { width: 210, height: 244 }
};
const imagePath = () => path.join(app.getPath('userData'), 'companion-image.bin');
const maxImageBytes = 5 * 1024 * 1024;

function appearanceSettings(value = {}) {
  value = value || {};
  return {
    size: Object.hasOwn(sizes, value.size) ? value.size : 'normal',
    motion: value.motion !== false,
    label: value.label !== false,
    customImage: value.customImage === true
  };
}
function imageType(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}
function imageData(bytes) {
  const type = imageType(bytes);
  if (!type || !bytes.length || bytes.length > maxImageBytes) throw new Error('Choose a PNG, GIF, or WebP image up to 5 MB.');
  return 'data:' + type + ';base64,' + bytes.toString('base64');
}
function decodeImage(data) {
  if (typeof data !== 'string' || data.length > Math.ceil(maxImageBytes / 3) * 4 + 40)
    throw new Error('Choose a PNG, GIF, or WebP image up to 5 MB.');
  const match = /^data:(image\/(?:png|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match) throw new Error('Choose a PNG, GIF, or WebP image.');
  const bytes = Buffer.from(match[2], 'base64');
  if (imageType(bytes) !== match[1] || bytes.length > maxImageBytes) throw new Error('The image format is unsupported.');
  return bytes;
}
function readAppearance(settings) {
  const appearance = appearanceSettings(settings.companionAppearance);
  let image = null;
  if (appearance.customImage) {
    try { image = imageData(fs.readFileSync(imagePath())); } catch {}
  }
  return { ...appearance, image };
}
function updateImage(value) {
  if (value === undefined) return;
  if (value === null) {
    try { fs.unlinkSync(imagePath()); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return;
  }
  const bytes = decodeImage(value);
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(imagePath(), bytes);
}
function registerCompanionConfig({ getWindow, readSettings }) {
  ipcMain.handle('fluffy:companion:appearance', () => readAppearance(readSettings()));
  ipcMain.handle('fluffy:companion:pick-image', async () => {
    const picked = await dialog.showOpenDialog(getWindow(), {
      title: 'Choose a companion image',
      properties: ['openFile'],
      filters: [{ name: 'PNG, GIF, or WebP', extensions: ['png', 'gif', 'webp'] }]
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const file = picked.filePaths[0], stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > maxImageBytes) throw new Error('Choose an image up to 5 MB.');
    return imageData(fs.readFileSync(file));
  });
}
module.exports = { sizes, appearanceSettings, readAppearance, updateImage, registerCompanionConfig };
