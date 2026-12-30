## Summary

Parents can register a child and pay online, and administrators can see who is enrolled, who has started checkout, and who still needs to finish paying. Programs can also offer an early-bird price through a chosen date.

This release covers the registration work that landed after v3.1.0, including PayPal checkout, family accounts, early-bird pricing, and the Registration tab on a published program.

## Highlights

### Register and pay online

- A parent signs in, chooses a child, and pays with PayPal
- A paid program stays pending until PayPal confirms the payment
- After payment, the child is enrolled
- A free program enrolls the child as soon as registration is submitted
- If checkout is left unfinished, the parent can return to the program page and complete payment

![Public program registration](https://github.com/pranshu-khanna/bac-website/releases/download/v3.2.0/07-public-register.png)

### Family account

- Parents can keep children on their account
- Payment history is available after sign-in

### Early-bird price

- On a program, an administrator can set an early-bird price and the last day it applies
- While that date is open, parents are charged the early-bird price
- After that date, the regular price is used

![Early-bird price on a program](https://github.com/pranshu-khanna/bac-website/releases/download/v3.2.0/02-early-bird-admin.png)

### Registration tab

When a published program is edited, a **Registration** tab appears next to Page.

- **Add registration** is at the top. Search for a parent, choose a child, then enter the amount, PayPal ID, and transaction date
- **Registrations** lists pending checkouts and enrolled students, with payment status and PayPal details
- The list shows 10 students per page
- Program names on All Enrichments are no longer bold

![Registration tab](https://github.com/pranshu-khanna/bac-website/releases/download/v3.2.0/03-registration-tab.png)

![Manual registration with payment details](https://github.com/pranshu-khanna/bac-website/releases/download/v3.2.0/05-add-registration-payment.png)

![Enrolled students and PayPal details](https://github.com/pranshu-khanna/bac-website/releases/download/v3.2.0/04-registrations.png)

![Pending checkout](https://github.com/pranshu-khanna/bac-website/releases/download/v3.2.0/06-pending-registration.png)

![All Enrichments](https://github.com/pranshu-khanna/bac-website/releases/download/v3.2.0/01-all-enrichments.png)

A pending student becomes enrolled when the parent finishes PayPal payment. The Registration tab does not yet have a button to mark a pending student as enrolled.

## Upgrade checklist

1. Run the PayPal checkout and early-bird database updates as the database owner
2. Confirm PayPal is configured for the site
3. Restart the site
4. Open a published program, check the Registration tab, and confirm a public program page still shows Register

## Not included in this release

- An administrator action to confirm a pending checkout without PayPal
- Automatic expiry of unfinished checkouts
