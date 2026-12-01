import { resolveSafely } from './shared/resolver.mjs';
import { createJira, type JiraDeps } from './integration';
import { requireLicense, type AppLicense } from './license';
import { createService, UserError } from './service';

// Forge passes { context, payload }; anything else fails the service's context check.
type ResolverRequest = { context?: unknown; payload?: unknown } | null | undefined;

export function registerResolvers({
  Resolver,
  api,
  route,
  appContext,
}: JiraDeps & { Resolver: typeof import('@forge/resolver').default; appContext(): AppLicense }) {
  const service = createService({ jira: createJira({ api, route }) });
  const resolver = new Resolver();
  resolver.define('load', (request: ResolverRequest) =>
    resolveSafely(
      () => {
        requireLicense(appContext());
        return service.load(request?.context, request?.payload);
      },
      (error) => error instanceof UserError,
    ),
  );
  return resolver.getDefinitions();
}
