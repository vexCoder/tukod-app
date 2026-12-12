import {Checking} from './Checking';
import {cn, Icon, RowAction} from '@tukod/ui';
import {CircleX, Copy, Database, FolderOpen, Info} from 'lucide-react';
import {useState} from 'react';
import {useCodingAgents} from '@/api/coding-agents';
import {messageOf} from '@/lib/api';
import {useAbout, useShowDatabase} from '../api/settings';
import {aboutText, versionOf} from '../utils/agents';
import {MiddlePath} from './MiddlePath';
import {SettingRow} from './SettingRow';

/**
 * Settings' About page (handover §8, About): tukod's version, where its
 * database is, and each coding agent's version, read as Settings opens;
 * Copy all copies them as plain text, for a bug report.
 */
export function AboutPage() {
  const {data: about} = useAbout();
  const {agents, checking} = useCodingAgents();
  const showDatabase = useShowDatabase();
  const [error, setError] = useState<string | null>(null);

  async function show(): Promise<void> {
    setError(null);
    try {
      await showDatabase.mutateAsync();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <div className="flex flex-col pt-6 pb-20">
      <SettingRow icon={Info} name="tukod">
        <span className="font-mono text-small text-fg-soft">
          {about.version}
        </span>
      </SettingRow>
      <SettingRow
        icon={Database}
        name="Database"
        below={
          error && (
            <p role="alert" className="flex items-center gap-6 text-failed">
              <Icon icon={CircleX} size={12} />
              {error}
            </p>
          )
        }
      >
        <MiddlePath path={about.databasePath} className="shrink" />
        <RowAction icon={FolderOpen} onClick={show}>
          Show in folder
        </RowAction>
      </SettingRow>
      {checking && <Checking />}
      {agents.map(agent => {
        const version = versionOf(agent);
        return (
          <SettingRow key={agent.id} icon={agent} name={agent.name}>
            <span
              className={cn(
                'truncate',
                version.known
                  ? 'font-mono text-small text-fg-soft'
                  : 'text-small text-faint',
              )}
            >
              {version.text}
            </span>
          </SettingRow>
        );
      })}
      <div className="pt-10 pl-208">
        <RowAction
          icon={Copy}
          onClick={() =>
            navigator.clipboard.writeText(aboutText(about, agents))
          }
        >
          Copy all
        </RowAction>
      </div>
    </div>
  );
}
