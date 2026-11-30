import {TagPicker} from '@tukod/ui';
import type {Tag} from '@/lib/api';

export interface TagsFieldProps {
  /** The project's tags. */
  tags: readonly Tag[];
  /** The ones picked, by id. */
  value: string[];
  onValueChange: (value: string[]) => void;
}

/** A fact's tags in its editor: each with its ×, and a + to add more. */
export function TagsField({tags, value, onValueChange}: TagsFieldProps) {
  return (
    <div className="flex items-center gap-8">
      <span className="text-caption text-faint">Tags</span>
      <TagPicker
        tags={tags.map(tag => ({id: tag.id, label: tag.name}))}
        value={value}
        onValueChange={onValueChange}
      />
    </div>
  );
}
