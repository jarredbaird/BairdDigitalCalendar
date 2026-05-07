# Baird Digital Calendar

This is a small Vite + React scaffold that shows photos (Google Photos), your Google Calendar events, and ClickUp tasks. The app uses mock data by default. Wire your API credentials into the services to fetch real data.

Getting started

1. Install dependencies: npm install
2. Start dev server: npm run dev

Wiring real APIs

- Google Photos: Implement OAuth2 flow and swap `src/services/photos.ts` to call the Google Photos API.
- Google Calendar: Use OAuth2 and replace `src/services/calendar.ts` to call the Calendar API.
- ClickUp: Provide an API token and replace `src/services/tasks.ts` to call ClickUp endpoints.

Files of interest

- `src/services/*` - where you'll wire API calls
- `src/components/*` - UI components
