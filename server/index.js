import express from 'express'
import dotenv from 'dotenv'
import crypto from 'crypto'
import fs from 'fs'
import { fileURLToPath } from 'url'

dotenv.config()

const app = express()
app.use(express.json({ limit: '8mb' }))

// Another website can't add this header without this server's permission.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.headers['x-calendar']) return next()
  res.status(403).json({ error: 'not allowed' })
})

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
    google: Boolean(tokenStore.google),
    clickup: Boolean(tokenStore.clickup),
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
      'openid profile email https://www.googleapis.com/auth/photospicker.mediaitems.readonly https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly',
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
    const redirectUrl = `${process.env.FRONTEND_ORIGIN || 'http://localhost:5173'}/#settings`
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

// Passes the page's calls on to Google Calendar and ClickUp, with the sign-in added.
async function pass(req, res, url, authorization) {
  const query = req.originalUrl.split('?')[1]
  try {
    const r = await fetch(query ? `${url}?${query}` : url, {
      method: req.method,
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: ['GET', 'DELETE'].includes(req.method) ? undefined : JSON.stringify(req.body),
    })
    res.status(r.status === 204 ? 200 : r.status).type('json').send((await r.text()) || '{}')
  } catch (err) {
    console.error('[Pass]', err)
    res.status(502).json({ error: 'could not reach the internet' })
  }
}

app.use('/api/google/calendar', (req, res) => {
  if (!tokenStore.google) return res.status(401).send({ error: 'not authed' })
  pass(req, res, `https://www.googleapis.com/calendar/v3${req.path}`, `Bearer ${tokenStore.google.access_token}`)
})

app.use('/api/clickup', (req, res) => {
  if (!tokenStore.clickup) return res.status(401).send({ error: 'not authed' })
  pass(req, res, `https://api.clickup.com/api/v2${req.path}`, `Bearer ${tokenStore.clickup.access_token}`)
})

// Stars, recipes and the other things made in the app: one JSON file for each kind.
const DATA_FOLDER = fileURLToPath(new URL('./data/', import.meta.url))

app.route('/api/store/:name([a-z]+)')
  .get((req, res) => {
    const file = `${DATA_FOLDER}${req.params.name}.json`
    res.type('json').send(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : 'null')
  })
  .put((req, res) => {
    fs.mkdirSync(DATA_FOLDER, { recursive: true })
    fs.writeFileSync(`${DATA_FOLDER}${req.params.name}.json`, JSON.stringify(req.body))
    res.json({})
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
    if (!tokenRes.ok) return res.status(tokenRes.status).json(tokenJson)
    tokenStore.clickup = tokenJson
    res.redirect(`${process.env.FRONTEND_ORIGIN || 'http://localhost:5173'}/#settings`)
  } catch (err) {
    console.error(err)
    res.status(500).send('token exchange failed')
  }
})

app.listen(PORT, () => console.log(`Auth server listening on http://localhost:${PORT}`))
