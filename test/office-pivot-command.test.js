'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePivotCommand } = require('../office-pivot-command');

test('local Office PivotTable command parses explicit source and reserved output areas', () => {
  assert.deepEqual(parsePivotCommand('pivot Sales Data!a1:c10 => Summary!g1:j12 | rows=Region | values=Sales:sum, Units:count'), {
    type: 'create_pivot_table', sheet: 'Sales Data', range: 'A1:C10',
    destinationSheet: 'Summary', outputRange: 'G1:J12', rowField: 'Region',
    dataFields: [{ field: 'Sales', function: 'sum' }, { field: 'Units', function: 'count' }]
  });
});

test('local Office PivotTable command rejects implicit, unbounded, or unsupported definitions', () => {
  for (const command of [
    'pivot Data!A1:C10 => Summary!G1:J12 | rows=Region | values=Sales:median',
    'pivot Data!A1:C10 => Summary!G1:J12 | rows=Region | values=Sales:sum, Units:count, X:min, Y:max, Z:average',
    'pivot Data!A1:C10 => Summary!G1 | rows=Region | values=Sales:sum',
    'pivot Data!A1:C10 | rows=Region | values=Sales:sum'
  ]) assert.equal(parsePivotCommand(command), null);
});
