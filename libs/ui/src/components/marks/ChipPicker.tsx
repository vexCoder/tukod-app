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
import {type ReactNode, useState} from 'react';
import {cn} from '../../utils/cn';
import {focusBack} from '../../utils/focus';
import {GLIDE} from '../../utils/motion';
import {Icon} from '../base/Icon';

export interface ChipChoice {
  id: string;
  /** What finds it, as it is typed. */
  label: string;
  /** Its row in the list, where it isn't only its label. */
  row?: ReactNode;
}

export interface ChipPickerProps {
  choices: readonly ChipChoice[];
  /** The ones picked, by id. */
  value: string[];
  onValueChange: (value: string[]) => void;
  /** One picked, with its ×. */
  chip: (id: string, onRemove: () => void) => ReactNode;
  /** Names the +, like `Add a label`. */
  add: string;
  /** Said after the +, like `Add task`. */
  words?: string;
  /** Names the field the list is searched with, like `Find a label`. */
  find: string;
  /** The rows are long, like a task's title. */
  wide?: boolean;
  className?: string;
}

/** What is picked, each with its ×, and a + to find and add more. */
export function ChipPicker({
  choices,
  value,
  onValueChange,
  chip,
  add,
  words,
  find,
  wide,
  className,
}: ChipPickerProps) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [content, setContent] = useState<HTMLDivElement | null>(null);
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
            {chip(id, () => onValueChange(value.filter(v => v !== id)))}
          </motion.span>
        ))}
      </AnimatePresence>
      <motion.span layout transition={GLIDE} className="inline-flex">
        <Combobox
          multiple
          value={value}
          onValueChange={next => onValueChange(next)}
          itemToLabel={id => choices.find(c => c.id === id)?.label ?? id}
          onOpenChangeComplete={open => {
            if (!open) focusBack(button, content);
          }}
        >
          <ComboboxTrigger
            ref={setButton}
            aria-label={add}
            className="inline-flex h-20 cursor-default items-center gap-6 text-small text-faint outline-none hover:text-muted focus-visible:text-fg"
          >
            <Icon icon={Plus} size={12} />
            {words}
          </ComboboxTrigger>
          <ComboboxContent
            ref={setContent}
            anchor={button}
            align="start"
            className={cn(
              wide ? 'w-320' : 'w-200',
              'border border-edge bg-raised shadow-dialog outline-none origin-(--transform-origin) transition-[opacity,scale] duration-180 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in',
            )}
          >
            <ComboboxInput
              autoFocus
              aria-label={find}
              placeholder={`${find}…`}
              className="w-full border-b border-line bg-transparent px-10 py-8 text-small text-fg outline-none placeholder:text-faint"
            />
            <ComboboxList className="max-h-260 overflow-y-auto p-4">
              {choices.map(choice => (
                <ComboboxItem
                  key={choice.id}
                  value={choice.id}
                  label={choice.label}
                  className="flex h-28 cursor-default items-center gap-8 px-8 text-body text-fg-soft outline-none data-highlighted:bg-hover data-selected:text-fg"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {choice.row ?? choice.label}
                  </span>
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
