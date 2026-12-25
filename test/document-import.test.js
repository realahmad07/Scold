'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Document, Paragraph, Packer } = require('docx');
const ExcelJS = require('exceljs');
const { extractDocumentText } = require('../documents');

test('document and spreadsheet imports still work with lazy parsers', async () => {
  const document = new Document({ sections: [{ children: [new Paragraph('Scold import fixture')] }] });
  const docx = await Packer.toBuffer(document);
  const docxText = await extractDocumentText(docx, 'docx');
  assert.match(docxText, /Scold import fixture/);

  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('Fixture').addRows([['Item', 'Count'], ['Scold import fixture', 42]]);
  const xlsx = Buffer.from(await workbook.xlsx.writeBuffer());
  const xlsxText = await extractDocumentText(xlsx, 'xlsx');
  assert.match(xlsxText, /Scold import fixture\s+42/);
});
