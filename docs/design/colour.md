# A colour means one thing

Amber is always "this waits for you", and every other status has its own colour, outline or sign. You can tell from across the room whether something needs you.

## In short
A colour means one thing, and amber always means "this waits for you". Every other status has its own colour, outline or sign. You can tell from across the room whether something needs you.

Short text checked: 2026-12-31 · f7c16640d4d8 · 705138cfaa88

## Details

Draw a status with `markHtml(kind, text)` from `public/marks.js`: it knows which class and which sign a kind has. A few older tags carry their own class (`.state-*`) and take the same colours.

| Kind | It means | Class | Look | Tokens |
|---|---|---|---|---|
| `you` | Your yes, your answer or your choice is needed. | `.waits` | Amber. | `--amber-bg`, `--amber` |
| `holds` | In force, built, merged, covered. | `.holds` | Green, with a tick. | `--green-bg`, `--green` |
| `making` | An agent or a ticket is on it. | `.making` | Blue. | `--blue-bg`, `--blue-ink` |
| `open` | Important and nothing is on it yet, a check fails, or a conflict. | `.open` | Red, with a cross. | `--red-bg`, `--red` |
| `partly` | Some of it holds. | `.partly` | A half-filled circle on the neutral tag. | `--tag`, `--ink` |
| `later` | Not started, waits on something else, or not known. | `.later` | A dashed outline. | `--edge`, `--ink` |
| `turn` | Someone of the team has the turn. | `.turn` | A grey outline. | `--edge`, `--ink` |
| `elsewhere` | Someone else has it in place, and the board did not see it itself. Never green. | `.elsewhere` | A grey outline, with an arrow (↗). | `--edge`, `--ink` |
| `apart` | It does not apply. | `.apart` | The neutral tag, with a dash (–). | `--tag`, `--ink` |

Every token has a value for light and for dark in `public/style.css`. Text on a mark has a contrast of at least 4.5 to 1 in both.

A small square without words, such as one item of a baseline on Security, has the meaning and the shape of its mark, and its count in words beside it. A red one takes `--red-mark`: `--red` is made for text on its own tint, and can't be seen on a card in the dark. A square has a contrast of at least 3 to 1 with the card, light and dark.

The sign after the name of a project in the bar has two of these meanings without the words next to it (they are its title): a green spanner or triangle for a switch that is on (`holds`), and a blue ring while someone is at work there (`making`). The bar is dark in light mode too, so the sign has its own green and blue there (`--bar-green`, `--bar-blue`, and `--tab-green`, `--tab-blue` on the open tab), with a contrast of at least 4.5.

The two switches under "Your review" on Board use the signs of the tab: green and filled is on, an outline in the colour of the text is off. A word stands next to the sign, and its whole name is there for a screen reader.

Example: `markHtml('later', 'Waits on LS-4')`.
