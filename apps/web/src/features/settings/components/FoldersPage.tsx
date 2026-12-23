import {Button, Icon} from '@tukod/ui';
import {CircleX, FolderGit2, FolderOpen} from 'lucide-react';
import {useState} from 'react';
import {useSettings} from '@/api/settings';
import {messageOf} from '@/lib/api';
import {usePickFolder, useSetWorktreeRoot} from '../api/settings';
import {MiddlePath} from './MiddlePath';
import {SettingRow} from './SettingRow';

/**
 * Settings' Folders page (handover §8, Folders): where new tasks' worktrees
 * go, changed with the system's folder picker or reset to tukod's own.
 * Nothing moves: tasks already made keep their folders.
 */
export function FoldersPage() {
  const {data: settings} = useSettings();
  const pickFolder = usePickFolder();
  const setRoot = useSetWorktreeRoot();
  const [refusal, setRefusal] = useState<string | null>(null);
  const atDefault = settings.worktreeRoot === settings.defaultWorktreeRoot;

  async function run(work: () => Promise<unknown>): Promise<void> {
    setRefusal(null);
    try {
      await work();
    } catch (e) {
      setRefusal(messageOf(e));
    }
  }

  const change = () =>
    run(async () => {
      const path = await pickFolder.mutateAsync();
      if (path !== null) await setRoot.mutateAsync({path});
    });
  const reset = () => run(() => setRoot.mutateAsync({path: null}));

  return (
    <div className="flex flex-col pt-6 pb-20">
      <SettingRow
        icon={FolderGit2}
        name="Worktrees"
        below={
          <>
            {refusal && (
              <p role="alert" className="flex items-center gap-6 text-failed">
                <Icon icon={CircleX} size={12} />
                {refusal}
              </p>
            )}
            {!atDefault && <p>Default: {settings.defaultWorktreeRoot}</p>}
            <p>
              A change applies to new tasks. Existing tasks keep their folders.
            </p>
          </>
        }
      >
        <MiddlePath path={settings.worktreeRoot} className="flex-1" />
        <Button icon={FolderOpen} onClick={change}>
          Change…
        </Button>
        {!atDefault && (
          <button
            type="button"
            onClick={() => void reset()}
            className="shrink-0 cursor-default text-body text-muted outline-none transition-colors duration-120 hover:text-fg-soft focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
          >
            Reset to default
          </button>
        )}
      </SettingRow>
    </div>
  );
}
