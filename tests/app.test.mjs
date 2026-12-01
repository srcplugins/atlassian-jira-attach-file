// The real src/app.tsx through the real @forge/react reconciler against a fake host bridge: what
// the screen shows for each answer. Add a test here for every state a resource can show (loading,
// each refusal, each failure, a late or repeated answer) and every write button (pressTwice).
import './support/typescript-loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { deferred, mount, ok, refused, tick } from './support/ui-render.mjs';

const project = { projectId: '10000', projectKey: 'TEST', name: 'Test' };

test('the page loads nothing until asked, then names the project the user can read', async () => {
  const ui = await mount('app.tsx', { answer: () => ok(project) });
  assert.match(ui.text(), /Ready\./);
  assert.equal(ui.count('load'), 0);
  await ui.press('Check space access');
  assert.deepEqual(ui.invokes, [{ name: 'load', payload: undefined }]);
  assert.match(ui.text(), /You can read TEST\./);
});

test('the button shows loading while the check runs, and stops when it ends', async () => {
  const answer = deferred();
  const ui = await mount('app.tsx', { answer: () => answer.promise });
  await ui.press('Check space access');
  assert.equal(ui.button('Check space access').loading, true);
  answer.resolve(ok(project));
  await tick();
  assert.match(ui.text(), /You can read TEST\./);
  assert.equal(ui.button('Check space access').loading, false);
});

test("a refusal shows the resolver's public message; anything else a fixed one", async () => {
  const refusal = await mount('app.tsx', {
    answer: () => refused('Factory Probe has no active subscription on this site.'),
  });
  await refusal.press('Check space access');
  assert.match(refusal.text(), /has no active subscription on this site\./);

  const failure = await mount('app.tsx', {
    answer: () => {
      throw Error('socket hang up');
    },
  });
  await failure.press('Check space access');
  assert.match(failure.text(), /Connection failed\. Try again\./);
  assert.doesNotMatch(failure.text(), /socket/);
});
