import {Link} from '@tanstack/react-router';
import {
  DecryptedText,
  EditPanel,
  LockedField,
  MoreMenu,
  TextAction,
  TextField,
} from '@tukod/ui';
import {type ReactNode, useEffect, useState} from 'react';
import {type Fact, messageOf, type Project} from '@/lib/api';
import {useProjectEditor} from '@/stores/project-editor';
import {useUpdateProject} from '../../api/projects';
import {useRemoveFact, useSetFact} from '../../api/facts';
import {useProjectActions} from '../../hooks/use-project-actions';
import {
  ABOUT_KEY,
  ABOUT_LABEL,
  allFactsLabel,
} from '../../utils/overview/overview';
import {CrossFade} from '../CrossFade';

export interface ProjectHeadProps {
  project: Project;
  /** The fact saying what it is, if there is one. */
  about: Fact | undefined;
  /** How many facts it has, for the link to them. */
  factCount: number;
}

/**
 * The project at the top of its overview: its key, its name and its menu,
 * what it is, its folder, and a way to all its facts. Its menu's Edit
 * project, here or on the rail, opens its name and what it is in place.
 */
export function ProjectHead({project, about, factCount}: ProjectHeadProps) {
  const asked = useProjectEditor(s => s.projectId === project.id);
  const answered = useProjectEditor(s => s.done);
  const [editing, setEditing] = useState(asked);
  const actions = useProjectActions(project);
  useEffect(() => {
    if (!asked) return;
    setEditing(true);
    answered();
  }, [asked, answered]);
  return (
    <div className="flex flex-col gap-10">
      <div className="flex items-center gap-8 font-mono text-small">
        <span className="text-faint">{project.key}</span>
      </div>
      {editing ? (
        <ProjectEditor
          project={project}
          about={about}
          onDone={() => setEditing(false)}
        />
      ) : (
        <>
          <div className="flex items-center gap-10">
            <h2 className="min-w-0 text-display font-semibold text-fg">
              <CrossFade text={project.name} />
            </h2>
            <span className="flex-1" />
            <MoreMenu label="Project actions" actions={actions.items} />
          </div>
          {about && (
            <Caption label={ABOUT_LABEL}>
              {/* When the chat rewrites it while you look, its new
                  words decrypt in (React Bits' Decrypted Text). */}
              <p className="text-body text-fg select-text">
                <DecryptedText text={about.value} />
              </p>
            </Caption>
          )}
        </>
      )}
      <Caption label="Folder">
        <span className="font-mono text-small text-muted select-text">
          {project.path}
        </span>
      </Caption>
      {actions.dialogs}
      <TextAction
        kind="link"
        render={
          <Link
            to="/projects/$projectId/facts"
            params={{projectId: project.id}}
          />
        }
        className="mt-2 self-start"
      >
        {allFactsLabel(factCount)}
      </TextAction>
    </div>
  );
}

/** A faint caption over what it names, like `Folder`. */
function Caption({label, children}: {label: string; children: ReactNode}) {
  return (
    <div className="flex flex-col gap-4">
      <span className="text-caption text-faint">{label}</span>
      {children}
    </div>
  );
}

interface ProjectEditorProps {
  project: Project;
  about: Fact | undefined;
  onDone: () => void;
}

/**
 * The project's name and what it is, opened in place; its key and base
 * branch shown fixed beside them.
 */
function ProjectEditor({project, about, onDone}: ProjectEditorProps) {
  const update = useUpdateProject();
  const setFact = useSetFact(project.id);
  const removeFact = useRemoveFact(project.id);
  const [name, setName] = useState(project.name);
  const [what, setWhat] = useState(about?.value ?? '');
  const [nameError, setNameError] = useState<string | null>(null);
  const [whatError, setWhatError] = useState<string | null>(null);

  async function save(): Promise<void> {
    setNameError(null);
    setWhatError(null);
    if (name.trim() !== project.name) {
      try {
        await update.mutateAsync({id: project.id, name});
      } catch (e) {
        setNameError(messageOf(e));
        return;
      }
    }
    const said = what.trim();
    if (said !== (about?.value ?? '')) {
      try {
        if (said === '') {
          await removeFact.mutateAsync({projectId: project.id, key: ABOUT_KEY});
        } else {
          await setFact.mutateAsync({
            projectId: project.id,
            key: ABOUT_KEY,
            label: about?.label ?? ABOUT_LABEL,
            value: said,
            labelIds: about?.labelIds ?? [],
          });
        }
      } catch (e) {
        setWhatError(messageOf(e));
        return;
      }
    }
    onDone();
  }

  return (
    <EditPanel
      label="Edit the project"
      hint="The folder and its other folders are on Folders"
      onConfirm={save}
      onCancel={onDone}
      className="transition duration-180 starting:opacity-0 motion-safe:starting:-translate-y-1"
    >
      <TextField
        label="Name"
        value={name}
        onValueChange={setName}
        error={nameError}
        autoFocus
      />
      <TextField
        label={ABOUT_LABEL}
        value={what}
        onValueChange={setWhat}
        error={whatError}
        multiline
      />
      <div className="flex gap-16">
        <LockedField
          label="Key"
          value={project.key}
          hint="Its tasks are named by it"
          mono
          className="flex-1"
        />
      </div>
    </EditPanel>
  );
}
