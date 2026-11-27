import type { TukodBridge } from '@tukod/engine';

declare global {
  interface Window {
    // Missing when the app runs in a plain browser tab.
    tukod?: TukodBridge;
  }
}
