// Inputs for the shared needs-consent contract (tests/consent.test.mjs). The action makes one
// request as the flow's connection user, the attachment upload, and on purpose catches the
// needs-consent error: Automation shows no "Allow access" prompt for an action, so it stops the
// flow with the documented Audit log message instead (README; tests/attach.test.mjs covers it).
export const exempt = {
  attach:
    'An Automation action: Automation shows no access prompt, so the action reports "open the action in the flow and select Connect" in the Audit log (tests/attach.test.mjs)',
};
