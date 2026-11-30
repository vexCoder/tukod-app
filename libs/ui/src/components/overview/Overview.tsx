import {Button} from '@ui-sdk/react/button';
import {
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
} from '@ui-sdk/react/tree';
import {
  ChevronRight,
  FileCode,
  FileText,
  Folder,
  FolderOpen,
  type LucideIcon,
  MessageSquarePlus,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import type {ReactNode} from 'react';
import ClickSpark from '../../bits/ClickSpark';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {useEntering} from '../lists/SlideList';
import {Count} from '../marks/Count';
import {Tag} from '../marks/Tag';

export interface OverviewSectionProps {
  title: string;
  /** How many it holds, which ticks as it changes; or a few words, like `1 open · 2 answered`. */
  count?: number | string;
  /** Adds one, from the + at the end of its head. */
  onAdd?: () => unknown;
  /** Shows the + only while the section is hovered or has the focus, as the plan's sections do. */
  addOnHover?: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * A section of the project's overview, or of a task's plan: a head with its
 * count and +, then its items. What is inside can show with it while it is
 * hovered, with `group-hover/section:`.
 */
export function OverviewSection({
  title,
  count,
  onAdd,
  addOnHover,
  children,
  className,
}: OverviewSectionProps) {
  return (
    <section
      aria-label={title}
      className={cn('group/section flex flex-col gap-10', className)}
    >
      <div className="flex items-center gap-8">
        <h2 className="text-body font-semibold text-fg-soft">{title}</h2>
        {typeof count === 'number' && (
          <Count value={count} className="text-small text-faint" />
        )}
        {typeof count === 'string' && (
          <span className="text-small text-faint">{count}</span>
        )}
        <span className="flex-1" />
        {onAdd && (
          <Button
            aria-label={`Add to ${title}`}
            onClick={onAdd}
            className={cn(
              'inline-flex cursor-default text-faint outline-none hover:text-muted focus-visible:text-fg',
              addOnHover &&
                'opacity-0 transition-opacity duration-120 group-focus-within/section:opacity-100 group-hover/section:opacity-100',
            )}
          >
            <Icon icon={Plus} />
          </Button>
        )}
      </div>
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

export interface OverviewItemProps {
  icon: LucideIcon;
  /** What it is, like a rule, a tool or a command. */
  label: string;
  /** The label is code, like a command, shown mono. */
  mono?: boolean;
  /** A few words beside it, like `strict, ESM`. */
  note?: string;
  /** More of it, under it, like a rule's why. */
  description?: string;
  /** Its tags, quiet beside it. */
  tags?: readonly string[];
  /** Hands it to the chat, as a where-tag in the composer. */
  onAsk?: () => unknown;
  onEdit?: () => unknown;
  onRemove?: () => unknown;
  className?: string;
}

/** One item of an overview section, its actions shown while hovered. */
export function OverviewItem({
  icon,
  label,
  mono,
  note,
  description,
  tags = [],
  onAsk,
  onEdit,
  onRemove,
  className,
}: OverviewItemProps) {
  const action =
    'inline-flex cursor-default items-center gap-6 text-muted outline-none hover:text-fg-soft focus-visible:text-fg';
  // It fades in when it comes, but not with its list's first show.
  const entering = useEntering();
  return (
    <div
      className={cn(
        'group flex flex-col gap-1 py-4 transition duration-180',
        entering && 'starting:opacity-0 motion-safe:starting:translate-y-2',
        className,
      )}
    >
      <div className="flex min-h-16 items-center gap-8">
        <Icon icon={icon} className="text-muted" />
        <span
          className={cn(
            'text-fg-soft',
            mono ? 'font-mono text-small' : 'text-body',
          )}
        >
          {label}
        </span>
        {note && <span className="text-small text-faint">{note}</span>}
        {tags.map(tag => (
          <Tag key={tag} name={tag} quiet />
        ))}
        <span className="flex-1" />
        <span className="flex items-center gap-10 opacity-0 transition-opacity duration-120 group-focus-within:opacity-100 group-hover:opacity-100">
          {onAsk && (
            <Button
              onClick={onAsk}
              className={cn(action, 'relative text-small')}
            >
              {/* Sparks as it drops the fact into the composer (React Bits' Click Spark). */}
              <ClickSpark />
              <Icon icon={MessageSquarePlus} size={12} />
              Ask the chat
            </Button>
          )}
          {onEdit && (
            <Button
              aria-label={`Edit ${label}`}
              onClick={onEdit}
              className={action}
            >
              <Icon icon={Pencil} size={12} />
            </Button>
          )}
          {onRemove && (
            <Button
              aria-label={`Remove ${label}`}
              onClick={onRemove}
              className={action}
            >
              <Icon icon={X} />
            </Button>
          )}
        </span>
      </div>
      {description && (
        <p className="pb-2 pl-20 text-small text-faint">{description}</p>
      )}
    </div>
  );
}

export interface FileNode {
  /** Its path from the repo's root, unique in the tree. */
  id: string;
  /** What it shows, like `apps/` or `src/api/routers/`. */
  name: string;
  /** What it is for, faint beside it. */
  note?: string;
  tags?: readonly string[];
  /** It is a file, not a folder: no children, and a file's mark. */
  file?: boolean;
  children?: readonly FileNode[];
}

export interface FileTreeProps {
  /** What it shows, like `Folders`. */
  label: string;
  nodes: readonly FileNode[];
  /** The folders open at first, by id. */
  defaultExpanded?: string[];
  className?: string;
}

/** The repo's folders that matter, each with what it is for, guides down each level. */
export function FileTree({
  label,
  nodes,
  defaultExpanded,
  className,
}: FileTreeProps) {
  return (
    <Tree
      aria-label={label}
      mode="none"
      defaultExpanded={defaultExpanded}
      className={cn('flex flex-col', className)}
    >
      {nodes.map(node => (
        <FileRow key={node.id} node={node} depth={0} />
      ))}
    </Tree>
  );
}

/** A file whose mark is code's, like `schema.ts`; any other file gets a page's. */
const CODE = /\.(c|m)?(j|t)sx?$|\.(json|css|html|py|rs|go|sql|sh)$/;

/** The name column, narrower each level so the notes line up. */
const NAME_WIDTH = ['w-250', 'w-232', 'w-214', 'w-196', 'w-178'];

function FileRow({node, depth}: {node: FileNode; depth: number}) {
  const branch = !node.file && (node.children?.length ?? 0) > 0;
  return (
    <TreeItem value={node.id} className="group/item">
      <TreeItemLabel className="group flex h-26 cursor-default items-center outline-none hover:bg-hover focus-visible:bg-hover">
        {Array.from({length: depth}, (_, at) => (
          <span
            // Guides have no identity of their own; their level is it.
            // eslint-disable-next-line react/no-array-index-key
            key={at}
            aria-hidden
            className="flex h-26 w-18 shrink-0 justify-center"
          >
            <span className="w-1 bg-guide" />
          </span>
        ))}
        <span className="flex w-18 shrink-0 justify-center">
          {branch && (
            <TreeItemIndicator className="inline-flex text-faint">
              <Icon
                icon={ChevronRight}
                size={12}
                className="transition-transform group-data-expanded:rotate-90"
              />
            </TreeItemIndicator>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-8 pl-2">
          <span className="inline-flex text-muted">
            {node.file ? (
              <Icon icon={CODE.test(node.name) ? FileCode : FileText} />
            ) : (
              <>
                <Icon icon={Folder} className="group-data-expanded:hidden" />
                <Icon
                  icon={FolderOpen}
                  className="hidden group-data-expanded:inline"
                />
              </>
            )}
          </span>
          <span
            className={cn(
              'shrink-0 truncate font-mono text-small',
              NAME_WIDTH[Math.min(depth, NAME_WIDTH.length - 1)],
              depth === 0 ? 'text-fg' : 'text-fg-soft',
            )}
          >
            {node.name}
          </span>
          {node.note && (
            <span className="truncate text-small text-faint">{node.note}</span>
          )}
          {node.tags?.map(tag => (
            <Tag key={tag} name={tag} quiet />
          ))}
        </span>
      </TreeItemLabel>
      {branch && (
        <TreeGroup>
          {node.children?.map(child => (
            <FileRow key={child.id} node={child} depth={depth + 1} />
          ))}
        </TreeGroup>
      )}
    </TreeItem>
  );
}
