import {Icon, prefersReducedMotion, Segmented} from '@tukod/ui';
import {CircleX, Palette, Type, Wind} from 'lucide-react';
import {useState} from 'react';
import {crossFade} from '@/utils/look';
import {Toggle} from '@/components/toggle/Toggle';
import {useSystemReducedMotion} from '@/hooks/use-system-reduced-motion';
import {messageOf, type TextSize} from '@/lib/api';
import {type LookChanges, useSettings, useUpdateLook} from '../api/settings';
import {THEMES} from '../utils/themes';
import {SettingRow} from './SettingRow';
import {ThemeSwatch} from './ThemeSwatch';

const SIZES: ReadonlyArray<{value: TextSize; label: string}> = [
  {value: 'small', label: 'Small'},
  {value: 'normal', label: 'Normal'},
  {value: 'large', label: 'Large'},
];

/**
 * Settings' Appearance page (handover §8, Appearance): the theme, the text
 * size and reduced motion, each applied to the whole window at once, with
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
          every size in tukod, a pixel smaller or larger
        </span>
      </SettingRow>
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
