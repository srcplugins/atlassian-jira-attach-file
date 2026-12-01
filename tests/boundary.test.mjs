import './support/typescript-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forgeContract } from './support/forge-contract.mjs';
import { assertResolversCalled } from './support/contracts.mjs';
const { registerResolvers: register } = await import('../src/resolvers.ts');
// A development installation without a license object; tests/license.test.mjs covers every state.
const development = { environmentType: 'DEVELOPMENT' };
const registerResolvers = (sdk) => register({ ...sdk, appContext: () => development });

const context = { accountId: 'synthetic-user', extension: { project: { id: '10000' } } };
const project = {
  id: '10000',
  key: 'TEST',
  name: 'Test',
  projectTypeKey: 'software',
  style: 'classic',
};

test('the real handler makes one exact asUser read and returns the envelope', async () => {
  const sdk = forgeContract({ body: project });
  const handlers = registerResolvers(sdk);
  assert.deepEqual(Object.keys(handlers), ['load']);
  assert.deepEqual(await handlers.load({ context, payload: {} }), {
    ok: true,
    value: { projectId: '10000', projectKey: 'TEST', name: 'Test' },
  });
  assert.deepEqual(sdk.calls, [
    {
      actor: 'asUser',
      path: '/rest/api/3/project/10000',
      method: 'GET',
      headers: { Accept: 'application/json' },
    },
  ]);
});

test('invalid requests fail before any SDK call', async () => {
  for (const request of [
    null,
    {},
    { context, payload: null },
    { context, payload: { projectId: '2' } },
  ]) {
    const sdk = forgeContract();
    assert.equal((await registerResolvers(sdk).load(request)).ok, false);
    assert.equal(sdk.calls.length, 0);
  }
});

test('denied, malformed and unsupported responses fail at once; outages are read three times', async () => {
  for (const response of [
    { status: 403 },
    { status: 503 },
    { invalidJson: true },
    Error('PRIVATE'),
    { body: { ...project, id: '2', key: 'OTHER' } },
    { body: { ...project, style: 'next-gen' } },
  ]) {
    const outage = response instanceof Error || response.status === 503;
    const sdk = forgeContract(response, response, response);
    const result = await registerResolvers(sdk).load({ context });
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.error, /PRIVATE/);
    assert.equal(sdk.calls.length, outage ? 3 : 1);
  }
});

test('the UI calls every registered resolver', () => {
  assertResolversCalled(Object.keys(registerResolvers(forgeContract())), [
    readFileSync(new URL('../src/app.tsx', import.meta.url), 'utf8'),
  ]);
});
