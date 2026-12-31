# Attach File for Jira Automation

[![Check](https://github.com/srcplugins/atlassian-jira-attach-file/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/srcplugins/atlassian-jira-attach-file/actions/workflows/check.yml?query=branch%3Amain)

**Attach files to work items from Automation flows.**

Add the Attach file to work item step to any Automation flow. Give it the file as Base64 data or an HTTPS link, and it lands on the work item as an attachment.

[Watch the demo](https://youtu.be/cKwxElakcgk) · [Atlassian Marketplace](https://marketplace.atlassian.com/apps/389116326/attach-file-for-jira-automation) · [Website](https://srcplugins.com/plugins/atlassian/attach-file-for-jira-automation/)

## Features

- **Attach from any flow.** Pass files from incoming webhooks (e-signature, form, monitoring or CI tools) or any flow whose data carries a file. Every field except Source takes smart values.
- **Base64 or a link.** Send small files as Base64 data, up to about 380 KB from a smart value. Send larger ones as an HTTPS link, up to 10 MB.
- **Approved domains only.** A Jira administrator approves each download domain, up to 10. The app never downloads from any other domain.
- **Clear failures.** Anything that goes wrong stops the flow, with the reason in its Audit log. The app never retries an upload.

## Usage

1. In a flow, add the action **Attach file to work item**, and select **Connect** if Automation asks.
2. Fill in its fields:
   - **Source**: **Base64 data** or **HTTPS URL**. This field takes no smart values: the action accepts exactly `base64` or `url`.
   - **Work item key**: usually `{{issue.key}}`.
   - **File**: the Base64 data or the `https://` URL. Base64 is standard padded Base64 (not the URL-safe kind), plain or as `data:…;base64,…`; spaces and line breaks are ignored.
   - **File name**: 1 to 255 characters. Double quotes, backslashes and control characters such as line breaks become `_`.
   - **Media type** (optional): such as `application/pdf`. When it's empty, the app sends `application/octet-stream`.

   The form marks the required fields, and shows Automation's message under any field it found invalid.
3. For URLs, a Jira administrator approves each download domain under **Jira settings → Apps → Attach File for Jira Automation**. Enter the domain, such as `files.example.com`, or paste a file link to use its domain, and select **Approve domain**. `www.example.com` and `example.com` are different domains. Atlassian then asks the administrator to confirm.

When the file is attached, the flow continues. Anything else stops the flow, and the reason appears in its Audit log: an invalid key, source, file name, media type or Base64 value; an empty file; a domain that isn't approved ("Ask a Jira administrator to approve files.example.com in Attach File's settings."); a download that fails, is larger than 10 MB or takes longer than 30 seconds; a connection user who hasn't allowed the app access yet ("open the action in the flow and select Connect"); or Jira refusing the upload, for example because the file is over the site's attachment size limit or the work item already has as many attachments as Jira allows.

### Limits

- **Base64: about 380 KB of file from a smart value.** Automation refuses larger action inputs before the app runs, and the Audit log shows "Payload Too Large (413)". Base64 pasted into the File field is limited to about 100,000 characters (about 75 KB of file), because Automation won't save a larger step. Send bigger files as a URL.
- **URL: up to 10 MB**, from approved domains only, `https://` without a port or user name. Up to five redirects are followed, and each must also be `https://` on an approved domain. The download may take up to 30 seconds.
- **Empty files** aren't attached.
- **The site's own attachment limits** apply on top: its maximum attachment size, and the number of attachments a work item can have.
- **Duplicates.** Each run attaches once. Running the flow again adds another attachment with the same name.
- **Uncertain uploads.** If the upload fails, Jira answers with a server error, or Jira hasn't answered 50 seconds after the step started, the flow stops with "Jira didn't confirm the attachment; check ABC-123 before rerunning." The file may have been attached anyway, so check the work item before running the flow again. The app never retries an upload.
- **Service spaces.** Agents see the attachment on the work item, but the customer portal doesn't show it.
- **Jira Product Discovery** isn't supported.

## Changes to Jira

- **Install.** Automation lists the **Attach file to work item** action, and Jira settings gets the app's **Approved download domains** page. Nothing changes in your spaces.
- **Flow runs.** Each successful run adds one attachment to the named work item as the flow's connection user, who needs **Browse projects** and **Create attachments** in that space.
- **Download domains.** Approving or removing a domain changes only which hosts the app may download from.
- **Uninstall.** Flows that use the action can no longer attach files, and the approved domains are deleted. Attachments already added stay on their work items.

## Permissions

| Scope             | Purpose                                                                       |
| ----------------- | ----------------------------------------------------------------------------- |
| `write:jira-work` | Add the attachment to the work item, as the flow's connection user.           |

The app also asks to download from domains a Jira administrator approves (customer-managed egress). It never downloads from any other domain.

## Data

The file passes through the app's memory during the run and is stored only as the Jira attachment. The app stores nothing of its own; the approved domains are kept by Atlassian as the app's download permissions. For a URL source it sends an HTTPS GET for the URL the flow gives, and one for each redirect it follows (at most five), only to approved domains, with no headers or credentials of its own; if the flow builds that URL from work item fields, those values reach that domain. It logs only the outcome, the source type, Jira's HTTP status for the upload, the file size and timings: never file contents, names, URLs or work item keys. When a run fails, the reason in the flow's Audit log, which Atlassian keeps, can name the work item key, the download domain and an HTTP status, or quote the first 40 characters of an invalid work item key.

## Support

For questions, bug reports, or feature requests, email **support@srcplugins.com** or open an issue on [**GitHub**](https://github.com/srcplugins/atlassian-jira-attach-file/issues).

## License

[Apache License 2.0](LICENSE.md). Third-party production dependencies are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
