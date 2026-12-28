<!--
The map on the Specs tab, in docs/map.md. Plain words for someone who doesn't read code; technical
names only after "technical:". Check it with: node team.mjs map <project> <file>
The word "module" on a place line marks a part of its own that is a module of the product, as the
project's own agreement counts them. Without the word a part is never a module, also inside another.
A new decision goes under the last decision of the same part, not at the bottom. Its number is that
of the ticket: AB-76 gives D76. Is that taken, or has the ticket more than one decision? Then a
letter follows: D76b. A project that writes ADRs keeps the number of the ADR. A decision from an
answer on the board has no ticket and keeps the next free number. Where an older ticket says "the
next free number", this rule applies. Old decisions stay where they are.
A project may also have the folder docs/map/, with a file per ticket in this same format (AB-212.md):
what a ticket adds goes there, and the board reads all of them with this file as one map.
A part of your own may say where it runs, on one line: "- runs: Web server", in words the user
knows, never an address, a machine name or an account. It also holds for the parts in it that have
no line of their own. A part outside has none. Without the line the board says it is not known.
-->
# When something happens
1. **Something comes in.** Who or what starts it, in one sentence.
2. **It is handled.** What happens then.

# When someone changes something
A. **Set it up.** What a person does, in one sentence.

# Parts

## Outside system
What it is to us, in one sentence.
- place: left, outside

## Our part
What it does, in one sentence.
- place: middle
- runs: Web server
- steps: 2 A
- technical: The.Name.In.Code
- does: One thing it does.
- never: One thing it will never do.
- from Outside system: what comes in [1]
- text: [Spec 1, the name of the section](spec.md)
- stories: KEY

## Orders
What a customer can order, in one sentence.
- place: in Our part, module
- technical: orders/
- does: Takes an order and keeps it.
- never: Changes what Payments keeps.
- to Payments: what has to be paid

## Payments
How an order gets paid, in one sentence.
- place: in Our part, module
- runs: The phone of the customer
- technical: payments/
- does: Takes the payment for an order.
- never: Changes an order.
- to Orders: that an order is paid

## Who may do what
A technical piece that checks each request, in one sentence.
- place: in Our part

# Decisions
- [0001](adr/0001-name.md) Our part: A question the user would ask? The answer, in one or two sentences.

# Proposed
- [0002](adr/0002-name.md) Our part: A question? The answer that is proposed.

# Withdrawn
- [0003](adr/0003-name.md) Our part: A question the user once asked? The answer it had. Ingetrokken op 2026-01-31: why it no longer holds, in the team's own words.

# Open questions
- Our part: What is not decided yet? [0002]
- Our part: What is not written down anywhere? [gap]
- Our part: How long may someone send something back? (an example, with options)
  - Recommendation: 30 days.
  - 14 days, what the law asks.
    - A line under an option is its detail.
