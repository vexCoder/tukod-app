export interface EngineInfo {
  name: string;
  version: string;
}

export function getInfo(): EngineInfo {
  return { name: 'tukod', version: '0.0.0' };
}

// What the UI can call on its host. The desktop app's preload implements this
// and exposes it to the UI as `window.tukod`.
export interface TukodBridge {
  info(): Promise<EngineInfo>;
}
