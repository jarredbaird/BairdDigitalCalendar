# Baird Digital Calendar

A family calendar for a wall display, made with Vite and React.

- **Home**: the time, today's weather and the nearest countdown; what's left of today with tonight's dinner, and the next three days; and a column for each person with the tasks they can do now. Your photos are behind it all. Swipe to change the photo. On a wide screen, vertical photos show two at a time.
- **Calendar**: day, week, month and schedule views of the family Google calendar. Events can be added and changed.
- **Tasks**: a ClickUp list or view, with a column for each assignee. Finishing a task closes it in ClickUp and earns its stars.
- **Stars**: star totals, rewards to redeem, and stars given or taken away.
- **Meals**: recipes, a weekly meal plan, and a shopping list made from it.
- **Countdowns**: how many days are left until birthdays, trips and other dates, once or every year. The nearest one shows on Home.
- **Photos**: scan a code to choose photos from Google Photos on your phone.
- **Settings**: accounts, which calendar and tasks to show, and the people in the family.

A title that starts with someone's letters, like "G: Soccer", belongs to that person in Calendar and Tasks. A ClickUp number field called "Stars" sets what a task is worth.

Getting started

1. Install dependencies: `npm install`
2. Start the server: `npm run start:server` (listens on port 3000)
3. Start the frontend: `npm run dev` (listens on port 5173)
4. Open http://localhost:5173 and sign in to Google in Settings

API setup

Google Photos (using Photos Picker API as of March 2025)

- Create a Google Cloud project and OAuth 2.0 client (Web Application type)
- Enable the **Google Photos Picker API** in the API Library
- In Credentials, set **Authorized redirect URIs** to `http://localhost:3000/auth/google/callback`
- Set **Authorized JavaScript origins** to `http://localhost:5173`
- In the OAuth consent screen, add the scope: `https://www.googleapis.com/auth/photospicker.mediaitems.readonly` (and `https://www.googleapis.com/auth/calendar.events` and `https://www.googleapis.com/auth/calendar.calendarlist.readonly` for Calendar)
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
4. Sign in to Google and ClickUp in Settings. The server exchanges the OAuth code for tokens and stores them in memory (demo only).
5. Open Settings to pick what the Tasks page shows, and Photos to choose photos.

Display customization

- Background slideshow interval can be configured with `VITE_SLIDESHOW_INTERVAL_MS` in `.env`.
- Default is `60000` (1 minute).

Wall calendar

`android/` holds a full-screen app for an Android wall calendar (built for: Android 10, WebView 74, 1920x1080). The page and a small copy of the server run inside it, so no computer has to stay on.

1. Fill in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`. The town for the weather is chosen on the calendar, in Settings.
2. Build the app with `./android/build.sh`.
3. Run `./android/calendar.sh install android/build/baird-calendar.apk`. It opens the calendar's page on your Mac, where you sign in to Google and ClickUp. The calendar's original app stays in place. Run it again to update the app or send over changes to `.env`; the calendar stays signed in. To add a second Google account, run `./android/calendar.sh signin`; Settings then lists the calendars of both, and Photos asks whose photos to choose.
4. On the calendar, open Settings and pick what the Tasks page shows. The family calendar is found by itself.
5. Leave the original app in place: its settings turn the screen off at night and on in the morning, and this app comes back by itself after each. `./android/calendar.sh keep` makes this app the home screen but ends those times. `./android/calendar.sh undo` removes this app and brings the original back.

Stars, recipes, meals and countdowns are kept only on the calendar. `./android/calendar.sh backup` saves a copy to `calendar-backup.json`.

After changing the React code, `./android/calendar.sh page` puts the new page on the calendar without a new app.

The calendar stays signed in only if the Google Cloud project's publishing status is "In production". While it says "Testing", Google ends each sign-in after 7 days.

`android/src/.../CalendarServer.java` answers the same `/api` calls as `server/index.js`, so change both when you add one.

Files of interest

- `server/index.js` — Express server handling OAuth code exchange and API proxies
- `src/pages/*` — One file for each page
- `src/lib/google.ts`, `src/lib/clickup.ts` — Calls to Google Calendar and ClickUp, passed on by the server
- `src/lib/store.ts` — Stars, recipes, people and settings, kept by the server as JSON files

Notes & production readiness

- On the wall calendar, sign-ins are kept. In `server/index.js`, tokens are stored in memory and lost on server restart. For production, use secure session storage (HTTP-only cookies, encrypted DB, etc.).
- The server proxies API calls so tokens are not exposed to the browser.
- Vite proxy (in `vite.config.ts`) forwards `/auth` and `/api` requests to the server at port 3000.
