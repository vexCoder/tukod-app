import {
  Button,
  DURATION,
  EASE_OUT,
  FaultyTerminal,
  Icon,
  SplitText,
} from '@tukod/ui';
import {FolderGit2, Plus} from 'lucide-react';
import {motion} from 'motion/react';
import {useEffect} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {useDialogs} from '@/stores/dialogs';

/** What the app shows before there is any project: the one way to start. */
export function FirstLaunch() {
  const openAddProject = useDialogs(s => s.openAddProject);
  const dialogOpen = useDialogs(s => s.addProject);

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
    <div className="relative h-full overflow-hidden">
      <ScreenBar />
      {/* React Bits' Faulty Terminal, monotone grey, only on first launch. */}
      <FaultyTerminal tone="text-muted" brightness={0.5} />
      <motion.section
        aria-labelledby="welcome"
        initial={{opacity: 0, y: 8}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: DURATION.slow, ease: EASE_OUT, delay: 0.2}}
        className="relative flex flex-col items-center gap-12 px-48 pt-190 text-center"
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
      </motion.section>
    </div>
  );
}
