# Scold website

The static site lives in `docs/site/`. It uses Scold’s original animated cloud artwork, a Windows desktop illustration and locally bundled styles. No build step is needed to preview or publish it.

## Preview

Open `docs/site/index.html` in a browser, or serve the folder locally to test clipboard support.

```powershell
python -m http.server 8080 --directory docs/site
```

Visit http://localhost:8080.

## Publish

The GitHub Pages workflow publishes the contents of `docs/site`. In the repository settings, select **Pages → GitHub Actions**, then run **Publish website** from the Actions tab. The workflow also runs when site files change on main.

The example animation and floating chat are scripted illustrations. They do not access the visitor’s computer or run an AI model. Update the release links and feature descriptions when capabilities change.

Run `node scripts/smoke-site.js` to check the desktop and mobile navigation, example controls, companion, images and installation instructions in Electron.

To export a single HTML file for offline sharing, run `node scripts/export-site-preview.js C:\\path\\to\\scold-preview.html`.

The floating companion uses the desktop app’s animation styles. After editing `companion.css`, run `node scripts/sync-site-companion.js` to refresh the website copy. The website is a local interactive demonstration and cannot control the visitor’s PC.

To regenerate the bundled stylesheet after changing utility classes, run

```powershell
npm exec --yes --package=tailwindcss@3.4.17 -- tailwindcss -c scripts/site-tailwind.config.cjs -i scripts/site-tailwind-input.css -o docs/site/tailwind.css --minify
```

The comparison links to OpenAI’s published availability and promotion terms. Scold is MIT-licensed and provider usage can incur charges. Creator achievements are supplied by the creator.
