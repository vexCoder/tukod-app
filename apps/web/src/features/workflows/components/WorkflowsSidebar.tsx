import {Link, useNavigate, useParams} from '@tanstack/react-router';
import {
  IconButton,
  NodePalette,
  Sidebar,
  SidebarItem,
  SlideIn,
  SlideList,
} from '@tukod/ui';
import {CopyPlus, Pencil, Plus, Trash2, Workflow} from 'lucide-react';
import {useState} from 'react';
import type {WorkflowSummary} from '@/lib/api';
import {useAsked} from '@/stores/asks';
import {
  useCreateWorkflow,
  useDuplicateWorkflow,
  useForgetWorkflow,
  useNodeCounts,
  useNodeTypes,
  useRemoveWorkflow,
  useRenameWorkflow,
  useWorkflows,
} from '../api/workflows';
import {usePalette} from '../stores/palette';
import {paletteOf} from '../utils/catalog';
import {NameDialog, RemoveWorkflowDialog} from './WorkflowDialogs';

/**
 * The workflow editor's sidebar (handover §6, The window): the saved
 * workflows, each with its count of nodes, and a menu to rename, duplicate
 * or delete it; then the node palette, dragged onto the canvas or clicked to add.
 */
export function WorkflowsSidebar() {
  const {data: workflows} = useWorkflows();
  const {data: types} = useNodeTypes();
  const counts = useNodeCounts(workflows.map(w => w.id));
  const {workflowId: openId} = useParams({strict: false});
  const [creating, setCreating] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  useAsked('new-workflow', null, () => setCreating(true));
  const create = useCreateWorkflow();
  const duplicate = useDuplicateWorkflow();
  const navigate = useNavigate();
  const open = (workflowId: string) =>
    navigate({to: '/workflows/$workflowId', params: {workflowId}});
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
                actions={[
                  {
                    label: 'Rename…',
                    icon: Pencil,
                    onSelect: () => setAsking({what: 'rename', workflow: w}),
                  },
                  {
                    label: 'Duplicate',
                    icon: CopyPlus,
                    onSelect: () =>
                      duplicate.mutate(
                        {id: w.id},
                        {onSuccess: made => void open(made.id)},
                      ),
                  },
                  {
                    label: 'Delete…',
                    icon: Trash2,
                    danger: true,
                    // There is always one for a project to run on.
                    disabled: workflows.length <= 1,
                    onSelect: () => setAsking({what: 'delete', workflow: w}),
                  },
                ]}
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
            await open(made.id);
          }}
          onClose={() => setCreating(false)}
        />
      )}
      {asking && (
        <WorkflowAsks
          {...asking}
          open={asking.workflow.id === openId}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}

/** What a workflow's menu asks about it: its new name, or whether to delete it. */
interface Asking {
  what: 'rename' | 'delete';
  workflow: WorkflowSummary;
}

function WorkflowAsks({
  what,
  workflow: {id, name},
  open,
  onClose,
}: Asking & {
  /** It is the one the editor shows. */
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const rename = useRenameWorkflow();
  const remove = useRemoveWorkflow();
  const forget = useForgetWorkflow();
  if (what === 'rename') {
    return (
      <NameDialog
        title="Rename workflow"
        confirmLabel="Rename"
        initial={name}
        onSave={next => rename.mutateAsync({id, name: next})}
        onClose={onClose}
      />
    );
  }
  return (
    <RemoveWorkflowDialog
      name={name}
      onClose={onClose}
      onRemove={async () => {
        await remove.mutateAsync({id});
        // The workflows' own page opens the first one left.
        if (open) await navigate({to: '/workflows'});
        forget(id);
        onClose();
      }}
    />
  );
}
