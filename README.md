# Kinetic Canvas Paint

A browser-based painting app inspired by classic 90s Microsoft Paint, with webcam finger painting and subtle kinetic line motion.

## Features

- Old Microsoft Paint-style interface with splash screen.
- Three tools: Pencil, Eraser, and Paint Bucket.
- Mouse painting and webcam finger painting.
- Pinch gesture toggles brush up/down while camera mode is active.
- Visible canvas cursor follows the tracked fingertip.
- Kinetic pencil strokes gently jiggle while the canvas is live.
- Undo, redo, clear, save, gallery, brush size, and color palette.
- IndexedDB autosave for local saved works.

## Run Locally

```bash
npm install
npm run dev
```

Then open the local URL shown in the terminal.

## Build

```bash
npm run build
```

The production files will be created in `dist/`.

## GitHub Upload Notes

Upload/commit these project files:

- `src/`
- `index.html`
- `package.json`
- `package-lock.json`
- `tsconfig.json`
- `tsconfig.node.json`
- `vite.config.ts`
- `.gitignore`
- `.gitattributes`
- `README.md`

Do not upload:

- `node_modules/`
- `dist/`
- `.DS_Store`

Those are ignored by `.gitignore`.

## Deployment

This is a Vite React app. It can be deployed on Vercel, Netlify, or GitHub Pages after pushing to GitHub.

For most hosting providers:

- Build command: `npm run build`
- Output folder: `dist`
