import type { TukodBridge } from './bridge';

declare global {
  interface Window {
    // Missing when the app runs in a plain browser tab.
    tukod?: TukodBridge;
  }
}
