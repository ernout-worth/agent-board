// The one check behind "only in a private repository". Every place that would put something of a project into a repository
// asks `privateOnly` first, with what GitHub said just now. Only `true` passes: false, missing, null or text all refuse.

const SENTENCES = {
  feedback: () => 'This repository is not private, so the board does not handle reports from it.',
  idea: () => 'This repository is not private, so the board does not send ideas to it.',
  'idea-ticket': () => 'This repository is not private, so the board does not change ideas in it.',
  stars: () => 'This repository is not private, so the board gives no stars in it.',
  request: () => 'This repository is not private, so the board makes no issue in it.',
  // Turning a role on and starting it: `name` is the project, `role` the role.
  role: ({ name, role }) => `The repository of ${name} is not private, or GitHub did not say so. The ${role} only works for a private repository.`,
};

/**
 * Null when the action may go ahead, otherwise the one sentence the board refuses with.
 * `isPrivate` is the value GitHub gave for this repository a moment ago, never a value of our own. `who` is only for the `role` sentence.
 */
export function privateOnly(isPrivate, action, who = {}) {
  const say = SENTENCES[action];
  if (!say) throw new Error(`The board does not know the action "${action}".`);
  return isPrivate === true ? null : say(who);
}
