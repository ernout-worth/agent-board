<!-- An invented map of a room booking site, busy on purpose: 28 parts, 50 lines and a group of twelve. -->
# When a guest books
1. **Search.** Search.
2. **Choose.** Choose.
3. **Hold the nights.** Hold the nights.
4. **Charge.** Charge.
5. **Tell.** Tell.
6. **Pay the host.** Pay the host.
7. **Look back.** Look back.

# Parts

## Guest
Guest is outside the site.
- place: left, outside
- to Search page: a place and a date [1]
- to Booking page: a choice [2]
- to Account page: a change of plans
- to Messages: a question
- to Reviews: a score and a text [7]

## Host
Host is outside the site.
- place: left, outside
- to Listings: a new room
- to Messages: an answer
- to Account page: opening hours
- to Reviews: a reply to a review

## Bank
Bank is outside the site.
- place: right, outside
- to Invoices: paid or not

## Mail carrier
Mail carrier is outside the site.
- place: right, outside
- to Alerts: a mail that bounced

## Weather desk
Weather desk is outside the site.
- place: right, outside
- to Home page: the forecast

## Web site
What guests and hosts see.
- place: middle

## Home page
Shows the home page.
- place: middle, module, in Web site
- to Listings: which rooms are new

## Search page
Shows the search page.
- place: middle, module, in Web site
- to Matching: what is wanted [1]
- to Listings: which rooms fit

## Booking page
Shows the booking page.
- place: middle, module, in Web site
- to Intake: a booking [2]
- to Pricing: the nights chosen [2]
- to Vouchers: a code

## Account page
Shows the account page.
- place: middle, module, in Web site
- to Accounts: a new address
- to Refunds: a wish to cancel

## Back office
Everything behind a booking.
- place: middle

## Intake
Handles intake.
- place: middle, module, in Back office
- to Calendar: the nights to hold [3]
- to Invoices: what to charge [4]
- to Alerts: a booking to tell [5]
- to Matching: the room wanted

## Pricing
Handles pricing.
- place: middle, module, in Back office
- to Intake: the price

## Calendar
Handles calendar.
- place: middle, module, in Back office
- to Matching: the free nights
- to Payouts: a stay that ended [6]

## Matching
Handles matching.
- place: middle, module, in Back office
- to Search page: the rooms found

## Vouchers
Handles vouchers.
- place: middle, module, in Back office
- to Pricing: a discount

## Invoices
Handles invoices.
- place: middle, module, in Back office
- to Bank: a payment request [4]
- to Archive: a paid invoice
- to Exports: the month

## Refunds
Handles refunds.
- place: middle, module, in Back office
- to Bank: money back
- to Calendar: nights that are free again
- to Audit log: who cancelled

## Payouts
Handles payouts.
- place: middle, module, in Back office
- to Bank: the share of a host [6]
- to Archive: a payout

## Reviews
Handles reviews.
- place: middle, module, in Back office
- to Listings: a score
- to Alerts: a new review

## Alerts
Handles alerts.
- place: middle, module, in Back office
- to Mail carrier: a mail to send [5]
- to Messages: a notice

## Exports
Handles exports.
- place: middle, module, in Back office
- to Archive: a yearly file

## Archive
Handles archive.
- place: middle, module, in Back office

## Accounts
Keeps the accounts.
- place: middle, module
- to Intake: who is booking
- to Payouts: an account number

## Listings
Keeps the listings.
- place: middle, module
- to Matching: the rooms
- to Photos: pictures of a room

## Messages
Keeps the messages.
- place: middle, module
- to Alerts: a message that waits
- to Audit log: a removed message

## Photos
Keeps the photos.
- place: middle, module
- to Booking page: a picture

## Audit log
Keeps the audit log.
- place: middle, module
- to Exports: a list of changes
