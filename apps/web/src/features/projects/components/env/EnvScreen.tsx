import {
  AddRow,
  ConfirmDialog,
  Icon,
  ListEditor,
  ListGroup,
  ListLayout,
  type MenuAction,
  MoreMenu,
  PageTitle,
  SlideIn,
  SlideList,
  TextField,
} from '@tukod/ui';
import {Copy, KeyRound, Pencil, X} from 'lucide-react';
import {useState} from 'react';
import {useEnvs} from '@/api/files';
import {ScreenBar} from '@/components/layout/bar-slots';
import {type Env, messageOf} from '@/lib/api';
import {useAsked} from '@/stores/asks';
import {useAddEnv, useRemoveEnv, useRenameEnv} from '../../api/envs';
import {EnvLines} from './EnvLines';

/** What is being named: a new env, a copy of one, or one under a new name. */
type Naming =
  | {kind: 'new'}
  | {kind: 'copy'; of: Pick<Env, 'name'> & {id: string | null}}
  | {kind: 'rename'; env: Env};

/**
 * The .env files the project's tasks can have: Default, which is the
 * project's own, then the ones added, each opened in place.
 */
export function EnvScreen({projectId}: {projectId: string}) {
  const {data: envs} = useEnvs(projectId);
  const remove = useRemoveEnv(projectId);
  const [naming, setNaming] = useState<Naming | null>(null);
  /** The env whose removal was last asked about; kept while the question closes. */
  const [asked, setAsked] = useState<Env | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useAsked('add-env', projectId, () => setNaming({kind: 'new'}));

  const copy = (id: string | null, name: string): MenuAction => ({
    label: 'Duplicate…',
    icon: Copy,
    onSelect: () => setNaming({kind: 'copy', of: {id, name}}),
  });
  const editor = naming && (
    <EnvEditor
      key={naming.kind}
      projectId={projectId}
      naming={naming}
      onDone={() => setNaming(null)}
    />
  );

  return (
    <>
      <ScreenBar>
        <PageTitle title="Env" count={1 + envs.length}>
          <span className="text-small text-faint">
            · each task gets one of these as its .env
          </span>
        </PageTitle>
      </ScreenBar>
      <ListLayout notice={error}>
        <ListGroup
          icon={<Icon icon={KeyRound} className="text-muted" />}
          title="Default"
          note="the project's own .env, changed in its folder"
          defaultOpen={false}
          actions={
            <MoreMenu
              label="Default's actions"
              small
              actions={[copy(null, 'Default')]}
            />
          }
        >
          <EnvLines projectId={projectId} />
        </ListGroup>
        <SlideList>
          {envs.map(env => (
            <SlideIn key={env.id}>
              {naming?.kind === 'rename' && naming.env.id === env.id ? (
                editor
              ) : (
                <ListGroup
                  icon={<Icon icon={KeyRound} className="text-muted" />}
                  title={env.name}
                  defaultOpen={false}
                  actions={
                    <MoreMenu
                      label={`${env.name}'s actions`}
                      small
                      actions={[
                        copy(env.id, env.name),
                        {
                          label: 'Rename…',
                          icon: Pencil,
                          onSelect: () => setNaming({kind: 'rename', env}),
                        },
                        {
                          label: 'Remove…',
                          icon: X,
                          danger: true,
                          onSelect: () => {
                            setError(null);
                            setAsked(env);
                            setAsking(true);
                          },
                        },
                      ]}
                    />
                  }
                >
                  <EnvLines projectId={projectId} env={env} />
                </ListGroup>
              )}
            </SlideIn>
          ))}
        </SlideList>
        {naming === null || naming.kind === 'rename' ? (
          <AddRow label="Add env" onAdd={() => setNaming({kind: 'new'})} />
        ) : (
          editor
        )}
      </ListLayout>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Remove ${asked?.name ?? 'the env'}?`}
        cancelLabel="Keep it"
        confirmLabel="Remove env"
        onConfirm={async () => {
          try {
            if (asked) await remove.mutateAsync({id: asked.id});
          } catch (e) {
            setError(messageOf(e));
          }
          setAsking(false);
        }}
      >
        What is in it is deleted for good. The project’s own .env stays as it
        is.
      </ConfirmDialog>
    </>
  );
}

interface EnvEditorProps {
  projectId: string;
  naming: Naming;
  /** Saved or given up: it closes. */
  onDone: () => void;
}

/** An env's name, and for a new one, a whole .env to start from. */
function EnvEditor({projectId, naming, onDone}: EnvEditorProps) {
  const add = useAddEnv(projectId);
  const rename = useRenameEnv(projectId);
  const [name, setName] = useState(
    naming.kind === 'rename' ? naming.env.name : '',
  );
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function confirm(): Promise<void> {
    try {
      if (naming.kind === 'rename') {
        await rename.mutateAsync({id: naming.env.id, name});
      } else if (naming.kind === 'copy') {
        await add.mutateAsync({projectId, name, copyOf: naming.of.id});
      } else {
        await add.mutateAsync({projectId, name, text});
      }
      onDone();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ListEditor
      icon={KeyRound}
      hint={
        naming.kind === 'copy' ? `Starts as a copy of ${naming.of.name}` : ''
      }
      confirmLabel={
        {new: 'Add', copy: 'Duplicate', rename: 'Rename'}[naming.kind]
      }
      confirmDisabled={name.trim() === ''}
      onConfirm={confirm}
      onCancel={onDone}
    >
      <TextField
        label="Name"
        value={name}
        onValueChange={value => {
          setName(value);
          setError(null);
        }}
        placeholder="Local"
        error={error}
        autoFocus
      />
      {naming.kind === 'new' && (
        <TextField
          label=".env"
          value={text}
          onValueChange={setText}
          placeholder="Paste a whole .env, or leave it empty and add lines after"
          mono
          multiline
          boxed
        />
      )}
    </ListEditor>
  );
}
