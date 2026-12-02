import {Link, useNavigate, useParams} from '@tanstack/react-router';
import {
  IconButton,
  NodePalette,
  Sidebar,
  SidebarItem,
  SidebarSection,
  SlideIn,
  SlideList,
} from '@tukod/ui';
import {Plus, SquareKanban, Workflow} from 'lucide-react';
import {useState} from 'react';
import {
  useCreateWorkflow,
  useNodeCounts,
  useNodeTypes,
  useTaskBoards,
  useWorkflows,
} from '../api/workflows';
import {usePalette} from '../stores/palette';
import {paletteOf} from '../utils/catalog';
import {NameDialog} from './WorkflowDialogs';

/**
 * The workflow editor's sidebar (handover §6, The window): the saved
 * workflows, then the active tasks' boards, each with its count of nodes;
 * then the node palette, dragged onto the canvas or clicked to add.
 */
export function WorkflowsSidebar() {
  const {data: workflows} = useWorkflows();
  const {data: types} = useNodeTypes();
  const counts = useNodeCounts(workflows.map(w => w.id));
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
            className="size-28 hover:bg-hover"
          />
        }
      >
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
        {boards.length > 0 && (
          <SidebarSection title="Task boards">
            <SlideList>
              {boards.map(({task, workflowId, nodes}) => (
                <SlideIn key={workflowId}>
                  <SidebarItem
                    icon={SquareKanban}
                    label={`${task.key} ${task.title}`}
                    count={nodes}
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
        {openId !== undefined && (
          <NodePalette
            groups={paletteOf(types)}
            onAdd={type => usePalette.getState().add?.(type)}
          />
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
