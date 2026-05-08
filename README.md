# Baird Digital Calendar

This is a small Vite + React scaffold that shows photos (Google Photos Picker API), your Google Calendar events, and ClickUp tasks. The app uses mock data by default. Wire your API credentials into the services to fetch real data.

Getting started

1. Install dependencies: `npm install`
2. Start the server: `npm run start:server` (listens on port 3000)
3. Start the frontend: `npm run dev` (listens on port 5173)
4. Open http://localhost:5173 and click "Sign in with Google"

API setup

Google Photos (using Photos Picker API as of March 2025)

- Create a Google Cloud project and OAuth 2.0 client (Web Application type)
- Enable the **Google Photos Picker API** in the API Library
- In Credentials, set **Authorized redirect URIs** to `http://localhost:3000/auth/google/callback`
- Set **Authorized JavaScript origins** to `http://localhost:5173`
- In the OAuth consent screen, add the scope: `https://www.googleapis.com/auth/photospicker.mediaitems.readonly` (and `https://www.googleapis.com/auth/calendar.readonly` for Calendar)
- Copy your Client ID and Client Secret to `.env` (or keep them in your `.env.example` if testing locally)

Google Calendar

- Same OAuth app as above; the server requests both photo and calendar scopes

ClickUp

- Register an OAuth app at clickup.com
- Set **Redirect URI** to `http://localhost:3000/auth/clickup/callback`
- Copy Client ID and Secret to `.env`

Server (OAuth) setup

1. Copy `.env.example` to `.env` and fill in `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `CLICKUP_CLIENT_ID`, `CLICKUP_CLIENT_SECRET`.
2. Start the server: `npm run start:server` (listens on port 3000).
3. Start the frontend: `npm run dev` (listens on port 5173).
4. Click "Sign in with Google" or "Sign in with ClickUp" in the app. The server exchanges the OAuth code for tokens and stores them in memory (demo only).
5. Click "Choose Photos" after Google sign-in, pick items in Google Photos, and complete selection.
6. Photos, Calendar, and Tasks panels will fetch data using the tokens.

Display customization

- Background slideshow interval can be configured with `VITE_SLIDESHOW_INTERVAL_MS` in `.env`.
- Default is `60000` (1 minute).

Files of interest

- `server/index.js` — Express server handling OAuth code exchange and API proxies
- `src/services/*` — Fetch functions that call `/api/...` endpoints
- `src/components/*` — UI components for photos, calendar, and tasks

Notes & production readiness

- Tokens are stored in memory; they're lost on server restart. For production, use secure session storage (HTTP-only cookies, encrypted DB, etc.).
- The server proxies API calls so tokens are not exposed to the browser.
- Implement refresh-token flow for long-lived sessions.
- Vite proxy (in `vite.config.ts`) forwards `/auth` and `/api` requests to the server at port 3000.
