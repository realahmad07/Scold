'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ReadableStream } = require('node:stream/web');
const { readModelStream, partialChatReply } = require('../model-stream');

function bodyFromBytes(bytes, chunkSize = 1) {
  return new ReadableStream({ start(controller) {
    for (let index = 0; index < bytes.length; index += chunkSize) controller.enqueue(bytes.slice(index, index + chunkSize));
    controller.close();
  } });
}

test('model SSE decoding survives split lines and UTF-8 chunk boundaries', async () => {
  const source = [
    'data: {"choices":[{"delta":{"content":"Hello "}}]}\r\n\r\n',
    'data: {"choices":[{"delta":{"content":"café 🫶"}}]}\n',
    'data: [DONE]\n'
  ].join('');
  const chunks = [];
  const result = await readModelStream(bodyFromBytes(new TextEncoder().encode(source), 3), (delta, full) => chunks.push({ delta, full }));
  assert.equal(result, 'Hello café 🫶');
  assert.equal(chunks.map(item => item.delta).join(''), result);
  assert.equal(chunks.at(-1).full, result);
});

test('model SSE decoder captures the final usage-only chunk', async () => {
  const source = [
    'data: {"choices":[{"delta":{"content":"Done"}}]}\n',
    'data: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":9}}\n',
    'data: [DONE]\n'
  ].join('');
  let usage = null;
  const result = await readModelStream(bodyFromBytes(new TextEncoder().encode(source), 7), null, value => { usage = value; });
  assert.equal(result, 'Done');
  assert.equal(usage.usage.prompt_tokens, 120);
  assert.equal(usage.usage.completion_tokens, 9);
});

test('stream errors are sanitized and empty streams fail explicitly', async () => {
  const encoder = new TextEncoder();
  await assert.rejects(readModelStream(bodyFromBytes(encoder.encode('data: {"error":{"message":"private detail"}}\n'))), error => {
    assert.equal(error.message, 'The model stream failed.');
    assert.doesNotMatch(error.message, /private detail/);
    return true;
  });
  await assert.rejects(readModelStream(bodyFromBytes(encoder.encode('data: [DONE]\n'))), /returned no text/);
});

test('chat progress parser handles escaped text and incomplete chunks without showing tool plans', () => {
  assert.equal(partialChatReply('{"route":"chat","reply":"Hi \\\"there\\\" \\u263a"}'), 'Hi "there" ☺');
  assert.equal(partialChatReply('{"route":"chat","reply":"Still arriving'), 'Still arriving');
  assert.equal(partialChatReply('{"route":"tools","reply":"do not display"}'), '');
});
