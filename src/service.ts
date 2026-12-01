import {
  UserError,
  projectContext,
  requireCompanyManagedSoftware,
  requireEmptyPayload,
  requireProjectKey,
} from './shared/jira.mjs';
export { UserError };

interface Jira {
  project(idOrKey: string): Promise<unknown>;
}

export function createService({ jira }: { jira: Jira }) {
  async function check(idOrKey: string) {
    const project = requireCompanyManagedSoftware(await jira.project(idOrKey), idOrKey);
    return {
      projectId: String(project.id),
      projectKey: String(project.key),
      name: String(project.name),
    };
  }
  return {
    /** Project page: confirm the invoking user can read the current project. */
    async load(context: unknown, payload?: unknown) {
      const { projectId } = projectContext(context);
      requireEmptyPayload(payload);
      return check(projectId);
    },
    /** Rovo: the same check for one explicitly named project. */
    async review(projectKey: unknown) {
      return check(requireProjectKey(projectKey));
    },
  };
}
