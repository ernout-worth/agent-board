// Which folds of the panel stand open after it is drawn again. No page needed, so a test can check it.

/**
 * A fold that was on the screen stays as the user left it. One that is new, or of another ticket, starts as the markup says.
 * `was` is what was on the screen: data-key -> open. It is empty when another ticket is opened.
 */
export const startsOpen = (was, key, marked) => (key != null && was.has(key) ? was.get(key) : marked);
