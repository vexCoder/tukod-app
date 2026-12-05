import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
} from '@ui-sdk/react/combobox';
import {Check, Plus} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {useState} from 'react';
import {cn} from '../../utils/cn';
import {focusBack} from '../../utils/focus';
import {GLIDE} from '../../utils/motion';
import {Icon} from '../base/Icon';
import {Tag} from './Tag';

export interface TagChoice {
  id: string;
  label: string;
}

export interface TagPickerProps {
  /** The project's tags. */
  tags: readonly TagChoice[];
  /** The ones picked, by id. */
  value: string[];
  onValueChange: (value: string[]) => void;
  className?: string;
}

/** The tags on something, each with its ×, and a + to find and add more. */
export function TagPicker({
  tags,
  value,
  onValueChange,
  className,
}: TagPickerProps) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const labelOf = (id: string) => tags.find(t => t.id === id)?.label ?? id;
  return (
    <div className={cn('flex flex-wrap items-center gap-4', className)}>
      <AnimatePresence initial={false} mode="popLayout">
        {value.map(id => (
          <motion.span
            key={id}
            layout
            initial={{opacity: 0, scale: 0.8}}
            animate={{opacity: 1, scale: 1}}
            exit={{opacity: 0, scale: 0.8}}
            transition={GLIDE}
            className="inline-flex"
          >
            <Tag
              name={labelOf(id)}
              onRemove={() => onValueChange(value.filter(t => t !== id))}
            />
          </motion.span>
        ))}
      </AnimatePresence>
      <motion.span layout transition={GLIDE} className="inline-flex">
        <Combobox
          multiple
          value={value}
          onValueChange={next => onValueChange(next)}
          itemToLabel={labelOf}
          onOpenChangeComplete={open => {
            if (!open) focusBack(button, content);
          }}
        >
          <ComboboxTrigger
            ref={setButton}
            aria-label="Add a tag"
            className="inline-flex cursor-default text-faint outline-none hover:text-muted focus-visible:text-fg"
          >
            <Icon icon={Plus} size={12} />
          </ComboboxTrigger>
          <ComboboxContent
            ref={setContent}
            anchor={button}
            align="start"
            className="w-200 border border-edge bg-raised shadow-dialog outline-none origin-(--transform-origin) transition-[opacity,scale] duration-180 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in"
          >
            <ComboboxInput
              autoFocus
              aria-label="Find a tag"
              placeholder="Find a tag…"
              className="w-full border-b border-line bg-transparent px-10 py-8 text-small text-fg outline-none placeholder:text-faint"
            />
            <ComboboxList className="p-4">
              {tags.map(tag => (
                <ComboboxItem
                  key={tag.id}
                  value={tag.id}
                  label={tag.label}
                  className="flex h-28 cursor-default items-center gap-8 px-8 text-body text-fg-soft outline-none data-highlighted:bg-hover data-selected:text-fg"
                >
                  <span className="flex-1">{tag.label}</span>
                  <ComboboxItemIndicator className="inline-flex text-accent-ink">
                    <Icon icon={Check} size={12} />
                  </ComboboxItemIndicator>
                </ComboboxItem>
              ))}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </motion.span>
    </div>
  );
}
