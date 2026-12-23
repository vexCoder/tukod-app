import {
  CODE_SIZES,
  CodeFamily,
  CodeLines,
  CodeWeightPicker,
  Icon,
  isInstalled,
  MissingFont,
  prefersReducedMotion,
  Segmented,
  Stepper,
} from '@tukod/ui';
import {
  ALargeSmall,
  Bold,
  CircleX,
  CodeXml,
  Palette,
  Type,
  Wind,
} from 'lucide-react';
import {useState} from 'react';
import {crossFade} from '@/utils/look';
import {Toggle} from '@/components/toggle/Toggle';
import {useSystemReducedMotion} from '@/hooks/use-system-reduced-motion';
import {type CodeFont, messageOf, type TextSize} from '@/lib/api';
import {type LookChanges, useSettings, useUpdateLook} from '@/api/settings';
import {THEMES} from '../utils/themes';
import {SettingRow} from './SettingRow';
import {ThemeSwatch} from './ThemeSwatch';

const SIZES: ReadonlyArray<{value: TextSize; label: string}> = [
  {value: 'small', label: 'Small'},
  {value: 'normal', label: 'Normal'},
  {value: 'large', label: 'Large'},
];

/** A few lines with every colour in them, to see a code font on. */
const SAMPLE = `async refresh(token: Token) {
  // Google keeps the old one valid for a week.
  const body = new URLSearchParams({grant_type: 'refresh_token'});
  return this.save(await response.json(), token);
}`;

/**
 * Settings' Appearance page (handover §8, Appearance): the theme, the text
 * size, what code is drawn in and reduced motion, each applied to the whole window at once, with
 * no Save. A theme cross-fades the window, unless motion is reduced.
 */
export function AppearancePage() {
  const {data: settings} = useSettings();
  const updateLook = useUpdateLook();
  const system = useSystemReducedMotion();
  const [error, setError] = useState<string | null>(null);
  const reduced = settings.reduceMotion ?? system;

  async function change(
    changes: LookChanges,
    show?: (change: () => void) => Promise<void>,
  ): Promise<void> {
    setError(null);
    try {
      await updateLook(changes, show);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const {codeFont} = settings;
  const changeCode = (part: Partial<CodeFont>) =>
    void change({codeFont: {...codeFont, ...part}});

  return (
    <div className="flex flex-col pt-6 pb-20">
      {error && (
        <p
          role="alert"
          className="flex items-center gap-6 px-20 py-8 text-small text-failed"
        >
          <Icon icon={CircleX} size={12} />
          {error}
        </p>
      )}
      <SettingRow icon={Palette} name="Theme" tall>
        <div
          role="radiogroup"
          aria-label="Theme"
          className="flex flex-wrap gap-12"
        >
          {THEMES.map(theme => (
            <ThemeSwatch
              key={theme.id}
              name={theme.name}
              colors={theme.colors}
              picked={settings.theme === theme.id}
              onPick={() =>
                void change({theme: theme.id}, apply =>
                  crossFade(apply, prefersReducedMotion()),
                )
              }
            />
          ))}
        </div>
      </SettingRow>
      <SettingRow icon={Type} name="Text size">
        <Segmented
          label="Text size"
          hideLabel
          options={SIZES}
          value={settings.textSize}
          onValueChange={textSize => void change({textSize})}
        />
        <span className="min-w-0 truncate text-small text-faint">
          the words in tukod, a pixel smaller or larger. Code has its own size
        </span>
      </SettingRow>
      <SettingRow icon={CodeXml} name="Code font">
        <CodeFamily
          label="Code font"
          value={codeFont.family}
          onValueChange={family => changeCode({family})}
          className="w-220 shrink-0"
        />
        {isInstalled(codeFont.family) ? (
          <span className="min-w-0 truncate text-small text-faint">
            diffs, code blocks and what commands print
          </span>
        ) : (
          <MissingFont family={codeFont.family} />
        )}
      </SettingRow>
      <SettingRow icon={ALargeSmall} name="Code size">
        <Stepper
          label="Code size"
          {...CODE_SIZES}
          value={codeFont.size}
          onValueChange={size => changeCode({size})}
        />
        <span className="min-w-0 truncate text-small text-faint">
          {CODE_SIZES.min} to {CODE_SIZES.max}
        </span>
      </SettingRow>
      <SettingRow icon={Bold} name="Code weight">
        <CodeWeightPicker
          label="Code weight"
          value={codeFont.weight}
          onValueChange={weight => changeCode({weight})}
        />
      </SettingRow>
      <div className="pt-6 pr-20 pb-14 pl-208">
        <CodeLines
          code={SAMPLE}
          language="ts"
          className="max-w-620 bg-code px-14 py-12"
        />
      </div>
      <SettingRow icon={Wind} name="Reduce motion">
        <Toggle
          label="Reduce motion"
          checked={reduced}
          onCheckedChange={reduceMotion => void change({reduceMotion})}
        />
        <span className="w-24 shrink-0 text-body text-fg-soft">
          {reduced ? 'On' : 'Off'}
        </span>
        <span className="min-w-0 truncate text-small text-faint">
          fades stay; movement and loops stop. Starts as Windows has it
        </span>
      </SettingRow>
    </div>
  );
}
