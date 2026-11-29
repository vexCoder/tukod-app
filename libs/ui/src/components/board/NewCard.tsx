import {Button} from '@ui-sdk/react/button';
import {Input} from '@ui-sdk/react/input';
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '@ui-sdk/react/menu';
import {Check, ChevronDown, Milestone, Plus} from 'lucide-react';
import {type FormEvent, useState} from 'react';
import {cn} from '../../utils/cn';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';
import {TagPicker} from '../marks/TagPicker';

export interface AddCardProps {
  onClick: () => unknown;
  label?: string;
}

/** Under a column's cards: adds a work item there. */
export function AddCard({onClick, label = 'Add work item'}: AddCardProps) {
  return (
    <Button
      onClick={onClick}
      className="flex cursor-default items-center gap-6 px-4 py-6 text-small text-faint outline-none hover:text-muted focus-visible:text-fg-soft"
    >
      <Icon icon={Plus} size={12} />
      {label}
    </Button>
  );
}

export interface NewCardChoice {
  id: string;
  label: string;
}

export interface NewCardValue {
  title: string;
  description: string;
  milestoneId: string | null;
  tagIds: string[];
}

export interface NewCardProps {
  /** The number it will get, like 7 for W7. */
  number: number;
  milestones: readonly NewCardChoice[];
  tags: readonly NewCardChoice[];
  /** Runs on Enter or Add, once its title isn't blank. */
  onAdd: (card: NewCardValue) => unknown;
  /** Runs on Cancel or Esc. */
  onCancel: () => void;
  className?: string;
}

/** A new card, typed in place in its column: title, a line about it, its milestone and tags. */
export function NewCard({
  number,
  milestones,
  tags,
  onAdd,
  onCancel,
  className,
}: NewCardProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [milestoneId, setMilestoneId] = useState<string | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const blank = title.trim() === '';
  const milestone = milestones.find(m => m.id === milestoneId);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    try {
      await onAdd({
        title: title.trim(),
        description: description.trim(),
        milestoneId,
        tagIds,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      aria-label="New work item"
      onSubmit={event => void submit(event)}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          onCancel();
        }
      }}
      className={cn(
        'flex flex-col gap-10 border border-accent bg-raised px-12 py-10',
        className,
      )}
    >
      <Input
        autoFocus
        aria-label="Title"
        placeholder="What it is"
        value={title}
        onValueChange={next => setTitle(next)}
        className="border-b border-accent bg-transparent pb-6 text-body text-fg outline-none placeholder:text-faint"
      />
      <Input
        aria-label="Description"
        placeholder="One line about it"
        value={description}
        onValueChange={next => setDescription(next)}
        className="border-b border-edge bg-transparent pb-6 text-small text-fg outline-none placeholder:text-faint focus:border-accent"
      />
      <Menu>
        <MenuTrigger
          aria-label={`Milestone: ${milestone?.label ?? 'none'}`}
          className="flex cursor-default items-center gap-6 self-start text-small text-muted outline-none hover:text-fg-soft focus-visible:text-fg"
        >
          <Icon icon={Milestone} size={12} />
          {milestone?.label ?? 'No milestone'}
          <Icon icon={ChevronDown} size={12} />
        </MenuTrigger>
        <MenuContent
          align="start"
          className="w-240 border border-edge bg-raised p-4 shadow-dialog outline-none"
        >
          <MenuRadioGroup
            value={milestoneId ?? ''}
            onValueChange={next => setMilestoneId(next === '' ? null : next)}
          >
            {[{id: '', label: 'No milestone'}, ...milestones].map(m => (
              <MenuRadioItem
                key={m.id}
                value={m.id}
                closeOnSelect
                className="flex h-28 cursor-default items-center gap-8 px-8 text-body text-fg-soft outline-none data-checked:text-fg data-highlighted:bg-hover"
              >
                <span className="flex-1 truncate">{m.label}</span>
                {(milestoneId ?? '') === m.id && (
                  <Icon icon={Check} size={12} className="text-accent" />
                )}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      <TagPicker tags={tags} value={tagIds} onValueChange={setTagIds} />
      <div className="flex items-center gap-14">
        <span className="text-caption text-faint">Becomes W{number}</span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={onCancel}
          className="cursor-default text-small text-muted outline-none hover:text-fg-soft focus-visible:text-fg"
        >
          Cancel
        </button>
        <TextAction type="submit" disabled={busy || blank}>
          Add
        </TextAction>
      </div>
    </form>
  );
}
