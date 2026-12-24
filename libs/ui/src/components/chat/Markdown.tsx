import {Square, SquareCheck} from 'lucide-react';
import {Children, memo, type ReactNode} from 'react';
import ReactMarkdown, {type Components, type ExtraProps} from 'react-markdown';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {TaskTag} from '../marks/TaskTags';
import {Callout, type CalloutKind} from './Callout';
import {CodeBlock} from './CodeBlock';
import {PLUGINS} from './markdown-plugins';

export interface MarkdownProps {
  /** What was said, in Markdown. It may stop partway, while it streams in. */
  text: string;
  className?: string;
}

type Node = NonNullable<ExtraProps['node']>;

/** The plain text a node holds. */
function textOf(node: Node): string {
  return node.children
    .map(child =>
      child.type === 'text'
        ? child.value
        : child.type === 'element'
          ? textOf(child)
          : '',
    )
    .join('');
}

/** A fenced code's language, like `ts`, from its `language-ts` class. */
function languageOf(code: Node): string | undefined {
  const classes = code.properties['className'];
  if (!Array.isArray(classes)) return undefined;
  return classes
    .map(String)
    .find(c => c.startsWith('language-'))
    ?.slice('language-'.length);
}

/** A page on the web, which a browser opens. Anything else, like a file, isn't. */
function isWeb(url: string | undefined): url is string {
  return url !== undefined && /^https?:\/\//i.test(url);
}

/** A link to the web. One to anything else is only its words. */
function WebLink({href, children}: {href?: string; children?: ReactNode}) {
  return isWeb(href) ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="wrap-anywhere text-link underline underline-offset-2 outline-none hover:decoration-2 focus-visible:outline-1 focus-visible:outline-accent-ink"
    >
      {children}
    </a>
  ) : (
    <span>{children}</span>
  );
}

/** The longest word a table's cell keeps in one piece. */
const LONGEST = 12;

/** A cell's words: only a long one, like a path, may break to fit. */
function wordsOf(children: ReactNode): ReactNode {
  return Children.map(children, child =>
    typeof child !== 'string'
      ? child
      : child.split(/(\s+)/).map((word, at) =>
          word.length > LONGEST ? (
            <span key={`${at}:${word}`} className="wrap-anywhere">
              {word}
            </span>
          ) : (
            word
          ),
        ),
  );
}

const CELL = 'border border-edge px-8 py-4 align-top wrap-normal';
const LIST = 'flex flex-col gap-4 pl-20 marker:text-faint';

const components: Components = {
  h1: ({children}) => (
    <h1 className="pt-10 text-title font-semibold">{children}</h1>
  ),
  h2: ({children}) => (
    <h2 className="pt-10 text-title font-semibold">{children}</h2>
  ),
  h3: ({children}) => <h3 className="pt-8 font-semibold">{children}</h3>,
  h4: ({children}) => <h4 className="pt-8 font-semibold">{children}</h4>,
  h5: ({children}) => <h5 className="pt-8 font-semibold">{children}</h5>,
  h6: ({children}) => <h6 className="pt-8 font-semibold">{children}</h6>,
  strong: ({children}) => (
    <strong className="font-semibold">{wordsOf(children)}</strong>
  ),
  em: ({children}) => <em>{wordsOf(children)}</em>,
  ul: ({children, className}) => (
    <ul
      className={cn(
        LIST,
        className?.includes('contains-task-list')
          ? 'list-none pl-0'
          : 'list-disc',
      )}
    >
      {children}
    </ul>
  ),
  ol: ({children, start}) => (
    <ol start={start} className={cn(LIST, 'list-decimal pl-24')}>
      {children}
    </ol>
  ),
  // Each item stays a list item, with its mark; what it holds is spaced here.
  li: ({children}) => (
    <li className="[&>ol]:mt-4 [&>p+p]:mt-8 [&>ul]:mt-4">{children}</li>
  ),
  input: ({checked}) => (
    <span
      role="img"
      aria-label={checked ? 'Done' : 'Not done'}
      className="mr-6 inline-flex align-middle"
    >
      <Icon
        icon={checked ? SquareCheck : Square}
        size={14}
        className={checked ? 'text-done' : 'text-faint'}
      />
    </span>
  ),
  blockquote: ({node, children}) => {
    const callout = node?.properties['dataCallout'];
    return callout ? (
      <Callout kind={callout as CalloutKind}>{children}</Callout>
    ) : (
      <blockquote className="flex flex-col gap-8 border-l-2 border-strong pl-12 text-fg-soft">
        {children}
      </blockquote>
    );
  },
  span: ({node, children}) => {
    const tag = node?.properties['dataTask'];
    return typeof tag === 'string' ? (
      <TaskTag tag={tag}>{children}</TaskTag>
    ) : (
      <span>{children}</span>
    );
  },
  hr: () => <hr className="my-4 h-1 border-0 bg-edge" />,
  a: ({href, children}) => <WebLink href={href}>{children}</WebLink>,
  // Nothing is fetched for a picture: it's a link to it.
  img: ({src, alt}) => (
    <WebLink href={typeof src === 'string' ? src : undefined}>
      {alt || 'Image'}
    </WebLink>
  ),
  code: ({children}) => (
    <code className="bg-code-chip px-4 py-1 font-mono text-small wrap-anywhere text-fg">
      {children}
    </code>
  ),
  pre: ({node}) => {
    const code = node?.children.find(c => c.type === 'element');
    if (!code) return null;
    return (
      <CodeBlock
        code={textOf(code).replace(/\n$/, '')}
        language={languageOf(code)}
      />
    );
  },
  // Its words wrap, so a wide one fits the chat instead of scrolling.
  table: ({children}) => (
    <table className="my-4 w-full border-collapse text-body">{children}</table>
  ),
  th: ({children, style}) => (
    <th
      scope="col"
      style={{textAlign: style?.textAlign ?? 'left'}}
      className={cn(CELL, 'bg-band font-semibold text-muted')}
    >
      {wordsOf(children)}
    </th>
  ),
  td: ({children, style}) => (
    <td style={{textAlign: style?.textAlign}} className={CELL}>
      {wordsOf(children)}
    </td>
  ),
};

/**
 * What an agent says, its Markdown shown as what it means: tables, lists,
 * bold, code, and callouts like `> [!WARNING]`. A line break is kept as one. HTML in it shows as written.
 */
export const Markdown = memo(({text, className}: MarkdownProps) => {
  return (
    <div className={cn('flex min-w-0 flex-col gap-8 wrap-anywhere', className)}>
      <ReactMarkdown remarkPlugins={PLUGINS} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
