import {Files, Pictures} from '@tukod/ui';
import {useShowSentFile} from '@/api/sent-files';
import {sourceOf} from '@/utils/pictures/pictures';
import {kindOf, type SentFile, sizeOf} from '@/utils/sent-files/sent-files';

export interface AttachedProps {
  images?: ReadonlyArray<{mimeType: string; data: string}> | undefined;
  files?: readonly SentFile[] | undefined;
}

/** What went with a message or comment, under its words: its pictures, then its other files. */
export function Attached({images = [], files = []}: AttachedProps) {
  return (
    <>
      <Pictures sources={images.map(sourceOf)} className="mt-6" />
      {files.length > 0 && <SentFiles files={files} />}
    </>
  );
}

/** One clicked shows in its folder, or says that it is gone. */
function SentFiles({files}: {files: readonly SentFile[]}) {
  const show = useShowSentFile();
  return (
    <>
      <Files
        files={files.map(({name, path, size}) => {
          const kind = kindOf(name);
          return {
            id: path,
            name,
            size: sizeOf(size),
            ...(kind !== undefined && {kind}),
          };
        })}
        onOpen={path => show.mutate({path})}
        className="mt-6"
      />
      {show.error && (
        <p role="alert" className="mt-6 text-small text-failed">
          {show.error.message}
        </p>
      )}
    </>
  );
}
