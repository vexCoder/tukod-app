import {EmptyLayout, EmptyState, PageTitle} from '@tukod/ui';
import type {LucideIcon} from 'lucide-react';
import {useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {WorkflowPicker} from './WorkflowPicker';

/** The project's workflow is gone: its board or its list picks another. */
export function NoBoard({
  projectId,
  title,
  icon,
}: {
  projectId: string;
  /** The page's, like `Board`. */
  title: string;
  icon: LucideIcon;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <ScreenBar>
        <PageTitle title={title} />
      </ScreenBar>
      <EmptyLayout>
        <EmptyState
          icon={icon}
          title="No workflow yet"
          action={
            <WorkflowPicker
              projectId={projectId}
              value={null}
              onError={setError}
            />
          }
        >
          {error ?? 'The board’s columns come from a workflow. Pick one.'}
        </EmptyState>
      </EmptyLayout>
    </>
  );
}
