import express from 'express'
import dotenv from 'dotenv'
import crypto from 'crypto'

dotenv.config()

const app = express()
app.use(express.json())

const PORT = process.env.PORT || 3000

const stateStore = new Map()
const tokenStore = {}

function googleAuthHeaders() {
  return { Authorization: `Bearer ${tokenStore.google.access_token}` }
}

// The proxy adds the Google token, so it may only call Google's photo servers.
function isGooglePhotoUrl(value) {
  try {
    const { protocol, hostname } = new URL(value)
    return protocol === 'https:' && hostname.endsWith('.googleusercontent.com')
  } catch {
    return false
  }
}

// Settings the page needs. The wall calendar answers this from its own copy.
app.get('/api/config', (req, res) => {
  const number = (value) => (value ? Number(value) : null)
  res.json({
    latitude: number(process.env.WEATHER_LATITUDE),
    longitude: number(process.env.WEATHER_LONGITUDE),
  })
})

function randomState() {
  return crypto.randomBytes(16).toString('hex')
}

// --- Google OAuth start ---
app.get('/auth/google', (req, res) => {
  const state = randomState()
  stateStore.set(state, { provider: 'google' })
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI || `http://localhost:${PORT}/auth/google/callback`,
    response_type: 'code',
    scope:
      'openid profile email https://www.googleapis.com/auth/photoslibrary.readonly https://www.googleapis.com/auth/photospicker.mediaitems.readonly https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    access_type: 'offline',
    prompt: 'consent',
    state,
  })
  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  console.log('[OAuth] Redirecting to Google with scopes:', params.get('scope'))
  console.log('[OAuth] Full URL:', authUrl)
  res.redirect(authUrl)
})

app.get('/auth/google/callback', async (req, res) => {
  const { code, state } = req.query
  console.log('[Callback] Received code:', code ? code.slice(0, 10) + '...' : 'none', 'state:', state ? state.slice(0, 10) + '...' : 'none')
  if (!stateStore.has(state)) {
    console.error('[Callback] Invalid state')
    return res.status(400).send('invalid state')
  }
  try {
    console.log('[Callback] Exchanging code for token...')
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: process.env.GOOGLE_REDIRECT_URI || `http://localhost:${PORT}/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    })
    const tokenJson = await tokenRes.json()
    if (!tokenRes.ok) {
      console.error('[Callback] Token exchange failed:', tokenJson)
      return res.status(tokenRes.status).json({ error: 'token exchange failed', details: tokenJson })
    }
    console.log('[Callback] Token received, storing...')
    tokenStore.google = tokenJson
    const redirectUrl = `${process.env.FRONTEND_ORIGIN || 'http://localhost:5173'}?authed=google`
    console.log('[Callback] Redirecting to:', redirectUrl)
    // Simple success response before redirecting
    res.send(`
      <html>
        <body style="font-family: sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh;">
          <div style="text-align: center;">
            <h1>✅ Auth successful!</h1>
            <p>Redirecting to app in 2 seconds...</p>
            <p style="color: #666; font-size: 12px;">If not redirected, <a href="${redirectUrl}">click here</a></p>
          </div>
          <script>
            setTimeout(() => { window.location.href = '${redirectUrl}'; }, 2000);
          </script>
        </body>
      </html>
    `)
  } catch (err) {
    console.error('[Callback] Error:', err)
    res.status(500).send('token exchange failed: ' + err.message)
  }
})

// Proxy endpoint to fetch Google Photos (using the new Photos Picker API scope)
app.get('/api/google/photos', async (req, res) => {
  if (!tokenStore.google) return res.status(401).send({ error: 'not authed' })
  try {
    const sessionId = req.query.sessionId || tokenStore.googleSessionId
    if (!sessionId) {
      return res.status(400).json({
        error: 'no picker session',
        message: 'Create a picker session and select photos first.',
      })
    }

    console.log('[Photos] Listing picked media for session:', sessionId)
    const r = await fetch(`https://photospicker.googleapis.com/v1/mediaItems?sessionId=${encodeURIComponent(String(sessionId))}&pageSize=100`, {
      headers: googleAuthHeaders(),
    })
    if (!r.ok) {
      const errData = await r.json()
      console.error('[Photos] API error:', errData)
      return res.status(r.status).json(errData)
    }
    const data = await r.json()
    console.log('[Photos] Received', (data.mediaItems || []).length, 'picked items')
    const urls = (data.mediaItems || [])
      .map((m) => m.baseUrl || m.mediaFile?.baseUrl)
      .filter(Boolean)
    console.log('[Photos] Sample URL:', urls[0] ? `${urls[0].substring(0, 100)}...` : 'none')
    const photoUrls = urls.map((u) => {
      // Google Photos base URLs need the size parameter appended
      const withSize = `${u}=w1600-h900`
      return withSize
    })
    console.log('[Photos] Returning', photoUrls.length, 'photo URLs')
    res.json(photoUrls)
  } catch (err) {
    console.error('[Photos] Error:', err)
    res.status(500).send({ error: 'failed' })
  }
})

// Proxy endpoint to fetch Google Photos images with proper auth headers
app.get('/api/proxy/photo', async (req, res) => {
  if (!tokenStore.google) return res.status(401).send({ error: 'not authed' })
  try {
    const { url } = req.query
    if (!url) return res.status(400).send({ error: 'missing url' })
    
    const decodedUrl = Buffer.from(String(url), 'base64').toString('utf-8')
    if (!isGooglePhotoUrl(decodedUrl)) return res.status(400).send({ error: 'not a Google Photos url' })
    console.log('[Proxy] Fetching photo:', decodedUrl.substring(0, 80))
    
    const photoRes = await fetch(decodedUrl, {
      headers: {
        Authorization: `Bearer ${tokenStore.google.access_token}`,
      },
    })
    
    if (!photoRes.ok) {
      console.error(`[Proxy] Failed to fetch: ${photoRes.status}`)
      return res.status(photoRes.status).send({ error: 'failed to fetch photo' })
    }
    
    // Get the photo as a buffer
    const buffer = await photoRes.arrayBuffer()
    res.setHeader('Content-Type', photoRes.headers.get('content-type') || 'image/jpeg')
    res.setHeader('Cache-Control', 'public, max-age=3600')
    res.setHeader('Content-Length', buffer.byteLength)
    res.send(Buffer.from(buffer))
  } catch (err) {
    console.error('[Proxy] Error:', err)
    res.status(500).send({ error: 'proxy failed' })
  }
})

// Create a Google Photos Picker session.
app.post('/api/google/picker/session', async (req, res) => {
  if (!tokenStore.google) return res.status(401).send({ error: 'not authed' })
  try {
    const r = await fetch('https://photospicker.googleapis.com/v1/sessions', {
      method: 'POST',
      headers: {
        ...googleAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    })
    const data = await r.json()
    if (!r.ok) return res.status(r.status).json(data)
    tokenStore.googleSessionId = data.id
    res.json(data)
  } catch (err) {
    console.error('[Picker] Create session error:', err)
    res.status(500).json({ error: 'failed to create picker session' })
  }
})

// Check picker session status (mediaItemsSet indicates selection is complete).
app.get('/api/google/picker/session/:sessionId', async (req, res) => {
  if (!tokenStore.google) return res.status(401).send({ error: 'not authed' })
  try {
    const { sessionId } = req.params
    const r = await fetch(`https://photospicker.googleapis.com/v1/sessions/${encodeURIComponent(sessionId)}`, {
      headers: googleAuthHeaders(),
    })
    const data = await r.json()
    if (!r.ok) return res.status(r.status).json(data)
    res.json(data)
  } catch (err) {
    console.error('[Picker] Get session error:', err)
    res.status(500).json({ error: 'failed to get session' })
  }
})

// Proxy endpoint to fetch Google Calendar events
app.get('/api/google/calendar', async (req, res) => {
  if (!tokenStore.google) return res.status(401).send({ error: 'not authed' })
  try {
    const now = new Date().toISOString()
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(now)}&maxResults=10&singleEvents=true&orderBy=startTime`, {
      headers: { Authorization: `Bearer ${tokenStore.google.access_token}` },
    })
    const data = await r.json()
    const events = (data.items || []).map((it) => ({ id: it.id, title: it.summary || 'No title', start: it.start?.dateTime || it.start?.date }))
    res.json(events)
  } catch (err) {
    console.error(err)
    res.status(500).send({ error: 'failed' })
  }
})

// List calendars for the signed-in Google account.
app.get('/api/google/calendars', async (req, res) => {
  if (!tokenStore.google) return res.status(401).send({ error: 'not authed' })
  try {
    const r = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
      headers: googleAuthHeaders(),
    })
    const data = await r.json()
    if (!r.ok) return res.status(r.status).json(data)
    const calendars = (data.items || []).map((it) => ({
      id: it.id,
      summary: it.summary || it.id,
      primary: Boolean(it.primary),
      accessRole: it.accessRole,
    }))
    res.json(calendars)
  } catch (err) {
    console.error('[Calendars] List error:', err)
    res.status(500).send({ error: 'failed' })
  }
})

// Get upcoming events for a specific calendar.
app.get('/api/google/calendar/:calendarId/events', async (req, res) => {
  if (!tokenStore.google) return res.status(401).send({ error: 'not authed' })
  try {
    const { calendarId } = req.params
    const requestedMax = Number(req.query.maxResults)
    const maxResults = Number.isFinite(requestedMax)
      ? Math.max(1, Math.min(20, Math.floor(requestedMax)))
      : 5
    const now = new Date().toISOString()
    const encodedCalId = encodeURIComponent(String(calendarId))
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodedCalId}/events?timeMin=${encodeURIComponent(now)}&maxResults=${maxResults}&singleEvents=true&orderBy=startTime`
    const r = await fetch(url, {
      headers: googleAuthHeaders(),
    })
    const data = await r.json()
    if (!r.ok) return res.status(r.status).json(data)
    const events = (data.items || []).map((it) => ({
      id: it.id,
      title: it.summary || 'No title',
      start: it.start?.dateTime || it.start?.date,
    }))
    res.json(events)
  } catch (err) {
    console.error('[Calendar Events] Fetch error:', err)
    res.status(500).send({ error: 'failed' })
  }
})

// --- ClickUp OAuth start ---
app.get('/auth/clickup', (req, res) => {
  const state = randomState()
  stateStore.set(state, { provider: 'clickup' })
  const params = new URLSearchParams({
    client_id: process.env.CLICKUP_CLIENT_ID,
    redirect_uri: process.env.CLICKUP_REDIRECT_URI || `http://localhost:${PORT}/auth/clickup/callback`,
    state,
  })
  res.redirect(`https://app.clickup.com/api?${params.toString()}`)
})

app.get('/auth/clickup/callback', async (req, res) => {
  const { code, state } = req.query
  if (!stateStore.has(state)) return res.status(400).send('invalid state')
  try {
    const tokenRes = await fetch('https://api.clickup.com/api/v2/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: process.env.CLICKUP_CLIENT_ID, client_secret: process.env.CLICKUP_CLIENT_SECRET, code }),
    })
    const tokenJson = await tokenRes.json()
    tokenStore.clickup = tokenJson
    res.redirect(`${process.env.FRONTEND_ORIGIN || 'http://localhost:5173'}?authed=clickup`)
  } catch (err) {
    console.error(err)
    res.status(500).send('token exchange failed')
  }
})

// Proxy endpoint to fetch ClickUp user (example)
app.get('/api/clickup/user', async (req, res) => {
  if (!tokenStore.clickup) return res.status(401).send({ error: 'not authed' })
  try {
    const r = await fetch('https://api.clickup.com/api/v2/user', {
      headers: { Authorization: tokenStore.clickup.access_token },
    })
    const data = await r.json()
    res.json(data)
  } catch (err) {
    console.error(err)
    res.status(500).send({ error: 'failed' })
  }
})

app.listen(PORT, () => console.log(`Auth server listening on http://localhost:${PORT}`))
