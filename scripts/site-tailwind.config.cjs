module.exports = {
  content: [require('node:path').join(__dirname, '../docs/site/index.html')],
  safelist: ['bg-white', 'bg-ink', 'bg-accent', 'bg-amberWarm', 'bg-dangerRed', 'bg-emeraldOk',
    'bg-neutral-400', 'text-emeraldOk', 'text-dangerRed', 'border-accent/50', 'bg-orange-50/30'],
  theme: { extend: {
    colors: { canvas: '#ffffff', stoneSoft: '#f7f7f5', hairline: '#e6e6e4', ink: '#111113',
      muted: '#5e5e63', accent: '#7358d8', amberWarm: '#a16d37', emeraldOk: '#16a34a', dangerRed: '#dc2626' },
    boxShadow: { xs: '0 1px 2px rgba(17,17,19,.05)', editorial: '0 1px 2px rgba(17,17,19,.04), 0 8px 24px -12px rgba(17,17,19,.08)',
      popover: '0 4px 12px rgba(17,17,19,.06), 0 20px 48px -12px rgba(17,17,19,.14)',
      companion: '0 10px 30px -8px rgba(17,17,19,.14), 0 2px 6px rgba(17,17,19,.05)' }
  } }
};
