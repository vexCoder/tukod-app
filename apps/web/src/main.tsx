import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {createApi, hasDesktopHost} from './api';
import {App} from './App';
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
