# A colour means one thing

Amber is always "this waits for you", and every other status has its own colour, outline or sign. You can tell from across the room whether something needs you.

## In short
A colour means one thing, and amber always means "this waits for you". Every other status has its own colour, outline or sign. You can tell from across the room whether something needs you.

Short text checked: 2026-12-28 · 9d2c9888c123 · 705138cfaa88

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

Every token has a value for light and for dark in `public/style.css`. Text on a mark has a contrast of at least 4.5 to 1 in both.

Example: `markHtml('later', 'Waits on LS-4')`.
