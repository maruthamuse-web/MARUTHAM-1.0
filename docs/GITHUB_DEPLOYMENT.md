# MARUTHAM — GitHub Pages Automatic Deployment Guide

## 1. Connect Workspace to GitHub

1. Create a GitHub repository (for example, `marutham-agri`).
2. In your project terminal, connect the remote and push `main`:

```bash
git init
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
npm run publish:github
```

> Google AI Studio does not automatically push workspace edits to external GitHub repositories on its own. Running `npm run publish:github` runs `npm run lint` + `npm run build` first so broken code is never pushed, ensures `.env` secrets are excluded, and pushes `main` to trigger automatic deployment.

## 2. Enable GitHub Pages (One-Time Setup)

1. Open your GitHub repository **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Open **Settings → Secrets and variables → Actions → Variables** and add only public browser config:
   - `VITE_SUPABASE_URL` — your Supabase project URL
   - `VITE_SUPABASE_ANON_KEY` — your Supabase public `anon` key
   - `VITE_API_BASE_URL` *(optional)* — your hosted Express backend URL (e.g. `https://ais-pre-qbzs3p5tegvp4xuzfvy2kf-1016040317899.asia-southeast1.run.app`) so AI Crop Doctor, OCR, and AI Assistant work directly from GitHub Pages too.

> **Security note:** Never add `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, or private tokens to GitHub Variables or frontend `VITE_*` variables.

## 3. Permanent Live URL

- GitHub Pages URL: `https://<YOUR_USERNAME>.github.io/<YOUR_REPO>/`
- Hosted AI Studio Preview URL (with built-in Express backend): `https://ais-pre-qbzs3p5tegvp4xuzfvy2kf-1016040317899.asia-southeast1.run.app`

Every push to `main` automatically runs `.github/workflows/deploy.yml`, builds a fresh PWA bundle (`manifest.json`, `service-worker.js`, `version.json`, `offline.html`, `404.html`), and publishes it. Running farmer apps detect the update via `version.json` + service worker and show an **Update Now** prompt.
