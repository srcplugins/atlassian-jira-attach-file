// Prepares the acceptance flow the hosted journeys call, on the site under test:
//   ATTACH_FILE_FLOW_PREPARE=1 node tests/hosted/prepare-flow.mjs
// "srcplugins acceptance: attach-file webhook" is a global Automation flow: an incoming webhook
// whose one step is Attach file to work item, filled from the webhook's data, through the app's
// connection as the API account. It is created through Automation's REST API with a new webhook
// token (the intent journaled first; a journal left before `verified` stops a rerun until
// inspected), and its URL, which holds a site-wide segment the API doesn't return, is read once
// from the trigger's panel in the flow builder. URL and token are saved in
// .local/attach-file-webhook.json (mode 0600), the previous file kept beside it. A flow of that
// name without the marker stops the run; no other flow is read or changed. It then checks that
// the app's settings list the download domain the journeys use, and approves it there (with
// Atlassian's own confirmation) when a new installation doesn't.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { activeTarget, isMarker, markers } from '@srcplugins/atlassian-forge-test-framework/core';
import {
  client,
  installation,
  tokenRequest,
} from '@srcplugins/atlassian-forge-test-framework/jira';

assert.equal(process.env.ATTACH_FILE_FLOW_PREPARE, '1', 'Explicit fixture preparation required');
const NAME = 'srcplugins acceptance: attach-file webhook';
const FILE = '.local/attach-file-webhook.json';
const target = activeTarget();
const marker = markers.acceptance('attach-file', "the hosted journeys' webhook flow");
const journal = `${target.directory}/attach-file-flow.json`;
const save = (data) =>
  writeFileSync(journal, JSON.stringify({ site: target.host, ...data }), { mode: 0o600 });
/** @type {import('@playwright/test').Browser | undefined} */
let browser;
// The download domain AF-02 and AF-07 use; AF-06 expects it listed.
const DOMAIN = 'raw.githubusercontent.com';

/** A page signed in as the administrator. */
async function adminPage() {
  browser ??= await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ storageState: target.auth });
  return context.newPage();
}

/** Approves DOMAIN in the app's settings unless it is listed there already. */
async function approveDomain() {
  const t = installation('attach-file');
  const page = await adminPage();
  await page.goto(`${target.site}/jira/settings/apps/${t.appId}/${t.environmentId}`);
  // The domains table renders after the field: wait for both before looking.
  const input = page.getByRole('textbox', { name: 'Domain to approve', exact: true });
  await input.waitFor({ timeout: 60_000 });
  await page
    .getByRole('table')
    .or(page.getByText('No domains approved yet', { exact: true }))
    .first()
    .waitFor({ timeout: 60_000 });
  const listed = page.getByRole('button', { name: `Remove ${DOMAIN}`, exact: true });
  if (await listed.isVisible()) return console.log(`${DOMAIN}: approved`);
  await input.fill(DOMAIN);
  await page.getByRole('button', { name: 'Approve domain', exact: true }).click();
  // Atlassian's own confirmation.
  await page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByText(`Approved ${DOMAIN}.`, { exact: true }).waitFor({ timeout: 30_000 });
  await listed.waitFor({ timeout: 30_000 });
  console.log(`${DOMAIN}: approved now`);
}

/** The flow's webhook URL, from the trigger's panel in the flow builder. */
async function webhookUrl(uuid) {
  const page = await adminPage();
  await page.goto(`${target.site}/jira/settings/automation#/rule/${uuid}`);
  await page
    .getByRole('button', { name: /^Incoming webhook/ })
    .first()
    .click({ timeout: 60_000 });
  const pattern = new RegExp(`https://[^\\s"]+/automation/webhooks/[^\\s"]+/${uuid}`);
  for (let i = 0; i < 30; i++) {
    const url = (await page.locator('body').innerText()).match(pattern)?.[0];
    if (url) return url;
    for (const input of await page.locator('input').all()) {
      const value = (await input.inputValue().catch(() => '')).match(pattern)?.[0];
      if (value) return value;
    }
    await page.waitForTimeout(1000);
  }
  throw Error("The webhook URL wasn't found in the trigger's panel");
}

const request = await tokenRequest();
const api = client(request);
try {
  const me = await api('/myself');
  const tenant = await (await request.get(`${target.site}/_edge/tenant_info`)).json();
  const base = `https://api.atlassian.com/automation/public/jira/${tenant.cloudId}/rest/v1`;
  const call = async (path, method = 'GET', data) => {
    const response = await request.fetch(`${base}${path}`, {
      method,
      ...(data === undefined ? {} : { data }),
      timeout: 30_000,
      maxRedirects: 0,
    });
    // Automation's error names the invalid field; it never echoes the webhook token.
    if (!response.ok())
      throw Error(
        `Automation ${method} ${path} failed (HTTP ${response.status()}): ${(await response.text()).slice(0, 300)}`,
      );
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  };
  const ours = async () => {
    const named = [];
    let cursor;
    for (let page = 0; page < 50; page++) {
      const found = await call('/rule/summary', 'POST', {
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      named.push(...found.data.filter((r) => r.name === NAME));
      const next = found.links?.next;
      if (!next) break;
      cursor = new URL(next, 'https://automation.invalid').searchParams.get('cursor');
    }
    const rules = [];
    for (const summary of named) {
      const { rule } = await call(`/rule/${summary.uuid}`);
      assert.ok(
        isMarker(rule.description, marker),
        `A flow named "${NAME}" has no marker; inspect it`,
      );
      rules.push(rule);
    }
    assert.ok(rules.length <= 1, `More than one "${NAME}" flow; inspect them`);
    return rules[0] ?? null;
  };

  const left = existsSync(journal) ? JSON.parse(readFileSync(journal, 'utf8')) : null;
  if (left && left.site === target.host && left.status !== 'verified')
    throw Error(`Unresolved flow preparation ${journal}; inspect before retry`);
  let flow = await ours();
  let token;
  if (!flow) {
    const t = installation('attach-file');
    const ari = `ari:cloud:ecosystem::extension/${t.appId}/${t.environmentId}/static/attach-file-action`;
    const connection = randomUUID();
    token = randomBytes(24).toString('hex');
    mkdirSync(target.directory, { recursive: true });
    save({ status: 'creating' });
    await call('/rule', 'POST', {
      rule: {
        name: NAME,
        description: marker,
        // Automation requires a user actor for an incoming webhook: the API account.
        actor: { type: 'ACCOUNT_ID', actor: me.accountId },
        authorAccountId: me.accountId,
        state: 'ENABLED',
        canOtherRuleTrigger: false,
        notifyOnError: 'FIRSTERROR',
        trigger: {
          component: 'TRIGGER',
          schemaVersion: 1,
          type: 'jira.incoming.webhook',
          value: { webhookToken: token, searchOrProvide: 'none', jql: null },
          conditions: [],
        },
        components: [
          {
            component: 'ACTION',
            schemaVersion: 1,
            type: `integration:${ari}`,
            value: {
              id: ari,
              extensionId: { value: `integration:${ari}` },
              actionType: ari,
              params: {
                workItemKey: '{{webhookData.key}}',
                sourceMode: '{{webhookData.mode}}',
                source: '{{webhookData.source}}',
                filename: '{{webhookData.name}}',
                mimeType: '{{webhookData.type}}',
              },
            },
            connectionId: connection,
            conditions: [],
            children: [],
          },
        ],
        ruleScopeARIs: [`ari:cloud:jira::site/${tenant.cloudId}`],
        labels: [],
        writeAccessType: 'OWNER_ONLY',
        collaborators: [],
      },
      connections: [
        {
          id: connection,
          accountId: me.accountId,
          connectionTargetKey: `integration::app::${t.appId}`,
          targetConfigJson: '',
          authType: 'ASAP',
        },
      ],
    });
    flow = await ours();
    assert.ok(flow, 'The created flow was not found; inspect Automation');
    save({ status: 'created', uuid: flow.uuid });
  } else {
    const saved = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
    assert.ok(
      saved.url?.endsWith(`/${flow.uuid}`),
      `The flow exists but ${FILE} isn't for it; its token can't be read back. Inspect the flow.`,
    );
    token = saved.secret;
  }
  assert.equal(flow.state, 'ENABLED', 'The flow is not enabled; inspect it');
  const saved = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  if (saved.url?.endsWith(`/${flow.uuid}`) && saved.secret === token)
    console.log(`${NAME}: ready on ${target.host}`);
  else {
    const url = await webhookUrl(flow.uuid);
    if (saved.url && saved.url !== url) copyFileSync(FILE, `${FILE}.previous`);
    writeFileSync(FILE, `${JSON.stringify({ url, secret: token }, null, 2)}\n`, { mode: 0o600 });
    save({ status: 'verified', uuid: flow.uuid });
    console.log(`${NAME}: ready on ${target.host}; URL and token saved in ${FILE}`);
  }
  await approveDomain();
} finally {
  await browser?.close();
  await request.dispose();
}
