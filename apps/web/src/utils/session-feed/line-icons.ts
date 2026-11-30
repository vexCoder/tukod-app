import type {EventTone} from '@tukod/ui';
import {
  ArrowRight,
  Brain,
  CircleHelp,
  CircleX,
  FileText,
  Globe,
  type LucideIcon,
  Pencil,
  Search,
  Terminal,
  Trash2,
  TriangleAlert,
  Wrench,
} from 'lucide-react';
import type {LineMark} from './line';

const ICONS: Record<Exclude<LineMark, null | 'note'>, LucideIcon> = {
  asks: TriangleAlert,
  thinking: Brain,
  failed: CircleX,
  read: FileText,
  edit: Pencil,
  delete: Trash2,
  move: ArrowRight,
  search: Search,
  execute: Terminal,
  think: Brain,
  fetch: Globe,
  switch_mode: Wrench,
  other: Wrench,
};

/** The icon a line's mark shows; a note's follows its tone. `undefined` for words alone. */
export function lineIcon(
  mark: LineMark,
  tone: EventTone,
): LucideIcon | undefined {
  if (mark === null) return undefined;
  if (mark === 'note') return tone === 'needs-you' ? CircleHelp : ArrowRight;
  return ICONS[mark];
}
