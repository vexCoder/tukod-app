export interface CoreInfo {
  name: string;
  version: string;
}

export function getInfo(): CoreInfo {
  return { name: 'tukod', version: '0.0.0' };
}
