// Your stars on what stands on Input: one label on the issue, `stars:1`, `stars:2` or `stars:3`. Pure functions only.

const NAME = /^stars:/i;

/** 1, 2 or 3, or 0. Two star labels, or one the board does not know, count as none. */
export function starsOf(labels = []) {
  const found = labels.map((l) => l.trim()).filter((l) => NAME.test(l));
  return found.length === 1 ? Number(/^stars:([123])$/i.exec(found[0])?.[1] ?? 0) : 0;
}

/** Whether this is that label. GitHub takes `Stars:2` and `stars:2` for one and the same. */
export const sameLabel = (label, name) => label.toLowerCase() === name;

/** The star labels of an issue that are not the one to keep, as they are written on it. */
export const otherStars = (labels = [], keep) => labels.filter((l) => NAME.test(l.trim()) && !(keep && sameLabel(l, keep)));

/** The number that was sent: 0 (no stars) to 3, or an Error. */
export function cleanStars(stars = 0) {
  if (![0, 1, 2, 3].includes(stars)) throw new Error('Give one, two or three stars, or none.');
  return stars;
}

export const starName = (stars) => `stars:${stars}`;

/** The gh call that makes the label of this number, for a repository that has none yet. */
export const starLabelArgs = (repo, stars) => ['label', 'create', starName(stars), '--repo', repo, '--description', 'How much you want it, set on the agent board'];
