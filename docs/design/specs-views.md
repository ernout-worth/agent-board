# Specs is one drawing

The board draws the whole product once from the map. Every view uses that drawing and shows only its own lines, and every line can also be read in words.

## In short
The screen Specs is one drawing of the whole product, where a block never moves. One part you choose stands in the middle, with straight lines to what it talks to, as a list you can read. Every line is also there in words with the name of its step, nothing is counted as "+1", and what the map does not say is "Not known".

Short text checked: 2026-12-30 · 3498f167d01b · 7931abe7b597

## Details

Specs shares with the other screens under Context the head, the filter **Part**, the part tags and the status marks. The board places the parts itself (`public/drawing.js`); `public/drawing-view.js` puts them on the page and knows no view: a view only says how each part and line looks and what it says.

- **One drawing.** What is outside stands at the sides, the rest inside a frame with the name of the product, and a part that holds others is a frame around them. In the drawing of the whole product a block never moves.
- **A group has one arrow to each neighbour.** At rest the lines between what a group holds and a neighbour (a part, or another group) are one arrow that ends on the group's frame, with the number of lines it stands for. In a group within a group the outer one counts. The lines inside a group are not drawn, and its frame says how many there are. A group around everything counts as the frame of the product: the parts and groups in it are the neighbours. In a drawing with a group, every arrow of more than one line has its number, so an arrow without one is one line. The number never covers an arrow head: it stands on the line, next to it when the arrow is short, and with no room at all it is only read aloud. The sentence above a view counts lines the same way, so it is the sum of those numbers. Only a view of the whole product that draws all its lines combines them.
- **Pointing shows them all.** With the mouse or the keyboard on a block or the name of a frame, its lines show each on their own, also those to the outside; the others stay combined and faint. A pointed part looks the same as a marked one. Nothing moves, the address stays and nothing is announced.
- **One part in the middle** takes the place of the drawing: what goes in on the left, what goes out on the right, one block per part with a straight line to the middle, which is as high as the longest side. The small drawing next to its name gives those parts an edge in the link colour. With the whole product in the middle, a sentence says how many lines run between its own parts and in which view they are. It is a list you can read (see `picture-as-list.md`); the drawn lines are only CSS.
- **Only its own lines.** A view draws the lines that answer its question, never all of them. A view of one flow or one place keeps its lines apart; only the view of the whole product combines them. Pointing at a part there goes by the lines that view draws: which parts stand out and how many it says the part talks to. The block itself still names every part it has a line with.
- **In words.** Under the drawing every line of the map stands as a sentence, in no drawing left out. Narrow, there is no drawing but a list with every part and what it talks to.
- **A step** has its name and the name of its flow, never only a number.
- **Nothing is counted in place of names.** No "+1". What does not fit in a block says how many there are, and all of them are named next to it. On a narrow group with a longer name, what waits stands as a short mark on the lower edge, where no line runs; the whole sentence is read aloud.
- **What the map does not say** is "Not known" (see `not-known.md`).

A block is a button and says its name, its kind and what it talks to, and whether it is marked. A click puts the part in the middle; back in the whole product it is marked: a thick border, its neighbours stand out and the rest is calm but readable; its lines, also those to and from outside, are in the link colour and thicker, and every other line is faint but there; the drawn lines are hidden from a screen reader. The switch is a row of buttons, on a narrow screen a list. What the project wrote itself ("What it is", the story) stands apart from the board's two sentences in the head.

Example: "Checkout · Talks to: Cart, My orders" in the narrow list, where the drawing shows two lines.
