/**
 * Once a popup has closed, gives focus back to its trigger if focus was left
 * in the popup or nowhere; focus the person moved elsewhere stays there.
 *
 * UI SDK's combobox hands focus back itself only if its input is gone within
 * one timer tick of closing. With the input inside the popup, a slow frame
 * keeps the popup past that tick, and focus falls to the page when it goes.
 */
export function focusBack(
  trigger: HTMLElement | null,
  popup: HTMLElement | null,
): void {
  if (!trigger) return;
  const active = trigger.ownerDocument.activeElement;
  const lost =
    !active ||
    active === trigger.ownerDocument.body ||
    !!popup?.contains(active);
  if (lost) trigger.focus();
}
