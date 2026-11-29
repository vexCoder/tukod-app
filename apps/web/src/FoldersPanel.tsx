/**
 * A project's folders: the repo first, where its agents start and what git
 * works in, then the other folders they may also work in, in order.
 */
export function FoldersPanel({
  path,
  folders,
  onChange,
  onPick,
}: {
  path: string;
  folders: string[];
  onChange: (folders: string[]) => Promise<boolean>;
  /** Asks the person for a folder. `null` if they cancel. */
  onPick: () => Promise<string | null>;
}) {
  return (
    <section aria-label="Folders">
      <h2>Folders</h2>
      <p className="path">
        Agents start in the repo, and may also work in the folders after it.
      </p>
      <ol>
        <li>
          <strong>{path}</strong> <span className="kind">the repo</span>
        </li>
        {folders.map(folder => (
          <li key={folder}>
            {folder}
            <span className="actions">
              <button
                type="button"
                onClick={() => void onChange(withoutFolder(folders, folder))}
              >
                Remove
              </button>
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={async () => {
          const picked = await onPick();
          if (picked !== null) await onChange(withFolder(folders, picked));
        }}
      >
        Add folder
      </button>
    </section>
  );
}

/** The folders with this one added at the end, unless it is there already. */
export function withFolder(folders: string[], folder: string): string[] {
  return folders.includes(folder) ? folders : [...folders, folder];
}

/** The folders without this one. */
export function withoutFolder(folders: string[], folder: string): string[] {
  return folders.filter(f => f !== folder);
}
