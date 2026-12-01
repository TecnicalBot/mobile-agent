/**
 * Geometry for the chat composer field.
 *
 * The native `onContentSizeChange` event is not reliable when the field has a
 * fixed height: Android dispatches the event before the TextView has laid out
 * the new text, and a fixed-height field may never emit the follow-up layout
 * pass. A single large insert (paste, dictation, a saved prompt) therefore
 * reported the old height and never grew until the next keystroke. These
 * helpers keep the height math in one place and let the composer decide when a
 * fresh measurement is required.
 */

export const COMPOSER_MIN_HEIGHT = 56;
/** Must match the field's `paddingHorizontal` and `paddingVertical`. */
export const COMPOSER_HORIZONTAL_PADDING = 16;
export const COMPOSER_VERTICAL_PADDING = 12;

export function resolveComposerHeight(input: {
  contentHeight: number;
  hasText: boolean;
  maxHeight: number;
  minHeight?: number;
}): number {
  const minHeight = input.minHeight ?? COMPOSER_MIN_HEIGHT;
  if (!input.hasText) {
    return minHeight;
  }

  return Math.min(
    input.maxHeight,
    Math.max(minHeight, Math.ceil(input.contentHeight)),
  );
}

/**
 * A one-character insert is normal typing and already measured by the native
 * field. Anything larger is a paste, dictation, or programmatic replacement,
 * where the native event can be stale.
 */
export function shouldRemeasureComposer(
  previousValue: string,
  nextValue: string,
): boolean {
  return Math.abs(nextValue.length - previousValue.length) > 1;
}
