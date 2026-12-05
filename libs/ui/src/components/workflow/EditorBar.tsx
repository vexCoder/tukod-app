import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';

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
          className="inline-flex cursor-default items-center px-10 py-4 text-small text-muted outline-none transition-colors duration-120 hover:text-fg-soft focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink data-checked:text-fg"
        >
          {tab.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
