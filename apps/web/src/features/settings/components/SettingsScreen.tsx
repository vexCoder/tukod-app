import {Link} from '@tanstack/react-router';
import {Button, DocumentLayout, Icon, PageTitle, TextAction} from '@tukod/ui';
import {Bot, CircleX, OctagonX} from 'lucide-react';
import {type ReactNode, useId, useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {messageOf} from '@/lib/api';
import {useStopAllSessions} from '@/features/chats/api/chats';
import {useSavedWorkflows} from '../api/settings';
import {workflowsHint} from '../utils/workflows';

/** The app's settings: the agent every session runs on, stopping every turn, and the saved workflows. */
export function SettingsScreen() {
  const {data: workflows} = useSavedWorkflows();
  const stopAll = useStopAllSessions();
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <ScreenBar>
        <PageTitle title="Settings" />
      </ScreenBar>
      <DocumentLayout
        head={
          // The window bar names the page; this is its look on the page.
          <p aria-hidden className="text-display font-semibold text-fg">
            Settings
          </p>
        }
      >
        <Section title="Agent">
          <p className="flex items-center gap-8">
            <Icon icon={Bot} className="text-muted" />
            <span className="text-body text-fg-soft">Claude Code</span>
            <span className="text-small text-faint">over ACP</span>
          </p>
          <Hint>
            Every chat and every work item runs on it. If a turn says it needs
            you to log in, log in from that turn.
          </Hint>
        </Section>
        <Section title="Turns">
          <Hint>
            Stop every agent’s turn, in every project, and drop what’s queued.
          </Hint>
          <div>
            <Button
              kind="outline"
              icon={OctagonX}
              onClick={async () => {
                setError(null);
                try {
                  await stopAll.mutateAsync();
                } catch (e) {
                  setError(messageOf(e));
                }
              }}
            >
              Stop all turns
            </Button>
          </div>
          {error && (
            <p
              role="alert"
              className="flex items-center gap-6 text-small text-failed"
            >
              <Icon icon={CircleX} size={12} />
              {error}
            </p>
          )}
        </Section>
        <Section title="Workflows" count={workflows.length}>
          <Hint>{workflowsHint(workflows.map(w => w.name))}</Hint>
          <div>
            {/* The workflows open at the first saved one. */}
            <TextAction kind="link" render={<Link to="/workflows" />}>
              Edit workflows
            </TextAction>
          </div>
        </Section>
      </DocumentLayout>
    </>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  /** How many it holds, faint after its title. */
  count?: number;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-10">
      <h2 id={id} className="flex items-center gap-8">
        <span className="text-body font-semibold text-fg-soft">{title}</span>
        {count !== undefined && (
          <span className="text-small text-faint">{count}</span>
        )}
      </h2>
      {children}
    </section>
  );
}

function Hint({children}: {children: ReactNode}) {
  return <p className="text-small text-faint">{children}</p>;
}
