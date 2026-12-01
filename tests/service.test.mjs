import './support/typescript-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createService } = await import('../src/service.ts');

const unreachable = {
  project: () => {
    throw Error('Jira must not be called');
  },
};
const context = { accountId: 'synthetic-user', extension: { project: { id: '10000' } } };

test('rejects missing context, custom payload and malformed keys before any Jira request', async () => {
  const service = createService({ jira: unreachable });
  await assert.rejects(service.load({}), /Open this app/);
  await assert.rejects(service.load(context, { projectId: '2' }), /custom inputs/);
  await assert.rejects(service.review('test'), /uppercase space key/);
});

test('accepts only the requested company-managed software space', async () => {
  const project = {
    id: '10000',
    key: 'TEST',
    name: 'Test',
    projectTypeKey: 'software',
    style: 'classic',
  };
  const service = (body) => createService({ jira: { project: async () => body } });
  assert.deepEqual(await service(project).load(context), {
    projectId: '10000',
    projectKey: 'TEST',
    name: 'Test',
  });
  assert.equal((await service(project).review('TEST')).projectId, '10000');
  await assert.rejects(
    service({ ...project, id: '2', key: 'OTHER' }).load(context),
    /does not match/,
  );
  await assert.rejects(service({ ...project, style: 'next-gen' }).load(context), /Company-managed/);
});
