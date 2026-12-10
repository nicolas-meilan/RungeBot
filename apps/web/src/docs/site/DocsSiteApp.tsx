import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import type { createDocsSiteRouter } from './router';
import { DocsSiteProvider, type DocsSite } from './site';

/** The documentation of the public site: the same tree on the prerender and in the browser, so it hydrates. */
export const DocsSiteApp = ({ site, router }: { site: DocsSite; router: ReturnType<typeof createDocsSiteRouter> }) => (
  <StrictMode>
    <DocsSiteProvider value={site}>
      <RouterProvider router={router} />
    </DocsSiteProvider>
  </StrictMode>
);
