import {Link, useNavigate, useParams} from '@tanstack/react-router';
import {IconButton, Sidebar, SidebarItem, SidebarSection} from '@tukod/ui';
import {Plus, SquareKanban, Workflow} from 'lucide-react';
import {useState} from 'react';
import {SlideIn, SlideList} from '@/components/motion/SlideIn';
import {
  useColumnCounts,
  useCreateWorkflow,
  useTaskBoards,
  useWorkflows,
} from '../api/workflows';
import {NameDialog} from './WorkflowDialogs';

/** The workflow editor's sidebar: the saved workflows, then the active tasks' boards, each with its columns' count. */
export function WorkflowsSidebar() {
  const {data: workflows} = useWorkflows();
  const counts = useColumnCounts(workflows.map(w => w.id));
  const boards = useTaskBoards();
  const {workflowId: openId} = useParams({strict: false});
  const [creating, setCreating] = useState(false);
  const create = useCreateWorkflow();
  const navigate = useNavigate();
  return (
    <>
      <Sidebar
        title="Workflows"
        actions={
          <IconButton
            icon={Plus}
            size={16}
            label="New workflow"
            onClick={() => setCreating(true)}
            className="size-26 hover:bg-hover"
          />
        }
      >
        <SidebarSection title="Saved">
          <SlideList>
            {workflows.map(w => (
              <SlideIn key={w.id}>
                <SidebarItem
                  icon={Workflow}
                  label={w.name}
                  count={counts.get(w.id)}
                  open={w.id === openId}
                  render={
                    <Link
                      to="/workflows/$workflowId"
                      params={{workflowId: w.id}}
                    />
                  }
                />
              </SlideIn>
            ))}
          </SlideList>
        </SidebarSection>
        {boards.length > 0 && (
          <SidebarSection title="Task boards">
            <SlideList>
              {boards.map(({task, workflowId, columns}) => (
                <SlideIn key={workflowId}>
                  <SidebarItem
                    icon={SquareKanban}
                    label={`${task.key} ${task.title}`}
                    count={columns}
                    open={workflowId === openId}
                    render={
                      <Link to="/workflows/$workflowId" params={{workflowId}} />
                    }
                  />
                </SlideIn>
              ))}
            </SlideList>
          </SidebarSection>
        )}
      </Sidebar>
      {creating && (
        <NameDialog
          title="New workflow"
          confirmLabel="Add workflow"
          onSave={async name => {
            const made = await create.mutateAsync({name});
            await navigate({
              to: '/workflows/$workflowId',
              params: {workflowId: made.id},
            });
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}
