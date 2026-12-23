import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import {remarkCallouts} from './callouts';

/** What Markdown is read with, to draw it or to look in it. */
export const PLUGINS = [remarkGfm, remarkCallouts, remarkBreaks];
