// Reads the rule's file: Base64 in the input, or an HTTPS download from a domain a Jira
// administrator approved (customer-managed egress). The bytes are stored as given, never parsed.
import { hostName, proxyRefused } from './shared/egress-domains.mjs';

const maxBytes = 10 * 1024 * 1024;
const downloadMs = 30_000;
const maxRedirects = 5;

/** A reason the file can't be read, safe to show in the flow's Audit log. */
export class SourceError extends Error {}

const tooLarge = () => new SourceError('The file is larger than 10 MB.');

/**
 * Standard padded Base64, plain or as a `data:` URL; whitespace anywhere is ignored. Its size
 * needs no check here: Automation refuses inputs over about 512 KiB before the app runs.
 */
export function fromBase64(raw: string): Buffer {
  const clean = raw.replace(/\s+/g, '').replace(/^data:[^,]*;base64,/i, '');
  if (!clean) throw new SourceError('The file is empty.');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 !== 0)
    throw new SourceError('The file is not valid Base64.');
  return Buffer.from(clean, 'base64');
}

interface Headers {
  get(name: string): string | null;
}
interface DownloadResponse {
  status: number;
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
}
export type Fetch = (
  url: string,
  init: { redirect: 'manual'; signal: AbortSignal },
) => Promise<DownloadResponse>;

const approvalMessage = (domain: string) =>
  `Ask a Jira administrator to approve ${domain} in Attach File's settings.`;

const notPlainRedirect = () =>
  new SourceError('The file URL redirected to an address that is not a plain https:// address.');

/**
 * The https URL as a URL, with an approvable host, or a SourceError. `from` is the address that
 * redirected here, against which a relative target resolves.
 */
function httpsUrl(raw: string, from?: URL): URL {
  let url: URL;
  try {
    url = new URL(raw, from);
  } catch {
    throw from
      ? notPlainRedirect()
      : new SourceError('The file URL is not a valid https:// address.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port)
    throw from
      ? notPlainRedirect()
      : new SourceError(
          'The file URL must be a plain https:// address, with no port or user name.',
        );
  // A trailing dot is the same host to DNS but not to the approval list: refuse it.
  if (url.hostname.endsWith('.') || !hostName(url.hostname))
    throw new SourceError(`The file URL's host can't be approved: use a domain name.`);
  return url;
}

async function readCapped(body: ReadableStream<Uint8Array> | null): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

/**
 * Downloads the file, following up to five redirects by hand so each hop is checked (https,
 * an approvable host) and an unapproved hop names its own domain.
 */
export async function download(fetch: Fetch, raw: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), downloadMs);
  try {
    let url = httpsUrl(raw.trim());
    for (let hop = 0; ; hop++) {
      let response: DownloadResponse;
      try {
        // eslint-disable-next-line no-restricted-syntax -- owner-approved customer-managed egress (Forge standards): only domains an administrator approved
        response = await fetch(url.href, { redirect: 'manual', signal: controller.signal });
      } catch {
        if (controller.signal.aborted)
          throw new SourceError('The download took longer than 30 seconds.');
        throw new SourceError(`The file couldn't be downloaded from ${url.hostname}.`);
      }
      if (proxyRefused(response)) throw new SourceError(approvalMessage(url.hostname));
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel().catch(() => undefined);
        const location = response.headers.get('location');
        if (!location)
          throw new SourceError(`The file URL answered HTTP ${response.status} without a target.`);
        if (hop === maxRedirects)
          throw new SourceError('The file URL redirected more than 5 times.');
        url = httpsUrl(location, url);
        continue;
      }
      if (response.status < 200 || response.status >= 300) {
        await response.body?.cancel().catch(() => undefined);
        throw new SourceError(`The file URL answered HTTP ${response.status}.`);
      }
      if (Number(response.headers.get('content-length') ?? 0) > maxBytes) {
        await response.body?.cancel().catch(() => undefined);
        throw tooLarge();
      }
      try {
        const file = await readCapped(response.body);
        if (!file.length) throw new SourceError('The downloaded file is empty.');
        return file;
      } catch (error) {
        if (error instanceof SourceError) throw error;
        if (controller.signal.aborted)
          throw new SourceError('The download took longer than 30 seconds.');
        throw new SourceError(`The file couldn't be downloaded from ${url.hostname}.`);
      }
    }
  } finally {
    clearTimeout(timer);
  }
}

/** The file name as sent: double quotes, backslashes and control characters become `_`. */
const safeFilename = (name: string) =>
  // eslint-disable-next-line no-control-regex -- control characters are exactly what the name must not carry
  name.replace(/["\\\u0000-\u001f\u007f]/g, '_');

/** One-file multipart/form-data body with the field Jira's Add attachment expects (`file`). */
export function multipart(file: Buffer, filename: string, mimeType: string, boundary: string) {
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeFilename(filename)}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    body: Buffer.concat([head, file, tail]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}
