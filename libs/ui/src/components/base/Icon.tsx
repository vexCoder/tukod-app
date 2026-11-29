import type {LucideIcon} from 'lucide-react';
import {cn} from '../../utils/cn';

/** The icon sizes the design uses: 12 for events and meta, 14 for rows and buttons, 16 for the frame, 28 for empty states. */
export type IconSize = 12 | 14 | 16 | 28;

export interface IconProps {
  /** A Lucide icon, like `Folder` from `lucide-react`. */
  icon: LucideIcon;
  size?: IconSize;
  /** Names the icon for assistive tech; without one it is hidden from it. */
  label?: string;
  className?: string;
}

/**
 * A Lucide icon drawn the way tukod draws them: square line ends, mitred
 * joins and a 1.75 stroke. It takes the colour of the text around it.
 */
export function Icon({icon: Glyph, size = 14, label, className}: IconProps) {
  return (
    <Glyph
      size={size}
      strokeWidth={1.75}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={cn('shrink-0', className)}
      {...(label
        ? {role: 'img', 'aria-label': label, 'aria-hidden': false}
        : {'aria-hidden': true})}
    />
  );
}
