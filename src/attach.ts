// The Automation action "Attach file to work item": validates the rule's inputs, reads the file
// and posts it to Jira's Add attachment endpoint as the rule's connection user. A returned
// `{ errors }` stops the flow with that message in its Audit log; the upload is never retried.
// One deadline runs from the start: the download gets 30 seconds and the upload whatever is left
// of 50, so the run always ends with the app's own message inside Automation's 55-second limit.
// Logs carry sizes, statuses and timings only: never file bytes, names, URLs or keys.
import { randomBytes } from 'node:crypto';
import type { FetchAPI } from '@forge/api';
import { licensed } from './shared/license.mjs';
import { unlicensedMessage } from './messages';
import { download, fromBase64, multipart, SourceError, type Fetch } from './source';

const keyPattern = /^[A-Z][A-Z0-9_]+-[1-9]\d*$/;
const maxKeyLength = 100;
// Spaces and tabs only around the `;`: a line break would end the part's headers early.
const mimePattern = /^[\w.+-]+\/[\w.+-]+(?:[ \t]*;[\x20-\x7e]*)?$/;
const uploadDeadlineMs = 50_000;

export interface AttachDeps {
  api: Pick<FetchAPI, 'asUser'> & { fetch: unknown };
  route: typeof import('@forge/api').route;
  appContext: () => { environmentType?: unknown; license?: unknown };
}

type Result = { errors: { message: string }[] } | undefined;
const fail = (message: string): Result => ({ errors: [{ message }] });
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const log = (fields: Record<string, string | number>) =>
  // eslint-disable-next-line no-console -- fixed fields only: outcome, mode, status, sizes and timings
  console.log(JSON.stringify({ event: 'attach', ...fields }));

const unconfirmed = (key: string) =>
  `Jira didn't confirm the attachment; check ${key} before rerunning.`;

/**
 * The body's bytes as an ArrayBuffer: its own buffer when it fills one (bodies over about 32 KB,
 * Node's pool limit), so a 10 MB file isn't copied once more; otherwise a copy of its part of
 * Node's shared pool.
 */
const arrayBuffer = (body: Buffer) =>
  (body.byteOffset === 0 && body.byteLength === body.buffer.byteLength
    ? body.buffer
    : body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength)) as ArrayBuffer;

/** Settles with `undefined` once `ms` have passed, unless `work` settles first. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), Math.max(0, ms));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

function uploadFailure(status: number, key: string) {
  if (status === 401 || status === 403)
    // eslint-disable-next-line forge-local/host-terms -- "Browse projects" is the Jira permission's name
    return `The flow's connection user can't attach files to ${key} (HTTP ${status}): it needs Browse projects and Create attachments in its space.`;
  if (status === 404)
    return `${key} doesn't exist, or the flow's connection user can't see it (HTTP 404).`;
  if (status === 413)
    return `Jira refused the file: it is larger than the site's attachment size limit, or ${key} has as many attachments as Jira allows (HTTP 413).`;
  if (status >= 500) return unconfirmed(key);
  return `Jira refused the attachment (HTTP ${status}).`;
}

export function createAttach({ api, route, appContext }: AttachDeps) {
  return async (inputs: unknown): Promise<Result> => {
    const started = Date.now();
    if (!licensed(appContext())) return fail(unlicensedMessage);
    const given = (inputs && typeof inputs === 'object' ? inputs : {}) as Record<string, unknown>;
    const key = text(given.workItemKey).trim();
    const mode = text(given.sourceMode);
    const source = text(given.source);
    const filename = text(given.filename).trim();
    const mimeType = text(given.mimeType).trim() || 'application/octet-stream';

    if (key.length > maxKeyLength || !keyPattern.test(key))
      return fail(`"${key.slice(0, 40)}" is not a work item key, such as ABC-123.`);
    if (mode !== 'base64' && mode !== 'url') return fail('Source must be base64 or url.');
    if (!source.trim()) return fail('The file input is empty.');
    if (!filename || filename.length > 255)
      return fail('Enter a file name of 1 to 255 characters.');
    if (mimeType.length > 255 || !mimePattern.test(mimeType))
      return fail('The media type must look like application/pdf, or be left empty.');

    let file: Buffer;
    try {
      file = mode === 'url' ? await download(api.fetch as Fetch, source) : fromBase64(source);
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      log({ outcome: 'source_failed', mode, ms: Date.now() - started });
      return fail(error.message);
    }
    const readMs = Date.now() - started;

    const boundary = `----srcplugins${randomBytes(12).toString('hex')}`;
    const { body, contentType } = multipart(file, filename, mimeType, boundary);
    let status: number;
    try {
      // Not retried, and not cancelled either: an upload past the deadline may still land.
      const response = await within(
        api.asUser().requestJira(route`/rest/api/3/issue/${key}/attachments`, {
          method: 'POST',
          headers: {
            'X-Atlassian-Token': 'no-check',
            'Content-Type': contentType,
            Accept: 'application/json',
          },
          body: arrayBuffer(body),
        }),
        started + uploadDeadlineMs - Date.now(),
      );
      if (!response) {
        log({ outcome: 'upload_uncertain', mode, bytes: file.length });
        return fail(unconfirmed(key));
      }
      status = response.status;
    } catch (error) {
      const consent = error instanceof Error && error.name === 'NEEDS_AUTHENTICATION_ERR';
      log({ outcome: consent ? 'needs_consent' : 'upload_uncertain', mode, bytes: file.length });
      if (consent)
        return fail(
          "The flow's connection user hasn't allowed Attach File access yet: open the action in the flow and select Connect.",
        );
      return fail(unconfirmed(key));
    }
    log({
      outcome: status >= 200 && status < 300 ? 'attached' : 'upload_failed',
      mode,
      status,
      bytes: file.length,
      readMs,
      ms: Date.now() - started,
    });
    if (status >= 200 && status < 300) return undefined;
    return fail(uploadFailure(status, key));
  };
}
