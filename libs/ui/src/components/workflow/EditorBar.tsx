import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectSeparator,
  SelectTrigger,
} from '@ui-sdk/react/select';
import {Check, ChevronDown} from 'lucide-react';
import {Icon} from '../base/Icon';

export interface EditorTab<T extends string> {
  value: T;
  label: string;
}

export interface EditorTabsProps<T extends string> {
  tabs: ReadonlyArray<EditorTab<T>>;
  value: T;
  onValueChange: (value: T) => void;
}

/** The workflow editor's views, in the window bar: Canvas · Columns · Agents. */
export function EditorTabs<T extends string>({
  tabs,
  value,
  onValueChange,
}: EditorTabsProps<T>) {
  return (
    <SegmentedControl
      aria-label="View"
      value={value}
      onValueChange={next => {
        const picked = tabs.find(t => t.value === next);
        if (picked) onValueChange(picked.value);
      }}
      className="relative isolate inline-flex border border-edge"
    >
      <SegmentedControlIndicator className="absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) -z-1 h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) bg-hover transition-[left,width] duration-180 ease-out" />
      {tabs.map(tab => (
        <SegmentedControlItem
          key={tab.value}
          value={tab.value}
          className="inline-flex cursor-default items-center px-10 py-4 text-small text-muted outline-none transition-colors duration-120 hover:text-fg-soft focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent data-checked:text-fg"
        >
          {tab.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

/** A work item that can be followed. */
export interface FollowItem {
  number: number;
  title: string;
}

export interface FollowPickerProps {
  items: readonly FollowItem[];
  /** The number of the one followed, or `null`. */
  value: number | null;
  onValueChange: (number: number | null) => void;
}

const NONE = 'none';

/**
 * Which work item's run the canvas lights up, at the window bar's right:
 * Following W2 Users table ▾.
 */
export function FollowPicker({items, value, onValueChange}: FollowPickerProps) {
  const picked = items.find(i => i.number === value);
  return (
    <Select
      value={picked ? String(picked.number) : NONE}
      onValueChange={next => {
        if (typeof next !== 'string') return;
        onValueChange(next === NONE ? null : Number(next));
      }}
      items={[
        {value: NONE, label: 'Follow nothing'},
        ...items.map(i => ({
          value: String(i.number),
          label: `W${i.number} ${i.title}`,
        })),
      ]}
    >
      <SelectTrigger
        aria-label="Follow a work item"
        className="flex max-w-320 cursor-default items-center gap-8 border border-edge px-10 py-4 text-left text-small outline-none transition-colors duration-120 hover:bg-hover focus-visible:border-accent data-open:bg-hover"
      >
        {picked ? (
          <>
            <span className="text-faint">Following</span>
            <span className="font-mono text-fg">W{picked.number}</span>
            <span className="min-w-0 truncate text-fg-soft">
              {picked.title}
            </span>
          </>
        ) : (
          <span className="text-muted">Follow a work item</span>
        )}
        <Icon icon={ChevronDown} size={12} className="text-faint" />
      </SelectTrigger>
      <SelectContent className="max-h-[60vh] min-w-(--anchor-width) overflow-y-auto border border-edge bg-raised p-4 shadow-[0_10px_28px_#00000099] outline-none origin-(--transform-origin) transition-[opacity,scale] duration-180 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in">
        {items.map(item => (
          <SelectItem
            key={item.number}
            value={String(item.number)}
            className="flex h-28 cursor-default items-center gap-8 px-8 text-body text-fg-soft outline-none data-highlighted:bg-hover data-selected:text-fg"
          >
            <span className="w-28 font-mono text-small text-faint">
              W{item.number}
            </span>
            <span className="flex-1 truncate">{item.title}</span>
            <SelectItemIndicator className="inline-flex text-accent">
              <Icon icon={Check} size={12} />
            </SelectItemIndicator>
          </SelectItem>
        ))}
        {items.length > 0 && <SelectSeparator className="my-4 h-1 bg-edge" />}
        <SelectItem
          value={NONE}
          className="flex h-28 cursor-default items-center gap-8 px-8 text-body text-muted outline-none data-highlighted:bg-hover"
        >
          {items.length > 0 ? 'Follow nothing' : 'No work items yet'}
        </SelectItem>
      </SelectContent>
    </Select>
  );
}
