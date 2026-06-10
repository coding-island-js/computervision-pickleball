# Pickleball Form Check

Upload one 5–10s forehand shadow swing → get one clear fix. A fun, browser-based
computer-vision demo. No app install, no account.

## How it works
1. Browser grabs 8 evenly-spaced frames from the clip (downscaled, never uploaded whole).
2. Frames POST to a Netlify Function.
3. Claude Vision reads the motion across frames and returns the single most important form correction.

## Run locally
```bash
cp .env.example .env        # add your ANTHROPIC_API_KEY
npx netlify dev
```
Open http://localhost:8888

## Deploy
```bash
netlify sites:create --name pickleball-form-check
netlify deploy --prod --dir=public
```
Then set `ANTHROPIC_API_KEY` in the Netlify dashboard (Site settings → Environment variables).

## Status
v0.1 demo. Email capture logs intent only — wire to a real list if signups appear.
