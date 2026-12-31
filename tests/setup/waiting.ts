import { vi } from 'vitest';

// A test waits for what another turn does, and `vi.waitFor` gives up after a second: on a busy machine, such as the
// runner of GitHub, the first run of something takes longer. Vitest has no setting for it.
const waitFor = vi.waitFor;
vi.waitFor = (callback, options = {}) => waitFor(callback, typeof options === 'number' ? options : { timeout: 5_000, ...options });
