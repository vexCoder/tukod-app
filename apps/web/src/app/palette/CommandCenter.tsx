import {keepPreviousData, useQueries, useQuery} from '@tanstack/react-query';
import {useNavigate, useParams, useRouterState} from '@tanstack/react-router';
import {
  CommandPalette,
  hasWords,
  Icon,
  type PaletteRow,
  type PaletteSection,
} from '@tukod/ui';
import {MessageSquare, Plus, Settings} from 'lucide-react';
import {Suspense, useEffect, useState} from 'react';
import {useProjects} from '@/api/projects';
import {chatName} from '@/features/chats/utils/name';
import {PAGES, type SettingsPage} from '@/features/settings/utils/pages';
import {useOpenChat} from '@/hooks/use-open-chat';
import {useTRPC} from '@/lib/trpc';
import type {ChatOwner} from '@/stores/chat-dock';
import {useRecents} from '@/stores/recents';
import {type Action, useActions} from './hooks/use-actions';
import {useOpenFound} from './hooks/use-open-found';
import {chatRow, rowOf} from './rows';
import {type FoundSection, foundOf, shownOf} from './utils/sections';
import {typedIn} from './utils/words';

/** How many of what was open last show. */
const RECENT = 5;

const SECTIONS: ReadonlyArray<{id: FoundSection; title: string}> = [
  {id: 'tasks', title: 'Tasks'},
  {id: 'projects', title: 'Projects'},
  {id: 'workflows', title: 'Workflows'},
];

/** A row, and what picking it does. */
interface Item {
  row: PaletteRow;
  run: () => void;
}

interface ItemSection extends Omit<PaletteSection, 'rows'> {
  items: readonly Item[];
}

/**
 * The command palette on every page: Ctrl+K opens it over whatever shows,
 * to find anything in tukod or do something. It keeps which tasks and
 * workflows were open last, to go back to.
 */
export function CommandCenter() {
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(0);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || event.shiftKey || event.altKey) {
        return;
      }
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      if (open) {
        setOpen(false);
        return;
      }
      // Another dialog is asking something.
      if (document.querySelector('[aria-modal="true"]')) return;
      setUsed(times => times + 1);
      setOpen(true);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  const {taskId, workflowId} = useParams({strict: false});
  const opened = useRecents(s => s.opened);
  useEffect(() => {
    if (taskId !== undefined) opened({kind: 'task', id: taskId});
  }, [taskId, opened]);
  useEffect(() => {
    if (workflowId !== undefined) opened({kind: 'workflow', id: workflowId});
  }, [workflowId, opened]);

  if (used === 0) return null;
  return (
    <Suspense>
      {/* Each time it opens it starts with nothing typed. */}
      <Palette key={used} open={open} onOpenChange={setOpen} />
    </Suspense>
  );
}

/** Whose chats the dock beside the page holds, if it has one. */
function useChatOwner(): ChatOwner | undefined {
  const {data: projects} = useProjects();
  const {projectId} = useParams({strict: false});
  const onWorkflows = useRouterState({
    select: s => /^\/workflows(\/|$)/.test(s.location.pathname),
  });
  if (onWorkflows) return null;
  // The page of one that is gone has no dock.
  return projects.find(({id}) => id === projectId)?.id;
}

function Palette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [words, setWords] = useState('');
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  const said = words.trim();
  const {key, rest} = typedIn(said);
  const chatOwner = useChatOwner();
  const actions = useActions(key, {
    chatOwner,
    typing: said !== '',
    on: open,
  });
  const found = useFoundSections(said, open);
  const start = useStartSections(open);

  const sections =
    said === ''
      ? [
          ...start,
          {
            id: 'actions',
            title: 'Actions',
            items: actions.actions.filter(a => !a.onlyTyped).map(itemOf),
          },
        ]
      : typedSections();

  function typedSections(): ItemSection[] {
    const fitting = actions.actions.filter(({text, also = '', onlyTyped}) =>
      rest === '' ? !onlyTyped : hasWords(`${text} ${also}`, rest),
    );
    const settings = settingsFor(rest);
    // What is typed starts as an action does: it is meant to be one.
    const first =
      (key !== null && rest !== '' && fitting.length > 0) ||
      (rest.length >= 3 &&
        fitting.some(({text}) =>
          text.toLowerCase().startsWith(rest.toLowerCase()),
        ));
    const capped = [
      ...found.sections,
      {id: 'settings', title: 'Settings', items: settings},
    ].map(({items, ...section}) => {
      const {shown, more} = shownOf(items, whole.has(section.id));
      return {...section, items: shown, more};
    });
    const {shown, more} = shownOf(fitting.map(itemOf), whole.has('actions'));
    const none = [...found.sections, {items: settings}].every(
      ({items}) => items.length === 0,
    );
    const {newTask, newChat} = actions;
    const own: ItemSection = {
      id: 'actions',
      title: 'Actions',
      more,
      items: [
        ...shown,
        // Only once it is known what there is: Enter goes to that first.
        ...(newTask && key === null && found.ready
          ? [
              {
                row: {
                  id: 'new-task-named',
                  mark: <Icon icon={Plus} />,
                  text: 'New task',
                  typed: said,
                },
                run: () => newTask(said),
              },
            ]
          : []),
        ...(none && fitting.length === 0 && found.ready
          ? [
              {
                row: {
                  id: 'ask-in-chat',
                  mark: <Icon icon={MessageSquare} />,
                  text: 'Ask about it in a new chat',
                },
                run: () => newChat(said),
              },
            ]
          : []),
      ],
    };
    return first ? [own, ...capped] : [...capped, own];
  }

  const navigate = useNavigate();
  function settingsFor(typed: string): Item[] {
    if (typed === '') return [];
    return (Object.keys(PAGES) as SettingsPage[])
      .filter(page => hasWords(`Settings ${PAGES[page].title}`, typed))
      .map(page => ({
        row: {
          id: `settings ${page}`,
          mark: <Icon icon={Settings} />,
          text: PAGES[page].title,
          kind: 'Settings',
        },
        run: () => void navigate({to: '/settings', search: {page}}),
      }));
  }

  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      words={words}
      onWordsChange={typed => {
        setWords(typed);
        setWhole(new Set());
      }}
      sections={sections.map(({items, ...section}) => ({
        ...section,
        rows: items.map(({row}) => row),
      }))}
      onPick={id =>
        sections
          .flatMap(({items}) => items)
          .find(({row}) => row.id === id)
          ?.run()
      }
      onMore={id => setWhole(was => new Set([...was, id]))}
    />
  );
}

const itemOf = ({id, mark, text, where, run}: Action): Item => ({
  row: {id: `action ${id}`, mark, text, ...(where && {where})},
  run,
});

/** What the words find, by section; `ready` once that is about these words. */
function useFoundSections(
  words: string,
  on: boolean,
): {sections: ItemSection[]; ready: boolean} {
  const trpc = useTRPC();
  const open = useOpenFound();
  const projectId = useParams({strict: false}).projectId ?? null;
  const {data, isPlaceholderData, isError} = useQuery({
    ...trpc.search.search.queryOptions({words, projectId}),
    enabled: on && words !== '',
    // What was found stays while the next letter is looked for.
    placeholderData: keepPreviousData,
    // What there is may have changed since the same words were typed.
    staleTime: 0,
  });
  const now = new Date();
  return {
    ready: (data !== undefined && !isPlaceholderData) || isError,
    sections: SECTIONS.map(section => ({
      ...section,
      items: foundOf(section.id, data ?? [], projectId).map(found => ({
        row: rowOf(found, 'found', now),
        run: () => open(found, words),
      })),
    })),
  };
}

/** Before anything is typed: the questions that wait, and what was open last. */
function useStartSections(on: boolean): ItemSection[] {
  const trpc = useTRPC();
  const open = useOpenFound();
  const openChat = useOpenChat();
  const projectId = useParams({strict: false}).projectId ?? null;
  const {data: projects} = useProjects();
  const recents = useRecents(s => s.recents);
  const {data: waiting = []} = useQuery({
    ...trpc.search.listWaiting.queryOptions({projectId}),
    enabled: on,
    staleTime: 0,
  });
  const ids = recents.filter(r => r.kind !== 'chat').map(r => r.id);
  const {data: listed = []} = useQuery({
    ...trpc.search.listFound.queryOptions({ids}),
    enabled: on && ids.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const owners = [
    ...new Set(recents.flatMap(r => (r.kind === 'chat' ? [r.projectId] : []))),
  ];
  const chats = useQueries({
    queries: owners.map(owner => ({
      ...trpc.sessions.listProjectSessions.queryOptions({projectId: owner}),
      enabled: on,
    })),
    combine: results => results.flatMap(({data = []}) => data),
  });
  const now = new Date();
  const last = recents.flatMap((recent): Item[] => {
    if (recent.kind === 'chat') {
      const chat = chats.find(c => c.id === recent.id);
      if (!chat) return [];
      return [
        {
          row: chatRow(
            chat.id,
            chatName(chat),
            projects.find(p => p.id === recent.projectId)?.name,
          ),
          run: () => openChat(recent.projectId, chat.id),
        },
      ];
    }
    const found = listed.find(f => f.id === recent.id);
    return found
      ? [{row: rowOf(found, 'recent', now), run: () => open(found)}]
      : [];
  });
  return [
    {
      id: 'waiting',
      title: 'Waiting',
      items: waiting.map(found => ({
        row: rowOf(found, 'waiting', now),
        run: () => open(found),
      })),
    },
    {id: 'recent', title: 'Recent', items: last.slice(0, RECENT)},
  ];
}
