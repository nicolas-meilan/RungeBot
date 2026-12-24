import { explainError } from '../ui/messages';
import { useToast } from '../ui/Toast';

/** How the actions on the channel's content say what happened: with a toast. */
export const useResultToast = () => {
  const { showToast } = useToast();
  const failed = (error: unknown) => showToast({ tone: 'error', title: explainError(error) });
  return {
    /** Says why something failed: a failed request, or a text already written for the person. */
    failed,
    /**
     * Waits for a write (mutateAsync) and says how it ended. A promise, not the callbacks of `mutate`,
     * because those do not run once the component is gone, like the row of what was just deleted. Without `done` only a
     * failure is said: the page already shows the change. Whether it went well.
     */
    report: async (write: Promise<unknown>, done?: string): Promise<boolean> => {
      try {
        await write;
        if (done) showToast({ tone: 'success', title: done });
        return true;
      } catch (error) {
        failed(error);
        return false;
      }
    },
  };
};
