// "How the work flows": one picture of the cycle of this project, at the foot of Home. A numbered list, drawn as a cycle when
// there is room. It reads no ticket and no file: only which tabs the project has. Text in, text out.
import { markHtml } from './marks.js';
import { esc } from './markdown.js';
import { href } from './shared.js';
import { tabsOf } from './tabs.js';

const you = (...texts) => `<p class="cy-you">${texts.map((t) => markHtml('you', t)).join('')}</p>`;
const line = '<i class="cy-line" aria-hidden="true"></i>';
/** An arrow is a line of text. The first words are for who does not see the arrow. */
const arrow = (cls, lead, text, extra = '') => {
  const say = `<span class="cy-say"><span class="cy-words">${lead}: </span>${text}</span>${extra}`;
  return `<li class="cy-arw ${cls}">${cls.includes('cy-right') ? `${say}${line}` : `${line}${say}`}</li>`;
};
const number = (n) => `<p class="cy-no" aria-hidden="true">${n}</p>`;

/** The whole fold. `open` is whether you left it open. */
export function flowHtml(d, open = false) {
  const has = new Set(tabsOf(d).flatMap((t) => t.screens.map((s) => s.id)));
  const to = (view, name, spot = '') => `<a href="${esc(href({ project: d.id, view }))}"${spot ? ` data-want-spot="${spot}"` : ''}>${name}</a>`;
  const input = has.has('feedback');
  // Where the repository is not known to be private, Input holds only the tester's sure bugs. Without a repository you can
  // only drop them.
  const local = d.feedback?.local;
  const made = local && d.repo;
  const tried = ['tests', 'releases'].filter((v) => has.has(v));
  const triedName = tried.map((v) => ({ tests: 'Tests', releases: 'Releases' })[v]).join(' and ');
  const first = input ? 'Input' : 'Board';

  const steps = [input ? 'Input' : '', 'Board', triedName].filter(Boolean);
  const short = steps.length > 1 ? `${steps.join(' → ')} → and back to ${first}` : 'Board';

  let n = 0;
  const items = [];
  if (input) {
    items.push(`<li class="cy-st cy-a-input">${number(++n)}<h3>${to('feedback', 'Input')}</h3><p>${local ? `What the tester is sure is a bug, and what you pick on Tests. ${made ? 'You make a ticket of one, or drop it.' : 'You can drop one you don’t want.'}` : 'Ideas you type and reports from the app. You accept them and put them in order.'}</p></li>`);
    items.push(arrow('cy-right cy-a-go', 'Then, to Board', made ? 'a ticket of a point' : 'a ticket, or a brief with its plan', markHtml('you', made ? 'You click “Make ticket”' : 'You approve the brief')));
  }
  items.push(`<li class="cy-st cy-a-board">${number(++n)}<h3>${to('board', 'Board')}</h3><p>Every ticket, from Ready to Done. Agents build each one, and a reviewer reads it.</p>${you('You pick what to fix', 'You approve and merge', ...(input && !made ? [] : ['You approve the brief']))}</li>`);
  if (tried.length) {
    const parts = {
      tests: `<div class="cy-st"><h4>${to('tests', 'Tests')}</h4><p>When an epic is done, the tester clicks through all of it and reports.</p>${you('You pick the findings')}</div>`,
      releases: `<div class="cy-st"><h4>${to('releases', 'Releases')}</h4><p>Which build holds which tickets, with your steps to click through.</p></div>`,
    };
    items.push(arrow('cy-down cy-a-down', `Then, to ${triedName}`, 'merged tickets'));
    items.push(`<li class="cy-grp cy-a-tried">${number(++n)}<h3>Tried out</h3><div class="cy-two${tried.length === 1 ? ' is-one' : ''}">${tried.map((v) => parts[v]).join('')}</div></li>`);
    const back = local ? 'sure bugs, picked points' : [has.has('tests') ? 'bugs, findings' : '', has.has('releases') ? 'reports from the app' : ''].filter(Boolean).join(', ');
    items.push(arrow('cy-up cy-a-back', `And back to ${first}`, input ? back : 'what you notice while you use it: a new ticket'));
  } else if (input) {
    items.push(`<li class="cy-ret cy-a-ret"><i class="cy-bend" aria-hidden="true"></i><span class="cy-say"><span class="cy-words">And back to Input: </span>what you notice while you use it: a new idea</span></li>`);
  }

  // Only what the project has is named, as for the parts.
  const read = [['specs', 'Specs'], ['adr', 'ADRs'], ['design', 'design system'], ['security', 'security']].filter(([v]) => has.has(v)).map(([, name]) => name);
  const reads = read.length === 2 ? read.join(' and ') : read.join(', ');
  const [found, lessons] = d.securityRole ? ['the reviewer and the security specialist', 'agreements, risks'] : ['the reviewer', 'agreements'];
  const feed = (name, text, mark, says) => `<li><div class="cy-st"><h4>${name}</h4><p>${text}</p>${mark}</div>${arrow('cy-right cy-to', 'To Board', says).replace('<li', '<p').replace('</li>', '</p>')}</li>`;
  const feeds = [
    has.has('designs') ? feed(to('designs', 'Designs'), 'The screens for a brief, drawn before it is built.', you('You choose and approve'), 'screens to build') : '',
    feed(to('specs', 'Context'), `${reads}: what every agent reads first.`, '', 'read before every ticket'),
    arrow('cy-up cy-lesson', 'From reviews to Context', `lessons: ${lessons}`),
    feed(`${to('board', 'Reviews', 'column-review')} <span class="muted">on each ticket</span>`, `What ${found} found.`, '', 'findings on the ticket'),
  ].join('');
  items.push(`<li class="cy-feed cy-a-feed"><h3>Feeds the team from the side</h3><ul class="cy-feeds">${feeds}</ul></li>`);

  const shape = `${input ? '' : ' cy-no-input'}${tried.length ? '' : ' cy-small'}`;
  return `<details class="cy-fold" data-fold-id="home/flow"${open ? ' open' : ''}><summary><h2>How the work flows</h2><span class="muted">${short}</span></summary>
<ol class="cy${shape}">${items.join('')}</ol>
<p class="cy-legend">${markHtml('you', 'You …')} marks where you decide. An arrow says what moves.</p></details>`;
}
