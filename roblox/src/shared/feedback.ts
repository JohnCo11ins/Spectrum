/** Kinds of note a player can send from Settings (launch phase 4, item 156). */
export const FEEDBACK_KINDS = ['bug', 'idea'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const FEEDBACK_MAX = 400;

/** A note made safe to keep: trimmed, cut to FEEDBACK_MAX, and undefined if nearly empty. */
export function cleanFeedback(text: unknown): string | undefined {
  if (!typeIs(text, 'string')) return undefined;
  // Control characters out, runs of spaces folded.
  const flat = text.gsub('[%c]', ' ')[0].gsub('%s+', ' ')[0];
  const trimmed = flat.match('^%s*(.-)%s*$')[0] as string;
  if (trimmed.size() < 3) return undefined;
  return trimmed.sub(1, FEEDBACK_MAX);
}
