import { describe, expect, it } from 'vitest';
import { analyticsScript } from '../../../apps/landing/analytics.mjs';

describe('landing analytics', () => {
  it('adds Cloudflare\'s beacon only with a token', () => {
    expect(analyticsScript('')).toBe('');
    expect(analyticsScript('  ')).toBe('');
    expect(analyticsScript('0123456789abcdef0123456789abcdef')).toBe(
      '<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon=\'{"token":"0123456789abcdef0123456789abcdef"}\'></script>',
    );
  });

  it('fails the build on something that is not a token, so nothing lands in the page', () => {
    expect(() => analyticsScript('"><script>alert(1)</script>')).toThrow('CLOUDFLARE_ANALYTICS_TOKEN');
  });
});
