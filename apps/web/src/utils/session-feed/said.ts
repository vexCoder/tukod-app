/**
 * What a prompt says, without the note tukod sent the agent after it. The log
 * keeps both as one text, as the agent got it, and the note again by itself.
 */
export function saidIn(data: Record<string, unknown>): string {
  const {text, note} = data;
  if (typeof text !== 'string') return '';
  const end = typeof note === 'string' ? `\n\n${note}` : '';
  return end !== '' && text.endsWith(end) ? text.slice(0, -end.length) : text;
}
