import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { RouterProvider, type RouterHistory } from '@tanstack/react-router';
import { useState } from 'react';
import { createQueryClient } from './api/queryClient';
import './i18n';
import { createAppRouter } from './router';

export interface AppProps {
  /** Tests pass their own (memory history, no retries). */
  queryClient?: QueryClient;
  history?: RouterHistory;
}

export const App = ({ queryClient, history }: AppProps) => {
  const [client] = useState(() => queryClient ?? createQueryClient());
  const [router] = useState(() => createAppRouter(history));
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
};
