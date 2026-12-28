// Whose turn a ticket is. Pure: it looks only at the card that `buildBoard` made.

/** 'you', a role of the team, or null for nobody. The turn of a brief is not here yet. */
export function turnOf(card) {
  if (card.column === 'building') return 'coder';
  if (card.column === 'prereview') return card.pr?.checksState === 'fail' ? 'coder' : 'reviewer';
  if (card.column === 'review') return 'you';
  return null;
}
