import type {KeyboardEvent} from 'react';

/**
 * Gives up an editor on Esc, unless one of its popups takes that Esc first,
 * like a tag picker's open list. A popup marks an Esc it handles as such, but
 * only after the editor hears it, so the editor waits for the event to go by.
 */
export function cancelOnEscape(onCancel: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const native = event.nativeEvent;
    setTimeout(() => {
      if (!native.defaultPrevented) onCancel();
    });
  };
}
