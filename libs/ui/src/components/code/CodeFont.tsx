import {TriangleAlert} from 'lucide-react';
import {type KeyboardEvent, useMemo, useState} from 'react';
import {cn} from '../../utils/cn';
import {CODE_FAMILIES, isInstalled} from '../../utils/fonts';
import {Icon} from '../base/Icon';
import {Segmented} from '../forms/Segmented';
import {Select} from '../forms/Select';

export type CodeWeight = 'regular' | 'medium' | 'bold';

/** What code is drawn in. */
export interface CodeFont {
  /** The font's name, like `Iosevka`. */
  family: string;
  /** In pixels. */
  size: number;
  weight: CodeWeight;
}

/** The smallest and largest code can be. */
export const CODE_SIZES = {min: 11, max: 20} as const;

const WEIGHTS: ReadonlyArray<{value: CodeWeight; label: string}> = [
  {value: 'regular', label: 'Regular'},
  {value: 'medium', label: 'Medium'},
  {value: 'bold', label: 'Bold'},
];

/** Stands for a font to be named: no font is called this. */
const ANOTHER = '';

export interface CodeFamilyProps {
  /** Its name, like `Code font`. */
  label: string;
  value: string;
  onValueChange: (family: string) => void;
  className?: string;
}

/** Picks the font: one that ships with tukod, or another installed one, by its name. */
export function CodeFamily({
  label,
  value,
  onValueChange,
  className,
}: CodeFamilyProps) {
  const [naming, setNaming] = useState(false);
  const families = [...new Set<string>([...CODE_FAMILIES, value])];
  if (!naming) {
    return (
      <Select
        label={label}
        boxed
        options={[
          ...families.map(family => ({value: family, label: family})),
          {value: ANOTHER, label: 'Another one…'},
        ]}
        value={value}
        onValueChange={next => {
          if (next === ANOTHER) setNaming(true);
          else onValueChange(next);
        }}
        className={className}
      />
    );
  }
  const done = (name: string) => {
    setNaming(false);
    if (name !== '' && name !== value) onValueChange(name);
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') done(event.currentTarget.value.trim());
    else if (event.key === 'Escape') setNaming(false);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <input
      aria-label={label}
      autoFocus
      placeholder="Its name, like Fira Code"
      onKeyDown={keys}
      onBlur={event => done(event.currentTarget.value.trim())}
      className={cn(
        'h-control min-w-0 border border-accent-ink bg-transparent px-10 text-body text-fg outline-none placeholder:text-faint',
        className,
      )}
    />
  );
}

/** Says a font isn't on this computer, and what shows in its place. */
export function MissingFont({family}: {family: string}) {
  const missing = useMemo(() => !isInstalled(family), [family]);
  if (!missing) return null;
  return (
    <p role="status" className="flex items-center gap-6 text-small text-muted">
      <Icon icon={TriangleAlert} size={12} className="text-needs-you" />
      {family} isn’t installed, so Iosevka shows
    </p>
  );
}

export interface CodeWeightPickerProps {
  label: string;
  value: CodeWeight;
  onValueChange: (weight: CodeWeight) => void;
}

/** How heavy code is drawn. */
export function CodeWeightPicker(props: CodeWeightPickerProps) {
  return <Segmented hideLabel options={WEIGHTS} {...props} />;
}
