import Resolver from '@forge/resolver';
import api, { route, getAppContext } from '@forge/api';
import { registerResolvers } from './resolvers';
import { createRovoAction } from './rovo';

const appContext = () => {
  const c = getAppContext();
  return { environmentType: c.environmentType, license: c.license };
};
export const handler = registerResolvers({ Resolver, api, route, appContext });
export const rovoRead = createRovoAction({ api, route, appContext });
