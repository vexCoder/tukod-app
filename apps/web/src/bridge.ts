import type { CoreInfo } from '@tukod/core';

// What the UI can call on the host. The desktop app's preload implements this
// and exposes it as `window.tukod`.
export interface TukodBridge {
  info(): Promise<CoreInfo>;
}
