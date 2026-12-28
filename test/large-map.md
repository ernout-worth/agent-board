<!-- An invented map of a town library, large on purpose: the tests of the drawing use it. -->
# When someone borrows
1. **Search.** Look up a book.
2. **Sign in.** Show the card.
3. **Borrow.** Take the book.
4. **Mark it.** The copy is out.
5. **Remind.** A date comes close.
6. **Renew.** Ask for more weeks.
7. **Tell.** A mail goes out.

# When a book comes back
8. **Bring back.** The book returns.
9. **Settle.** Pay what is owed.

# When books are bought
10. **Describe.** A new book gets its card.
11. **Deliver.** The books arrive.
12. **Order.** Books are ordered.

# Parts

## Reader
Looks for books, borrows them and brings them back.
- place: left, outside
- to Search: a title or a subject [1]
- to Loans: a book to borrow [3]
- to Returns: a book that comes back [8]
- to Sign in: a card number [2]
- to Reading lists: a list of their own
- to My page: a wish to see what they have

## Librarian
Keeps the shelves and helps at the desk.
- place: left, outside
- to Desk: a question of a reader
- to Cataloguing: a new book [10]
- to Ordering: a book to buy

## Book supplier
Delivers the books that were ordered.
- place: right, outside
- to Ordering: a delivery note [11]

## Mail service
Sends the mails.
- place: right, outside

## City register
Knows who lives where.
- place: right, outside
- to Members: an address that changed

## Payment service
Takes the payment of a fine.
- place: right, outside
- to Fines: paid or not

## Website
Everything a reader sees.
- place: middle

## Search
Finds books by title, writer or subject.
- place: middle, module, in Website
- to Catalogue: what is asked [1]
- to Availability: which books are wanted
- to Reader: what was found

## Sign in
Knows who the reader is.
- place: middle, module, in Website
- to Members: a card number [2]

## My page
Shows a reader what they have at home.
- place: middle, module, in Website
- to Loans: a wish to renew [6]
- to Reservations: a wish to stop
- to Fines: a wish to pay
- to Reader: what they have at home

## Reading lists
Keeps the lists readers make.
- place: middle, module, in Website
- to Catalogue: the books on a list

## Desk
Where a librarian helps a reader.
- place: middle, module
- to Loans: a loan made by hand
- to Returns: a book handed in
- to Members: a new member

## Lending
Everything between borrowing and bringing back.
- place: middle

## Loans
Keeps who has which book until when.
- place: middle, module, in Lending
- to Availability: a book that left [4]
- to Reminders: a date that comes close [5]

## Returns
Takes books back in.
- place: middle, module, in Lending
- to Loans: a loan that ends [8]
- to Fines: the days a book was late [9]
- to Reservations: a book that is free again

## Reservations
Keeps the queue for a book that is out.
- place: middle, module, in Lending
- to Reminders: a book that waits [7]
- to Availability: a book that is held

## Fines
Counts what is owed.
- place: middle, module, in Lending
- to Payment service: an amount [9]
- to Reminders: an amount that is open

## Collection
The books of the library.
- place: middle

## Catalogue
Keeps what the library has.
- place: middle, module, in Collection
- to Availability: the copies of a book

## Cataloguing
Adds new books.
- place: middle, module, in Collection
- to Catalogue: a description of a book [10]
- to Shelves: the place of a book

## Ordering
Orders books that are asked for.
- place: middle, module, in Collection
- to Book supplier: an order [12]
- to Cataloguing: what arrived

## Shelves
Knows where each copy stands.
- place: middle, in Collection
- to Availability: a copy on the shelf

## Availability
Says which copy is free.
- place: middle

## Members
The people who may borrow.
- place: middle
- to Reminders: a mail address

## Reminders
Writes the mails of the library.
- place: middle, module
- to Mail service: a mail to send [7]
- to Reader: a mail that waits
