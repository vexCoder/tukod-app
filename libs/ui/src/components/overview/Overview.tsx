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
import {LabelChip} from '../marks/LabelChip';

export interface OverviewSectionProps {
  title: string;
  /** How many it holds, which ticks as it changes; or a few words, like `1 open · 2 answered`. */
  count?: number | string;
  /** Adds one, from the + at the end of its head. */
  onAdd?: () => unknown;
  /** The + in words, like `Add person`; without them it is a bare +. */
  addLabel?: string;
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
  addLabel,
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
            aria-label={addLabel ?? `Add to ${title}`}
            onClick={onAdd}
            className={cn(
              'inline-flex cursor-default items-center gap-6 text-small outline-none focus-visible:text-fg',
              addLabel
                ? 'text-muted hover:text-fg-soft'
                : 'text-faint hover:text-muted',
              addOnHover &&
                'opacity-0 transition-opacity duration-120 group-focus-within/section:opacity-100 group-hover/section:opacity-100',
            )}
          >
            <Icon icon={Plus} />
            {addLabel}
          </Button>
        )}
      </div>
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

export interface OverviewItemProps {
  icon: LucideIcon;
  /** Its short name, 2–5 words, like `Language` or `No Xero calls`. */
  label: string;
  /** Its label is code, like a command (`pnpm dev`) or a path, shown mono. */
  mono?: boolean;
  /** What it says in full, under its name, wrapping: `code` reads as code. */
  value?: string;
  /** Its labels, quiet after its name, wrapping under it on a short line. */
  labels?: readonly string[];
  /** Hands it to the chat, as a fact label in the composer. */
  onAsk?: () => unknown;
  onEdit?: () => unknown;
  onRemove?: () => unknown;
  className?: string;
}

/**
 * One fact of an overview section: its short name after its mark, with its
 * labels, and what it says in full under it (design/tukod.figcraft, Overview ›
 * Fact row). Its actions show at the end of its name's line while hovered;
 * they keep their width, and the name and labels give way.
 */
export function OverviewItem({
  icon,
  label,
  mono,
  value,
  labels = [],
  onAsk,
  onEdit,
  onRemove,
  className,
}: OverviewItemProps) {
  const action =
    'inline-flex shrink-0 cursor-default items-center gap-6 whitespace-nowrap text-muted outline-none hover:text-fg-soft focus-visible:text-fg';
  // It fades in when it comes, but not with its list's first show.
  const entering = useEntering();
  return (
    <div
      className={cn(
        'group flex flex-col gap-2 py-4 transition duration-180',
        entering && 'starting:opacity-0 motion-safe:starting:translate-y-2',
        className,
      )}
    >
      <div className="flex min-h-20 items-start gap-8">
        <Icon icon={icon} size={14} className="mt-3 shrink-0 text-muted" />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-8 gap-y-4">
          <span
            className={cn(
              'min-w-0 text-fg select-text',
              mono ? 'font-mono text-small' : 'text-body',
            )}
          >
            {label}
          </span>
          {labels.map(label => (
            <LabelChip key={label} name={label} quiet />
          ))}
        </span>
        <span className="flex shrink-0 items-center gap-10 opacity-0 transition-opacity duration-120 group-focus-within:opacity-100 group-hover:opacity-100">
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
      {value && (
        <p className="pl-21 text-body leading-[1.55] wrap-anywhere text-muted select-text">
          <WithCode text={value} />
        </p>
      )}
    </div>
  );
}

export interface OverviewRowProps {
  icon: LucideIcon;
  /** What its values are, like `Framework`. */
  label: string;
  /** Its values, one under the other: each an `OverviewValue`. */
  children: ReactNode;
}

/**
 * The facts of a section that share a label: the label once, fainter, and
 * its values down beside it, all starting at the same place; under it where
 * there is no room beside.
 */
export function OverviewRow({icon, label, children}: OverviewRowProps) {
  return (
    <div role="group" aria-label={label} className="@container">
      <div className="flex flex-col gap-x-8 gap-y-2 py-6 @min-[400px]:flex-row">
        <span className="flex min-h-22 w-142 shrink-0 items-start gap-8 pt-1 text-body text-muted">
          <Icon icon={icon} size={14} className="mt-3 shrink-0" />
          <span className="min-w-0 wrap-anywhere select-text">{label}</span>
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-6 pl-22 @min-[400px]:pl-0">
          {children}
        </div>
      </div>
    </div>
  );
}

export interface OverviewValueProps {
  /** Its row's label, which names its actions with it. */
  label: string;
  /** What it says, wrapping: `code` reads as code. */
  value: string;
  /** Its own labels, quiet after it. */
  labels?: readonly string[];
  /** Hands it to the chat, as a fact label in the composer. */
  onAsk?: () => unknown;
  onEdit?: () => unknown;
  onRemove?: () => unknown;
}

/** One value of an overview row, bright, with its own labels, and its actions while it is hovered. */
export function OverviewValue({
  label,
  value,
  labels = [],
  onAsk,
  onEdit,
  onRemove,
}: OverviewValueProps) {
  const name = value ? `${label}: ${value}` : label;
  const actions = [
    {icon: MessageSquarePlus, does: 'Ask the chat', run: onAsk},
    {icon: Pencil, does: `Edit ${name}`, run: onEdit},
    {icon: X, does: `Remove ${name}`, run: onRemove},
  ];
  return (
    <div className="group flex min-h-22 flex-wrap items-center gap-x-8 gap-y-4">
      <span className="min-w-0 text-body wrap-anywhere text-fg select-text">
        <WithCode text={value} />
      </span>
      {labels.map(label => (
        <LabelChip key={label} name={label} quiet />
      ))}
      <span className="flex shrink-0 items-center gap-8 pl-2 opacity-0 transition-opacity duration-120 group-focus-within:opacity-100 group-hover:opacity-100">
        {actions.map(
          ({icon, does, run}) =>
            run && (
              <Button
                key={does}
                aria-label={does}
                title={does}
                onClick={run}
                className="relative inline-flex cursor-default text-muted outline-none hover:text-fg-soft focus-visible:text-fg"
              >
                {run === onAsk && <ClickSpark />}
                <Icon icon={icon} size={12} />
              </Button>
            ),
        )}
      </span>
    </div>
  );
}

/** Words with their `code` spans as inline code, as in a chat message. */
export function WithCode({text}: {text: string}) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, at) =>
    part.length > 2 && part.startsWith('`') && part.endsWith('`') ? (
      // A span's place in its text is who it is.
      // eslint-disable-next-line react/no-array-index-key
      <code key={at} className="font-mono text-small text-fg">
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}

export interface FileNode {
  /** Its path from the repo's root, unique in the tree. */
  id: string;
  /** What it shows, like `apps/` or `src/api/routers/`. */
  name: string;
  /** What it is for, faint beside it. */
  note?: string;
  labels?: readonly string[];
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
        <span className="flex min-w-0 flex-1 items-center gap-8 pl-2">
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
              'min-w-0 shrink truncate font-mono text-small',
              NAME_WIDTH[Math.min(depth, NAME_WIDTH.length - 1)],
              depth === 0 ? 'text-fg' : 'text-fg-soft',
            )}
          >
            {node.name}
          </span>
          {node.note && (
            <span className="min-w-0 flex-1 truncate text-small text-faint">
              {node.note}
            </span>
          )}
          {node.labels?.map(label => (
            <LabelChip key={label} name={label} quiet className="shrink-0" />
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
