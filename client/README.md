# BAC website client

Vite + React app for bayareachess.com (local: http://localhost:3000).

## Install (clean machine)

From this directory:

```bash
npm ci
# or: npm install
```

From repo root (API + client):

```bash
npm run install:all
```

Always keep **`package.json`** and **`package-lock.json`** together when cloning
or deploying so TipTap and other deps resolve to the same versions.

## TipTap (enrichment Body editor)

Admin enrichment create/edit → **Page** → **Body** uses TipTap.

Required dependencies (also in `package.json` / `package-lock.json`):

```text
@tiptap/react
@tiptap/starter-kit
@tiptap/extension-link
@tiptap/extension-image
@tiptap/extension-placeholder
@tiptap/extension-text-align
@tiptap/pm
```

Component: `src/pages/Admin/EnrichmentRichTextEditor.jsx`

Re-install only TipTap if needed:

```bash
npm install @tiptap/react @tiptap/starter-kit @tiptap/extension-link \
  @tiptap/extension-image @tiptap/extension-placeholder \
  @tiptap/extension-text-align @tiptap/pm
```

## Scripts

```bash
npm run dev      # Vite on :3000 (proxies /api → :5001)
npm run build    # production bundle → dist/
npm run preview  # preview production build
```
