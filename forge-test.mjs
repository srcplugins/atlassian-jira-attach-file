// Hosted acceptance for Attach File for Jira Automation (`npx forge-test suite <name> [--only a,b]`): delivery to the
// Forge development environment, then the journeys in tests/hosted. A failed delivery step stops
// it. Add a runner step (with its cleanup) for anything a browser journey can't reach, such as a
// Rovo action, and put it in `full` and `release`.

/** The guarded Forge CLI wrapper (only development without the owner's opt-in). */
export const forge = ['node', 'config/forge.mjs'];

/**
 * What the hosted runs change, so other apps' runs can share the site: this app's installation
 * and its own marked fixtures. Name each shared fixture the journeys write (another app's space,
 * the administrator's personal space) so those runs take turns.
 */
export const leaseUses = [
  'app:attach-file',
  'jira:attach-file-fixture',
  // AF-09 to AF-12 write disposable work items in Fixed Timezone Field's marked spaces.
  'jira:fixed-timezone-field-spaces',
];

const step = (name, command, env = {}, more = {}) => ({ name, command, env, ...more });
const prerequisite = (name, command) => step(name, command, {}, { prerequisite: true });
const forgeTest = (...args) => ['npx', 'forge-test', ...args];

const doctor = prerequisite('Jira credentials', forgeTest('doctor'));
const deploy = prerequisite('Deploy to development', [
  ...forge,
  'deploy',
  '-e',
  'development',
  '--non-interactive',
]);
const install = prerequisite('Install or upgrade on the primary site', forgeTest('install'));
// The acceptance flow the journeys call: created once on a site, verified on every run.
const flow = step(
  'Prepared acceptance flow',
  ['node', 'tests/hosted/prepare-flow.mjs'],
  { ATTACH_FILE_FLOW_PREPARE: '1' },
  { prerequisite: true },
);
const journeys = step('Feature journeys', forgeTest('lane', 'features'));

export const suites = {
  features: [doctor, deploy, install, flow, journeys],
  full: [doctor, deploy, install, flow, journeys],
  // Publish deploys its tagged build to development itself, then runs this.
  release: [doctor, install, flow, journeys],
};
