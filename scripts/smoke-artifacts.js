'use strict';
// Run with Electron. All exports stay in memory.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const assert = require('node:assert/strict');
const { normalizeArtifact, renderArtifact } = require('../artifacts');
const profile = path.resolve(__dirname, '..', 'work', 'artifact-smoke-profile');
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const document = { kind: 'document', title: 'Example', body: 'First line\nSecond line' };
  const cases = [
    [document, 'txt'], [document, 'md'], [document, 'docx'], [document, 'pdf'],
    [{ kind: 'presentation', title: 'Example', slides: [{ title: 'Intro', bullets: ['One'] }] }, 'pptx'],
    [{ kind: 'spreadsheet', title: 'Example', rows: [['Item', 'Count'], ['Tea', 2]] }, 'xlsx']
  ];
  const results = [];
  for (const [artifact, format] of cases) {
    const start = performance.now();
    try {
      const bytes = await renderArtifact(normalizeArtifact(artifact), format);
      assert.ok(bytes.length > 0);
      if (['docx', 'pptx', 'xlsx'].includes(format)) assert.equal(bytes.subarray(0, 2).toString(), 'PK');
      if (format === 'pdf') assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
      results.push({ format, passed: true, ms: Math.round(performance.now() - start) });
    } catch (error) { results.push({ format, passed: false, error: error.message }); }
  }
  fs.writeFileSync(path.join(__dirname, '..', 'work', 'artifact-smoke.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  app.exit(results.every(item => item.passed) ? 0 : 1);
}).catch(error => { console.error(error.message); app.exit(1); });
