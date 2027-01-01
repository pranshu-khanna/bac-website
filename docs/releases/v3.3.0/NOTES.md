## Summary

Every published enrichment program page now shows a QR code inside the Register section. The code is unique to that program and is built from the page slug. Scanning it opens the matching program page.

## Highlights

### Program QR code

- Each program page shows a QR code under the school image, inside Register
- The code is generated from the program’s page slug
- Scanning the code opens that program’s public page
- Afterschool, camp, club, online, and special program pages all show their own code

![WARWICK program page QR code](https://github.com/pranshu-khanna/bac-website/releases/download/v3.3.0/01-program-qr.png)

![Cupertino club page QR code](https://github.com/pranshu-khanna/bac-website/releases/download/v3.3.0/02-club-qr.png)

![School registration page with QR code](https://github.com/pranshu-khanna/bac-website/releases/download/v3.3.0/03-school-register.png)

### If the page slug changes

An administrator can still change a published program’s page slug from the edit form. After the change is saved, the program lives at the new address and the page shows a new QR code for that slug. Links, flyers, and printed codes that still use the old address will not open the program.

## Upgrade checklist

1. Install the updated site files
2. Restart the site
3. Open a published program page and confirm the QR code appears in the Register section
4. Scan the code and confirm it opens that same program page

## Not included in this release

- A redirect from an old page slug to a new one
- A QR code on enrichment guide pages that do not have a Register section
