'use strict';
(function () {
  const el = id => document.getElementById(id);
  async function updateHint() {
    try {
      const settings = await window.fluffy.getSettings();
      el('setup-hint').hidden = settings.provider === 'local' || (settings.configuredProviders || []).includes(settings.provider);
    } catch { el('setup-hint').hidden = false; }
  }
  el('setup-open').onclick = () => el('settings-open').click();
  el('test-provider').onclick = async () => {
    const button = el('test-provider'), status = el('test-provider-status');
    button.disabled = true; status.textContent = 'Testing the saved provider…';
    try {
      await flushProviderKey();
      const saved = await window.fluffy.getSettings();
      if (saved.provider !== el('provider').value || saved.model !== el('model').value.trim() ||
          String(saved.apiBase || '').replace(/\/+$/,'') !== el('api-base').value.trim().replace(/\/+$/,''))
        throw Error('Save settings first to test this provider and model.');
      const result = await window.fluffy.testSavedProvider();
      status.textContent = result.provider + ' responded in ' + result.ms + ' ms.';
    } catch (error) { status.textContent = error.message || 'The provider test failed.'; }
    finally { button.disabled = false; void updateHint(); }
  };
  const privacy = document.createElement('dialog'); privacy.className = 'app-dialog';
  privacy.setAttribute('aria-labelledby','privacy-guide-title');
  const title = document.createElement('h2'); title.id = 'privacy-guide-title'; title.textContent = 'Privacy guide'; privacy.append(title);
  for (const text of [
    'Model-assisted tasks send your request and relevant conversation context to the provider you choose. Provider policies and charges may apply.',
    'Selected files, clipboard content, browser content and window previews can be shared when you approve the relevant preview. A task can include permission to share fresh previews of the same target.',
    'Chats, task checkpoints, memories and settings are stored on this PC. Clearing chat history does not remove task checkpoints, memories, connected services or provider keys.',
    'Voice recognition runs locally through Windows. Its transcript becomes conversation text when you send it. Continuous voice planning can send stable interim transcripts to the configured provider.',
    'Connected services and optional cloud tasks use the accounts and external services you configure. Calendar monitoring checks accessible calendars while Scold is open and can be stopped in Agent memory and tasks. Review service settings before enabling them.'
  ]) { const p = document.createElement('p'); p.textContent = text; privacy.append(p); }
  const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close'; close.onclick = () => privacy.close();
  privacy.append(close); document.body.append(privacy);
  el('privacy-open').onclick = () => privacy.showModal();
  el('support-open').onclick = () => window.fluffy.openUrl('https://github.com/realahmad07/Scold/issues').catch(error => toast(error.message));
  void updateHint();
})();
