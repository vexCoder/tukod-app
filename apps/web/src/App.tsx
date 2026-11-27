import { useEffect, useState } from 'react';
import type { EngineInfo } from '@tukod/engine';

export function App() {
  const [info, setInfo] = useState<EngineInfo | null>(null);

  useEffect(() => {
    void window.tukod?.info().then(setInfo);
  }, []);

  if (!window.tukod) return <h1>tukod (no desktop host)</h1>;
  return <h1>{info ? `${info.name} ${info.version}` : 'Loading…'}</h1>;
}
