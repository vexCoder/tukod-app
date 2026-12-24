import {Tabs, TabsList, TabsPanel, TabsTab} from '@ui-sdk/react/tabs';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';

export interface PageTab<T extends string> {
  value: T;
  label: string;
  /** What it holds in short, faint after its name, like `3` or `2/4`. */
  count?: string;
  /** Something in it waits on the person: its count is orange. */
  waiting?: boolean;
}

export interface PageTabsProps<T extends string> {
  /** What they are the parts of, read out, like `The task`. */
  label: string;
  tabs: ReadonlyArray<PageTab<T>>;
  value: T;
  onValueChange: (value: T) => void;
  /** What the open one shows. */
  children: ReactNode;
  className?: string;
}

/** The parts of a page, one shown at a time under a line of their names. */
export function PageTabs<T extends string>({
  label,
  tabs,
  value,
  onValueChange,
  children,
  className,
}: PageTabsProps<T>) {
  return (
    <Tabs
      value={value}
      onValueChange={next => {
        const picked = tabs.find(tab => tab.value === next);
        if (picked) onValueChange(picked.value);
      }}
      className={cn('flex flex-col gap-14', className)}
    >
      <TabsList aria-label={label} className="flex gap-24 border-b border-line">
        {tabs.map(tab => (
          <TabsTab
            key={tab.value}
            value={tab.value}
            className={cn(
              'relative flex h-36 cursor-default items-center gap-6 text-body whitespace-nowrap outline-none',
              'transition-colors duration-120 focus-visible:outline-1 focus-visible:outline-accent-ink',
              tab.value === value
                ? 'font-semibold text-fg after:absolute after:inset-x-0 after:-bottom-1 after:h-2 after:bg-fg'
                : 'text-muted hover:text-fg-soft',
            )}
          >
            {tab.label}
            {tab.count && (
              <span
                className={cn(
                  'text-small font-normal',
                  tab.waiting ? 'text-needs-you' : 'text-faint',
                )}
              >
                {tab.count}
              </span>
            )}
          </TabsTab>
        ))}
      </TabsList>
      <TabsPanel value={value} className="outline-none">
        {children}
      </TabsPanel>
    </Tabs>
  );
}
