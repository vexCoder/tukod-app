import {Button} from '@ui-sdk/react/button';
import {Input} from '@ui-sdk/react/input';
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '@ui-sdk/react/menu';
import {Check, ChevronDown, Milestone, Plus, Target} from 'lucide-react';
import {type FormEvent, useState} from 'react';
import {cn} from '../../utils/cn';
import {cancelOnEscape} from '../../utils/escape';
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
  /** Its number, mono before its label, like `M2` or `G1`. */
  mark?: string;
}

export interface NewCardValue {
  title: string;
  description: string;
  milestoneId: string | null;
  /** The goals it serves, in the order listed. */
  goalIds: string[];
  tagIds: string[];
}

export interface NewCardProps {
  /** The number it will get, like 7 for W7. */
  number: number;
  milestones: readonly NewCardChoice[];
  /** The task's goals, to pick the ones it serves. Without any, no list. */
  goals?: readonly NewCardChoice[];
  tags: readonly NewCardChoice[];
  /** Runs on Enter or Add, once its title isn't blank. */
  onAdd: (card: NewCardValue) => unknown;
  /** Runs on Cancel or Esc. */
  onCancel: () => void;
  className?: string;
}

/** A choice's number, mono and faint, before its words. */
function Mark({children}: {children: string}) {
  return (
    <span className="shrink-0 font-mono text-caption text-faint">
      {children}
    </span>
  );
}

/** A choice as it is read out: its number, then its words. */
const nameOf = (choice: NewCardChoice) =>
  choice.mark ? `${choice.mark} ${choice.label}` : choice.label;

const TRIGGER =
  'flex min-w-0 cursor-default items-center gap-6 self-start text-small text-muted outline-none hover:text-fg-soft focus-visible:text-fg';
const LIST =
  'w-240 border border-edge bg-raised p-4 shadow-dialog outline-none';
const ITEM =
  'flex h-28 cursor-default items-center gap-8 px-8 text-body text-fg-soft outline-none data-checked:text-fg data-highlighted:bg-hover';

/**
 * A new card, typed in place in its column: title, a line about it, its
 * milestone, the goals it serves and its tags.
 */
export function NewCard({
  number,
  milestones,
  goals = [],
  tags,
  onAdd,
  onCancel,
  className,
}: NewCardProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [milestoneId, setMilestoneId] = useState<string | null>(null);
  const [goalIds, setGoalIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const blank = title.trim() === '';
  const milestone = milestones.find(m => m.id === milestoneId);
  const served = goals.filter(g => goalIds.includes(g.id));

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    try {
      await onAdd({
        title: title.trim(),
        description: description.trim(),
        milestoneId,
        goalIds: served.map(g => g.id),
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
      onKeyDown={cancelOnEscape(onCancel)}
      className={cn(
        'flex flex-col gap-10 border border-accent-ink bg-raised px-12 py-10',
        className,
      )}
    >
      <Input
        autoFocus
        aria-label="Title"
        placeholder="What it is"
        value={title}
        onValueChange={next => setTitle(next)}
        className="border-b border-accent-ink bg-transparent pb-6 text-body text-fg outline-none placeholder:text-faint"
      />
      <Input
        aria-label="Description"
        placeholder="One line about it"
        value={description}
        onValueChange={next => setDescription(next)}
        className="border-b border-edge bg-transparent pb-6 text-small text-fg outline-none placeholder:text-faint focus:border-accent-ink"
      />
      <Menu>
        <MenuTrigger
          aria-label={`Milestone: ${milestone ? nameOf(milestone) : 'none'}`}
          className={TRIGGER}
        >
          <Icon icon={Milestone} size={12} />
          {milestone?.mark && <Mark>{milestone.mark}</Mark>}
          <span className="truncate">{milestone?.label ?? 'No milestone'}</span>
          <Icon icon={ChevronDown} size={12} />
        </MenuTrigger>
        <MenuContent align="start" className={LIST}>
          <MenuRadioGroup
            value={milestoneId ?? ''}
            onValueChange={next => setMilestoneId(next === '' ? null : next)}
          >
            {[{id: '', label: 'No milestone'}, ...milestones].map(m => (
              <MenuRadioItem
                key={m.id}
                value={m.id}
                closeOnSelect
                className={ITEM}
              >
                {'mark' in m && m.mark && <Mark>{m.mark}</Mark>}
                <span className="flex-1 truncate">{m.label}</span>
                {(milestoneId ?? '') === m.id && (
                  <Icon icon={Check} size={12} className="text-accent-ink" />
                )}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      {goals.length > 0 && (
        <Menu>
          <MenuTrigger
            aria-label={`Goals: ${
              served.length === 0
                ? 'none'
                : served.map(g => g.mark ?? g.label).join(', ')
            }`}
            className={TRIGGER}
          >
            <Icon icon={Target} size={12} />
            {served.length === 0 ? (
              'No goals'
            ) : (
              <span className="flex min-w-0 items-center gap-6">
                {served.map(g =>
                  g.mark ? (
                    <Mark key={g.id}>{g.mark}</Mark>
                  ) : (
                    <span key={g.id} className="truncate">
                      {g.label}
                    </span>
                  ),
                )}
              </span>
            )}
            <Icon icon={ChevronDown} size={12} />
          </MenuTrigger>
          <MenuContent align="start" className={LIST}>
            {goals.map(goal => (
              <MenuCheckboxItem
                key={goal.id}
                value={goal.id}
                checked={goalIds.includes(goal.id)}
                onCheckedChange={on =>
                  setGoalIds(
                    on
                      ? [...goalIds, goal.id]
                      : goalIds.filter(id => id !== goal.id),
                  )
                }
                className={ITEM}
              >
                {goal.mark && <Mark>{goal.mark}</Mark>}
                <span className="flex-1 truncate">{goal.label}</span>
                {goalIds.includes(goal.id) && (
                  <Icon icon={Check} size={12} className="text-accent-ink" />
                )}
              </MenuCheckboxItem>
            ))}
          </MenuContent>
        </Menu>
      )}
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
