// The deployed entry point, src/index.ts, with the real @forge/api over a fake Forge runtime. It
// pins what the other tests cannot, because they inject `appContext` and the SDK double: that each
// manifest handler exists, that the license checked is the one Forge reports for the invocation,
// and that the upload leaves as the user (the flow's connection user) with the exact path.
import './support/typescript-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { licenseStates } from './support/license-states.mjs';
import { runtime } from './support/forge-entry.mjs';

const manifest = parse(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8'));
const licensed = { environmentType: 'PRODUCTION', license: { active: true } };
// What Automation hands the function: the action's inputs by key, plus its own context.
const invocation = {
  workItemKey: 'ABC-12',
  sourceMode: 'base64',
  source: Buffer.from('hello').toString('base64'),
  filename: 'hello.txt',
  mimeType: '',
  context: { cloudId: 'synthetic' },
  contextToken: 'opaque',
};

runtime(licensed);
const entry = await import('../src/index.ts');

test('every manifest function names an export of src/index.ts, and the action names a function', () => {
  for (const fn of manifest.modules.function) {
    const [file, name] = fn.handler.split('.');
    assert.equal(file, 'index', fn.key);
    assert.equal(typeof entry[name], 'function', `src/index.ts exports no ${name}`);
  }
  const functions = manifest.modules.function.map((f) => f.key);
  for (const action of manifest.modules.action) assert.ok(functions.includes(action.function));
  assert.deepEqual(manifest.modules['automation:actionProvider'][0].actions, [
    'attach-file-action',
  ]);
});

test('the action uploads as the user, under the license Forge reports', async () => {
  for (const [state, app, allowed] of licenseStates) {
    const requests = runtime(app, { status: 200, body: [{ id: '1' }] });
    const result = await entry.attach(structuredClone(invocation));
    if (allowed) {
      assert.equal(result, undefined, state);
      assert.deepEqual(requests, [
        {
          provider: 'user',
          remote: 'jira',
          path: '/rest/api/3/issue/ABC-12/attachments',
          method: 'POST',
        },
      ]);
    } else {
      assert.match(result.errors[0].message, /has no active subscription on this site/, state);
      assert.deepEqual(requests, [], state);
    }
  }
});

test("the action's inputs are the ones the config form sends", () => {
  const source = readFileSync(new URL('../src/config.tsx', import.meta.url), 'utf8');
  const inputs = Object.keys(manifest.modules.action[0].inputs);
  assert.deepEqual(inputs, ['workItemKey', 'sourceMode', 'source', 'filename', 'mimeType']);
  for (const name of inputs) assert.match(source, new RegExp(`['"]${name}['"]`), name);
});
