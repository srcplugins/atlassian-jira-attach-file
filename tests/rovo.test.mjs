import './support/typescript-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { forgeContract } from './support/forge-contract.mjs';
import { assertRovoReadContract } from './support/contracts.mjs';
const { createRovoAction: create } = await import('../src/rovo.ts');
// A development installation without a license object; tests/license.test.mjs covers every state.
const development = { environmentType: 'DEVELOPMENT' };
const createRovoAction = (sdk) => create({ ...sdk, appContext: () => development });

test('Rovo read meets the shared identity, validation and redaction contract', () =>
  assertRovoReadContract(createRovoAction, { projectKey: 'TEST' }));

test('Rovo read looks up exactly the named space as the invoking user', async () => {
  const project = {
    id: '10000',
    key: 'TEST',
    name: 'Test',
    projectTypeKey: 'software',
    style: 'classic',
  };
  const sdk = forgeContract({ body: project });
  const result = await createRovoAction(sdk)(
    { projectKey: 'TEST' },
    { principal: { accountId: 'trusted' } },
  );
  assert.equal(result.ok, true);
  assert.equal(result.value.projectKey, 'TEST');
  assert.deepEqual(sdk.calls, [
    {
      actor: 'asUser',
      path: '/rest/api/3/project/TEST',
      method: 'GET',
      headers: { Accept: 'application/json' },
    },
  ]);
});
