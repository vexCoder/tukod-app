import { useEffect, useState } from 'react';
import type { CoreInfo } from '@tukod/core';

export function App() {
  const [info, setInfo] = useState<CoreInfo | null>(null);

  useEffect(() => {
    void window.tukod?.info().then(setInfo);
  }, []);

  if (!window.tukod) return <h1>tukod (no desktop host)</h1>;
  return <h1>{info ? `${info.name} ${info.version}` : 'Loading…'}</h1>;
}
