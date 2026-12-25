'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { requestModel } = require('../model-client');
const { validatePlan, validStep } = require('../plan-validation');
const { selectMediaResult } = require('../media-selection');

function planner(provider = 'groq') {
  const handlers = new Map(), file = path.resolve(__dirname, '..', 'planner.js');
  const mod = new Module(file, module); mod.filename = file; mod.paths = Module._nodeModulePaths(path.dirname(file));
  const original = mod.require.bind(mod);
  mod.require = name => name === 'electron' ? { ipcMain: { on: (k, v) => handlers.set(k, v), handle: (k, v) => handlers.set(k, v) } } : original(name);
  mod._compile(fs.readFileSync(file, 'utf8'), file);
  mod.exports.registerPlanner({ readSettings: () => ({ provider }), modelKey: async () => 'test-key' });
  return handlers;
}
const reply = content => ({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) });
test('a failed Groq stream retries once without streaming before returning a plan', async () => {
  const original = global.fetch, bodies = [];
  global.fetch = async (_url, options) => {
    const body = JSON.parse(options.body); bodies.push(body);
    if (body.stream) return { ok: true, body: new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"error":{"message":"temporary stream failure"}}\n'));
      controller.close();
    } }) };
    return reply('{"route":"chat","reply":"Done","steps":[],"continue":false}');
  };
  try {
    const result = await requestModel({ provider: 'groq' }, 'test-key', 'Return JSON.',
      [{ role: 'user', content: 'Test' }], null, null, { responseFormat: 'json', onDelta() {} });
    assert.equal(JSON.parse(result).reply, 'Done');
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0].stream, true);
    assert.equal(bodies[1].stream, undefined);
  } finally { global.fetch = original; }
});
test('Groq stream authentication and rate limits do not trigger a duplicate request', async () => {
  const original = global.fetch;
  try {
    for (const status of [401, 429]) {
      let calls = 0;
      global.fetch = async () => { calls++; return { ok: true, body: new ReadableStream({ start(controller) {
        controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ error: { status } }) + '\n'));
        controller.close();
      } }) }; };
      await assert.rejects(requestModel({ provider: 'groq' }, 'test-key', 'Return JSON.',
        [{ role: 'user', content: 'Test' }], null, null, { responseFormat: 'json', onDelta() {} }), /stream failed/);
      assert.equal(calls, 1);
    }
  } finally { global.fetch = original; }
});
test('OpenAI streamed chat replies reach the active task as reply deltas', async () => {
  const handlers = planner('openai'), original = global.fetch, progress = [];
  const output = '{"route":"chat","reply":"This is a streamed response sentence.","steps":[],"continue":false}';
  global.fetch = async (_url, options) => {
    assert.equal(JSON.parse(options.body).stream, true);
    return { ok: true, status: 200, body: new ReadableStream({ start(controller) {
      const first = output.slice(0, 45), second = output.slice(45);
      for (const delta of [first, second]) controller.enqueue(new TextEncoder().encode(
        'data: ' + JSON.stringify({ type: 'response.output_text.delta', delta }) + '\n\n'));
      controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
      controller.close();
    } }) };
  };
  try {
    const result = await handlers.get('fluffy:agent:plan')({ sender: {
      id: 18, send: (channel, value) => progress.push({ channel, ...value })
    } }, { taskId: 'stream-task', prompt: 'Say a sentence.' });
    assert.equal(JSON.parse(result.output).reply, 'This is a streamed response sentence.');
    assert.ok(progress.length > 0);
    assert.ok(progress.every(item => item.channel === 'fluffy:agent:progress' && item.kind === 'reply_delta'));
    assert.equal(progress.at(-1).taskId, 'stream-task');
    assert.equal(progress.at(-1).text, 'This is a streamed response sentence.');
  } finally { global.fetch = original; }
});
test('explicit desktop commands route without a model call and do not bypass verification', async () => {
  const handlers = planner(), original = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return reply('{"route":"chat","reply":"Verified","steps":[],"continue":false}');
  };
  const plan = handlers.get('fluffy:agent:plan');
  const event = { sender: { id: 1 } };
  try {
    for (const prompt of ['In the selected Windows app, click the second tab.',
      'Use the Windows desktop to click Save in the selected app window.']) {
      const result = await plan(event, { prompt, selectedDesktopTarget: 'Editor' });
      assert.equal(JSON.parse(result.output).route, 'desktop');
    }
    assert.equal(calls, 0);
    await plan(event, { prompt: 'In the selected Windows app, click Save.', selectedDesktopTarget: 'Editor', verifyCompletion: true });
    await plan(event, { prompt: 'In the selected Windows app, click Save.' });
    assert.equal(calls, 2);
  } finally { global.fetch = original; }
});
test('natural find and select phrasing on the selected Windows app routes directly to desktop', async () => {
  const handlers = planner(), original = global.fetch;
  global.fetch = async () => { throw Error('Unexpected model request'); };
  try {
    const result = await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, {
      prompt: 'In the selected Windows app, find the tab named North Meadow and select it.',
      selectedDesktopTarget: 'BenchmarkApp'
    });
    assert.equal(validatePlan(result.output).route, 'desktop');
  } finally { global.fetch = original; }
});
test('clear Windows app launches route without a model request', async () => {
  const handlers = planner(), original = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls++; return reply('{"route":"chat","reply":"unexpected","steps":[],"continue":false}'); };
  try {
    for (const [prompt, expected] of [
      ['Open Notepad on Windows.', 'notepad'],
      ['Please launch Calculator in this PC!', 'calculator'],
      ['Start Google Chrome.', 'google chrome'],
      ['Please launch Settings on Windows.', 'settings'],
      ['Start Paint.NET on Windows.', 'paint.net']
    ]) {
      const result = await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { prompt });
      const plan = JSON.parse(result.output);
      assert.equal(plan.route, 'tools');
      assert.equal(plan.steps[0].tool, 'open_app');
      assert.equal(plan.steps[0].args.name.toLowerCase(), expected);
    }
    assert.equal(calls, 0);
  } finally { global.fetch = original; }
});
test('only explicit templates and header-only sheets use direct artifact routes', async () => {
  const handlers = planner(), original = global.fetch;
  global.fetch = async () => { throw Error('Unexpected model request'); };
  try {
    const plan = handlers.get('fluffy:agent:plan');
    const sheet = validatePlan((await plan({ sender: { id: 1 } }, {
      prompt: 'Make an Excel spreadsheet named North Meadow with Item and Quantity columns.'
    })).output);
    assert.deepEqual(sheet.steps[0].args, { kind: 'spreadsheet', title: 'North Meadow', rows: [['Item', 'Quantity']] });
    const presentation = validatePlan((await plan({ sender: { id: 1 } }, {
      prompt: 'Create a starter presentation titled Cedar Report with three slides.'
    })).output);
    assert.equal(presentation.steps[0].args.kind, 'presentation');
    assert.equal(presentation.steps[0].args.slides.length, 3);
  } finally { global.fetch = original; }
});

test('document introductions and presentation content are generated by the model', async () => {
  const handlers = planner(), original = global.fetch;
  const outputs = [
    { route: 'tools', reply: 'Creating the document.', steps: [{ tool: 'create_artifact',
      args: { kind: 'document', title: 'North Meadow', body: 'A meadow supports seasonal pollinators.' } }], continue: false },
    { route: 'tools', reply: 'Creating the presentation.', steps: [{ tool: 'create_artifact',
      args: { kind: 'presentation', title: 'Cedar Report', slides: [
        { title: 'Overview', bullets: ['Cedar growth patterns'] },
        { title: 'Findings', bullets: ['Rainfall affects growth'] },
        { title: 'Next steps', bullets: ['Measure seasonal change'] }
      ] } }], continue: false }
  ];
  let calls = 0;
  global.fetch = async () => { calls++; return reply(JSON.stringify(outputs.shift())); };
  try {
    const plan = handlers.get('fluffy:agent:plan');
    const doc = validatePlan((await plan({ sender: { id: 1 } }, {
      prompt: 'Create an editable document titled North Meadow with a short introduction.'
    })).output);
    const slides = validatePlan((await plan({ sender: { id: 1 } }, {
      prompt: 'Create a presentation titled Cedar Report with three slides.'
    })).output);
    assert.match(doc.steps[0].args.body, /pollinators/);
    assert.equal(slides.steps[0].args.slides[0].title, 'Overview');
    assert.equal(calls, 2);
  } finally { global.fetch = original; }
});

test('a presentation with the wrong slide count is repaired before execution', async () => {
  const handlers = planner(), original = global.fetch, bodies = [];
  const makePlan = count => ({ route: 'tools', reply: 'Creating the deck.', continue: false,
    steps: [{ tool: 'create_artifact', args: { kind: 'presentation', title: 'Garden',
      slides: Array.from({ length: count }, (_, i) => ({ title: 'Topic ' + i, bullets: ['Garden detail ' + i] })) } }] });
  global.fetch = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return reply(JSON.stringify(makePlan(bodies.length === 1 ? 2 : 3)));
  };
  try {
    const result = await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, {
      prompt: 'Create a presentation titled Garden with three slides.'
    });
    assert.equal(validatePlan(result.output).steps[0].args.slides.length, 3);
    assert.equal(bodies.length, 2);
    assert.match(bodies[1].messages[0].content, /exactly 3 slides/);
  } finally { global.fetch = original; }
});

test('artifact fast path leaves contextual or underspecified writing requests to the model', async () => {
  const handlers = planner(), original = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; return reply('{"route":"chat","reply":"Which topic?","steps":[],"continue":false}'); };
  try {
    await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, {
      prompt: 'Create a document titled North Meadow with a short introduction.',
      history: [{ role: 'user', content: 'Focus on the school garden.' }]
    });
    await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { prompt: 'Create a spreadsheet named North Meadow.' });
    assert.equal(calls, 2);
  } finally { global.fetch = original; }
});
test('Qwen requests use JSON mode and requested reasoning without affecting other models', async () => {
  const original = global.fetch, bodies = [];
  global.fetch = async (_url, options) => { bodies.push(JSON.parse(options.body)); return reply('{"ok":true}'); };
  try {
    await requestModel({ provider: 'groq' }, 'test-key', 'Return JSON.', [{ role: 'user', content: 'Test' }],
      'data:image/png;base64,AAAA', null, { responseFormat: 'json', reasoningEffort: 'none' });
    assert.deepEqual(bodies[0].response_format, { type: 'json_object' });
    assert.equal(bodies[0].reasoning_effort, 'none');
    assert.equal(bodies[0].reasoning_format, 'hidden');
    assert.equal(bodies[0].max_tokens, 512);
    assert.equal(bodies[0].messages.at(-1).content[1].type, 'image_url');
    await requestModel({ provider: 'groq', model: 'other-model' }, 'test-key', 'Answer.', [{ role: 'user', content: 'Hi' }], null, null, { reasoningEffort: 'low' });
    assert.equal(bodies[1].reasoning_effort, undefined);
    assert.equal(bodies[1].response_format, undefined);
  } finally { global.fetch = original; }
});
test('invalid tool arguments and inconsistent routes are rejected', () => {
  assert.equal(validStep({ tool: 'browser_search', args: {} }), false);
  assert.equal(validStep({ tool: 'open_url', args: { url: 'file:///tmp/test' } }), false);
  assert.equal(validStep({ tool: 'browser_click', args: { index: 0 } }), true);
  assert.equal(validStep({ tool: 'edit_office_document', args: { type: 'replace_text', find: 'old' } }), false);
  assert.equal(validStep({ tool: 'edit_office_document', args: { type: 'append_text', text: 'New text' } }), true);
  assert.throws(() => validatePlan('{"route":"desktop","reply":"Work","steps":[{"tool":"open_app","args":{"name":"Word"}}]}'));
  assert.throws(() => validatePlan('{"route":"tools","reply":"Research","steps":[{"tool":"research_sources","args":{"query":"gardens"}}]}'),
    /research_sources needs queries: an array of one to three nonempty strings/);
});
test('planner accepts one valid JSON object wrapped in prose and rejects ambiguous outputs', () => {
  const plan = { route:'chat', reply:'Ready.', steps:[], continue:false };
  assert.deepEqual(validatePlan('Here is the result:\n' + JSON.stringify(plan) + '\nDone.'), plan);
  assert.throws(() => validatePlan(JSON.stringify(plan) + '\n' + JSON.stringify(plan)), /single complete JSON object/);
  assert.throws(() => validatePlan('The example is {not JSON} and there is no plan.'), /single complete JSON object/);
});
test('planner returns one unambiguous wrapped plan without spending a repair request', async () => {
  const handlers = planner(), original = global.fetch; let calls = 0;
  const expected = { route:'chat', reply:'Ready.', steps:[], continue:false };
  global.fetch = async () => { calls++; return reply('Plan: ' + JSON.stringify(expected)); };
  try {
    const result = await handlers.get('fluffy:agent:plan')({ sender:{ id:1 } }, { prompt:'Say ready.' });
    assert.deepEqual(validatePlan(result.output), expected);
    assert.equal(calls,1);
  } finally { global.fetch = original; }
});
test('Groq repairs a malformed plan once using low reasoning before returning', async () => {
  const handlers = planner(), original = global.fetch, bodies = [];
  global.fetch = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return reply(bodies.length === 1 ? '{"route":"tools","reply":"Search","steps":[{"tool":"browser_search","args":{}}]}'
      : '{"route":"tools","reply":"Search","steps":[{"tool":"browser_search","args":{"query":"printing press"}}],"continue":false}');
  };
  try {
    const result = await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { taskId: 'test', prompt: 'Search for printing press' });
    assert.equal(JSON.parse(result.output).steps[0].args.query, 'printing press');
    assert.deepEqual(bodies.map(b => b.reasoning_effort), ['none', 'low']);
    assert.deepEqual(bodies.map(b => b.max_tokens), [384, 512]);
    assert.equal(bodies[1].response_format, undefined);
    assert.match(bodies[1].messages[0].content, /one complete, compact JSON object/);
    assert.match(bodies[1].messages[0].content, /step 1: browser_search needs a nonempty query/);
  } finally { global.fetch = original; }
});
test('Groq repairs invalid plans without a constrained JSON round', async () => {
  const handlers = planner(), original = global.fetch, bodies = [];
  global.fetch = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return reply(bodies.length === 1 ? '{"route":"tools","reply":"Research","steps":[{"tool":"research_sources","args":{"query":"urban gardens"}}]}'
      : '{"route":"tools","reply":"Research","steps":[{"tool":"research_sources","args":{"queries":["urban gardens"]}}],"continue":true}');
  };
  try {
    const result = await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { prompt: 'Look up urban gardens on the web.' });
    assert.deepEqual(JSON.parse(result.output).steps[0].args.queries, ['urban gardens']);
    assert.equal(bodies.length, 2);
    assert.deepEqual(bodies.map(body => body.reasoning_effort), ['none', 'low']);
    assert.deepEqual(bodies.map(body => body.response_format?.type), ['json_object', undefined]);
    assert.match(bodies[1].messages[0].content,
      /step 1: research_sources needs queries: an array of one to three nonempty strings/);
  } finally { global.fetch = original; }
});
test('ordinary Groq plans use a small output budget and long writing requests keep room', async () => {
  const handlers = planner(), original = global.fetch, bodies = [];
  global.fetch = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return reply('{"route":"chat","reply":"Done","steps":[],"continue":false}');
  };
  try {
    await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { prompt: 'Explain a simple idea.' });
    await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { prompt: 'Write an 800 word assignment about ecosystems.' });
    await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { prompt: 'Create a presentation titled Garden Calendar with three slides about seasonal planting.' });
    assert.deepEqual(bodies.map(body => body.max_tokens), [384, 768, 768]);
  } finally { global.fetch = original; }
});
test('invalid plans never escape after the repair fails', async () => {
  const handlers = planner(), original = global.fetch;
  global.fetch = async () => reply('{"route":"tools","reply":"Search","steps":[]}');
  try {
    await assert.rejects(handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { prompt: 'Search' }), error => {
      assert.match(error.message, /invalid task plan/);
      assert.equal(error.code, 'MODEL_PLAN_INVALID');
      return true;
    });
  } finally { global.fetch = original; }
});

test('explicit managed page-heading reads use the local route without a model call', async () => {
  const handlers = planner(), original = global.fetch;
  global.fetch = async () => { throw Error('Unexpected model request'); };
  try {
    const result = await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, {
      prompt: 'Use the managed Chrome browser to navigate to https://example.org/ and read the page heading.'
    });
    const plan = validatePlan(result.output);
    assert.deepEqual(plan.steps, [{ tool: 'browser_navigate', args: { url: 'https://example.org/', browser: 'chrome' } }]);
  } finally { global.fetch = original; }
});

test('planner guidance keeps URL opening from expanding into an unrequested page read', async () => {
  const handlers = planner(), original = global.fetch;
  let instructions = '';
  global.fetch = async (_url, options) => {
    instructions = JSON.parse(options.body).messages[0].content;
    return reply('{"route":"tools","reply":"Opening the page.","steps":[{"tool":"browser_start","args":{"browser":"chrome"}},{"tool":"browser_navigate","args":{"url":"https://example.org"}}],"continue":false}');
  };
  try {
    const result = await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { prompt: 'Open https://example.org in the browser.' });
    assert.deepEqual(validatePlan(result.output).steps.map(step => step.tool), ['browser_start', 'browser_navigate']);
    assert.match(instructions, /URL opening ends at browser_navigate; read a page only when its content is requested/);
    assert.match(instructions, /Broad web searches are actionable without itinerary details/);
    assert.match(instructions, /Do not invent placeholders such as "from to on date"/);
    assert.match(instructions, /Use read_folder_file to return file contents/);
    assert.match(instructions, /ask one clarification in chat with no tool steps/);
    assert.match(instructions, /research_sources\(\{queries:\[\.\.\.\]\}\)/);
    assert.match(instructions, /This tool already searches and reads source pages; do not append browser_read_page to the same research plan/);
    assert.match(instructions, /Set continue=true so the next planning turn can synthesize its returned sources/);
    assert.match(instructions, /create_artifact\(\{kind:"document",title,body\}\)/);
    assert.match(instructions, /For requests to create an editable document, spreadsheet, or presentation, use create_artifact/);
    assert.match(instructions, /create_artifact creates and saves the requested new file; do not add save_office_document/);
    assert.match(instructions, /Use research_sources only when the user asks for research or source gathering/);
    assert.match(instructions, /gcalendar \{title,start,end\}/);
    assert.match(instructions, /Clipboard access is independent of desktop targeting/);
    assert.match(instructions, /use read_clipboard without asking the user to select a window or display/);
    assert.match(instructions, /Use browser_search when the user asks to search or look up information without providing a URL/);
  } finally { global.fetch = original; }
});

test('Groq JSON generation failures get one bounded repair', async () => {
  const handlers = planner(), original = global.fetch, bodies = [];
  global.fetch = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    if (bodies.length === 1) return { ok: false, status: 400, json: async () => ({
      error: { code: 'json_validate_failed', message: 'Failed to validate JSON.' }
    }) };
    return reply('{"route":"chat","reply":"Done","steps":[],"continue":false}');
  };
  try {
    const result = await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, { prompt: 'Hello' });
    assert.equal(JSON.parse(result.output).route, 'chat');
    assert.deepEqual(bodies.map(body => body.reasoning_effort), ['none', 'low']);
    assert.deepEqual(bodies[0].response_format, { type: 'json_object' });
    assert.equal(bodies[1].response_format, undefined);
  } finally { global.fetch = original; }
});

test('long Groq context is bounded while preserving the end of recent observations', async () => {
  const handlers = planner(), original = global.fetch; let body;
  global.fetch = async (_url, options) => {
    body = JSON.parse(options.body);
    return reply('{"route":"chat","reply":"Done","steps":[],"continue":false}');
  };
  try {
    await handlers.get('fluffy:agent:plan')({ sender: { id: 1 } }, {
      prompt: 'Summarize the latest result',
      history: Array.from({ length: 12 }, () => ({ role: 'user', content: 'h'.repeat(8000) })),
      observations: Array.from({ length: 12 }, () => 'start ' + 'x'.repeat(7000) + ' final result')
    });
    const content = body.messages.map(message => message.content).join(' ');
    assert.match(content, /Context shortened/);
    assert.match(content, /final result/);
    assert.ok(content.length < 40000);
    assert.equal(body.reasoning_effort, 'none');
  } finally { global.fetch = original; }
});
test('recovery uses low reasoning and cancellation stops an in-flight plan', async () => {
  const handlers = planner(), original = global.fetch; let body;
  global.fetch = (_url, options) => {
    body = JSON.parse(options.body);
    return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  };
  try {
  const pending = handlers.get('fluffy:agent:plan')({ sender: { id: 2 } }, { taskId: 'cancel', prompt: 'Continue', observations: ['Previous step failed'], recovery: true });
    await new Promise(resolve => setImmediate(resolve));
    handlers.get('fluffy:agent:cancel')({ sender: { id: 2 } }, 'cancel');
    await assert.rejects(pending, /cancel/i);
    assert.equal(body.reasoning_effort, 'low');
  } finally { global.fetch = original; }
});
test('rate limits retry within the deadline and authentication failures do not retry', async () => {
  const original = global.fetch; let calls = 0;
  global.fetch = async () => ++calls === 1 ? { ok: false, status: 429, headers: { get: () => '0.001' }, body: { cancel: async () => {} } } : reply('{"ok":true}');
  try {
    assert.equal(await requestModel({ provider: 'groq' }, 'test-key', 'Return JSON.', [{ role: 'user', content: 'Test' }], null, null, { deadlineMs: 2000 }), '{"ok":true}');
    assert.equal(calls, 2); calls = 0;
    global.fetch = async () => { calls++; return { ok: false, status: 401, json: async () => ({ error: { message: 'Invalid key' } }) }; };
    await assert.rejects(requestModel({ provider: 'groq' }, 'bad-key', 'Return JSON.', [{ role: 'user', content: 'Test' }]), /401/);
    assert.equal(calls, 1);
  } finally { global.fetch = original; }
});
test('long Groq rate limits are surfaced without a retry loop', async () => {
  const original = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; return { ok: false, status: 429,
    headers: { get: () => '30' }, json: async () => ({ error: { message: 'Rate limit reached' } }) }; };
  try {
    await assert.rejects(requestModel({ provider: 'groq' }, 'test-key', 'Return JSON.',
      [{ role: 'user', content: 'Test' }], null, null, { deadlineMs: 2000 }), /429/);
    assert.equal(calls, 1);
  } finally { global.fetch = original; }
});

test('Groq retries a short reported wait and rejects a request larger than the limit', async () => {
  const original = global.fetch;
  let calls = 0;
  const limited = message => ({ ok: false, status: 429, headers: { get: () => null },
    clone: () => ({ json: async () => ({ error: { message } }) }),
    json: async () => ({ error: { message } }), body: { cancel: async () => {} } });
  global.fetch = async () => ++calls === 1
    ? limited('Tokens per minute: Limit 1000, Used 500, Requested 768. Please try again in 1ms.')
    : reply('{"ok":true}');
  try {
    await requestModel({ provider: 'groq' }, 'test-key', 'Return JSON.', [{ role: 'user', content: 'Test' }], null, null, { deadlineMs: 2000 });
    assert.equal(calls, 2);
    calls = 0;
    global.fetch = async () => { calls++; return limited('Tokens per minute: Limit 1000, Requested 2048. Please try again in 1ms.'); };
    await assert.rejects(requestModel({ provider: 'groq' }, 'test-key', 'Return JSON.', [{ role: 'user', content: 'Test' }]), /429/);
    assert.equal(calls, 1);
  } finally { global.fetch = original; }
});
test('song selection checks the requested artist and preserves original result indices', async () => {
  let calls = 0;
  const result = await selectMediaResult('Play Kia Baat Hai by Karan Aujla', 'Kia Baat Hai',
    [null, { title: 'Kya Baat Aa', channel: 'Karan Aujla' }, { title: 'Kia Baat Hai', channel: 'Another artist' }],
    async () => { calls++; return '{"index":0,"confidence":"high","searchQuery":""}'; });
  assert.equal(calls, 1); assert.equal(result.index, 1);
});
