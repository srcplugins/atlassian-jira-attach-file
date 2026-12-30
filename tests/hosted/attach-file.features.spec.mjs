// Hosted journeys for Attach File. They run the action the way customers do: the acceptance flow
// "srcplugins acceptance: attach-file webhook" (an Automation incoming webhook whose one step is
// Attach file to work item, prepared once on the acceptance site; its URL and secret are in
// .local/attach-file-webhook.json) receives {key, mode, source, name, type} and attaches to a
// marked work item in the app's fixture space (or, for AF-09 to AF-12, a space of another type) as
// the flow's connection user. Bytes are compared by checksum through
// Jira's own content endpoint; every attachment is removed afterwards.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  test,
  expect,
  site,
  installation,
  registerProfile,
} from '@srcplugins/atlassian-forge-test-framework/jira';
import { fixtureProject, markers, siteFor } from '@srcplugins/atlassian-forge-test-framework/core';

test.use({ fixtureApp: 'attach-file' });

// The other supported space types run in Fixed Timezone Field's marked spaces of those types
// (its prepare-spaces.mjs keeps them; forge-test.mjs names them in leaseUses so the two apps'
// runs take turns). Only disposable, property-marked work items are written there.
const spaces = {
  'fixed-timezone-team': {
    id: 'AF-09',
    label: 'team-managed Software',
    style: 'next-gen',
    type: 'software',
  },
  'fixed-timezone-business': {
    id: 'AF-10',
    label: 'company-managed Business',
    style: 'classic',
    type: 'business',
  },
  'fixed-timezone-business-team': {
    id: 'AF-11',
    label: 'team-managed Business',
    style: 'next-gen',
    type: 'business',
  },
  'fixed-timezone-service': {
    id: 'AF-12',
    label: 'company-managed service',
    style: 'classic',
    type: 'service_desk',
    // A customer request of this type, so the customer portal can show it.
    request: 'Submit a request or incident',
  },
};

/** Sets the work item's request type and returns its customer portal page. */
async function asRequest(request, owned, id, key, name) {
  const read = async (path) => {
    const response = await request.get(`${site()}/rest/servicedeskapi${path}`);
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const desk = await read(`/servicedesk/projectKey:${owned.project.key}`);
  const type = (await read(`/servicedesk/${desk.id}/requesttype`)).values.find(
    (t) => t.name === name,
  );
  const field = (await owned.api('/field')).find(
    (f) => f.schema?.custom === 'com.atlassian.servicedesk:vp-origin',
  );
  const put = await request.put(`${site()}/rest/api/3/issue/${id}`, {
    data: { fields: { [field.id]: String(type.id) } },
  });
  expect(put.status()).toBe(204);
  return `${site()}/servicedesk/customer/portal/${type.portalId}/${key}`;
}
for (const [fixture, space] of Object.entries(spaces))
  registerProfile(fixture, {
    project: () => fixtureProject(fixture),
    marker: () => markers.browserProject(fixture),
    allow: ({ app, host }) => {
      if (app !== 'attach-file' || host !== siteFor('primary'))
        throw Error(`Attach File uses the ${space.label} space only on the primary site`);
    },
    missing: `Marked ${space.label} space required: Fixed Timezone Field's tests/hosted/prepare-spaces.mjs prepares it.`,
    style: space.style,
    type: space.type,
  });
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
// On a domain the acceptance site approved in Attach File's settings.
const approvedUrl = 'https://raw.githubusercontent.com/github/gitignore/main/Node.gitignore';
// About 8.8 MB on the same domain: near the 10 MB cap, at the function's 256 MB of memory.
const largeUrl =
  'https://raw.githubusercontent.com/datasets/airport-codes/main/data/airport-codes.csv';

function webhook() {
  try {
    return JSON.parse(readFileSync('.local/attach-file-webhook.json', 'utf8'));
  } catch {
    throw Error(
      'No .local/attach-file-webhook.json: prepare the acceptance flow (incoming webhook → Attach file) and save its URL and secret there.',
    );
  }
}

async function run(request, body) {
  const hook = webhook();
  const response = await request.post(hook.url, {
    headers: { 'X-Automation-Webhook-Token': hook.secret, 'Content-Type': 'application/json' },
    data: body,
    timeout: 60_000,
  });
  expect(response.status()).toBe(200);
}

/** The work item's attachment named `name`, once the flow has added it. */
async function attachment(api, key, name, timeout = 60_000) {
  /** @type {{ id: string, size: number, filename: string } | undefined} */
  let found;
  await expect
    .poll(
      async () => {
        const issue = await api(`/issue/${key}?fields=attachment`);
        found = issue.fields.attachment.find(
          (/** @type {{ filename: string }} */ a) => a.filename === name,
        );
        return Boolean(found);
      },
      { timeout, intervals: [2000] },
    )
    .toBe(true);
  if (!found) throw Error(`No attachment ${name}`);
  return found;
}

async function content(request, id) {
  const response = await request.get(`${site()}/rest/api/3/attachment/content/${id}`, {
    timeout: 60_000,
  });
  expect(response.ok()).toBe(true);
  return Buffer.from(await response.body());
}

async function workItem(owned, summary) {
  const { id } = await owned.issue(summary);
  return (await owned.api(`/issue/${id}?fields=summary`)).key;
}

test('AF-01 and AF-02: Base64 and an approved URL attach the same bytes', async ({
  owned,
  request,
}) => {
  test.setTimeout(300_000);
  const key = await workItem(owned, 'Attach File AF-01 AF-02');
  const created = [];
  try {
    const file = randomBytes(300_000);
    const base64Name = `af01 "base64" ${Date.now()}.bin`;
    await run(request, {
      key,
      mode: 'base64',
      source: file.toString('base64'),
      name: base64Name,
      type: 'application/octet-stream',
    });
    const stored = base64Name.replace(/"/g, '_');
    const first = await attachment(owned.api, key, stored);
    created.push(first.id);
    expect(first.size).toBe(file.length);
    expect(sha(await content(request, first.id))).toBe(sha(file));

    const expected = Buffer.from(await (await request.get(approvedUrl)).body());
    const urlName = `af02-${Date.now()}.txt`;
    await run(request, {
      key,
      mode: 'url',
      source: approvedUrl,
      name: urlName,
      type: 'text/plain',
    });
    const second = await attachment(owned.api, key, urlName);
    created.push(second.id);
    expect(sha(await content(request, second.id))).toBe(sha(expected));
  } finally {
    for (const id of created) await owned.api(`/attachment/${id}`, 'DELETE');
  }
});

test('AF-07: a file of about 9 MB from an approved URL attaches whole', async ({
  owned,
  request,
}) => {
  test.setTimeout(300_000);
  const key = await workItem(owned, 'Attach File AF-07');
  const created = [];
  try {
    const expected = Buffer.from(await (await request.get(largeUrl, { timeout: 60_000 })).body());
    expect(expected.length).toBeGreaterThan(8_000_000);
    expect(expected.length).toBeLessThanOrEqual(10 * 1024 * 1024);
    const name = `af07-${Date.now()}.csv`;
    await run(request, { key, mode: 'url', source: largeUrl, name, type: 'text/csv' });
    const found = await attachment(owned.api, key, name, 120_000);
    created.push(found.id);
    expect(found.size).toBe(expected.length);
    expect(sha(await content(request, found.id))).toBe(sha(expected));
  } finally {
    for (const id of created) await owned.api(`/attachment/${id}`, 'DELETE');
  }
});

test('AF-03: a URL on a domain nobody approved attaches nothing', async ({ owned, request }) => {
  test.setTimeout(300_000);
  const key = await workItem(owned, 'Attach File AF-03');
  const created = [];
  try {
    const refusedName = `af03-refused-${Date.now()}.html`;
    await run(request, {
      key,
      mode: 'url',
      source: 'https://example.com/',
      name: refusedName,
      type: '',
    });
    // A later run on the same work item proves the flow ran; the refused file must not be there.
    const markerName = `af03-marker-${Date.now()}.txt`;
    await run(request, {
      key,
      mode: 'base64',
      source: Buffer.from('marker').toString('base64'),
      name: markerName,
      type: 'text/plain',
    });
    created.push((await attachment(owned.api, key, markerName)).id);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    const issue = await owned.api(`/issue/${key}?fields=attachment`);
    for (const a of issue.fields.attachment) if (a.filename !== markerName) created.push(a.id);
    expect(issue.fields.attachment.map((a) => a.filename)).not.toContain(refusedName);
  } finally {
    for (const id of created) await owned.api(`/attachment/${id}`, 'DELETE');
  }
});

for (const [fixture, space] of Object.entries(spaces))
  test.describe(space.label, () => {
    test.use({ fixtureProfile: fixture });
    test(`${space.id}: in a ${space.label} space a Base64 file attaches the same bytes${space.request ? ', and the customer portal leaves it out' : ''}`, async ({
      owned,
      request,
      page,
    }) => {
      test.setTimeout(300_000);
      const typeName = space.request ?? 'Task';
      const type = owned.project.issueTypes.find((t) => t.name === typeName && !t.subtask);
      // Property-marked: a team-managed space's Task layout may have no Labels field.
      const { id } = await owned.propertyIssue(`Attach File ${space.id}`, 'Attach File', type.id);
      const { key } = await owned.api(`/issue/${id}?fields=summary`);
      const portal = space.request ? await asRequest(request, owned, id, key, space.request) : null;
      const created = [];
      try {
        const file = randomBytes(50_000);
        const name = `${space.id.toLowerCase()}-${Date.now()}.bin`;
        await run(request, {
          key,
          mode: 'base64',
          source: file.toString('base64'),
          name,
          type: '',
        });
        const found = await attachment(owned.api, key, name);
        created.push(found.id);
        expect(found.size).toBe(file.length);
        expect(sha(await content(request, found.id))).toBe(sha(file));
        if (portal) {
          // The request's own portal page, seen by its reporter (the API account, also the
          // connection user): the request shows, the attachment doesn't (measured 2026-12-02).
          await page.goto(portal);
          await expect(page.getByRole('heading', { name: `Attach File ${space.id}` })).toBeVisible({
            timeout: 60_000,
          });
          await expect(page.getByText('Activity', { exact: true })).toBeVisible();
          await page.waitForTimeout(5_000);
          await expect(page.getByText(name)).toHaveCount(0);
        }
      } finally {
        for (const attachmentId of created)
          await owned.api(`/attachment/${attachmentId}`, 'DELETE');
      }
    });
  });

test('AF-06: the settings page lists the approved download domains', async ({ page }) => {
  test.setTimeout(180_000);
  const t = installation('attach-file');
  await page.goto(`${site()}/jira/settings/apps/${t.appId}/${t.environmentId}`);
  await expect(page.getByRole('heading', { name: 'Approved download domains' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(
    page.getByRole('button', { name: 'Remove raw.githubusercontent.com', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve domain', exact: true })).toBeEnabled();
});

/**
 * Types into the emptied domain field as an administrator does, and checks the field kept every
 * key and the focus. Typed once, with a 40 ms key delay on a page slowed 30 times: when the field
 * had a `value`, it lost letters there in every try.
 */
async function typeFast(page, input, text) {
  await input.click();
  await expect(input).toHaveValue('');
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setCPUThrottlingRate', { rate: 30 });
  try {
    // On a slowed page a slower machine needs longer than one action's usual limit for every key.
    await input.pressSequentially(text, { delay: 40, timeout: 90_000 });
  } finally {
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await devtools.detach();
  }
  // Read once the last key's round trip has settled: right after typing, a late write isn't in yet.
  await page.waitForTimeout(500);
  expect(await input.inputValue(), 'the field holds every key typed').toBe(text);
  await expect(input).toBeFocused();
}

test('AF-08: an administrator types a domain fast, approves exactly it and removes it again', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const t = installation('attach-file');
  // A host nobody serves: approving it reaches nothing, and it is removed below.
  const domain = `af08-${Date.now()}.srcplugins-acceptance.example`;
  await page.goto(`${site()}/jira/settings/apps/${t.appId}/${t.environmentId}`);
  const input = page.getByLabel('Domain to approve', { exact: true });
  const remove = page.getByRole('button', { name: `Remove ${domain}`, exact: true });
  await expect(input).toBeVisible({ timeout: 60_000 });
  try {
    await typeFast(page, input, domain);
    await expect(page.getByText(`Will approve ${domain} only.`, { exact: false })).toBeVisible();
    const approve = page.getByRole('button', { name: 'Approve domain', exact: true });
    // Atlassian's own confirmation, which names the domain it will open. Declined once: the text
    // stays, and the next press asks for the same domain.
    const prompt = page.getByRole('dialog');
    await approve.click();
    await expect(prompt.getByText(domain, { exact: false }).first()).toBeVisible();
    await expect(input).toHaveValue(domain);
    await prompt.getByRole('button', { name: 'Decline', exact: true }).click();
    await expect(
      page.getByText(`${domain} wasn't approved. Try again.`, { exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(input).toHaveValue(domain);
    await approve.click();
    await expect(prompt.getByText(domain, { exact: false }).first()).toBeVisible();
    await prompt.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText(`Approved ${domain}.`, { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(remove).toBeVisible();
    await expect(input).toHaveValue('');
    await remove.click();
    await expect(
      page.getByText(`Removed ${domain}. Flows can no longer download from it.`, { exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(remove).toBeHidden();
    await expect(input).toBeFocused();
    await expect(
      page.getByRole('button', { name: 'Remove raw.githubusercontent.com', exact: true }),
    ).toBeVisible();
  } finally {
    // Read the page afresh, so a domain approved but not shown is still found and removed, and
    // prove it is gone: the site's one group holds ten domains, AF-02's and AF-07's among them.
    const settings = `${site()}/jira/settings/apps/${t.appId}/${t.environmentId}`;
    await page.goto(settings);
    // The domains table renders after the field: wait for it before looking.
    await expect(page.getByRole('table')).toBeVisible({ timeout: 60_000 });
    if (await remove.isVisible()) {
      await remove.click();
      await expect(remove).toBeHidden({ timeout: 30_000 });
    }
    await page.goto(settings);
    await expect(page.getByRole('table')).toBeVisible({ timeout: 60_000 });
    await expect(remove).toHaveCount(0);
  }
});
