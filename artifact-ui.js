function createArtifactCard(answer, initial) {
  const artifact = JSON.parse(JSON.stringify(initial));
  if (!['document', 'presentation', 'spreadsheet'].includes(artifact.kind)) throw new Error('Unknown artifact type.');
  const card = document.createElement('section'); card.className = 'artifact-card'; card.dataset.private = 'true';
  const heading = document.createElement('strong'); heading.textContent = 'Editable ' + artifact.kind;
  const title = document.createElement('input'); title.className = 'artifact-title'; title.value = artifact.title || 'Untitled'; title.setAttribute('aria-label', 'Artifact title');
  const editor = document.createElement('div'); editor.className = 'artifact-editor';
  const controls = document.createElement('div'); controls.className = 'artifact-controls';
  const formats = { document: ['docx', 'pdf', 'txt', 'md'], presentation: ['pptx'], spreadsheet: ['xlsx'] };
  const format = document.createElement('select'); format.setAttribute('aria-label', 'Export format');
  formats[artifact.kind].forEach(value => format.append(new Option(value.toUpperCase(), value)));
  const save = document.createElement('button'); save.type = 'button'; save.textContent = 'Save file'; save.className = 'primary';
  const preview = document.createElement('details'), previewTitle = document.createElement('summary'), previewBody = document.createElement('div');
  preview.className = 'artifact-preview'; previewTitle.textContent = 'Live preview'; preview.append(previewTitle, previewBody);
  const drawPreview = () => {
    if (!preview.open) return;
    previewBody.replaceChildren();
    const heading = document.createElement('strong'); heading.textContent = artifact.title; previewBody.append(heading);
    if (artifact.kind === 'spreadsheet') {
      const table = document.createElement('table');
      for (const row of (artifact.rows || []).slice(0, 100)) {
        const tr = document.createElement('tr');
        for (const value of row) { const td = document.createElement('td'); td.textContent = value?.formula ? '=' + value.formula : String(value ?? ''); tr.append(td); }
        table.append(tr);
      }
      previewBody.append(table);
    } else if (artifact.kind === 'presentation') {
      (artifact.slides || []).forEach((slide, index) => {
        const page = document.createElement('article'), title = document.createElement('h3'), list = document.createElement('ul');
        page.className = 'artifact-slide-preview'; title.textContent = (index + 1) + '. ' + slide.title;
        (slide.bullets || []).forEach(value => { const li = document.createElement('li'); li.textContent = value; list.append(li); });
        page.append(title, list); previewBody.append(page);
      });
    } else {
      const page = document.createElement('article'); page.className = 'artifact-document-preview';
      String(artifact.body || '').split('\n').forEach(line => {
        const p = document.createElement('p'); p.textContent = line || ' '; page.append(p);
      });
      previewBody.append(page);
    }
  };
  preview.ontoggle = drawPreview;
  const update = () => { persistAgentThread(); drawPreview(); };
  title.oninput = () => { artifact.title = title.value; update(); };
  const field = (value, label, change, rows = 6) => {
    const input = document.createElement('textarea'); input.rows = rows; input.value = value || ''; input.setAttribute('aria-label', label);
    input.oninput = () => { change(input.value); update(); }; return input;
  };
  card.append(heading, title);
  if (artifact.kind === 'presentation') {
    artifact.slides ||= []; if (!artifact.slides.length) artifact.slides.push({ title: 'Slide 1', bullets: [], notes: '' });
    let index = 0;
    const nav = document.createElement('div'); nav.className = 'artifact-controls';
    const prev = document.createElement('button'), next = document.createElement('button'), add = document.createElement('button'), count = document.createElement('span');
    prev.type = next.type = add.type = 'button'; prev.textContent = '‹'; next.textContent = '›'; add.textContent = 'Add slide';
    prev.setAttribute('aria-label', 'Previous slide'); next.setAttribute('aria-label', 'Next slide');
    const draw = () => {
      const slide = artifact.slides[index]; editor.replaceChildren();
      const slideTitle = document.createElement('input'); slideTitle.value = slide.title || ''; slideTitle.setAttribute('aria-label', 'Slide title');
      slideTitle.oninput = () => { slide.title = slideTitle.value; update(); };
      const bullets = field((slide.bullets || []).join('\n'), 'One bullet per line', value => { slide.bullets = value.split('\n').filter(Boolean); }, 5);
      const notes = field(slide.notes, 'Speaker notes', value => { slide.notes = value; }, 2);
      editor.append(slideTitle, bullets, notes); count.textContent = (index + 1) + ' / ' + artifact.slides.length;
      prev.disabled = index === 0; next.disabled = index === artifact.slides.length - 1;
    };
    prev.onclick = () => { index--; draw(); }; next.onclick = () => { index++; draw(); };
    add.onclick = () => { if (artifact.slides.length >= 40) return; artifact.slides.push({ title: 'New slide', bullets: [], notes: '' }); index = artifact.slides.length - 1; draw(); update(); };
    nav.append(prev, count, next, add); card.append(nav, editor); draw();
  } else if (artifact.kind === 'spreadsheet') {
    artifact.rows ||= [[]];
    const grid = document.createElement('table'); grid.className = 'artifact-grid';
    const redraw = () => {
      grid.replaceChildren();
      const columns = Math.min(20, Math.max(1, ...artifact.rows.map(row => row.length)));
      artifact.rows.slice(0, 100).forEach((row, ri) => {
        const tr = document.createElement('tr'), index = document.createElement('th'); index.textContent = String(ri + 1); tr.append(index);
        for (let ci = 0; ci < columns; ci++) {
          const td = document.createElement('td'), input = document.createElement('input');
          input.value = row[ci]?.formula ? '=' + row[ci].formula : String(row[ci] ?? ''); input.setAttribute('aria-label', 'Row ' + (ri + 1) + ', column ' + (ci + 1));
          input.oninput = () => {
            const value = input.value;
            row[ci] = value.startsWith('=') ? { formula: value.slice(1) }
              : /^-?(?:\d+\.?\d*|\.\d+)$/.test(value) && Number.isFinite(Number(value)) ? Number(value) : value;
            update();
          }; td.append(input); tr.append(td);
        }
        grid.append(tr);
      });
    };
    const addRow = document.createElement('button'), addColumn = document.createElement('button');
    addRow.type = addColumn.type = 'button'; addRow.textContent = 'Add row'; addColumn.textContent = 'Add column';
    addRow.onclick = () => { if (artifact.rows.length < 100) { artifact.rows.push([]); redraw(); update(); } };
    addColumn.onclick = () => {
      const width = Math.max(1, ...artifact.rows.map(row => row.length));
      if (width >= 20) return;
      artifact.rows.forEach(row => { while (row.length <= width) row.push(''); }); redraw(); update();
    };
    if (!artifact.rows.length) artifact.rows.push([]);
    editor.append(grid, addRow, addColumn); redraw();
    card.append(editor);
  } else {
    editor.append(field(artifact.body, 'Document content', value => { artifact.body = value; }, 9)); card.append(editor);
  }
  controls.append(format, save); card.append(preview, controls);
  answer.append(card); (answer.fluffyArtifacts ||= []).push(artifact);
  save.onclick = async () => {
    save.disabled = true;
    try { const result = await window.fluffy.saveArtifact({ artifact, format: format.value }); if (result) toast('File saved.'); }
    catch (error) { toast(error.message); } finally { save.disabled = false; }
  };
  return artifact;
}
