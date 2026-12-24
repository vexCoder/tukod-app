// Diffs: a file's header and its hunks, comments on lines, and the
// task's Changes page they make up.
export {
  ChangesFiles,
  type ChangesFilesProps,
  ChangesLayout,
  type ChangesLayoutProps,
  ChangesSection,
  type ChangesSectionProps,
} from './ChangesLayout';
export {ChangesHead, type ChangesHeadProps} from './ChangesHead';
export {
  type ChangesListFile,
  type ChangesListItem,
  type ChangesListPick,
  ChangesList,
  type ChangesListProps,
} from './ChangesList';
export {DiffFile, type DiffFileOwner, type DiffFileProps} from './DiffFile';
export type {DiffTint} from './DiffLines';
export {
  DiffTotals,
  type DiffTotalsProps,
  LineCount,
  type LineCountProps,
  PlusMinus,
  type PlusMinusProps,
  Updating,
  type UpdatingProps,
} from './DiffMarks';
export {
  NoteEditor,
  type NoteEditorProps,
  SavedNote,
  type SavedNoteProps,
} from './DiffNote';
export {
  anchorOf,
  countOf,
  type DiffFileData,
  type DiffFileStatus,
  type DiffFileText,
  type DiffFolded,
  type DiffHunkData,
  type DiffLineData,
  type DiffNoteData,
  linesLabel,
  type NoteAnchor,
  type NotedLines,
  type NoteState,
  type NoteRange,
  sizeOf,
} from './types';
