import {
  Button,
  CenteredLayout,
  GradientASCII,
  Icon,
  SplitText,
  useRoleColor,
  useTheme,
} from '@tukod/ui';
import {FolderGit2, Plus} from 'lucide-react';
import {useEffect} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {useDialogs} from '@/stores/dialogs';

/**
 * The background's greys, for its horizon's edge, its light, then out to the
 * corners: as light as the blues React Bits gives it, and shade on paper.
 */
const GREYS = {
  dark: ['faint', 'fg', 'fg-soft', 'muted'],
  wove: ['dash', 'app', 'line', 'strong'],
} as const;

/** What the app shows before there is any project: the one way to start. */
export function FirstLaunch() {
  const openAddProject = useDialogs(s => s.openAddProject);
  const dialogOpen = useDialogs(s => s.addProject);
  const theme = useTheme();
  const [edge, light, near, far] = GREYS[theme];
  const colors = [
    useRoleColor(edge),
    useRoleColor(light),
    useRoleColor(near),
    useRoleColor(far),
  ] as const;

  // Enter starts, as the button's key says, unless the dialog is already open.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === 'Enter' &&
        !dialogOpen &&
        event.target === document.body
      ) {
        openAddProject();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialogOpen, openAddProject]);

  return (
    <>
      <ScreenBar />
      <CenteredLayout
        labelledBy="welcome"
        backdrop={
          // Only on first launch.
          <GradientASCII colors={colors} lightMode={theme === 'wove'} />
        }
      >
        <Icon icon={FolderGit2} size={28} className="text-faint" />
        <h1 id="welcome" className="text-title font-semibold text-fg">
          {/* React Bits' Split Text: word by word, once. */}
          <SplitText text="Add your first project" delay={0.25} />
        </h1>
        <p className="max-w-440 text-body text-muted">
          Point tukod at a git repo. Its tasks are planned with Claude Code,
          then worked across a board, each in its own worktree.
        </p>
        <Button
          kind="primary"
          icon={Plus}
          keyHint="Enter"
          onClick={openAddProject}
        >
          Add project
        </Button>
        <p className="text-small text-muted">
          Or pick a folder that isn’t a repo yet, and tukod makes one.
        </p>
      </CenteredLayout>
    </>
  );
}
