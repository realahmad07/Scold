'use strict';
// Create a portable, offline HTML preview without changing the published site.
const fs = require('node:fs');
const path = require('node:path');
const site = path.join(__dirname, '..', 'docs', 'site');
const output = process.argv[2];
if (!output) throw new Error('Pass an output HTML path.');
const data = (file, type) => 'data:' + type + ';base64,' + fs.readFileSync(path.join(site, file)).toString('base64');
let html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
html = html.replace('<link rel="stylesheet" href="tailwind.css" />',
  '<style>' + fs.readFileSync(path.join(site, 'tailwind.css'), 'utf8') + '</style>');
html = html.replace('<link rel="stylesheet" href="companion-web.css">',
  '<style>' + fs.readFileSync(path.join(site, 'companion-web.css'), 'utf8') + '</style>');
html = html.replaceAll('cloud.png', data('cloud.png', 'image/png'))
  .replaceAll('cloud.gif', data('cloud.gif', 'image/gif'))
  .replaceAll('windows-desktop.svg', data('windows-desktop.svg', 'image/svg+xml'));
fs.writeFileSync(path.resolve(output), html);
