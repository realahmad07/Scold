'use strict';
const fs = require('node:fs');
const { compareOfficeReports } = require('../benchmarks/office-summary');
try {
  const reports = process.argv.slice(2).map(file => JSON.parse(fs.readFileSync(file,'utf8')));
  console.log(JSON.stringify(compareOfficeReports(reports),null,2));
} catch (error) {
  console.error(error.message); process.exitCode = 1;
}
