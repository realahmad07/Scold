'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateSchema, resolveInputs } = require('../skill-inputs');
const fields = ['count','enabled','date','region','note'].map(name => ({ name, label:name }));
const schema = { count:{type:'number',default:2}, enabled:{type:'boolean'}, date:{type:'date'},
  region:{type:'choice',choices:['East','West']}, note:{type:'text',required:false} };

test('typed skill inputs resolve defaults, optional values and form fields', () => {
  const resolved = resolveInputs(fields, schema, { enabled:false, date:'2026-12-23', region:'East', note:'' });
  assert.deepEqual(resolved.values, { count:'2', enabled:'false', date:'2026-12-23', region:'East', note:'' });
  assert.deepEqual(resolved.missing, []);
  assert.equal(resolveInputs(fields, schema).missing.length, 4);
});
test('invalid schema or values are rejected before workflow actions', () => {
  for (const supplied of [{count:'NaN'}, {date:'2026-02-30'}, {region:'North'}, {enabled:'yes'}, {unknown:'x'}])
    assert.throws(() => resolveInputs(fields, schema, supplied));
  assert.throws(() => validateSchema({missing:{type:'text'}}, fields), /Invalid/);
  assert.throws(() => validateSchema({region:{type:'choice',choices:['East','East']}}, fields), /unique/);
  assert.throws(() => validateSchema({count:{type:'number',default:'bad'}}, fields), /number/);
});
