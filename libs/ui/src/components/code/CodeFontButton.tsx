import {Popover, PopoverContent, PopoverTrigger} from '@ui-sdk/react/popover';
import {ALargeSmall} from 'lucide-react';
import type {ReactNode} from 'react';
import {Icon} from '../base/Icon';
import {Stepper} from '../forms/Stepper';
import {
  CODE_SIZES,
  CodeFamily,
  type CodeFont,
  CodeWeightPicker,
  MissingFont,
} from './CodeFont';

export interface CodeFontButtonProps {
  /** What diffs are drawn in now. */
  font: CodeFont;
  /** Diffs have their own, apart from Settings'. */
  own: boolean;
  /** Gives diffs their own, or changes it. */
  onFontChange: (font: CodeFont) => void;
  /** Back to Settings'. */
  onUseDefault: () => void;
}

/** The font, size and weight of the code in every diff, behind an Aa button. */
export function CodeFontButton({
  font,
  own,
  onFontChange,
  onUseDefault,
}: CodeFontButtonProps) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label="Code font"
        title="Code font"
        className="flex size-control shrink-0 cursor-default items-center justify-center text-muted outline-none transition-colors duration-120 hover:bg-hover hover:text-fg focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink data-open:bg-hover data-open:text-fg"
      >
        <Icon icon={ALargeSmall} size={16} />
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={6}
        aria-label="Code font"
        className="z-20 flex w-300 flex-col gap-12 border border-edge bg-raised px-14 py-12 shadow-menu outline-none transition-[opacity,translate] duration-180 ease-out data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:opacity-0 motion-safe:data-starting-style:-translate-y-4"
      >
        <Row name="Font">
          <CodeFamily
            label="Font"
            value={font.family}
            onValueChange={family => onFontChange({...font, family})}
            className="flex-1"
          />
        </Row>
        <MissingFont family={font.family} />
        <Row name="Size">
          <Stepper
            label="Size"
            {...CODE_SIZES}
            value={font.size}
            onValueChange={size => onFontChange({...font, size})}
          />
        </Row>
        <Row name="Weight">
          <CodeWeightPicker
            label="Weight"
            value={font.weight}
            onValueChange={weight => onFontChange({...font, weight})}
          />
        </Row>
        <div aria-hidden className="h-1 bg-edge" />
        <div className="flex items-center">
          <span className="flex-1 text-caption text-faint">For every diff</span>
          <button
            type="button"
            disabled={!own}
            onClick={onUseDefault}
            className="cursor-default text-small text-muted outline-none transition-colors duration-120 hover:text-fg focus-visible:text-fg disabled:opacity-40"
          >
            Use default
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Row({name, children}: {name: string; children: ReactNode}) {
  return (
    <div className="flex items-center gap-12">
      <span aria-hidden className="w-60 shrink-0 text-body text-muted">
        {name}
      </span>
      {children}
    </div>
  );
}
