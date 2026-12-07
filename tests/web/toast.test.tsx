import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { describe, expect, it, vi } from 'vitest';
import { TOAST_DURATION_MS, ToastProvider, useToast } from '../../apps/web/src/ui/Toast';
import '../../apps/web/src/i18n';

const renderWithToast = () => {
  const Trigger = () => {
    const { showToast } = useToast();
    return (
      <button
        type="button"
        onClick={() => showToast({
          tone: 'success',
          title: 'Timer agua added',
          description: 'Click to open timer details.',
          target: { to: '/channels/$channelId/timers/$name', params: { channelId: '1', name: 'agua' } },
        })}
      >
        Notify
      </button>
    );
  };
  const rootRoute = createRootRoute({
    component: () => (
      <ToastProvider>
        <Trigger />
      </ToastProvider>
    ),
  });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/channels/$channelId/timers/$name',
    component: () => <div>Detail</div>,
  });
  const history = createMemoryHistory({ initialEntries: ['/'] });
  const router = createRouter({ routeTree: rootRoute.addChildren([detailRoute]), history });
  render(<RouterProvider router={router} />);
  return { history };
};

describe('toast', () => {
  it('stays open for 3 seconds and then dismisses automatically', async () => {
    vi.useFakeTimers();
    try {
      renderWithToast();
      await act(async () => {
        await Promise.resolve();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Notify' }));

      expect(TOAST_DURATION_MS).toBe(3_000);
      const region = screen.getByRole('region', { name: 'Notifications' });
      expect(within(region).getByText('Timer agua added')).toBeTruthy();

      act(() => {
        vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
      });
      expect(within(region).getByText('Timer agua added')).toBeTruthy();

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(within(region).queryByRole('listitem')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not show the same notification twice while it is visible', async () => {
    renderWithToast();
    const trigger = await screen.findByRole('button', { name: 'Notify' });
    fireEvent.click(trigger);
    fireEvent.click(trigger);

    const region = screen.getByRole('region', { name: 'Notifications' });
    expect(within(region).getAllByRole('listitem')).toHaveLength(1);
  });

  it('closes when clicking X without navigating', async () => {
    const { history } = renderWithToast();
    const trigger = await screen.findByRole('button', { name: 'Notify' });
    fireEvent.click(trigger);

    const region = screen.getByRole('region', { name: 'Notifications' });
    fireEvent.click(within(region).getByRole('button', { name: 'Close notification' }));

    expect(within(region).queryByRole('listitem')).toBeNull();
    expect(history.location.pathname).toBe('/');
  });
});
