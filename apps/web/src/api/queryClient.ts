import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { isApiError } from './apiClient';

export const SESSION_KEY = ['session'] as const;

/** Errors of the request, not of the server: retrying them gives the same answer. */
const isFinal = (error: unknown): boolean => isApiError(error) && error.status < 500;

/** A 401 anywhere means the session ended: asking for the session again shows the login. */
export const createQueryClient = (): QueryClient => {
  const onError = (error: unknown) => {
    if (isApiError(error, 401)) void client.invalidateQueries({ queryKey: SESSION_KEY });
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        retry: (failures, error) => !isFinal(error) && failures < 2,
        refetchOnWindowFocus: false,
      },
    },
  });
  return client;
};
