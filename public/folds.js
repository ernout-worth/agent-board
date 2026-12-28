// Which folds of the panel stand open after it is drawn again. No page needed, so a test can check it.

/** What a fold is known by: its own key, or the one under which its page remembers it (the "N more" fold of a brief). */
export const foldKey = (x) => x.dataset.key ?? x.dataset.foldId;

/**
 * A fold that was on the screen stays as the user left it. One that is new, or of another ticket, starts as the markup says.
 * `was` is what was on the screen: foldKey -> open. It is empty when another ticket is opened.
 */
export const startsOpen = (was, key, marked) => (key != null && was.has(key) ? was.get(key) : marked);
