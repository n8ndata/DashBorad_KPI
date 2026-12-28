# Stock System — Inventory Dashboard

Responsive Thai inventory web application built with React, TypeScript, Vite and Supabase.

## Run locally

1. Install Node.js LTS.
2. Run `npm ci`.
3. Copy `.env.example` to `.env` and set your Supabase project URL and anon key.
4. Run `npm run dev`.

## Production build

Run `npm run build`. Vite generates the static site in `dist/`.

## GitHub Pages

This project is configured for `https://n8ndata.github.io/DashBorad_KPI/`. Push to `main` to trigger `.github/workflows/deploy.yml` and publish the `dist` build with GitHub Actions.

## Safety

Never commit `.env`, service-role keys, user passwords, Access databases, or Excel files containing private data. GitHub Pages serves a public static website; authentication and data authorization must be enforced by Supabase policies, not by hiding client-side UI.
