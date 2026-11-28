import {useState} from 'react';
import {createApi, hasDesktopHost} from './api';
import {ProjectScreen} from './project.screen';
import {ProjectsScreen} from './projects.screen';

const api = hasDesktopHost() ? createApi() : null;

export function App() {
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);

  if (!api) return <h1>tukod (no desktop host)</h1>;
  if (openProjectId !== null) {
    return (
      <ProjectScreen
        api={api}
        projectId={openProjectId}
        onBack={() => setOpenProjectId(null)}
      />
    );
  }
  return <ProjectsScreen api={api} onOpen={setOpenProjectId} />;
}
