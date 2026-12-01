// The deployed entry point, src/index.ts, with the real @forge/resolver dispatch and the real
// @forge/api over a fake Forge runtime. It pins what the other tests cannot, because they inject
// `appContext` and the SDK double: that each manifest handler exists, that the license checked is
// the one Forge reports for the invocation, and that the read leaves as the user with the exact
// path. Keep it when the plugin grows: add each new handler and resolver here.
import './support/typescript-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { licenseStates } from './support/license-states.mjs';
import { runtime } from './support/forge-entry.mjs';

const manifest = parse(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8'));
const licensed = { environmentType: 'PRODUCTION', license: { active: true } };
const refusal = /has no active subscription on this site/;
const project = {
  id: '10000',
  key: 'TEST',
  name: 'Test',
  projectTypeKey: 'software',
  style: 'classic',
};
// What Forge hands the function for the UI's `invoke('load')` on project 10000.
const invocation = {
  call: { functionKey: 'load' },
  context: { extension: { type: 'jira:projectPage', project: { id: '10000' } } },
};
const signedIn = { principal: { accountId: 'synthetic-user' } };

// The runtime exists before the module loads, as in Forge.
runtime(licensed);
const entry = await import('../src/index.ts');

test('every manifest function names an export of src/index.ts', () => {
  for (const fn of manifest.modules.function) {
    const [file, name] = fn.handler.split('.');
    assert.equal(file, 'index', fn.key);
    assert.equal(typeof entry[name], 'function', `src/index.ts exports no ${name}`);
  }
});

test('the resolver reads the project as the user, under the license Forge reports', async () => {
  for (const [state, app, allowed] of licenseStates) {
    const requests = runtime(app, { body: project });
    const result = await entry.handler(structuredClone(invocation), signedIn);
    if (allowed) {
      assert.deepEqual(result, {
        ok: true,
        value: { projectId: '10000', projectKey: 'TEST', name: 'Test' },
      });
      assert.deepEqual(requests, [
        { provider: 'user', remote: 'jira', path: '/rest/api/3/project/10000', method: 'GET' },
      ]);
    } else {
      assert.equal(result.ok, false, state);
      assert.match(result.error, refusal, state);
      assert.deepEqual(requests, [], state);
    }
  }
});

test('the Rovo action reads the named project as the user, under the license Forge reports', async () => {
  for (const [state, app, allowed] of licenseStates) {
    const requests = runtime(app, { body: project });
    const result = await entry.rovoRead({ projectKey: 'TEST' }, signedIn);
    assert.equal(result.ok, allowed, state);
    assert.deepEqual(
      requests.map((r) => `${r.provider} ${r.path}`),
      allowed ? ['user /rest/api/3/project/TEST'] : [],
      state,
    );
  }
});
