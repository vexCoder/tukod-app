import {Button} from '@ui-sdk/react/button';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
} from '@ui-sdk/react/combobox';
import {Check, Plus, Search} from 'lucide-react';
import {useState} from 'react';
import {cn} from '../../utils/cn';
import {focusBack} from '../../utils/focus';
import {Icon} from '../base/Icon';

export interface FilterOption {
  value: string;
  label: string;
  /** How many it would show, faint at the end of its row. */
  count?: number;
}

export interface FilterProps {
  /** What it filters by, like `Labels`. */
  label: string;
  options: FilterOption[];
  /** The values picked. None shows everything. */
  value: string[];
  onValueChange: (value: string[]) => void;
  className?: string;
}

/**
 * A dashed chip in the window bar, showing what it filters by and the values
 * picked. It opens a list to search and tick values in, and to clear them.
 */
export function Filter({
  label,
  options,
  value,
  onValueChange,
  className,
}: FilterProps) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const [query, setQuery] = useState('');
  const labelOf = (v: string) => options.find(o => o.value === v)?.label ?? v;
  const noun = label.toLowerCase();

  return (
    <Combobox
      multiple
      value={value}
      onValueChange={next => onValueChange(next)}
      itemToLabel={labelOf}
      onOpenChangeComplete={open => {
        if (!open) focusBack(button, content);
      }}
      query={query}
      onQueryChange={setQuery}
      onOpenChange={open => {
        if (open) setQuery('');
      }}
    >
      <ComboboxTrigger
        ref={setButton}
        className={cn(
          'inline-flex h-control-sm cursor-default items-center gap-6 border border-dashed border-dash px-8 text-small text-fg-soft outline-none',
          'hover:border-faint focus-visible:border-solid focus-visible:border-accent-ink data-open:border-faint',
          className,
        )}
      >
        <Icon icon={Plus} size={12} className="text-muted" />
        {label}
        {value.length > 0 && (
          <>
            <span aria-hidden className="h-14 w-1 bg-chip" />
            {value.map(v => (
              <span
                key={v}
                className="px-1 text-caption text-fg transition duration-180 motion-safe:starting:-translate-x-2 starting:opacity-0"
              >
                {labelOf(v)}
              </span>
            ))}
          </>
        )}
      </ComboboxTrigger>
      <ComboboxContent
        ref={setContent}
        anchor={button}
        align="start"
        sideOffset={4}
        className="w-220 border border-edge bg-raised shadow-dialog outline-none origin-(--transform-origin) transition-[opacity,scale] duration-180 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in"
      >
        <div className="flex items-center gap-8 border-b border-line px-10 py-8">
          <Icon icon={Search} className="text-faint" />
          <ComboboxInput
            autoFocus
            aria-label={`Filter ${noun}`}
            placeholder={`Filter ${noun}…`}
            className="min-w-0 flex-1 bg-transparent text-small text-fg outline-none placeholder:text-faint"
          />
        </div>
        <ComboboxEmpty className="px-12 py-8 text-small text-faint">
          No {noun} match.
        </ComboboxEmpty>
        <ComboboxList className="p-4">
          {options.map(option => (
            <ComboboxItem
              key={option.value}
              value={option.value}
              label={option.label}
              className="group flex h-28 cursor-default items-center gap-8 px-8 text-body text-fg-soft data-highlighted:bg-hover data-selected:text-fg"
            >
              <span className="flex size-14 shrink-0 items-center justify-center border border-control-line group-data-selected:border-accent-ink group-data-selected:bg-accent">
                <ComboboxItemIndicator className="inline-flex text-on-accent">
                  <Icon icon={Check} size={12} />
                </ComboboxItemIndicator>
              </span>
              <span className="flex-1">{option.label}</span>
              {option.count !== undefined && (
                <span aria-hidden className="text-small text-faint">
                  {option.count}
                </span>
              )}
            </ComboboxItem>
          ))}
        </ComboboxList>
        <Button
          onClick={() => onValueChange([])}
          className="w-full cursor-default border-t border-line px-12 py-8 text-small text-muted outline-none hover:text-fg-soft focus-visible:text-fg"
        >
          Clear filter
        </Button>
      </ComboboxContent>
    </Combobox>
  );
}
