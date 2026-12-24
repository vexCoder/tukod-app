import {Files, type ShownFile} from '@tukod/ui';
import {useShowSentFile} from '@/api/sent-files';
import {sourceOf} from '@/utils/pictures/pictures';
import {kindOf, type SentFile} from '@/utils/sent-files/sent-files';

export interface AttachedProps {
  images?:
    | ReadonlyArray<{mimeType: string; data: string; name?: string | undefined}>
    | undefined;
  files?: readonly SentFile[] | undefined;
}

/** What went with a message or comment, under its words: its pictures, then its other files. */
export function Attached({images = [], files = []}: AttachedProps) {
  const pictures = images.map((image, at) => ({
    id: `picture-${at}`,
    name: image.name ?? `Picture ${at + 1}`,
    preview: sourceOf(image),
  }));
  if (files.length === 0) return <Files files={pictures} className="mt-6" />;
  return <SentFiles pictures={pictures} files={files} />;
}

/** One clicked shows in its folder, or says that it is gone. */
function SentFiles({
  pictures,
  files,
}: {
  pictures: readonly ShownFile[];
  files: readonly SentFile[];
}) {
  const show = useShowSentFile();
  return (
    <>
      <Files
        files={[
          ...pictures,
          ...files.map(({name, path}) => {
            const kind = kindOf(name);
            return {id: path, name, ...(kind !== undefined && {kind})};
          }),
        ]}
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
