import type { ServerNotice } from '@runge-bot/contracts/serverProcess';

/** The same notice (same kind, same account or channel) is shown at most once in this time. */
export const NOTICE_REPEAT_MS = 60 * 60 * 1000;

const noticeKey = (notice: ServerNotice): string => (
  notice.kind === 'login-expired' ? `login-expired:${notice.account}` : `channel-failed:${notice.channel}`
);

export interface NoticeThrottle {
  /** Whether to show the notice now. A yes starts its quiet time. */
  shouldShow: (notice: ServerNotice) => boolean;
}

/** Keeps a failing account or channel from showing a notification on every retry. */
export const createNoticeThrottle = ({ repeatMs = NOTICE_REPEAT_MS, now = Date.now } = {}): NoticeThrottle => {
  const shown = new Map<string, number>();
  return {
    shouldShow: (notice) => {
      const key = noticeKey(notice);
      const time = now();
      const last = shown.get(key);
      if (last !== undefined && time - last < repeatMs) return false;
      shown.set(key, time);
      return true;
    },
  };
};
