window.overlay.onShow(({ x, y, label }) => {
  const ring = document.getElementById('ring'), caption = document.getElementById('label');
  ring.style.left = (x - 15) + 'px'; ring.style.top = (y - 15) + 'px';
  caption.textContent = label; caption.style.left = Math.max(0, Math.min(90, x + 12)) + 'px';
  caption.style.top = Math.max(0, Math.min(60, y + 12)) + 'px';
});
