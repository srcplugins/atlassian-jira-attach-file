# Attach File for Jira Automation

[![Check](https://github.com/srcplugins/atlassian-jira-attach-file/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/srcplugins/atlassian-jira-attach-file/actions/workflows/check.yml?query=branch%3Amain)

A starter Jira space page and Rovo action that check whether you can read a company-managed Jira Software space. Replace this description with the plugin's job once it is specified.

## Usage

Open **Apps → Attach File for Jira Automation** in a company-managed Jira Software space and click **Check space access**. The page names the space you can read, or explains why the check failed.

In Rovo Chat, ask the **Attach File for Jira Automation** agent to check a space and give its uppercase key, such as `TEST`.

## Permissions

| Scope            | Purpose                                          |
| ---------------- | ------------------------------------------------ |
| `read:jira-work` | Read the requested space to confirm your access. |

Requests run as you and require **Browse spaces**. The starter checks company-managed Jira Software spaces only; replace this with the space types the spec's Supported spaces table records.

## Data

Read-only. The app reads the space's ID, key, name and type. It stores nothing, sends nothing outside Atlassian and logs no content.

## Rovo control

The agent has one read-only action that checks a single space you name by key. It never guesses a space, never changes Jira data and reports failures as they happened.

## Support

For questions, bug reports, or feature requests, email **support@srcplugins.com** or open an issue on [**GitHub**](https://github.com/srcplugins/atlassian-jira-attach-file/issues).

## License

[PolyForm Noncommercial License 1.0.0](LICENSE.md). Third-party production dependencies are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
