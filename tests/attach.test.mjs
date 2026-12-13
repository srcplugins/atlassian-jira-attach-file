// The action handler (src/attach.ts) with the fail-closed SDK double for Jira and a scripted
// fetch for downloads. Expected bytes come from the test's own data, parsed back from the
// multipart body by the platform's FormData, not from the implementation.
import './support/typescript-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { forgeContract } from './support/forge-contract.mjs';
import { licenseStates } from './support/license-states.mjs';
const { createAttach } = await import('../src/attach.ts');

const development = () => ({ environmentType: 'DEVELOPMENT' });
const upload = (status = 200) => ({
  status,
  expect: { method: 'POST', path: '/rest/api/3/issue/ABC-12/attachments' },
});
const inputs = (over = {}) => ({
  workItemKey: 'ABC-12',
  sourceMode: 'base64',
  source: Buffer.from('hello').toString('base64'),
  filename: 'hello.txt',
  mimeType: 'text/plain',
  context: { cloudId: 'x' },
  contextToken: 'opaque',
  ...over,
});
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** A fetch that answers each URL from `routes` ({ status, headers, body }) and records calls. */
function scriptedFetch(routes) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, redirect: init.redirect });
    const answer = routes[url];
    if (!answer) throw Error(`Unexpected download ${url}`);
    if (answer instanceof Error) throw answer;
    const headers = new Headers(answer.headers ?? {});
    return {
      status: answer.status ?? 200,
      headers,
      body: answer.body === undefined ? null : new Response(answer.body).body,
    };
  };
  return { fetch, calls };
}

function run(responses, given, { fetch, app = development } = {}) {
  const sdk = forgeContract(...responses);
  const attach = createAttach({
    ...sdk,
    api: { ...sdk.api, fetch: fetch ?? (async () => assert.fail('no download expected')) },
    appContext: app,
  });
  return { sdk, result: attach(given) };
}

/** The file Jira received: parsed by FormData from the recorded multipart request. */
async function received(call) {
  const form = await new Response(call.body, {
    headers: { 'content-type': call.headers['Content-Type'] },
  }).formData();
  const file = form.get('file');
  return { name: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) };
}

test('Base64 in plain, data: URL and wrapped forms attaches the same bytes as the connection user', async () => {
  const bytes = randomBytes(300_000);
  const plain = bytes.toString('base64');
  for (const source of [
    plain,
    `data:application/pdf;base64,${plain}`,
    ` \n data:application/pdf;base64,${plain}`,
    plain.replace(/(.{76})/g, '$1\r\n'),
  ]) {
    const { sdk, result } = run([upload()], inputs({ source, filename: 'scan "1".pdf' }));
    assert.equal(await result, undefined);
    sdk.assertDrained();
    const [call] = sdk.calls;
    assert.equal(call.actor, 'asUser');
    assert.equal(call.headers['X-Atlassian-Token'], 'no-check');
    const file = await received(call);
    assert.equal(sha(file.bytes), sha(bytes));
    assert.equal(file.name, 'scan _1_.pdf');
    assert.equal(file.type, 'text/plain');
  }
});

test('an empty media type is sent as application/octet-stream', async () => {
  const { sdk, result } = run([upload()], inputs({ mimeType: '  ' }));
  assert.equal(await result, undefined);
  assert.equal((await received(sdk.calls[0])).type, 'application/octet-stream');
});

test('invalid inputs stop the rule before any request, naming the input', async () => {
  for (const [over, message] of [
    [{ workItemKey: 'abc-1' }, /"abc-1" is not a work item key/],
    [{ workItemKey: 'ABC-0' }, /not a work item key/],
    [{ workItemKey: 'https://jira.example.com/browse/ABC-1' }, /not a work item key/],
    [{ workItemKey: undefined }, /"" is not a work item key/],
    [{ sourceMode: 'file' }, /Source must be base64 or url/],
    [{ sourceMode: 'URL' }, /Source must be base64 or url/],
    [{ sourceMode: ' base64 ' }, /Source must be base64 or url/],
    [{ sourceMode: '{{webhookData.mode}}' }, /Source must be base64 or url/],
    [{ workItemKey: `ABC-${'1'.repeat(3000)}` }, /not a work item key/],
    [{ source: '   ' }, /file input is empty/],
    [{ filename: '' }, /file name of 1 to 255/],
    [{ filename: 'a'.repeat(256) }, /file name of 1 to 255/],
    [{ mimeType: 'text/plain\r\nX-Evil: 1' }, /media type/],
    [{ mimeType: 'text/plain\r\n\r\n;x' }, /media type/],
    [{ mimeType: 'text/plain\n;a' }, /media type/],
    [{ mimeType: 'text/plain\u2028;a' }, /media type/],
    [{ mimeType: 'pdf' }, /media type/],
    [{ source: 'not base64!' }, /not valid Base64/],
    [{ source: 'abc' }, /not valid Base64/],
    [{ source: 'data:text/plain;base64,' }, /file is empty/],
  ]) {
    const { sdk, result } = run([], inputs(over));
    assert.deepEqual(await result, { errors: [{ message: (await result).errors[0].message }] });
    assert.match((await result).errors[0].message, message, JSON.stringify(over).slice(0, 80));
    assert.equal(sdk.calls.length, 0);
  }
  const { result } = run([], null);
  assert.match((await result).errors[0].message, /not a work item key/);
});

test("Jira's answer decides the message; an unconfirmed upload is never retried", async () => {
  for (const [answer, message] of [
    [upload(401), /connection user can't attach files to ABC-12 \(HTTP 401\)/],
    [upload(403), /connection user can't attach files to ABC-12 \(HTTP 403\)/],
    [upload(404), /ABC-12 doesn't exist, or the flow's connection user can't see it/],
    [
      upload(413),
      /larger than the site's attachment size limit, or ABC-12 has as many attachments as Jira allows \(HTTP 413\)/,
    ],
    [upload(400), /Jira refused the attachment \(HTTP 400\)/],
    [upload(500), /didn't confirm the attachment; check ABC-12 before rerunning/],
    [upload(503), /didn't confirm the attachment; check ABC-12 before rerunning/],
    [Error('socket hang up'), /didn't confirm the attachment; check ABC-12 before rerunning/],
    [
      Object.assign(Error('Authentication Required'), { name: 'NEEDS_AUTHENTICATION_ERR' }),
      /hasn't allowed Attach File access yet/,
    ],
  ]) {
    const { sdk, result } = run([answer], inputs());
    const { errors } = await result;
    assert.match(errors[0].message, message);
    assert.doesNotMatch(errors[0].message, /socket/);
    assert.equal(sdk.calls.length, 1);
  }
});

test('only a licensed installation attaches; an unlicensed one stops before reading the file', async () => {
  for (const [state, app, allowed] of licenseStates) {
    const { sdk, result } = run(allowed ? [upload()] : [], inputs(), { app: () => app });
    const outcome = await result;
    if (allowed) assert.equal(outcome, undefined, state);
    else {
      assert.match(outcome.errors[0].message, /has no active subscription on this site/, state);
      assert.equal(sdk.calls.length, 0, state);
    }
  }
});

test('a URL on an approved domain is downloaded and attached with the same bytes', async () => {
  const bytes = randomBytes(2_000_000);
  const { fetch, calls } = scriptedFetch({
    'https://files.example.com/report.pdf?sig=1': {
      body: bytes,
      headers: { 'content-length': String(bytes.length) },
    },
  });
  const { sdk, result } = run(
    [upload()],
    inputs({ sourceMode: 'url', source: ' https://files.example.com/report.pdf?sig=1 ' }),
    { fetch },
  );
  assert.equal(await result, undefined);
  assert.deepEqual(calls, [
    { url: 'https://files.example.com/report.pdf?sig=1', redirect: 'manual' },
  ]);
  assert.equal(sha((await received(sdk.calls[0])).bytes), sha(bytes));
});

test('redirects are followed by hand, each hop https and checked', async () => {
  const bytes = randomBytes(1000);
  const { fetch, calls } = scriptedFetch({
    'https://a.example.com/f': { status: 302, headers: { location: 'https://b.example.com/g' } },
    'https://b.example.com/g': { status: 301, headers: { location: '/h' } },
    'https://b.example.com/h': { body: bytes },
  });
  const { sdk, result } = run(
    [upload()],
    inputs({ sourceMode: 'url', source: 'https://a.example.com/f' }),
    {
      fetch,
    },
  );
  assert.equal(await result, undefined);
  assert.equal(calls.length, 3);
  assert.equal(sha((await received(sdk.calls[0])).bytes), sha(bytes));
});

test('download failures stop the rule with their cause and upload nothing', async () => {
  const refusedHop = {
    status: 403,
    headers: { 'forge-proxy-error': 'EGRESS_NOT_ALLOWED' },
    body: 'denied',
  };
  const chain = (n) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        `https://a.example.com/${i}`,
        { status: 302, headers: { location: `/${i + 1}` } },
      ]),
    );
  for (const [source, routes, message] of [
    ['http://a.example.com/f', {}, /must be a plain https:\/\/ address/],
    ['https://a.example.com:8443/f', {}, /must be a plain https:\/\/ address/],
    ['https://user:pw@a.example.com/f', {}, /must be a plain https:\/\/ address/],
    ['https://10.0.0.1/f', {}, /host can't be approved/],
    ['https://a.example.com./f', {}, /host can't be approved/],
    [
      'https://a.example.com/f',
      { 'https://a.example.com/f': { status: 302, headers: { location: 'https://[bad' } } },
      /redirected to an address that is not a plain https/,
    ],
    ['not a url', {}, /not a valid https:\/\/ address/],
    [
      'https://a.example.com/f',
      { 'https://a.example.com/f': refusedHop },
      /approve a\.example\.com in Attach File's settings/,
    ],
    [
      'https://a.example.com/f',
      {
        'https://a.example.com/f': {
          status: 302,
          headers: { location: 'https://cdn.other.com/x' },
        },
        'https://cdn.other.com/x': refusedHop,
      },
      /approve cdn\.other\.com in Attach File's settings/,
    ],
    [
      'https://a.example.com/f',
      {
        'https://a.example.com/f': { status: 302, headers: { location: 'http://a.example.com/x' } },
      },
      /redirected to an address that is not a plain https/,
    ],
    ['https://a.example.com/0', chain(6), /redirected more than 5 times/],
    [
      'https://a.example.com/f',
      { 'https://a.example.com/f': { status: 302 } },
      /HTTP 302 without a target/,
    ],
    [
      'https://a.example.com/f',
      { 'https://a.example.com/f': { status: 404, body: 'x' } },
      /answered HTTP 404/,
    ],
    [
      'https://a.example.com/f',
      {
        'https://a.example.com/f': {
          headers: { 'content-length': String(11 * 1024 * 1024) },
          body: 'x',
        },
      },
      /larger than 10 MB/,
    ],
    [
      'https://a.example.com/f',
      { 'https://a.example.com/f': { body: Buffer.alloc(10 * 1024 * 1024 + 1) } },
      /larger than 10 MB/,
    ],
    [
      'https://a.example.com/f',
      { 'https://a.example.com/f': { body: '' } },
      /downloaded file is empty/,
    ],
    [
      'https://a.example.com/f',
      { 'https://a.example.com/f': Error('ECONNRESET') },
      /couldn't be downloaded from a\.example\.com\./,
    ],
  ]) {
    const { fetch } = scriptedFetch(routes);
    const { sdk, result } = run([], inputs({ sourceMode: 'url', source }), { fetch });
    const { errors } = await result;
    assert.match(errors[0].message, message, source);
    assert.doesNotMatch(errors[0].message, /ECONNRESET/);
    assert.equal(sdk.calls.length, 0);
  }
  // Exactly five redirects are fine.
  const routes = { ...chain(5), 'https://a.example.com/5': { body: 'ok' } };
  const { result } = run(
    [upload()],
    inputs({ sourceMode: 'url', source: 'https://a.example.com/0' }),
    {
      fetch: scriptedFetch(routes).fetch,
    },
  );
  assert.equal(await result, undefined);
});

/** Whether `promise` is still pending once every queued callback has run (timers are mocked). */
const pending = async (promise) =>
  (await Promise.race([
    promise.then(() => false),
    new Promise((resolve) => setImmediate(() => resolve(true))),
  ])) === true;

/** A Jira that records the upload and never answers it. */
function silentJira() {
  const { route } = forgeContract();
  const calls = [];
  const api = {
    asUser: () => ({
      requestJira: (path, options) => {
        calls.push({ path, method: options.method });
        return new Promise(() => undefined);
      },
    }),
  };
  return { route, calls, api };
}

test(
  'a download that outlasts 30 seconds stops with the timeout message and uploads nothing',
  {
    timeout: 5000,
  },
  async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const hang = (_url, { signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('aborted'))));
    const slowBody = async (_url, { signal }) => ({
      status: 200,
      headers: new Headers(),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(10));
          signal.addEventListener('abort', () => controller.error(Error('aborted')));
        },
      }),
    });
    for (const fetch of [hang, slowBody]) {
      const { sdk, result } = run(
        [],
        inputs({ sourceMode: 'url', source: 'https://a.example.com/f' }),
        { fetch },
      );
      t.mock.timers.tick(29_999);
      assert.equal(await pending(result), true);
      t.mock.timers.tick(1);
      assert.match((await result).errors[0].message, /The download took longer than 30 seconds\./);
      assert.equal(sdk.calls.length, 0);
    }
  },
);

test(
  'an upload Jira has not answered 50 seconds after the run started is reported as unconfirmed',
  {
    timeout: 5000,
  },
  async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    // Base64: the whole 50 seconds are the upload's.
    let jira = silentJira();
    let result = createAttach({ ...jira, appContext: development })(inputs());
    t.mock.timers.tick(49_999);
    assert.equal(await pending(result), true);
    t.mock.timers.tick(1);
    assert.match((await result).errors[0].message, /didn't confirm the attachment; check ABC-12/);
    assert.equal(jira.calls.length, 1);

    // URL: a 25-second download leaves the upload the other 25.
    jira = silentJira();
    const slow = () =>
      new Promise((resolve) =>
        setTimeout(
          () => resolve({ status: 200, headers: new Headers(), body: new Response('ok').body }),
          25_000,
        ),
      );
    result = createAttach({ ...jira, api: { ...jira.api, fetch: slow }, appContext: development })(
      inputs({ sourceMode: 'url', source: 'https://a.example.com/f' }),
    );
    t.mock.timers.tick(25_000);
    assert.equal(await pending(result), true);
    assert.equal(jira.calls.length, 1);
    t.mock.timers.tick(24_999);
    assert.equal(await pending(result), true);
    t.mock.timers.tick(1);
    assert.match((await result).errors[0].message, /didn't confirm the attachment; check ABC-12/);
    assert.equal(jira.calls.length, 1);
  },
);

test('logs carry sizes and statuses, never the key, name, URL or bytes', async () => {
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    await run([upload()], inputs({ filename: 'secret-name.txt' })).result;
    await run(
      [],
      inputs({ sourceMode: 'url', source: 'https://private.example.com/q?token=abc' }),
      {
        fetch: scriptedFetch({ 'https://private.example.com/q?token=abc': { status: 500 } }).fetch,
      },
    ).result;
  } finally {
    console.log = original;
  }
  assert.equal(lines.length, 2);
  for (const line of lines) {
    assert.doesNotMatch(line, /ABC-12|secret-name|private|token|aGVsbG8/);
    assert.equal(JSON.parse(line).event, 'attach');
  }
});
