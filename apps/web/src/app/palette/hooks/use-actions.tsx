import {useQuery} from '@tanstack/react-query';
import {useNavigate, useParams, useRouterState} from '@tanstack/react-router';
import {ColumnMark, Icon} from '@tukod/ui';
import {
  Archive,
  ArrowRight,
  ArrowRightLeft,
  CircleQuestionMark,
  CircleX,
  type LucideIcon,
  MessageSquarePlus,
  Moon,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Square,
  Sun,
  Trash2,
} from 'lucide-react';
import type {ReactNode} from 'react';
import {useStopSession} from '@/api/sessions';
import {useProjects} from '@/api/projects';
import {useSettings, useUpdateLook} from '@/api/settings';
import {chatName} from '@/features/chats/utils/name';
import {lockedBy} from '@/features/tasks/hooks/read-only';
import {deedsOf} from '@/features/tasks/utils/task/deeds';
import {useOpenChat} from '@/hooks/use-open-chat';
import type {BoardTask, Workflow} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {useAsks} from '@/stores/asks';
import {type ChatOwner, useChatDock} from '@/stores/chat-dock';
import {useDialogs} from '@/stores/dialogs';
import {usePlaces} from '@/stores/places';
import {type TaskDeed, useTaskDeeds} from '@/stores/task-deeds';
import {useTaskEditor} from '@/stores/task-editor';

/** Something the palette can do. */
export interface Action {
  id: string;
  /** What it does, like `Move to Review`. */
  text: string;
  mark: ReactNode;
  /** What it is done to, like the task's key. */
  where?: string;
  /** More words that find it. */
  also?: string;
  /** Listed only once something typed names it. */
  onlyTyped?: boolean;
  run: () => void;
}

export interface Actions {
  /** What can be done here, what the page is about first. */
  actions: Action[];
  /** Makes a task named so; `null` with no project to have it. */
  newTask: ((title: string) => void) | null;
  /** Opens a new chat with this ready to send. */
  newChat: (words?: string) => void;
}

const DEED_ICONS: Record<TaskDeed['kind'], LucideIcon> = {
  move: ArrowRightLeft,
  stop: Square,
  continue: Play,
  cancel: CircleX,
  restore: RotateCcw,
  archive: Archive,
  delete: Trash2,
};

/** What a project's pages each add. */
const ADDS = [
  {page: 'facts', what: 'add-fact', text: 'Add fact'},
  {page: 'labels', what: 'add-label', text: 'Add label'},
  {page: 'env', what: 'add-env', text: 'Add env'},
  {page: 'files', what: 'add-file', text: 'Add file'},
] as const;

/**
 * What can be done from this page. `key` names another task to do it to,
 * instead of the page's; `typing` tells a move's column by its colour.
 */
export function useActions(
  key: string | null,
  {
    chatOwner,
    typing,
    on,
  }: {
    /** Whose chats the dock beside the page holds, if it has one. */
    chatOwner: ChatOwner | undefined;
    typing: boolean;
    /** Nothing is asked for while the palette is closed. */
    on: boolean;
  },
): Actions {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const openChat = useOpenChat();
  const updateLook = useUpdateLook();
  const stop = useStopSession();
  const {data: settings} = useSettings();
  const {data: projects} = useProjects();
  const lastProjectId = usePlaces(s => s.lastProjectId);
  const {projectId, taskId, number, workflowId} = useParams({strict: false});
  const path = useRouterState({select: s => s.location.pathname});
  const {ask} = useAsks.getState();

  const home = [projectId, lastProjectId]
    .map(id => projects.find(p => p.id === id))
    .find(p => p !== undefined);
  const homeId = home?.id ?? projects[0]?.id;

  // The task things are done to: the one typed by its key, or the page's.
  const named = key?.slice(0, key.lastIndexOf('-'));
  const inProject =
    key === null ? projectId : projects.find(p => p.key === named)?.id;
  const {data: tasks} = useQuery({
    ...trpc.tasks.board.listTasks.queryOptions({projectId: inProject ?? ''}),
    enabled: on && inProject !== undefined && (key !== null || !!taskId),
  });
  const task = tasks?.find(t =>
    key === null ? t.id === taskId : t.key === key,
  );
  const {data: board} = useQuery({
    ...trpc.tasks.board.getBoard.queryOptions({projectId: inProject ?? ''}),
    enabled: on && inProject !== undefined,
  });
  const {data: questions = []} = useQuery({
    ...trpc.tasks.questions.listQuestions.queryOptions({
      taskId: task?.id ?? '',
    }),
    enabled: on && task !== undefined,
  });

  const docked = useChatDock(s => (s.open ? s.last?.chatId : undefined));
  const {data: chats} = useQuery({
    ...trpc.sessions.listProjectSessions.queryOptions({
      projectId: chatOwner ?? null,
    }),
    enabled: on && chatOwner !== undefined && docked !== undefined,
  });
  const chat = chats?.find(c => c.id === docked);
  const {data: running} = useQuery({
    ...trpc.sessions.listRunning.queryOptions(),
    enabled: on,
  });

  const goToTask = ({projectId: of, id}: BoardTask) =>
    void navigate({
      to: '/projects/$projectId/tasks/$taskId',
      params: {projectId: of, taskId: id},
    });

  const onTask = (of: BoardTask, columns: Workflow['columns']): Action[] => {
    const deeds = deedsOf(of, columns).map(({deed, says, onlyTyped}) => {
      const column =
        deed.kind === 'move' && columns.find(c => c.id === deed.to);
      return {
        id: `${deed.kind} ${'to' in deed ? deed.to : 'agentId' in deed ? deed.agentId : ''}`,
        text: says,
        mark:
          column && typing ? (
            <span className="flex w-14 justify-center">
              <ColumnMark color={column.color} decorative />
            </span>
          ) : (
            <Icon icon={DEED_ICONS[deed.kind]} />
          ),
        onlyTyped,
        run: () => useTaskDeeds.getState().ask(of, deed),
      };
    });
    const says =
      lockedBy(of) === null
        ? [
            {
              id: 'comment',
              text: 'Comment',
              mark: <Icon icon={MessageSquarePlus} />,
              run: () => {
                ask({what: 'comment', of: of.id});
                goToTask(of);
              },
            },
            ...questions
              .filter(q => q.answeredAt === null)
              .map(({id, number: n, text}) => ({
                id: `answer ${id}`,
                text: `Answer Q${n}`,
                also: text,
                mark: <Icon icon={CircleQuestionMark} />,
                onlyTyped: true,
                run: () => {
                  ask({what: 'answer', of: of.id, id});
                  goToTask(of);
                },
              })),
            {
              id: 'edit',
              text: 'Edit task',
              mark: <Icon icon={Pencil} />,
              run: () => {
                useTaskEditor.getState().edit(of.id);
                goToTask(of);
              },
            },
          ]
        : [];
    // Moves first, then what is said, then its agents and the rest.
    const moves = deeds.filter(d => d.id.startsWith('move'));
    return [...moves, ...says, ...deeds.filter(d => !moves.includes(d))].map(
      action => ({...action, where: of.key}),
    );
  };

  const onItem: Action[] =
    key === null && task && number !== undefined
      ? [
          ...(lockedBy(task) === null
            ? [
                {
                  id: 'edit-item',
                  text: 'Edit work item',
                  mark: <Icon icon={Pencil} />,
                  where: `${task.key}-W${number}`,
                  run: () => ask({what: 'edit-item' as const, of: task.id}),
                },
              ]
            : []),
          {
            id: 'open-task',
            text: `Open ${task.key}`,
            also: task.title,
            mark: <Icon icon={ArrowRight} />,
            run: () => goToTask(task),
          },
        ]
      : [];

  const onWorkflow: Action[] =
    workflowId === undefined
      ? []
      : (['column', 'agent'] as const).map(what => ({
          id: `add-${what}`,
          text: `Add ${what}`,
          mark: <Icon icon={Plus} />,
          run: () => ask({what: `add-${what}`, of: workflowId}),
        }));

  const onChat: Action[] = chat
    ? [
        ...(running?.some(s => s.sessionId === chat.id)
          ? [
              {
                id: 'stop-chat',
                text: 'Stop the chat’s agent',
                mark: <Icon icon={Square} />,
                where: chatName(chat),
                run: () => stop.mutate({sessionId: chat.id}),
              },
            ]
          : []),
        {
          id: 'delete-chat',
          text: 'Delete chat…',
          mark: <Icon icon={Trash2} />,
          where: chatName(chat),
          onlyTyped: true,
          run: () => ask({what: 'delete-chat', of: chat.id}),
        },
      ]
    : [];

  const onProject: Action[] =
    projectId === undefined
      ? []
      : ADDS.map(({page, what, text}) => ({
          id: what,
          text,
          mark: <Icon icon={Plus} />,
          onlyTyped: !path.endsWith(`/${page}`),
          run: () => {
            ask({what, of: projectId});
            void navigate({
              to: `/projects/$projectId/${page}`,
              params: {projectId},
            });
          },
        }));

  const newTask =
    homeId === undefined
      ? null
      : (title: string) => useDialogs.getState().openNewTask(homeId, title);
  const newChat = (words?: string) => {
    const owner = chatOwner === undefined ? (homeId ?? null) : chatOwner;
    ask({
      what: 'new-chat',
      of: owner,
      ...(words !== undefined && {text: words}),
    });
    openChat(owner);
  };
  const dark = settings.theme === 'dark';
  const anywhere: Action[] = [
    ...(newTask
      ? [
          {
            id: 'new-task',
            text: 'New task',
            mark: <Icon icon={Plus} />,
            run: () => newTask(''),
          },
        ]
      : []),
    {
      id: 'new-chat',
      text: 'New chat',
      mark: <Icon icon={Plus} />,
      run: () => newChat(),
    },
    {
      id: 'new-workflow',
      text: 'New workflow',
      mark: <Icon icon={Plus} />,
      run: () => {
        ask({what: 'new-workflow', of: null});
        void navigate({to: '/workflows'});
      },
    },
    {
      id: 'add-project',
      text: 'Add project',
      also: 'new',
      mark: <Icon icon={Plus} />,
      run: () => useDialogs.getState().openAddProject(),
    },
    {
      id: 'theme',
      text: dark ? 'Use the light theme' : 'Use the dark theme',
      also: dark ? 'wove mode' : 'mode',
      mark: <Icon icon={dark ? Sun : Moon} />,
      onlyTyped: true,
      run: () => void updateLook({theme: dark ? 'wove' : 'dark'}),
    },
  ];

  const ofTask = task ? onTask(task, board?.columns ?? []) : [];
  if (key !== null) return {actions: ofTask, newTask, newChat};
  return {
    actions: [
      ...onItem,
      // On a work item's page its task's are there to type.
      ...(onItem.length > 0
        ? ofTask.map(action => ({...action, onlyTyped: true}))
        : ofTask),
      ...onWorkflow,
      ...onChat,
      ...onProject.toSorted(
        (a, b) => Number(a.onlyTyped) - Number(b.onlyTyped),
      ),
      ...anywhere,
    ],
    newTask,
    newChat,
  };
}
