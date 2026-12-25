'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyToolOutcome } = require('../outcome-verification');
test('tool checks cannot claim completion using an invented observation', async () => {
  const check = { criterion:'Save the file', satisfied:true, evidence:'File saved successfully',
    observationIndex:0, quote:'File saved successfully' };
  const request = async () => JSON.stringify({complete:true,checks:[check]});
  const args = [{provider:'groq'},'fixture','Save the file',['Save failed: file is unavailable'],null,request];
  assert.equal((await verifyToolOutcome(...args)).complete,false);
  args[3] = ['File saved successfully to the selected folder'];
  assert.equal((await verifyToolOutcome(...args)).complete,true);
  check.observationIndex = 4;
  assert.equal((await verifyToolOutcome(...args)).complete,false);
});
