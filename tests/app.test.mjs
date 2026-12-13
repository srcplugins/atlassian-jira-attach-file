// The real UI Kit resources (src/config.tsx, src/admin.tsx) through the real @forge/react
// reconciler against a fake host bridge: what each screen shows and sends to the host.
import './support/typescript-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { deferred, mount, tick } from './support/ui-render.mjs';

const configContext = (inputs, errors, environmentType = 'DEVELOPMENT') => ({
  locale: 'en_GB',
  timezone: 'UTC',
  environmentType,
  extension: {
    type: 'action',
    ...(inputs ? { data: { inputs } } : {}),
    ...(errors ? { errors: { invalidInputs: errors } } : {}),
  },
});
const errorText = (ui) => ui.all('ErrorMessage').map((m) => ui.textOf(m));
const field = (ui, name) =>
  ui.all('Textfield').find((f) => f.props.name === name) ?? assert.fail(`no field ${name}`);
const submits = (ui) => ui.hostCalls.filter((c) => c.cmd === 'submit').map((c) => c.data);

test('a new action saves the default source, then every change sends all inputs', async () => {
  const ui = await mount('config.tsx', { productContext: configContext() });
  assert.deepEqual(submits(ui), [{ sourceMode: 'base64' }]);
  await ui.type('workItemKey', '{{issue.key}}');
  await ui.type('filename', 'report.pdf');
  const select = ui.all('Select')[0];
  select.props.onChange({ label: 'HTTPS URL', value: 'url' });
  await tick();
  await ui.type('source', '{{webhookData.url}}');
  assert.deepEqual(submits(ui).at(-1), {
    sourceMode: 'url',
    workItemKey: '{{issue.key}}',
    filename: 'report.pdf',
    source: '{{webhookData.url}}',
  });
});

test('a saved action shows its inputs and sends nothing until changed', async () => {
  const saved = {
    workItemKey: 'ABC-1',
    sourceMode: 'url',
    source: 'https://files.example.com/a.pdf',
    filename: 'a.pdf',
    mimeType: 'application/pdf',
  };
  const ui = await mount('config.tsx', { productContext: configContext(saved) });
  assert.deepEqual(submits(ui), []);
  assert.equal(ui.all('Select')[0].props.defaultValue.value, 'url');
  const values = Object.fromEntries(
    ui.all('Textfield').map((f) => [f.props.name, f.props.defaultValue]),
  );
  assert.deepEqual(values, {
    workItemKey: 'ABC-1',
    source: 'https://files.example.com/a.pdf',
    filename: 'a.pdf',
    mimeType: 'application/pdf',
  });
  await ui.type('mimeType', '');
  assert.deepEqual(submits(ui), [{ ...saved, mimeType: '' }]);
});

test("Automation's invalid inputs show under their fields until edited", async () => {
  const ui = await mount('config.tsx', {
    productContext: configContext(
      { sourceMode: 'base64', workItemKey: 'ABC-1', filename: '' },
      { filename: { message: 'filename is required' }, source: { message: 'source is required' } },
    ),
  });
  assert.deepEqual(errorText(ui), ['source is required', 'filename is required']);
  assert.equal(field(ui, 'filename').props.isInvalid, true);
  assert.equal(field(ui, 'workItemKey').props.isInvalid, false);
  await ui.type('filename', 'a.pdf');
  assert.deepEqual(errorText(ui), ['source is required']);
  assert.equal(field(ui, 'filename').props.isInvalid, false);
});

test('required fields say so, and clearing one shows that it is needed', async () => {
  const ui = await mount('config.tsx', {
    productContext: configContext({ sourceMode: 'url', workItemKey: 'ABC-1' }),
  });
  assert.deepEqual(
    Object.fromEntries(ui.all('Textfield').map((f) => [f.props.name, Boolean(f.props.isRequired)])),
    { workItemKey: true, source: true, filename: true, mimeType: false },
  );
  assert.equal(ui.all('Select')[0].props.isRequired, true);
  assert.deepEqual(errorText(ui), []);
  await ui.type('workItemKey', '  ');
  assert.deepEqual(errorText(ui), ['Enter the work item key.']);
  assert.equal(field(ui, 'workItemKey').props.isInvalid, true);
});

test('a Source other than base64 or url shows as missing, not as a hidden value', async () => {
  const ui = await mount('config.tsx', {
    productContext: configContext({ sourceMode: '{{webhookData.mode}}', workItemKey: 'ABC-1' }),
  });
  const [select] = ui.all('Select');
  assert.equal(select.props.defaultValue, undefined);
  assert.equal(select.props.isInvalid, true);
  assert.deepEqual(errorText(ui), ['Choose Base64 data or HTTPS URL.']);
  select.props.onChange({ label: 'HTTPS URL', value: 'url' });
  await tick();
  assert.deepEqual(errorText(ui), []);
  assert.equal(submits(ui).at(-1).sourceMode, 'url');
});

test('a change Automation did not save says so', async () => {
  const ui = await mount('config.tsx', {
    productContext: configContext({ sourceMode: 'base64' }),
    host: (cmd) => {
      if (cmd === 'submit') throw Error('lost');
      return undefined;
    },
  });
  assert.deepEqual(ui.messages(), []);
  await ui.type('filename', 'a.pdf');
  assert.match(ui.text(), /Your last change wasn't saved/);
});

test('only the latest change decides whether the form says it was not saved', async () => {
  const answers = [];
  const ui = await mount('config.tsx', {
    productContext: configContext({ sourceMode: 'base64' }),
    host: (cmd) => {
      if (cmd !== 'submit') return undefined;
      const answer = deferred();
      answers.push(answer);
      return answer.promise;
    },
  });
  await ui.type('filename', 'a');
  await ui.type('filename', 'ab');
  answers[1].reject(Error('lost'));
  await tick();
  answers[0].resolve();
  await tick();
  assert.match(ui.text(), /Your last change wasn't saved/);
  // And the other way round: an older failure after the latest success says nothing.
  await ui.type('filename', 'abc');
  await ui.type('filename', 'abcd');
  answers[3].resolve();
  await tick();
  answers[2].reject(Error('lost'));
  await tick();
  assert.doesNotMatch(ui.text(), /wasn't saved/);
});

test('the required fields are marked as required', async () => {
  const ui = await mount('config.tsx', { productContext: configContext({ sourceMode: 'url' }) });
  const marked = ui
    .all('Label')
    .filter((label) => ui.all('RequiredAsterisk', label).length)
    .map((label) => String(label.props.labelFor).split('-').at(-1)); // UI Kit prefixes ids
  assert.deepEqual(marked, ['sourceMode', 'workItemKey', 'source', 'filename']);
});

test('both screens say when the site has no active subscription', async () => {
  const unlicensed = {
    ...configContext({ sourceMode: 'base64' }, undefined, 'PRODUCTION'),
    license: { active: false },
  };
  const form = await mount('config.tsx', { productContext: unlicensed });
  assert.match(form.text(), /has no active subscription on this site/);
  const admin = await mount('admin.tsx', { productContext: unlicensed, host: egressHost([]) });
  assert.match(admin.text(), /has no active subscription on this site/);
  const licensed = await mount('config.tsx', {
    productContext: { ...unlicensed, license: { active: true } },
  });
  assert.doesNotMatch(licensed.text(), /subscription/);
});

const egress = (domains) => ({
  results: [
    {
      key: 'downloads',
      description: 'x',
      configured: domains.map((domain) => ({ domain, type: ['FETCH_BACKEND_SIDE'] })),
    },
  ],
});

/**
 * A host whose egress list changes with set and deleteDomain, as Forge's does. `paged` answers
 * every read in two pages, the group on the second; `lost` applies a set, then loses its answer;
 * `failGet` fails the reads from the n-th on (1 for all).
 */
function egressHost(initial, { failSet = false, failGet = 0, paged = false, lost = false } = {}) {
  let domains = [...initial];
  let reads = 0;
  const host = (cmd, data) => {
    if (cmd === '__permission__egressGet') {
      if (failGet && ++reads >= failGet) throw Error('bridge');
      if (!paged) return egress(domains);
      return data.nextPageToken === 'p2'
        ? egress(domains)
        : { results: [], lastEvaluatedKey: 'p2' };
    }
    if (cmd === '__permission__egressSet') {
      if (failSet) throw Error('declined');
      domains = data.egresses[0].configured.map((c) => c.domain);
      if (lost) throw Error('answer lost');
      return egress(domains);
    }
    if (cmd === '__permission__egressDeleteDomain') {
      domains = domains.filter((d) => d !== data.domain);
      return undefined;
    }
    return undefined;
  };
  /** Another administrator's change, straight to the host. */
  host.set = (next) => {
    domains = [...next];
  };
  return host;
}
const admin = (host) =>
  mount('admin.tsx', { productContext: { locale: 'en_GB', environmentType: 'DEVELOPMENT' }, host });
/** The page's notices, without its fixed note on exact domains. */
const notices = (ui) => ui.messages().filter((m) => m.appearance !== 'information');
const calls = (ui, cmd) => ui.hostCalls.filter((c) => c.cmd === cmd).map((c) => c.data);

test('the admin page lists the approved domains, or says none are', async () => {
  const empty = await admin(egressHost([]));
  const { header, description } = empty.all('EmptyState')[0].props;
  assert.equal(header, 'No domains approved yet');
  assert.equal(
    description,
    'Flows can attach Base64 files only until one is. Paste a file link above to start.',
  );
  assert.match(empty.text(), /0 of 10 used/);
  assert.deepEqual(calls(empty, '__permission__egressGet'), [{ keys: ['downloads'] }]);
  const some = await admin(egressHost(['b.example.com', 'a.example.com']));
  assert.match(some.text(), /a\.example\.com.*b\.example\.com/);
  assert.match(some.text(), /2 of 10 used/);
  assert.equal(some.all('EmptyState').length, 0);
  assert.deepEqual(some.labels(), [
    'Approve domain',
    'Remove a.example.com',
    'Remove b.example.com',
  ]);
});

test('approving sends the whole list with the new host, as the backend egress type', async () => {
  const ui = await admin(egressHost(['a.example.com']));
  await ui.type('domain', ' Files.Example.com ');
  await ui.press('Approve domain');
  assert.deepEqual(calls(ui, '__permission__egressSet'), [
    {
      egresses: [
        {
          key: 'downloads',
          description: 'Domains Attach File may download files from',
          configured: [
            { domain: 'a.example.com', type: ['FETCH_BACKEND_SIDE'] },
            { domain: 'files.example.com', type: ['FETCH_BACKEND_SIDE'] },
          ],
        },
      ],
    },
  ]);
  assert.match(ui.text(), /Approved files\.example\.com\./);
  assert.deepEqual(
    notices(ui).map((m) => m.appearance),
    ['success'],
  );
  assert.match(ui.text(), /Remove files\.example\.com/);
});

test('a double click approves once', async () => {
  const ui = await admin(egressHost([]));
  await ui.type('domain', 'files.example.com');
  const { node } = ui.button('Approve domain');
  node.props.onClick();
  node.props.onClick();
  await tick();
  assert.equal(calls(ui, '__permission__egressSet').length, 1);
});

test('an invalid or duplicate domain is refused without asking Forge', async () => {
  const ui = await admin(egressHost(['a.example.com']));
  for (const [input, message] of [
    ['not a domain', /Enter a domain such as/],
    ['*.example.com', /Enter a domain such as/],
    ['https://A.example.com/files/x.pdf', /a\.example\.com is already approved/],
  ]) {
    await ui.type('domain', input);
    await ui.press('Approve domain');
    assert.match(ui.text(), message, input);
  }
  assert.deepEqual(calls(ui, '__permission__egressSet'), []);
});

test('a pasted link approves its exact host', async () => {
  const ui = await admin(egressHost([]));
  await ui.type('domain', 'https://www.files.example.com:443/a/b.pdf?x=1');
  await ui.press('Approve domain');
  assert.deepEqual(ui.labels(), ['Approve domain', 'Remove www.files.example.com']);
});

test('a declined approval says so and keeps the list', async () => {
  const ui = await admin(egressHost(['a.example.com'], { failSet: true }));
  await ui.type('domain', 'b.example.com');
  await ui.press('Approve domain');
  assert.deepEqual(notices(ui), [
    { appearance: 'error', title: null, text: "b.example.com wasn't approved. Try again." },
  ]);
  assert.deepEqual(ui.labels(), ['Approve domain', 'Remove a.example.com']);
});

test('removing a domain deletes only it, once', async () => {
  const ui = await admin(egressHost(['a.example.com', 'b.example.com']));
  await ui.pressTwice('Remove a.example.com');
  assert.deepEqual(calls(ui, '__permission__egressDeleteDomain'), [
    { key: 'downloads', domain: 'a.example.com', type: 'FETCH_BACKEND_SIDE' },
  ]);
  assert.match(ui.text(), /Removed a\.example\.com\. Flows can no longer download from it\./);
  assert.deepEqual(ui.labels(), ['Approve domain', 'Remove b.example.com']);
});

test('while a change runs the pressed button loads, not disabled, so it keeps focus; the others wait', async () => {
  for (const [pressing, host] of [
    ['Remove a.example.com', '__permission__egressDeleteDomain'],
    ['Approve domain', '__permission__egressSet'],
  ]) {
    const pending = deferred();
    const base = egressHost(['a.example.com', 'b.example.com']);
    const ui = await admin((cmd, data, n) =>
      cmd === host ? pending.promise.then(() => base(cmd, data, n)) : base(cmd, data, n),
    );
    await ui.type('domain', 'c.example.com');
    await ui.press(pressing);
    const state = Object.fromEntries(
      ui.buttons().map((b) => [b.label, [b.node.type, b.loading, b.disabled]]),
    );
    for (const [label, [type, loading, disabled]] of Object.entries(state)) {
      assert.equal(type, 'LoadingButton', label);
      assert.equal(loading, label === pressing, label);
      assert.equal(disabled, label !== pressing, label);
    }
    pending.resolve();
    await tick();
    assert.ok(
      ui.buttons().every((b) => !b.loading && !b.disabled),
      pressing,
    );
  }
});

test('after a removal, focus moves to the domain field', async () => {
  const ui = await admin(egressHost(['a.example.com']));
  assert.notEqual(field(ui, 'domain').props.autoFocus, true);
  await ui.press('Remove a.example.com');
  assert.equal(field(ui, 'domain').props.autoFocus, true);
});

test('a list Forge answers in pages is read whole, and approving keeps every page', async () => {
  const ui = await admin(egressHost(['a.example.com', 'b.example.com'], { paged: true }));
  assert.deepEqual(ui.labels(), ['Approve domain', 'Remove a.example.com', 'Remove b.example.com']);
  await ui.type('domain', 'c.example.com');
  await ui.press('Approve domain');
  assert.deepEqual(
    calls(ui, '__permission__egressSet')[0].egresses[0].configured.map((c) => c.domain),
    ['a.example.com', 'b.example.com', 'c.example.com'],
  );
});

test("approving keeps another administrator's change made since the page opened", async () => {
  const host = egressHost(['a.example.com']);
  const ui = await admin(host);
  host.set(['a.example.com', 'x.example.com']);
  await ui.type('domain', 'b.example.com');
  await ui.press('Approve domain');
  assert.deepEqual(
    calls(ui, '__permission__egressSet')[0].egresses[0].configured.map((c) => c.domain),
    ['a.example.com', 'b.example.com', 'x.example.com'],
  );
  assert.deepEqual(ui.labels(), [
    'Approve domain',
    'Remove a.example.com',
    'Remove b.example.com',
    'Remove x.example.com',
  ]);
});

test('the notice follows the list read after the change, not the answer', async () => {
  const lost = await admin(egressHost(['a.example.com'], { lost: true }));
  await lost.type('domain', 'b.example.com');
  await lost.press('Approve domain');
  assert.deepEqual(notices(lost), [
    { appearance: 'success', title: null, text: 'Approved b.example.com.' },
  ]);
  // Reads 1 (page), 2 (before the save) succeed; the read after it fails.
  const unread = await admin(egressHost(['a.example.com'], { failGet: 3 }));
  await unread.type('domain', 'b.example.com');
  await unread.press('Approve domain');
  assert.match(unread.text(), /Couldn't confirm whether b\.example\.com was approved/);
});

test("the hint under the field says what Approve will do, or why it can't, as you type", async () => {
  const ui = await admin(egressHost(['a.example.com']));
  assert.deepEqual(errorText(ui), []);
  assert.match(ui.text(), /Paste a file link, or type its domain, such as files\.example\.com\./);
  await ui.type('domain', 'not a domain');
  assert.deepEqual(errorText(ui), [
    'Enter a domain such as example.com, or paste an address on it.',
  ]);
  await ui.type('domain', 'https://www.files.example.com/a.pdf');
  assert.deepEqual(errorText(ui), []);
  assert.match(
    ui.text(),
    /Will approve www\.files\.example\.com only\. files\.example\.com is a different domain: approve it too if links use it\./,
  );
  await ui.type('domain', 'b.example.com');
  assert.match(ui.text(), /Will approve b\.example\.com only\./);
  assert.doesNotMatch(ui.text(), /is a different domain/);
  await ui.type('domain', 'not a domain');
  await ui.press('Approve domain');
  assert.deepEqual(notices(ui), [
    {
      appearance: 'error',
      title: null,
      text: 'Enter a domain such as example.com, or paste an address on it.',
    },
  ]);
  assert.deepEqual(calls(ui, '__permission__egressSet'), []);
  // Editing the field clears the refusal: the hint takes over.
  await ui.type('domain', 'b.example.com');
  assert.deepEqual(notices(ui), []);
});

test('the page explains exact domains, and at ten it refuses another until one is removed', async () => {
  const ten = Array.from({ length: 10 }, (_, i) => `d${i}.example.com`);
  const ui = await admin(egressHost(ten));
  assert.match(ui.text(), /www\.example\.com and example\.com are different domains/);
  assert.match(ui.text(), /10 of 10 used/);
  assert.deepEqual(errorText(ui), ['You can approve up to 10 domains. Remove one first.']);
  assert.equal(ui.button('Approve domain').disabled, true);
  await ui.press('Remove d0.example.com');
  assert.match(ui.text(), /9 of 10 used/);
  assert.equal(ui.button('Approve domain').disabled, false);
});

test('an unreadable list says so instead of showing an empty one', async () => {
  const ui = await admin(egressHost([], { failGet: 1 }));
  assert.deepEqual(ui.messages(), [
    {
      appearance: 'error',
      title: "Couldn't read the approved domains",
      text: 'Reload the page to try again.',
    },
  ]);
  assert.equal(ui.all('EmptyState').length, 0);
  assert.doesNotMatch(ui.text(), /No domains approved/);
});
