## Summary

Enrichment programs can now be managed live, without a developer. Until now, every program, school and page was built into the website, so each change needed a developer to update, release and restart the site. In v3.0.0, everything is stored centrally and managed through a new **Administrator Portal**. Changes appear on the public site as soon as they are published.

Coaches also get access to the portal, limited to the programs they teach.

## Highlights

### Administrator Portal

- Browse all enrichments with search, filters, and table or card views
- Create a program as a draft, then publish it when it is ready
- Edit schedule, location, price, instructors, cover image, and the program page text
- Archive programs that are no longer running
- Manage locations, instructors, and site settings in one place

![All Enrichments](https://github.com/pranshu-khanna/bac-website/releases/download/v3.0.0/01-admin-all-enrichments.png)

![Program editor](https://github.com/pranshu-khanna/bac-website/releases/download/v3.0.0/02-admin-program-editor.png)

![Page text editor](https://github.com/pranshu-khanna/bac-website/releases/download/v3.0.0/03-admin-page-body-editor.png)

![Locations](https://github.com/pranshu-khanna/bac-website/releases/download/v3.0.0/04-admin-locations.png)

What you edit is exactly what parents see:

![Public program page](https://github.com/pranshu-khanna/bac-website/releases/download/v3.0.0/05-public-program-page.png)

### Coach access

- Coaches sign in with their own account
- They see only the programs they are assigned to
- They can update those programs' details and text, and archive them
- They cannot create or publish programs, change instructors, or change site settings

### Administrator access

- Administrators can grant or remove administrator access for other users

## Upgrade checklist

This release changes how the site is set up. Follow the production setup guide before deploying.

1. Complete the production setup steps for the database and image storage
2. Check the image storage setting in the portal's Settings
3. Make sure your account has administrator access
4. Add each coach's email address to their profile so they can sign in
5. Restart the site
6. Check that the enrichment pages load, the portal opens for administrators, and a draft can be edited, published, and seen on the public site

## Known limitations

- Dashboard figures are sample numbers for now
- Tournament management is coming soon
- Online registration and payment are not live yet

## Not included in this release

- Child registration and checkout
