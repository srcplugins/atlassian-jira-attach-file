import api, { route, getAppContext } from '@forge/api';
import { createAttach } from './attach';

const appContext = () => {
  const c = getAppContext();
  return { environmentType: c.environmentType, license: c.license };
};
export const attach = createAttach({ api, route, appContext });
