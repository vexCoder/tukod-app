import {Link} from '@tanstack/react-router';
import {
  DecryptedText,
  EditPanel,
  Icon,
  IconButton,
  LockedField,
  TextField,
} from '@tukod/ui';
import {ArrowRight, Pencil} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {useRemoveFact, useSetFact} from '@/features/facts/api/facts';
import {CrossFade} from '@/features/facts/components/CrossFade';
import {useUpdateProject} from '@/features/projects/api/projects';
import {type Fact, messageOf, type Project} from '@/lib/api';
import {ABOUT_KEY, ABOUT_LABEL, allFactsLabel} from '../utils/overview';

export interface ProjectHeadProps {
  project: Project;
  /** The fact saying what it is, if there is one. */
  about: Fact | undefined;
  /** How many facts it has, for the link to them. */
  factCount: number;
}

/**
 * The project at the top of its overview: its key and base branch, its name
 * and what it is, which open in place to edit, its folder, and a way to all
 * its facts.
 */
export function ProjectHead({project, about, factCount}: ProjectHeadProps) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex flex-col gap-10">
      <div className="flex items-center gap-8 font-mono text-small">
        <span className="text-faint">{project.key}</span>
        <span className="text-accent">{project.baseBranch}</span>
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
            <h2 className="text-display font-semibold text-fg">
              <CrossFade text={project.name} />
            </h2>
            <IconButton
              icon={Pencil}
              size={14}
              label="Edit the project"
              onClick={() => setEditing(true)}
            />
          </div>
          {about && (
            <Caption label={ABOUT_LABEL}>
              {/* When the project chat rewrites it while you look, its new
                  words decrypt in (React Bits' Decrypted Text). */}
              <p className="text-body text-fg">
                <DecryptedText text={about.value} />
              </p>
            </Caption>
          )}
        </>
      )}
      <Caption label="Folder">
        <span className="font-mono text-small text-muted">{project.path}</span>
      </Caption>
      <Link
        to="/projects/$projectId/facts"
        params={{projectId: project.id}}
        className="group flex w-fit cursor-default items-center gap-6 pt-2 text-body text-muted outline-none hover:text-fg-soft focus-visible:text-fg"
      >
        {allFactsLabel(factCount)}
        <Icon
          icon={ArrowRight}
          size={12}
          className="transition-transform duration-120 motion-safe:group-hover:translate-x-2"
        />
      </Link>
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
            tagIds: about?.tagIds ?? [],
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
        <LockedField
          label="Base branch"
          value={project.baseBranch}
          hint="Every task branches from it"
          mono
          className="flex-1"
        />
      </div>
    </EditPanel>
  );
}
