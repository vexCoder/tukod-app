import {
  Button,
  CenteredLayout,
  Icon,
  ParticleRays,
  SplitText,
  useRoleColor,
  useTheme,
} from '@tukod/ui';
import {FolderGit2, Plus} from 'lucide-react';
import {useEffect} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {useDialogs} from '@/stores/dialogs';

/** React Bits' own Moonbeam settings, but for its blue: the theme's colours take its place. */
const MOONBEAM = {
  intensity: 0.95,
  spread: 1.35,
  length: 1.65,
  originX: 0.8,
  angle: -32,
  rayCount: 10,
  particleCount: 6500,
  particleSize: 1.2,
  speed: 0.65,
  sparkle: 1.1,
  hoverRadius: 0.15,
  rippleStrength: 0.65,
  rippleSpeed: 1,
  intro: true,
  introDuration: 1.7,
} as const;

/** What the app shows before there is any project: the one way to start. */
export function FirstLaunch() {
  const openAddProject = useDialogs(s => s.openAddProject);
  const dialogOpen = useDialogs(s => s.addProject);
  const light = useTheme() === 'wove';
  // On paper the rays are shade: the text's own ink would be soot.
  const rays = useRoleColor(light ? 'dash' : 'fg');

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
          // Only on first launch; calmed behind the words.
          <ParticleRays {...MOONBEAM} color={rays} lightMode={light} />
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
        <p className="text-small text-faint">
          Or pick a folder that isn’t a repo yet, and tukod makes one.
        </p>
      </CenteredLayout>
    </>
  );
}
