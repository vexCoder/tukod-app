import {Button} from '@ui-sdk/react/button';
import {Input} from '@ui-sdk/react/input';
import {ChevronDown, ChevronUp, type LucideIcon, Search, X} from 'lucide-react';
import type {KeyboardEvent, Ref} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface SearchBarProps {
  /** What it searches, like `Search the activity`. */
  label: string;
  words: string;
  onWordsChange: (words: string) => void;
  /** The match it is on, from 1; 0 with none. */
  at: number;
  /** How many matches there are. */
  of: number;
  onNext: () => void;
  onBack: () => void;
  onClose: () => void;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
}

/**
 * A search over what is under it: the words, which match it is on, and the
 * way to the others. Enter goes to the next, Shift+Enter back, Esc closes.
 */
export function SearchBar({
  label,
  words,
  onWordsChange,
  at,
  of,
  onNext,
  onBack,
  onClose,
  inputRef,
  className,
}: SearchBarProps) {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      // Only the search closes, not what it is in.
      event.stopPropagation();
      onClose();
    } else if (
      event.key === 'Enter' &&
      event.target instanceof HTMLInputElement
    ) {
      event.preventDefault();
      if (event.shiftKey) onBack();
      else onNext();
    }
  };
  const act = (
    icon: LucideIcon,
    name: string,
    keys: string,
    go: () => void,
  ) => (
    <Button
      aria-label={name}
      title={`${name} (${keys})`}
      onClick={go}
      className="inline-flex cursor-default text-muted outline-none hover:text-fg focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
    >
      <Icon icon={icon} size={14} />
    </Button>
  );
  return (
    <div
      role="search"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        'flex h-38 items-center gap-10 border border-edge bg-raised pr-10 pl-12 shadow-menu focus-within:border-strong',
        className,
      )}
    >
      <Icon icon={Search} size={14} className="text-muted" />
      <Input
        ref={inputRef}
        aria-label={label}
        placeholder={label}
        value={words}
        onChange={event => onWordsChange(event.currentTarget.value)}
        className="min-w-0 flex-1 bg-transparent text-body text-fg outline-none placeholder:text-faint"
      />
      <span aria-live="polite" className="shrink-0 text-small text-faint">
        {words.trim() !== '' && (of === 0 ? 'No matches' : `${at} of ${of}`)}
      </span>
      {act(ChevronUp, 'Back', 'Shift+Enter', onBack)}
      {act(ChevronDown, 'Next', 'Enter', onNext)}
      {act(X, 'Close search', 'Esc', onClose)}
    </div>
  );
}
