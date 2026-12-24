import {LabelPicker} from '@tukod/ui';
import type {Label} from '@/lib/api';

export interface LabelsFieldProps {
  /** The project's labels. */
  labels: readonly Label[];
  /** The ones picked, by id. */
  value: string[];
  onValueChange: (value: string[]) => void;
}

/** A fact's labels in its editor: each with its ×, and a + to add more. */
export function LabelsField({labels, value, onValueChange}: LabelsFieldProps) {
  return (
    <div className="flex items-center gap-8">
      <span className="text-caption text-faint">Labels</span>
      <LabelPicker
        labels={labels.map(label => ({id: label.id, label: label.name}))}
        value={value}
        onValueChange={onValueChange}
      />
    </div>
  );
}
