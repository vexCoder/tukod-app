import {cn, Icon} from '@tukod/ui';
import {Check} from 'lucide-react';
import type {SwatchColors} from '../utils/themes';

/**
 * A theme's card (handover §8, Appearance): a small tukod drawn in that
 * theme's own colours, then its name, with a check while it is picked.
 */
export function ThemeSwatch({
  name,
  colors,
  picked,
  onPick,
}: {
  name: string;
  colors: SwatchColors;
  picked: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={picked}
      onClick={onPick}
      className={cn(
        'flex w-168 shrink-0 cursor-default flex-col border text-left outline-none transition-colors duration-120 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink',
        picked ? 'border-fg' : 'border-edge hover:border-strong',
      )}
    >
      <Picture colors={colors} />
      <span className="flex items-center border-t border-edge px-10 py-8">
        <span
          className={cn(
            'flex-1 text-body',
            picked ? 'text-fg' : 'text-fg-soft',
          )}
        >
          {name}
        </span>
        {picked && <Icon icon={Check} size={14} className="text-fg" />}
      </span>
    </button>
  );
}

/**
 * tukod in miniature, 166 by 96: the rail with its first badge in the
 * accent, the sidebar with its head, one open row and three faint lines,
 * and the page: a title, three cards with a working, done and approved
 * mark, and the primary button. Each line between areas is the line colour.
 */
function Picture({colors: c}: {colors: SwatchColors}) {
  const cards = [c.working, c.done, c.approved];
  return (
    <svg
      aria-hidden
      viewBox="0 0 166 96"
      className="block h-96 w-full"
      shapeRendering="crispEdges"
    >
      <rect width="166" height="96" fill={c.app} />
      {/* The rail. */}
      <rect x="3" y="4" width="8" height="8" fill={c.accent} />
      <rect x="14" width="1" height="96" fill={c.line} />
      {/* The sidebar. */}
      <rect x="19" y="6" width="22" height="3" fill={c.muted} />
      <rect x="15" y="14" width="38" height="7" fill={c.hover} />
      <rect x="19" y="16.5" width="20" height="2" fill={c.fg} />
      {[25, 31, 37].map((y, i) => (
        <rect
          key={y}
          x="19"
          y={y}
          width={[24, 18, 26][i]}
          height="2"
          fill={c.faint}
        />
      ))}
      <rect x="53" width="1" height="96" fill={c.line} />
      {/* The page. */}
      <rect x="60" y="7" width="40" height="4" fill={c.fg} />
      {cards.map((mark, i) => {
        const x = 60 + i * 34;
        return (
          <g key={x}>
            <rect
              x={x + 0.5}
              y="18.5"
              width="29"
              height="44"
              fill={c.raised}
              stroke={c.edge}
            />
            <rect x={x + 4} y="23" width="4" height="4" fill={mark} />
            <rect x={x + 4} y="31" width="20" height="2" fill={c.muted} />
            <rect x={x + 4} y="36" width="14" height="2" fill={c.faint} />
          </g>
        );
      })}
      <rect x="132" y="80" width="28" height="9" fill={c.accent} />
    </svg>
  );
}
