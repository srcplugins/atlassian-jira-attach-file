# Changelog

User-facing changes in each released version of Attach File for Jira Automation.

## 1.0.1 (unreleased)

- Documentation: the README links the Atlassian Marketplace listing, the demo video and the website.
- Documentation: the README says what a URL download sends to approved domains (a GET for the flow's URL, which can carry work item fields the flow puts in it, and one for each redirect it follows, at most five), which log fields the app writes, and that a failed run's reason in the Audit log can name the work item key and the download domain.
- Approved download domains page: a "Couldn't confirm" notice stays while you type, so you know the list may be out of date; a refused domain is marked on the field with the reason under it; after the approval that fills the list, focus moves to the domain field, and the hint says to remove a domain first, or reload the page if another administrator removed one.
- Approved download domains page: the domain field no longer loses letters typed fast on a slow page, and **Approve domain** approves the domain the field shows.

## 1.0.0

- First release: the Automation action **Attach file to work item**, which attaches a file given as Base64 data or downloaded from an HTTPS link on a domain a Jira administrator approved, and the **Approved download domains** settings page.
