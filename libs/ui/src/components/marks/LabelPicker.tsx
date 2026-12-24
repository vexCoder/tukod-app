import {ChipPicker} from './ChipPicker';
import {LabelChip} from './LabelChip';

export interface LabelChoice {
  id: string;
  label: string;
}

export interface LabelPickerProps {
  /** The project's labels. */
  labels: readonly LabelChoice[];
  /** The ones picked, by id. */
  value: string[];
  onValueChange: (value: string[]) => void;
  className?: string;
}

/** The labels on something, each with its ×, and a + to find and add more. */
export function LabelPicker({labels, ...props}: LabelPickerProps) {
  return (
    <ChipPicker
      {...props}
      choices={labels}
      add="Add a label"
      find="Find a label"
      chip={(id, onRemove) => (
        <LabelChip
          name={labels.find(l => l.id === id)?.label ?? id}
          onRemove={onRemove}
        />
      )}
    />
  );
}
