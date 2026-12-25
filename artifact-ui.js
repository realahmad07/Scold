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
        for (const value of row) { const td = document.createElement('td'); td.textContent = String(value); tr.append(td); }
        table.append(tr);
      }
      previewBody.append(table);
    } else {
      const text = document.createElement('pre');
      text.textContent = artifact.kind === 'document' ? artifact.body : (artifact.slides || []).map(s =>
        s.title + '\n' + (s.bullets || []).join('\n')).join('\n\n');
      previewBody.append(text);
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
    editor.append(field((artifact.rows || []).map(row => row.join('\t')).join('\n'), 'Tab-separated spreadsheet rows', value => { artifact.rows = value.split('\n').map(row => row.split('\t')); }, 8));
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
