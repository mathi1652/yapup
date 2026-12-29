# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

YapUp turns a voice note of up to 30 seconds in any Indian language mix into X, LinkedIn and Instagram drafts, using Sarvam AI for speech to text, drafting and text to speech. It is a mobile-first web app.

## Commands

```bash
npm install
npm start                                            # server.js on http://localhost:3000, loads .env if present
npm test                                             # node --test
node --test test/prompts.test.js                     # one file
node --test --test-name-pattern="fenced JSON"        # one test by name
```

There is no build step, bundler or linter. Requires Node 20+ and is ESM throughout (`"type": "module"`).

Production is a Cloudflare Worker configured by `wrangler.toml`. Wrangler is not a project dependency and there is no deploy script.

Without `SARVAM_API_KEY` both backends run in demo mode: transcribe and drafts return the samples from `lib/prompts.js` with `demo: true`, and `/api/tts` returns 501 with `demo: true`, which makes the browser fall back to `speechSynthesis`. Other env vars are listed in the README.

## Two parallel backends

The same API (`/api/health`, `/api/transcribe`, `/api/drafts`, `/api/tts`) is implemented twice, and **API changes must be made in both**:

- **Local:** `server.js` (plain `node:http`) calls `lib/sarvam.js`, which uses the `sarvamai` SDK and reads `process.env`.
- **Production:** `worker.js` calls the Sarvam REST API directly with `fetch` and reads the `env` binding. It does not use `lib/sarvam.js`.

Only `lib/prompts.js` (prompt construction, response parsing, samples) is shared, so it must stay free of Node-only APIs. It is also the only code with tests.

They have already drifted, so local behaviour does not prove production behaviour:

- `include` (the extra notes and Instagram format sent by the studio) is only used by `worker.js`. `server.js` drops it.
- The TTS language parameter is `target_language_code` in the worker and `language_code` in the SDK call.
- Rate limits are 15 per minute in the worker and 20 in the server. Both are in-memory per IP.
- `lib/sarvam.js` maps Sarvam failures to friendly messages, while the worker mostly passes through the upstream error detail.

## Draft contract

The model must return JSON with exactly `x`, `linkedin`, `instagram_caption` and `instagram_reel_script`. These keys run through the prompt, `parseDrafts`, both backends, `studio.js` rendering and the saved history, so renaming one touches all of them. `parseDrafts` strips code fences and replaces long dashes. `draftWithRetry` (shared by both backends) retries once if `x` exceeds 280 characters or `looksEnglish` rejects `linkedin`, and only replaces the field that was wrong.

`outputLanguage` is `"mine"` (keep the speaker's mix in Roman script, except LinkedIn, which is always English) or `"english"`. All drafts are always generated; platform checkboxes only control which cards are shown.

`/api/transcribe` takes raw audio bytes as the body, not multipart, with `x-filename` and `x-language` headers.

## Frontend

`public/` is static HTML with vanilla JS. The nav, footer and `<head>` are copied into each of the four pages, so shared markup changes must be applied to all of them.

- `app.js` loads on every page: theme, history drawer, streak, mascot, toasts. It exposes `window.YapUI`.
- `mascot3d.js` (ES module, every page) turns each `[data-mascot="<pose>"]` element into a live three.js mascot, modelled in code. Its inner `<img>` is the poster and the fallback without WebGL. The nearest `[data-mood]` ancestor overrides the pose, so `studio.js` drives it through `YapUI.setMascotMood(mood, bubbleText)` on `#mascotStage`.
- `/mascot/*.webp` are stills of the same model. After changing the model, regenerate them with `await YapMascot.snapshot("wave")` in the browser console (returns a WebP data URL).
- `vendor/three.min.js` is a tree-shaken esbuild bundle of three 0.188.0 exporting only the classes `mascot3d.js` uses. Using another three class means rebuilding it.
- `studio.js` loads only on `studio.html`, after `app.js`, and drives the three-step wizard (Yap, Review, Post).
- The history drawer loads a saved draft into the studio by dispatching a `yapup:loadHistory` event on `document`.
- History and theme live only in `localStorage` (`yapupHistory`, capped at 25, and `yapupTheme`). Nothing is stored on the server.

Theming uses CSS variables in `style.css`, overridden under `[data-theme="dark"]`. Logos are paired light and dark `<img>` elements toggled by CSS (`brand-logo-light` / `brand-logo-dark`, `sarvam-logo-light` / `sarvam-logo-dark`).
