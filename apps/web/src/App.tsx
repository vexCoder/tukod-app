import {createApi, hasDesktopHost} from './api';
import {ProjectsScreen} from './projects.screen';

const api = hasDesktopHost() ? createApi() : null;

export function App() {
  if (!api) return <h1>tukod (no desktop host)</h1>;
  return <ProjectsScreen api={api} />;
}
