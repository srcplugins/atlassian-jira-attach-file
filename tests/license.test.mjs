import './support/typescript-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { forgeContract } from './support/forge-contract.mjs';
import { licenseStates } from './support/license-states.mjs';
const { registerResolvers } = await import('../src/resolvers.ts');
const { createRovoAction } = await import('../src/rovo.ts');

const project = {
  id: '10000',
  key: 'TEST',
  name: 'Test',
  projectTypeKey: 'software',
  style: 'classic',
};
const context = { accountId: 'synthetic-user', extension: { project: { id: '10000' } } };
const refusal = /has no active subscription on this site\. A site administrator can subscribe/;

// Every entry point checks the license before it reads anything.
const entryPoints = {
  load: (sdk, appContext) =>
    registerResolvers({ ...sdk, appContext }).load({ context, payload: {} }),
  rovoRead: (sdk, appContext) =>
    createRovoAction({ ...sdk, appContext })(
      { projectKey: 'TEST' },
      { principal: { accountId: 'trusted' } },
    ),
};

for (const [name, call] of Object.entries(entryPoints))
  test(`${name} runs only for a licensed installation`, async () => {
    for (const [state, app, allowed] of licenseStates) {
      const sdk = forgeContract({ body: project });
      const result = await call(sdk, () => structuredClone(app));
      if (allowed) assert.equal(result.ok, true, state);
      else {
        assert.equal(result.ok, false, state);
        assert.match(result.error, refusal, state);
        assert.equal(sdk.calls.length, 0, state);
      }
    }
  });
