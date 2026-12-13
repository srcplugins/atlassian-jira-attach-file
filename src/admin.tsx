// Jira settings → Apps → Attach File: the domains the action may download from, laid out as RSS
// Feed Macro's approved feed domains page. Each change reads the list fresh, saves it whole with
// the change (Atlassian asks the administrator to confirm a new domain), then reads it again: the
// notice says what that last read shows. www.example.com and example.com are different hosts: the
// page says so rather than guessing.
import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  DynamicTable,
  EmptyState,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  useProductContext,
  xcss,
} from '@forge/react';
import { permissions } from '@forge/bridge';
import {
  approveDomain,
  maxDomains,
  readGroups,
  removeDomain,
  withDomain,
  wwwPair,
} from './shared/egress-domains.mjs';
import { licensed } from './shared/license.mjs';
import { unlicensedMessage } from './messages';

const group = 'downloads';
const keys = [group];
const description = 'Domains Attach File may download files from';
type EgressType = Parameters<typeof permissions.egress.deleteDomain>[0]['type'];
// The bridge types this as @forge/egress's enum, which isn't a dependency: this is its value.
const backend = 'FETCH_BACKEND_SIDE' satisfies `${EgressType}` as EgressType;
const full = `You can approve up to ${maxDomains} domains. Remove one first.`;
const unconfirmed = (what: string) =>
  `Couldn't confirm whether ${what}. Reload the page to see the approved domains.`;

const panel = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.large',
  padding: 'space.200',
});
const grow = xcss({ flexGrow: 1 });

type Notice = { appearance: 'success' | 'error'; text: string } | null;
type Groups = Record<string, string[]>;

const read = () => readGroups((payload) => permissions.egress.get(payload), keys);
const save = (groups: Groups) =>
  permissions.egress.set({
    egresses: keys.map((key) => ({
      key,
      description,
      configured: (groups[key] ?? []).map((domain) => ({ domain, type: [backend] })),
    })),
  });

function Admin() {
  const context = useProductContext();
  const [domains, setDomains] = useState<string[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [draft, setDraft] = useState('');
  /** The pressed button's key while its change runs: it shows as loading, the others disabled. */
  const [pressed, setPressed] = useState<string | null>(null);
  const running = useRef(false);
  const [notice, setNotice] = useState<Notice>(null);
  /** Bumped after a removal, whose button goes with its row: the domain field takes focus. */
  const [refocus, setRefocus] = useState(0);

  useEffect(() => {
    read().then(
      (groups) => setDomains(groups[group] ?? []),
      () => setLoadFailed(true),
    );
  }, []);

  /** Runs one change at a time; `work` returns the notice and the groups it last read. */
  async function change(
    key: string,
    work: () => Promise<{ notice: Notice; groups: Groups | null }>,
  ) {
    if (running.current) return;
    running.current = true;
    setPressed(key);
    setNotice(null);
    try {
      const outcome = await work();
      setNotice(outcome.notice);
      if (outcome.groups) setDomains(outcome.groups[group] ?? []);
    } catch {
      // The first read failed: nothing was sent.
      setNotice({
        appearance: 'error',
        text: "Couldn't read the approved domains, so nothing changed. Try again.",
      });
    }
    running.current = false;
    setPressed(null);
  }

  function approve() {
    void change('approve', async () => {
      const result = await approveDomain(read, save, keys, draft);
      if (!result.ok)
        return { notice: { appearance: 'error', text: result.error }, groups: result.groups };
      if (result.approved) setDraft('');
      return {
        groups: result.groups,
        notice:
          result.approved === null
            ? { appearance: 'error', text: unconfirmed(`${result.domain} was approved`) }
            : result.approved
              ? { appearance: 'success', text: `Approved ${result.domain}.` }
              : { appearance: 'error', text: `${result.domain} wasn't approved. Try again.` },
      };
    });
  }

  function remove(domain: string) {
    void change(`remove:${domain}`, async () => {
      const result = await removeDomain(
        read,
        (key, name) => permissions.egress.deleteDomain({ key, domain: name, type: backend }),
        domain,
      );
      if (result.removed) setRefocus((n) => n + 1);
      return {
        groups: result.groups,
        notice:
          result.removed === null
            ? { appearance: 'error', text: unconfirmed(`${domain} was removed`) }
            : result.removed
              ? {
                  appearance: 'success',
                  text: `Removed ${domain}. Flows can no longer download from it.`,
                }
              : { appearance: 'error', text: `${domain} wasn't removed. Try again.` },
      };
    });
  }

  const unlicensed =
    context && !licensed({ environmentType: context.environmentType, license: context.license });
  const list = domains ?? [];
  const preview = domains && draft.trim() ? withDomain({ [group]: domains }, keys, draft) : null;
  const other = preview?.ok ? wwwPair(preview.domain) : null;
  const hint =
    list.length >= maxDomains ? (
      <ErrorMessage>{full}</ErrorMessage>
    ) : !preview ? (
      <HelperMessage>
        Paste a file link, or type its domain, such as files.example.com.
      </HelperMessage>
    ) : preview.ok ? (
      <HelperMessage>
        {`Will approve ${preview.domain} only.` +
          (other && !list.includes(other)
            ? ` ${other} is a different domain: approve it too if links use it.`
            : '')}
      </HelperMessage>
    ) : (
      <ErrorMessage>{preview.error}</ErrorMessage>
    );

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading as="h2">Approved download domains</Heading>
        <Text>
          The Attach file action downloads HTTPS URLs only from the domains approved here, and
          redirects must stay on them. Atlassian asks you to confirm each new domain. When you
          remove one, flows can no longer download from it.
        </Text>
      </Stack>
      {unlicensed ? (
        <SectionMessage appearance="warning">
          <Text>{unlicensedMessage}</Text>
        </SectionMessage>
      ) : null}
      {notice ? (
        <SectionMessage appearance={notice.appearance}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      ) : null}
      {loadFailed ? (
        <SectionMessage appearance="error" title="Couldn't read the approved domains">
          <Text>Reload the page to try again.</Text>
        </SectionMessage>
      ) : domains === null ? (
        <Spinner label="Loading approved domains" />
      ) : (
        <>
          <Box xcss={panel}>
            <Stack space="space.100">
              <Label labelFor="domain">Domain to approve</Label>
              <Inline space="space.100" alignBlock="start">
                <Box xcss={grow}>
                  <Textfield
                    key={`domain-${refocus}`}
                    id="domain"
                    name="domain"
                    placeholder="https://files.example.com/report.pdf"
                    autoFocus={refocus > 0}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      // The field's own hint now says what it will do.
                      if (notice?.appearance === 'error') setNotice(null);
                    }}
                  />
                </Box>
                <LoadingButton
                  appearance="primary"
                  isLoading={pressed === 'approve'}
                  isDisabled={
                    (pressed !== null && pressed !== 'approve') || list.length >= maxDomains
                  }
                  onClick={approve}
                >
                  Approve domain
                </LoadingButton>
              </Inline>
              {hint}
            </Stack>
          </Box>
          <SectionMessage
            appearance="information"
            title="Approve the domain exactly as it appears in the file link"
          >
            <Stack space="space.100">
              <Text>
                www.example.com and example.com are different domains, and so are files.example.com
                and cdn.example.com. For https://files.example.com/report.pdf, approve
                files.example.com.
              </Text>
              <Text>
                Some sites redirect to another domain. If a flow's Audit log names it, approve it
                too.
              </Text>
            </Stack>
          </SectionMessage>
          <Stack space="space.100">
            <Inline spread="space-between" alignBlock="center">
              <Heading as="h3">Domains</Heading>
              <Lozenge appearance={list.length >= maxDomains ? 'moved' : 'default'}>
                {`${list.length} of ${maxDomains} used`}
              </Lozenge>
            </Inline>
            {list.length ? (
              <DynamicTable
                label="Approved download domains"
                head={{
                  cells: [
                    { key: 'domain', content: 'Domain' },
                    { key: 'actions', content: 'Action' },
                  ],
                }}
                rows={list.map((domain) => ({
                  key: domain,
                  cells: [
                    { key: 'domain', content: domain },
                    {
                      key: 'actions',
                      content: (
                        <Inline alignInline="end">
                          <LoadingButton
                            appearance="subtle"
                            isLoading={pressed === `remove:${domain}`}
                            isDisabled={pressed !== null && pressed !== `remove:${domain}`}
                            onClick={() => remove(domain)}
                          >
                            {`Remove ${domain}`}
                          </LoadingButton>
                        </Inline>
                      ),
                    },
                  ],
                }))}
                rowsPerPage={25}
              />
            ) : (
              <EmptyState
                header="No domains approved yet"
                description="Flows can attach Base64 files only until one is. Paste a file link above to start."
              />
            )}
          </Stack>
        </>
      )}
    </Stack>
  );
}

ForgeReconciler.render(<Admin />);
