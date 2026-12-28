# Specs is one drawing

The board draws the whole product once from the map. Every view uses that drawing and shows only its own lines, and every line can also be read in words.

## In short
The screen Specs is one drawing of the whole product, and its parts keep their place in every view. A view shows only its own lines, and every line is also there in words. A step always has its name and that of its flow, nothing is counted as "+1", and what the map does not say is "Not known".

Short text checked: 2026-12-28 · b9c2188ce97c · 6b84ad732536

## Details

Specs shares with the other screens under Context the head, the filter **Part**, the part tags and the status marks. The board places the parts itself (`public/drawing.js`); `public/drawing-view.js` puts them on the page and knows no view: a view only says how each part and line looks and what it says.

- **One drawing.** What is outside stands at the sides, the rest inside a frame with the name of the product, and a part that holds others is a frame around them. A block never moves when you change the view.
- **Only its own lines.** A view draws the lines that answer its question, never all of them.
- **In words.** Under the drawing every line of the map stands as a sentence, in no drawing left out. Narrow, there is no drawing but a list with every part and what it talks to.
- **A step** has its name and the name of its flow, never only a number.
- **Nothing is counted in place of names.** No "+1". What does not fit in a block says how many there are, and all of them are named next to it.
- **What the map does not say** is "Not known" (see `not-known.md`).

A block is a button and says its name, its kind and what it talks to, and whether it is chosen. A chosen part stays chosen in every view: it has a thick border, its neighbours stand out and the rest is calm but readable; its lines, also those to and from outside, are in the link colour and thicker, and every other line is faint but there; the drawn lines are hidden from a screen reader. The switch is a row of buttons, on a narrow screen a list. What the project wrote itself ("What it is", the story) stands apart from the board's two sentences in the head.

Example: "Checkout · Talks to: Cart, My orders" in the narrow list, where the drawing shows two lines.
