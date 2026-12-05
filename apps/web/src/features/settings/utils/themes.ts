// The themes Settings offers, each with the colours its swatch draws a
// small tukod in: Dark's roles, and Wove's (handover §0, Wove).
import type {Theme} from '@/lib/api';

/** The roles a swatch's picture is drawn in. */
export interface SwatchColors {
  app: string;
  raised: string;
  hover: string;
  line: string;
  edge: string;
  fg: string;
  muted: string;
  faint: string;
  accent: string;
  working: string;
  done: string;
  approved: string;
}

/** The themes, in the order their cards show. */
export const THEMES: ReadonlyArray<{
  id: Theme;
  name: string;
  colors: SwatchColors;
}> = [
  {
    id: 'dark',
    name: 'Dark',
    colors: {
      app: '#050505',
      raised: '#0d0d0f',
      hover: '#ffffff0f',
      line: '#141517',
      edge: '#1e1f23',
      fg: '#e6e6e8',
      muted: '#8a8b91',
      faint: '#5a5b61',
      accent: '#e6e6e8',
      working: '#e4b64b',
      done: '#4cb782',
      approved: '#6b76db',
    },
  },
  {
    id: 'wove',
    name: 'Wove',
    colors: {
      app: '#f3f0e9',
      raised: '#f6f3ec',
      hover: '#28231412',
      line: '#dcd6ca',
      edge: '#c6bfb1',
      fg: '#17150f',
      muted: '#5b584f',
      faint: '#66625a',
      accent: '#d4a33a',
      working: '#7f530e',
      done: '#26663f',
      approved: '#5a5199',
    },
  },
];
