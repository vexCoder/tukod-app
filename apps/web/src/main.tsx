import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {App} from './app/App';
import {createApi, hasDesktopHost} from './lib/api';
import './app.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    {hasDesktopHost() ? (
      <App api={createApi()} />
    ) : (
      <h1>tukod (no desktop host)</h1>
    )}
  </StrictMode>,
);
