'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { calculateRows } = require('../spreadsheet-formulas');
const { normalizeArtifact, renderArtifact } = require('../artifacts');
const formula = value => ({ formula: value });

test('calculates bounded references, ranges and arithmetic in dependency order', () => {
  const rows = [['Item', 'Amount', 'Total'], ['A', 10, formula('B2*2')], ['B', 20, formula('SUM(B2:B3)')],
    ['Summary', formula('AVERAGE(B2:B3)'), formula('MAX(C2:C3)-MIN(C2:C3)')], ['', formula('COUNT(B2:B4)')]];
  assert.deepEqual(calculateRows(rows).map(x => x.result), [20, 30, 15, 10, 3]);
});

test('rejects cycles, external references, invalid arithmetic and oversized ranges', () => {
  for (const rows of [[[formula('B1'), formula('A1')]], [[formula('1/0')]], [[formula('https://example.com')]],
    [[formula('SUM(A1:Z1000)')]], [[formula('WEBSERVICE("x")')]], [['text', formula('A1+1')]]])
    assert.throws(() => calculateRows(rows));
});

test('exports real Excel formulas and cached values without converting plain text', async () => {
  const artifact = normalizeArtifact({ kind: 'spreadsheet', title: 'Totals', rows: [
    ['Amount', 'Description'], [12, '=literal text'], [8, 'Second'], [formula('SUM(A2:A3)'), 'Total']
  ] });
  const bytes = await renderArtifact(artifact, 'xlsx'), book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes);
  const sheet = book.worksheets[0];
  assert.deepEqual(sheet.getCell('A4').value, { formula: 'SUM(A2:A3)', result: 20 });
  assert.equal(sheet.getCell('B2').value, '=literal text');
  await assert.rejects(renderArtifact(normalizeArtifact({ kind: 'spreadsheet', rows: [[formula('A1')]] }), 'xlsx'), /Circular/);
});
