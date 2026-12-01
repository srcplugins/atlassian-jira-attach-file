import type { FetchAPI } from '@forge/api';
import { jiraReader } from './shared/jira.mjs';

export interface JiraDeps {
  api: Pick<FetchAPI, 'asUser'>;
  route: typeof import('@forge/api').route;
}

// Tests substitute the SDK below this boundary, so these exact requests are verified.
export function createJira({ api, route }: JiraDeps) {
  const read = jiraReader(api);
  return {
    project: (idOrKey: string) => read(route`/rest/api/3/project/${idOrKey}`),
  };
}
