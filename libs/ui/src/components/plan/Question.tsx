import {Input} from '@ui-sdk/react/input';
import {Textarea} from '@ui-sdk/react/textarea';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Plus,
  X,
} from 'lucide-react';
import {useRef, useState} from 'react';
import {cn} from '../../utils/cn';
import {IconButton} from '../actions/IconButton';
import {TextAction} from '../actions/TextAction';
import {detailOf, usePart} from '../chat/Part';
import {Icon} from '../base/Icon';
import {Checkbox, PickOption} from '../forms/Choice';
import {EditPanel, Refusal} from '../forms/EditPanel';
import {SlideIn, SlideList} from '../lists/SlideList';
import {MARK_COLUMN, NUMBER_COLUMN, UNDER_WORDS} from './columns';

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

/** Where a question is among those shown one at a time. */
export interface QuestionSteps {
  /** What they are about, faint at the left, like `For TUK-12 · 1 answered`. */
  about: string;
  /** Its place, from 1. */
  at: number;
  of: number;
  /** Goes to the one before; none before the first. */
  onBack?: () => void;
  onNext?: () => void;
}

export interface OpenQuestionProps {
  /** Its number, like 2 for Q2. */
  number: number;
  text: string;
  /** Any of its options can be picked, not only one. */
  multiple?: boolean;
  options: readonly QuestionOption[];
  /** When it was asked, like `14:04`. */
  time?: string;
  /** The answer it has, while that is being changed. */
  answer?: QuestionAnswer;
  /** Faint under it, like who hears the answer. */
  hint?: string;
  /**
   * Runs as an option is picked. When several can be, or with only the
   * person's own words, it runs on Done or Enter.
   */
  onAnswer: (answer: QuestionAnswer) => unknown;
  /** Leaves it for later. */
  onSkip?: () => unknown;
  /** Keeps the answer it has, while that is being changed. */
  onKeep?: () => void;
  /** Talks it over with whoever asked, before it is answered. */
  onDiscuss?: () => void;
  /** Its place among several, shown one at a time. */
  steps?: QuestionSteps;
  /** Why the answer was refused, in red over its actions. */
  error?: string | null;
  /** It can't be answered now, as on a cancelled task. */
  disabled?: boolean;
  /** Set in the columns of the ticket's plan, with no box around it. */
  inPlan?: boolean;
  className?: string;
}

/**
 * A question to answer. Picking its option answers it, with no button to
 * press; one that takes several, or the person's own words, has Done.
 */
export function OpenQuestion({
  number,
  text,
  multiple = false,
  options,
  time,
  answer,
  hint,
  onAnswer,
  onSkip,
  onKeep,
  onDiscuss,
  steps,
  error,
  disabled = false,
  inPlan = false,
  className,
}: OpenQuestionProps) {
  const [chosen, setChosen] = useState<readonly number[]>(answer?.chosen ?? []);
  const [words, setWords] = useState(answer?.words ?? '');
  const [busy, setBusy] = useState(false);
  const {id: part} = usePart();
  const off = disabled || busy;
  const empty = chosen.length === 0 && words.trim() === '';
  // One option answers as it is picked, so Done is for the rest.
  const needsDone = multiple || words.trim() !== (answer?.words ?? '');

  async function send(picked: readonly number[]): Promise<void> {
    setBusy(true);
    try {
      await onAnswer({chosen: [...picked], words: words.trim()});
    } finally {
      setBusy(false);
    }
  }

  function pick(at: number): void {
    // The one it has already: nothing changes.
    if (onKeep && chosen[0] === at && !needsDone) {
      onKeep();
      return;
    }
    setChosen([at]);
    void send([at]);
  }

  return (
    <form
      aria-label={`Q${number} ${text}`}
      onSubmit={event => {
        event.preventDefault();
        if (!off && !empty) void send(chosen);
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || !onKeep) return;
        event.stopPropagation();
        onKeep();
      }}
      className={cn(
        'flex flex-col gap-10',
        // All but its first line starts where its words do.
        inPlan ? 'py-4 *:not-first:ml-88' : 'px-14 py-12',
        className,
      )}
    >
      {steps && <Steps {...steps} />}
      <div className={cn('flex items-start', !inPlan && 'gap-6')}>
        <span
          className={cn('flex h-20 shrink-0 items-center', inPlan && 'w-24')}
        >
          <Icon icon={CircleHelp} className="text-needs-you" />
        </span>
        <span
          className={cn(
            'font-mono text-small leading-20 text-needs-you',
            inPlan && 'w-64 shrink-0',
          )}
        >
          Q{number}
        </span>
        <span
          data-part={part}
          className="min-w-0 flex-1 text-body break-words text-fg select-text"
        >
          {text}
        </span>
        <span className="shrink-0 text-caption leading-20 text-faint">
          {[
            ...(options.length > 0 ? [multiple ? 'Pick any' : 'Pick one'] : []),
            ...(time ? [time] : []),
          ].join(' · ')}
        </span>
      </div>
      {options.length > 0 &&
        (multiple ? (
          <div
            role="group"
            aria-label={text}
            data-part={part && detailOf(part)}
            className={cn('flex flex-col gap-6', ONE_BY_ONE)}
          >
            {options.map((option, at) => (
              <Checkbox
                key={option.label}
                className="py-4"
                disabled={off}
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
          <div
            role="group"
            aria-label={text}
            data-part={part && detailOf(part)}
            className={cn('flex flex-col gap-6', ONE_BY_ONE)}
          >
            {options.map((option, at) => (
              <PickOption
                key={option.label}
                description={option.description}
                picked={chosen.includes(at)}
                onPick={() => pick(at)}
                disabled={off}
              >
                {option.label}
              </PickOption>
            ))}
          </div>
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
        disabled={off}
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
      <div className="flex min-h-20 items-center gap-14">
        <span className="min-w-0 flex-1 text-caption text-faint">{hint}</span>
        {onDiscuss && (
          <TextAction kind="quiet" disabled={off} onClick={onDiscuss}>
            Discuss
          </TextAction>
        )}
        {onKeep && (
          <TextAction kind="quiet" disabled={busy} onClick={onKeep}>
            Keep it
          </TextAction>
        )}
        {onSkip && !onKeep && (
          <TextAction kind="quiet" disabled={off} onClick={onSkip}>
            Skip for now
          </TextAction>
        )}
        {needsDone && (
          // React Bits: Click Spark, square sparks as it is pressed.
          <TextAction type="submit" spark disabled={off || empty}>
            Done
          </TextAction>
        )}
      </div>
    </form>
  );
}

/** Which of several questions this is, with ways to the others. */
function Steps({about, at, of, onBack, onNext}: QuestionSteps) {
  return (
    <div className="flex items-center gap-6 text-caption text-faint">
      <span className="min-w-0 flex-1 truncate">{about}</span>
      {of > 1 && (
        <>
          <IconButton
            icon={ChevronLeft}
            label="Question before"
            size={12}
            disabled={!onBack}
            onClick={onBack}
          />
          <span>
            {at} of {of}
          </span>
          <IconButton
            icon={ChevronRight}
            label="Next question"
            size={12}
            disabled={!onNext}
            onClick={onNext}
          />
        </>
      )}
    </div>
  );
}

export interface WaitingQuestionProps {
  number: number;
  text: string;
  /** Faint at the right, like `Build is waiting`. */
  note?: string;
  /** Goes to where it is answered. */
  onAnswer: () => void;
  className?: string;
}

/** An open question on one line, that is answered further down the page. */
export function WaitingQuestion({
  number,
  text,
  note,
  onAnswer,
  className,
}: WaitingQuestionProps) {
  return (
    <article
      aria-label={`Q${number} ${text}`}
      className={cn('flex min-h-28 items-center', className)}
    >
      <span className={MARK_COLUMN}>
        <Icon icon={CircleHelp} className="text-needs-you" />
      </span>
      <span className={cn(NUMBER_COLUMN, 'text-needs-you')}>Q{number}</span>
      <span className="min-w-0 flex-1 truncate text-body text-fg select-text">
        {text}
      </span>
      {note && (
        <span className="shrink-0 pl-20 text-small text-faint">{note}</span>
      )}
      <TextAction
        kind="quiet"
        onClick={onAnswer}
        className="ml-8 shrink-0 font-semibold text-fg"
      >
        Answer
      </TextAction>
    </article>
  );
}

export interface AnsweredQuestionProps {
  number: number;
  text: string;
  /** What was picked, or the words, in short. */
  answer: string;
  /** The person's own words, when there were options too. */
  words?: string;
  /** Opens it again to answer otherwise. Left out, it can't be. */
  onChange?: () => void;
  className?: string;
}

/** A question once answered, folded to one line, the person's words under it. */
export function AnsweredQuestion({
  number,
  text,
  answer,
  words,
  onChange,
  className,
}: AnsweredQuestionProps) {
  return (
    <article
      aria-label={`Q${number} ${text}`}
      className={cn('flex flex-col select-text', className)}
    >
      <div className="flex min-h-28 items-center">
        <span className={MARK_COLUMN}>
          <Icon icon={CircleCheck} className="text-done" />
        </span>
        <span className={cn(NUMBER_COLUMN, 'text-done')}>Q{number}</span>
        <span title={text} className="truncate text-body text-muted">
          {text}
        </span>
        <Icon
          icon={ArrowRight}
          size={12}
          className="mx-8 shrink-0 text-faint"
        />
        <span
          title={answer}
          className="max-w-[60%] shrink-0 truncate text-body font-semibold text-fg"
        >
          {answer}
        </span>
        <span className="flex-1" />
        {onChange && (
          <TextAction
            kind="quiet"
            onClick={onChange}
            className="ml-20 shrink-0"
          >
            Change
          </TextAction>
        )}
      </div>
      {words && (
        <p className={cn(UNDER_WORDS, 'pb-4 text-small text-fg-soft')}>
          “{words}”
        </p>
      )}
    </article>
  );
}

/** One of the answers a message tells. */
export interface GivenAnswer {
  question: string;
  /** `null` for one skipped for now. */
  answer: string | null;
  /** What it was before, when this one changes it. */
  was?: string;
}

/**
 * The person's answers as a message of theirs: each question small, its
 * answer under it. Several are counted first. One that changed has what it
 * was fainter before it.
 */
export function GivenAnswers({answers}: {answers: readonly GivenAnswer[]}) {
  const given = answers.filter(({answer}) => answer !== null).length;
  return (
    <div className="flex flex-col gap-8">
      {answers.length > 1 && (
        <p className="text-body text-muted">
          {given === 0
            ? `Skipped ${answers.length} questions`
            : `Answered ${given} ${given === 1 ? 'question' : 'questions'}`}
        </p>
      )}
      <dl className="flex flex-col gap-6">
        {answers.map(({question, answer, was}, at) => (
          <div key={`${at} ${question}`}>
            <dt className="text-small text-muted">{question}</dt>
            <dd
              className={cn(
                'text-body whitespace-pre-wrap',
                answer === null ? 'text-faint' : 'text-fg',
              )}
            >
              {was !== undefined && (
                <>
                  <span className="text-faint">{was}</span>
                  <Icon
                    icon={ArrowRight}
                    size={12}
                    className="mx-6 inline text-faint"
                  />
                </>
              )}
              {answer ?? 'Skipped for now'}
            </dd>
          </div>
        ))}
      </dl>
    </div>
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
