import {Input} from '@ui-sdk/react/input';
import {Textarea} from '@ui-sdk/react/textarea';
import {ArrowRight, CircleCheck, CircleHelp, Plus, X} from 'lucide-react';
import {type FormEvent, useRef, useState} from 'react';
import {cn} from '../../utils/cn';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';
import {Checkbox, RadioOptions} from '../forms/Choice';
import {EditPanel, Refusal} from '../forms/EditPanel';
import {SlideIn, SlideList} from '../lists/SlideList';

/** A question's options rise in one after another, 40ms apart. */
const ONE_BY_ONE =
  'motion-safe:*:animate-rise-in *:nth-2:[animation-delay:40ms] *:nth-3:[animation-delay:80ms] *:nth-4:[animation-delay:120ms] *:nth-5:[animation-delay:160ms] *:nth-6:[animation-delay:200ms]';

export interface QuestionOption {
  label: string;
  description?: string;
}

export interface QuestionAnswer {
  /** The options picked, by their place, from 0. */
  chosen: number[];
  /** The person's own words, if any. */
  words: string;
}

export interface OpenQuestionProps {
  /** Its number, like 2 for Q2. */
  number: number;
  text: string;
  /** Any of its options can be picked, not only one. */
  multiple?: boolean;
  options: readonly QuestionOption[];
  /** Who asked it, like `Claude Code on W3` or `chat`. */
  askedBy: string;
  /** When it was asked, like `14:04`. */
  time?: string;
  /** Who hears the answer, like `Claude Code on W3`. */
  answersTo: string;
  /** Runs on Answer, once an option is picked or words are written. */
  onAnswer: (answer: QuestionAnswer) => unknown;
  /** Why the answer was refused, in red over its actions. */
  error?: string | null;
  /** Leaves out its head, as under its event in a work item's comments. */
  bare?: boolean;
  /**
   * It can't be answered now, as on a cancelled task: nothing can be picked
   * or written, and Answer is dimmed.
   */
  disabled?: boolean;
  className?: string;
}

/** A question still open: pick one or any of its options, or answer in your own words. */
export function OpenQuestion({
  number,
  text,
  multiple,
  options,
  askedBy,
  time,
  answersTo,
  onAnswer,
  error,
  bare,
  disabled,
  className,
}: OpenQuestionProps) {
  const [chosen, setChosen] = useState<number[]>([]);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const empty = chosen.length === 0 && words.trim() === '';

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    try {
      await onAnswer({chosen, words: words.trim()});
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      aria-label={`Q${number} ${text}`}
      onSubmit={event => void submit(event)}
      className={cn('flex flex-col gap-10 bg-raised px-14 py-12', className)}
    >
      {!bare && (
        <div className="flex items-center gap-6">
          <Icon icon={CircleHelp} className="text-needs-you" />
          <span className="font-mono text-small text-needs-you">Q{number}</span>
          <span className="min-w-0 flex-1 truncate text-body text-fg">
            {text}
          </span>
          <span className="text-caption text-faint">
            {multiple ? 'Pick any' : 'Pick one'}
          </span>
          <span className="text-caption text-faint">
            {askedBy}
            {time && ` · ${time}`}
          </span>
        </div>
      )}
      {options.length > 0 &&
        (multiple ? (
          <div
            role="group"
            aria-label={text}
            className={cn('flex flex-col gap-6', ONE_BY_ONE)}
          >
            {options.map((option, at) => (
              <Checkbox
                key={option.label}
                className="py-4"
                disabled={disabled}
                description={option.description}
                checked={chosen.includes(at)}
                onCheckedChange={on =>
                  setChosen(
                    on
                      ? [...chosen, at].sort((a, b) => a - b)
                      : chosen.filter(c => c !== at),
                  )
                }
              >
                {option.label}
              </Checkbox>
            ))}
          </div>
        ) : (
          <RadioOptions
            className={ONE_BY_ONE}
            label={text}
            options={options.map((option, at) => ({
              value: String(at),
              label: option.label,
              description: option.description,
            }))}
            value={chosen[0] === undefined ? null : String(chosen[0])}
            onValueChange={value => setChosen([Number(value)])}
            disabled={disabled}
          />
        ))}
      {/* It grows with what is typed. Enter answers; Shift+Enter starts a line. */}
      <Textarea
        aria-label="Your own words"
        rows={1}
        placeholder={
          options.length > 0
            ? 'Or answer in your own words…'
            : 'Answer in your own words…'
        }
        value={words}
        disabled={disabled}
        onValueChange={next => setWords(next)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        className="field-sizing-content max-h-200 resize-none border-b border-edge bg-transparent py-6 text-body text-fg outline-none placeholder:text-faint focus:border-accent-ink"
      />
      {error && <Refusal>{error}</Refusal>}
      <div className="flex items-center gap-8">
        <span className="flex-1 text-caption text-faint">
          The answer goes to {answersTo}
        </span>
        <TextAction
          type="submit"
          spark
          disabled={disabled || busy || empty}
          // It can't be answered now: dimmed further than while it waits for an answer.
          className={disabled ? 'data-disabled:opacity-35' : undefined}
        >
          Answer
        </TextAction>
      </div>
    </form>
  );
}

export interface AnsweredQuestionProps {
  number: number;
  text: string;
  /** What was picked, or the words, in short. */
  answer: string;
  /** The person's own words, when there were options too. */
  words?: string;
  askedBy: string;
  className?: string;
}

/** A question once answered, folded to one line, the person's words under it. */
export function AnsweredQuestion({
  number,
  text,
  answer,
  words,
  askedBy,
  className,
}: AnsweredQuestionProps) {
  return (
    <article
      aria-label={`Q${number} ${text}`}
      className={cn('flex flex-col gap-4 bg-raised px-14 py-10', className)}
    >
      <div className="flex items-center gap-8">
        <Icon icon={CircleCheck} className="text-done" />
        <span className="font-mono text-small text-done">Q{number}</span>
        <span className="truncate text-body text-muted">{text}</span>
        <Icon icon={ArrowRight} size={12} className="shrink-0 text-faint" />
        <span className="truncate text-body font-semibold text-fg">
          {answer}
        </span>
        <span className="flex-1" />
        <span className="shrink-0 text-small text-faint">{askedBy}</span>
      </div>
      {words && <p className="pl-20 text-small text-fg-soft">“{words}”</p>}
    </article>
  );
}

export interface NewQuestion {
  text: string;
  options: QuestionOption[];
  /** Any of its options can be picked, not only one. */
  multiple: boolean;
}

export interface AskQuestionProps {
  /** The number it will get. */
  number: number;
  onAsk: (question: NewQuestion) => unknown;
  onCancel: () => void;
  /** Why asking was refused, in red over its actions. */
  error?: string | null;
  className?: string;
}

/** An option being written, known by a key of its own until it is asked. */
interface Draft extends QuestionOption {
  key: number;
}

/**
 * A question being asked from the plan: its words, any options with a line
 * about each, sliding in as they are added, and whether any of them can be
 * picked or only one.
 */
export function AskQuestion({
  number,
  onAsk,
  onCancel,
  error,
  className,
}: AskQuestionProps) {
  const [text, setText] = useState('');
  const [options, setOptions] = useState<Draft[]>([]);
  const [multiple, setMultiple] = useState(false);
  const made = useRef(0);
  const field = 'min-w-0 bg-transparent outline-none placeholder:text-faint';
  const set = (key: number, change: Partial<QuestionOption>) =>
    setOptions(options.map(o => (o.key === key ? {...o, ...change} : o)));
  function add(): void {
    made.current += 1;
    setOptions([...options, {key: made.current, label: ''}]);
  }
  return (
    <EditPanel
      label={`Ask Q${number}`}
      hint="Whoever works this task sees it on their next turn"
      confirmLabel="Ask"
      confirmDisabled={text.trim() === ''}
      onConfirm={() =>
        onAsk({
          text: text.trim(),
          options: options
            .filter(o => o.label.trim() !== '')
            .map(o => ({
              label: o.label.trim(),
              ...(o.description?.trim() && {description: o.description.trim()}),
            })),
          multiple,
        })
      }
      onCancel={onCancel}
      error={error}
      className={cn('gap-10 px-12 py-10', className)}
    >
      <div className="flex items-center gap-8 border-b border-edge pb-6 focus-within:border-accent-ink">
        <Icon icon={CircleHelp} className="text-needs-you" />
        <span className="font-mono text-small text-needs-you">Q{number}</span>
        <Input
          autoFocus
          aria-label="Question"
          placeholder="What is still to be decided?"
          value={text}
          onValueChange={next => setText(next)}
          className={cn(field, 'flex-1 text-body text-fg')}
        />
      </div>
      <SlideList>
        {options.map((option, at) => (
          <SlideIn key={option.key}>
            <div
              data-option
              className="group flex items-center gap-8 border-b border-edge pb-6 pl-20 focus-within:border-accent-ink"
            >
              {/* The square it will be picked by. */}
              <span
                aria-hidden
                className="size-12 shrink-0 border border-control-line"
              />
              <Input
                aria-label={`Option ${at + 1}`}
                placeholder="An option"
                value={option.label}
                onValueChange={next => set(option.key, {label: next})}
                className={cn(field, 'w-160 text-body text-fg-soft')}
              />
              <Input
                aria-label={`Option ${at + 1}, said more`}
                placeholder="A line about it"
                value={option.description ?? ''}
                onValueChange={next => set(option.key, {description: next})}
                className={cn(field, 'flex-1 text-small text-faint')}
              />
              <button
                type="button"
                aria-label={`Remove option ${at + 1}`}
                onClick={() =>
                  setOptions(options.filter(o => o.key !== option.key))
                }
                className="inline-flex cursor-default text-faint opacity-0 outline-none group-focus-within:opacity-100 group-hover:opacity-100 hover:text-muted"
              >
                <Icon icon={X} size={12} />
              </button>
            </div>
          </SlideIn>
        ))}
      </SlideList>
      <div className="flex items-center gap-8 pl-20">
        <button
          type="button"
          onClick={add}
          className="flex cursor-default items-center gap-6 text-small text-faint outline-none hover:text-muted focus-visible:text-fg"
        >
          <Icon icon={Plus} size={12} />
          Add option
        </button>
        <span className="flex-1" />
        <Checkbox
          checked={multiple}
          onCheckedChange={setMultiple}
          className="items-center gap-6 text-small"
        >
          Multiple answers
        </Checkbox>
      </div>
    </EditPanel>
  );
}
