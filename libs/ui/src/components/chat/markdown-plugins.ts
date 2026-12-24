import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import {remarkCallouts} from './callouts';
import {remarkTaskTags} from './task-tags';

/** What Markdown is read with, to draw it or to look in it. */
export const PLUGINS = [
  remarkGfm,
  remarkCallouts,
  remarkTaskTags,
  remarkBreaks,
];
