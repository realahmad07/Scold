'use strict';
// A bounded subset of Excel formulas. No evaluation of JavaScript or external references.
function calculateRows(rows) {
  const cache = new Map(), active = new Set();
  let reads = 0;
  const address = value => {
    const m = /^([A-Z]{1,2})([1-9]\d{0,3})$/i.exec(value);
    if (!m) throw Error('Invalid cell reference: ' + value);
    const col = [...m[1].toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
    const row = Number(m[2]);
    if (col > 40 || row > 1000) throw Error('Cell reference is outside the supported sheet: ' + value);
    return [row - 1, col - 1];
  };
  function cell(r, c) {
    if (++reads > 250000 || active.size > 128) throw Error('Spreadsheet formula calculation exceeds the supported limit.');
    const key = r + ',' + c;
    if (cache.has(key)) return cache.get(key);
    if (active.has(key)) throw Error('Circular spreadsheet formula.');
    const value = rows[r]?.[c];
    if (!value || typeof value !== 'object') return typeof value === 'number' && Number.isFinite(value) ? value : value == null || value === '' ? null : 'text';
    if (typeof value.formula !== 'string') throw Error('Invalid spreadsheet cell.');
    active.add(key);
    try {
      const result = evaluate(value.formula);
      if (!Number.isFinite(result)) throw Error('Formula returned a non-finite value.');
      cache.set(key, result); return result;
    } finally { active.delete(key); }
  }
  function evaluate(formula) {
    const source = formula.replace(/^=/, '').trim();
    if (!source || source.length > 500) throw Error('Invalid formula length.');
    const tokens = source.match(/[A-Za-z]+[0-9]+|[A-Za-z]+|\d+(?:\.\d*)?|\.\d+|[()+\-*/^,:]/g) || [];
    if (tokens.join('').toUpperCase() !== source.replace(/\s/g, '').toUpperCase()) throw Error('Unsupported formula: ' + formula);
    let i = 0;
    const peek = () => tokens[i], take = () => tokens[i++];
    const number = v => { if (v === 'text') throw Error('Formula uses text as a number.'); return v ?? 0; };
    const readRef = ref => { const [r, c] = address(ref); return cell(r, c); };
    function aggregate(name) {
      if (!['SUM','AVERAGE','MIN','MAX','COUNT'].includes(name)) throw Error('Unsupported formula function: ' + name);
      take(); const values = [];
      if (peek() !== ')') for (;;) {
        if (/^[A-Z]{1,2}[1-9]\d{0,3}$/i.test(peek() || '') && tokens[i + 1] === ':') {
          const [r1,c1] = address(take()); take(); const [r2,c2] = address(take() || '');
          if (r2 < r1 || c2 < c1 || (r2-r1+1)*(c2-c1+1) > 10000) throw Error('Invalid or oversized formula range.');
          for (let r=r1; r<=r2; r++) for (let c=c1; c<=c2; c++) values.push(cell(r,c));
        } else values.push(expression());
        if (peek() !== ',') break;
        take();
      }
      if (take() !== ')') throw Error('Unclosed formula function.');
      const nums = values.filter(v => typeof v === 'number');
      if (name === 'COUNT') return nums.length;
      if (name === 'SUM') return nums.reduce((a,b) => a+b, 0);
      if (name === 'AVERAGE') { if (!nums.length) throw Error('Average has no numeric values.'); return nums.reduce((a,b) => a+b, 0)/nums.length; }
      return nums.length ? (name === 'MIN' ? Math.min(...nums) : Math.max(...nums)) : 0;
    }
    function atom() {
      const t = take();
      if (t === '(') { const v = expression(); if (take() !== ')') throw Error('Unclosed formula group.'); return v; }
      if (t === '-' || t === '+') { const v = number(atom()); return t === '-' ? -v : v; }
      if (/^[A-Za-z]+$/.test(t || '') && peek() === '(') return aggregate(t.toUpperCase());
      if (/^[A-Za-z]+[0-9]+$/.test(t || '')) return readRef(t);
      if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(t || '')) return Number(t);
      throw Error('Invalid formula expression.');
    }
    function power() { let v = atom(); if (peek() === '^') { take(); v = number(v) ** number(power()); } return v; }
    function product() { let v = power(); while (['*','/'].includes(peek())) { const op = take(), b = number(power()); v = op === '*' ? number(v)*b : number(v)/b; } return v; }
    function expression() { let v = product(); while (['+','-'].includes(peek())) { const op = take(), b = number(product()); v = op === '+' ? number(v)+b : number(v)-b; } return v; }
    const result = number(expression());
    if (i !== tokens.length) throw Error('Unexpected formula token.');
    return result;
  }
  const results = [];
  rows.forEach((row, r) => row.forEach((value, c) => {
    if (value && typeof value === 'object') results.push({ row: r+1, column: c+1, formula: value.formula.replace(/^=/, ''), result: cell(r,c) });
  }));
  return results;
}
module.exports = { calculateRows };
