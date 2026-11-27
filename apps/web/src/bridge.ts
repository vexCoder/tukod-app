export interface AppInfo {
  name: string;
  version: string;
}

// What the UI can call on its host. The desktop app's preload implements this
// and exposes it as `window.tukod`.
export interface TukodBridge {
  info(): Promise<AppInfo>;
}
