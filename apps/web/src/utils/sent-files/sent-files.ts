/** A file sent with a message or comment, which the agent reads where its copy is. */
export interface SentFile {
  name: string;
  path: string;
  /** In bytes. */
  size: number;
}

/** The biggest file sent: 50 MB. */
export const MOST_FILE_BYTES = 50 * 1024 * 1024;

/** The files a prompt or comment event says it carried. */
export function sentFilesOf(data: Record<string, unknown>): SentFile[] {
  const files = data['files'];
  if (!Array.isArray(files)) return [];
  return files.filter(
    (file): file is SentFile =>
      typeof file === 'object' &&
      file !== null &&
      typeof (file as SentFile).name === 'string' &&
      typeof (file as SentFile).path === 'string' &&
      typeof (file as SentFile).size === 'number',
  );
}

/** What kind of file its name says it is, like `pdf`; `undefined` if it doesn't. */
export function kindOf(name: string): string | undefined {
  return /[^.]\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toLowerCase();
}

/** A size in words: `900 B`, `18 KB` or `1.2 MB`. */
export function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = Math.round(bytes / 1024);
  if (kb < 1024) return `${kb} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`;
}

/** What is in the file, in base64. Rejects if it can't be read, as a folder can't. */
export async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  // In pieces, so a big file doesn't overflow the call's arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}
