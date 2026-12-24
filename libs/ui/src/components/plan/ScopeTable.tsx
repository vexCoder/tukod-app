import {Textarea} from '@ui-sdk/react/textarea';
import {Plus, X} from 'lucide-react';
import {type KeyboardEvent, useRef, useState} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {useTagging} from '../chat/use-tagging';
import {Select} from '../forms/Select';
import {SlideIn, SlideList} from '../lists/SlideList';
import {TaggedText} from '../marks/TaskTags';

/** How much could break by a change, by the backend's names. */
export type Impact = 'low' | 'medium' | 'high';

/** One place a task changes. */
export interface ScopePlace {
  /** The app, package or repo it is in. */
  scope: string;
  /** The folder or file in it. */
  module: string;
  changes: string;
  impact: Impact;
  notes: string;
}

const IMPACT: Record<Impact, {label: string; bars: number; tone: string}> = {
  low: {label: 'Low', bars: 1, tone: 'text-faint'},
  medium: {label: 'Medium', bars: 2, tone: 'text-fg-soft'},
  high: {label: 'High', bars: 3, tone: 'font-semibold text-hue-amber'},
};

/** How high each of the three bars is. */
const BARS = ['h-4', 'h-7', 'h-10'];

/** How much could break: one to three bars, and the word. */
export function ImpactMark({impact}: {impact: Impact}) {
  const {label, bars, tone} = IMPACT[impact];
  return (
    <span className={cn('inline-flex items-center gap-8 text-small', tone)}>
      <span aria-hidden className="flex h-10 items-end gap-2">
        {BARS.map((height, at) => (
          <span
            key={height}
            className={cn('w-3', height, at < bars ? 'bg-current' : 'bg-edge')}
          />
        ))}
      </span>
      {label}
    </span>
  );
}

const HEADS = ['Scope', 'Module', 'Changes', 'Impact', 'Notes'];

const CELL = 'py-7 pr-12 align-baseline wrap-anywhere';

/** Around the places: no column gets too narrow to read, it scrolls sideways. */
const SCROLLS = 'scrollbar-x-shown overflow-x-auto';

export interface ScopeTableProps {
  places: readonly ScopePlace[];
  /** What it doesn't do, under the places. */
  leftOut?: string;
}

/**
 * Every place a task changes: the app and the folder or file, what changes
 * there, how much could break, and what to know of it, with the tasks tagged
 * in it as chips. Its words start in
 * line with those of the rest of the plan.
 */
export function ScopeTable({places, leftOut}: ScopeTableProps) {
  return (
    <div className="flex flex-col gap-4">
      {places.length > 0 && (
        <div className={SCROLLS}>
          <table className="w-full min-w-880 table-fixed border-collapse text-left">
            <colgroup>
              <col className="w-88" />
              <col className="w-[26%]" />
              <col className="w-[30%]" />
              <col className="w-96" />
              <col />
            </colgroup>
            <thead>
              <tr className="border-b border-line text-caption text-faint">
                {HEADS.map(head => (
                  <th key={head} scope="col" className="pb-4 font-normal">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="select-text">
              {places.map((place, at) => (
                <tr
                  key={`${at} ${place.scope} ${place.module}`}
                  className="border-b border-line text-body"
                >
                  <td className={cn(CELL, 'font-mono text-small text-muted')}>
                    {place.scope}
                  </td>
                  <td className={cn(CELL, 'font-mono text-small text-fg')}>
                    {place.module}
                  </td>
                  <td className={cn(CELL, 'text-fg-soft')}>
                    <TaggedText text={place.changes} />
                  </td>
                  <td className={CELL}>
                    <ImpactMark impact={place.impact} />
                  </td>
                  <td className={cn(CELL, 'pr-0 text-small text-muted')}>
                    <TaggedText text={place.notes} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {leftOut && (
        <div className="flex min-h-28 items-baseline py-4">
          <span className="w-88 shrink-0 text-small text-faint">Left out</span>
          <span className="min-w-0 text-body whitespace-pre-wrap text-muted select-text">
            <TaggedText text={leftOut} />
          </span>
        </div>
      )}
    </div>
  );
}

const IMPACTS = (['low', 'medium', 'high'] as const).map(value => ({
  value,
  label: IMPACT[value].label,
}));

/** One line of the fields: the same columns as the table on every line, and room to remove it. */
const FIELDS =
  'grid grid-cols-[96px_minmax(200px,1.2fr)_minmax(250px,1.4fr)_96px_minmax(200px,1.2fr)_14px] items-start gap-12';

const FIELD =
  'min-h-30 w-full min-w-0 border-b border-edge bg-transparent py-4 text-fg outline-none placeholder:text-faint focus:border-accent-ink';

/** A field as tall as what is in it. */
const GROWING = cn(FIELD, 'field-sizing-content resize-none wrap-anywhere');

function saveOnEnter(event: KeyboardEvent<HTMLTextAreaElement>): void {
  if (event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}

interface WordsProps {
  'aria-label': string;
  placeholder: string;
  value: string;
  onValueChange: (value: string) => void;
}

/** What is said of a place: it grows with what is typed, a `#` tags a task, and Enter saves, as in the other fields. */
function Words({value, onValueChange, ...named}: WordsProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const naming = useTagging({area, value, onValueChange, floats: true});
  return (
    <div
      onSelect={naming.onSelect}
      className="min-w-0 [anchor-scope:--tagging]"
    >
      <Textarea
        {...named}
        {...naming.aria}
        ref={area}
        value={value}
        rows={1}
        onValueChange={naming.onType}
        onBlur={naming.onBlur}
        onKeyDown={event => {
          if (naming.onKeyDown(event)) return;
          saveOnEnter(event);
        }}
        className={cn(GROWING, 'text-body [anchor-name:--tagging]')}
      />
      {naming.deck}
    </div>
  );
}

export interface ScopeFieldsProps {
  places: readonly ScopePlace[];
  onPlacesChange: (places: ScopePlace[]) => void;
}

/** The scope's places opened to edit, a line each, with adding and removing one. */
export function ScopeFields({places, onPlacesChange}: ScopeFieldsProps) {
  // Each line is known by a key of its own, so it keeps the focus as it changes.
  const made = useRef(places.length);
  const [keys, setKeys] = useState(() => places.map((_, at) => at));
  const set = (at: number, change: Partial<ScopePlace>) =>
    onPlacesChange(places.map((p, i) => (i === at ? {...p, ...change} : p)));
  function add(): void {
    setKeys([...keys, made.current]);
    made.current += 1;
    onPlacesChange([
      ...places,
      {
        // Most often in the same app as the one before it.
        scope: places.at(-1)?.scope ?? '',
        module: '',
        changes: '',
        impact: 'low',
        notes: '',
      },
    ]);
  }
  const field = (
    at: number,
    key: Exclude<keyof ScopePlace, 'impact'>,
    placeholder: string,
  ) => ({
    'aria-label': `Place ${at + 1}, ${key}`,
    placeholder,
    value: places[at]?.[key] ?? '',
    onValueChange: (next: string) => set(at, {[key]: next}),
  });
  /** Where it is, as code: a long path wraps, but is one line. */
  const where = (...of: Parameters<typeof field>) => {
    const {onValueChange, ...props} = field(...of);
    return (
      <Textarea
        {...props}
        rows={1}
        onValueChange={next => onValueChange(next.replace(/\s*\n\s*/g, ''))}
        onKeyDown={saveOnEnter}
        className={cn(GROWING, 'font-mono text-small')}
      />
    );
  };
  return (
    <div role="group" aria-label="Scope" className="flex flex-col gap-6">
      <div className={cn(SCROLLS, 'flex flex-col gap-6')}>
        {places.length > 0 ? (
          <div aria-hidden className={cn(FIELDS, 'text-caption text-faint')}>
            {HEADS.map(head => (
              <span key={head}>{head}</span>
            ))}
          </div>
        ) : (
          <span className="text-caption text-faint">Scope</span>
        )}
        <SlideList>
          {places.map((place, at) => (
            <SlideIn key={keys[at]}>
              <div className={cn(FIELDS, 'pb-4')}>
                {where(at, 'scope', 'App or repo')}
                {where(at, 'module', 'Folder or file')}
                <Words {...field(at, 'changes', 'What changes')} />
                <Select
                  label={`Place ${at + 1}, impact`}
                  boxed
                  options={IMPACTS}
                  value={place.impact}
                  onValueChange={next =>
                    set(at, {
                      impact:
                        IMPACTS.find(i => i.value === next)?.value ?? 'low',
                    })
                  }
                />
                <Words {...field(at, 'notes', 'What could break')} />
                <button
                  type="button"
                  aria-label={`Remove place ${at + 1}`}
                  title="Remove"
                  onClick={() => {
                    setKeys(keys.filter((_, i) => i !== at));
                    onPlacesChange(places.filter((_, i) => i !== at));
                  }}
                  className="flex h-30 cursor-default items-center text-faint outline-none hover:text-muted focus-visible:text-fg"
                >
                  <Icon icon={X} size={12} />
                </button>
              </div>
            </SlideIn>
          ))}
        </SlideList>
      </div>
      <button
        type="button"
        onClick={add}
        className="flex cursor-default items-center gap-6 self-start text-small text-faint outline-none hover:text-muted focus-visible:text-fg"
      >
        <Icon icon={Plus} size={12} />
        Add place
      </button>
    </div>
  );
}
