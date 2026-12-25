'use strict';
const fs = require('node:fs');
const { compareWindowsReports } = require('../benchmarks/compare-windows');
const files = process.argv.slice(2);
if (!files.length) { console.error('Pass one or more Windows benchmark JSON report paths.'); process.exit(1); }
try {
  const reports = files.map(file => JSON.parse(fs.readFileSync(file, 'utf8')));
  console.log(JSON.stringify(compareWindowsReports(reports), null, 2));
} catch (error) {
  console.error(error.message); process.exitCode = 1;
}
