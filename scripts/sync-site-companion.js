'use strict';
// Keep the website companion animations synchronized with the desktop app.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'companion.css'), 'utf8');
const start = source.indexOf('#companion{');
if (start < 0) throw new Error('Desktop companion styles were not found.');
const web = `
/* Header companion and website cards */
#companion {
  position: relative; inset: auto; flex: 0 0 auto;
  width: 40px; height: 40px; padding: 0; z-index: auto;
  background: transparent; border: 0; box-shadow: none; backdrop-filter: none;
}
#companion .cloud-button {
  display: block; width: 40px; height: 40px; padding: 0;
  border: 0; background: transparent; border-radius: 50%;
}
#companion .cloud-button img { width: 100%; height: 100%; animation: none; }
#companion .emotion { top: 0; right: 0; bottom: auto; width: 14px; height: 14px; font-size: 9px; border-width: 1px; }
#companion .status { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
#companion-chat { top: 80px; bottom: auto; left: 8px; right: auto; z-index: 61; width: min(330px, calc(100vw - 16px)); }
#companion-chat.hidden { display: none; }
.feature-link {
  display: flex; flex-direction: column; gap: 9px; padding: 20px;
  border: 1px solid #e6e6e4; background: #fff; border-radius: 16px;
}
.feature-link:hover { border-color: #a895e9; }
.feature-link strong { font-size: 16px; color: #111113; }
.feature-link span { font-size: 14px; color: #5e5e63; line-height: 1.55; }
.feature-link small { color: #5f43c1; font-weight: 600; margin-top: auto; }
.creator-tag { border: 1px solid #e1d9f6; background: #fff; color: #514575; padding: 6px 12px; border-radius: 20px; }
`;
fs.writeFileSync(path.join(root, 'docs/site/companion-web.css'),
  '/* Synced from companion.css by scripts/sync-site-companion.js */\n' + source.slice(start) + '\n' + web);
