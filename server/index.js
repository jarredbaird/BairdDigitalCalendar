import express from 'express'
import dotenv from 'dotenv'
import crypto from 'crypto'
import fs from 'fs'
import { fileURLToPath } from 'url'

dotenv.config()

const app = express()
app.use(express.json({ limit: '8mb' }))

// Keeps other websites from reaching this server through a visitor's browser.
app.use((req, res, next) => {
  if (['localhost', '127.0.0.1'].includes(req.hostname)) return next()
  res.status(403).json({ error: 'wrong host' })
})

// Another website can't add this header without this server's permission.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.headers['x-calendar']) return next()
  res.status(403).json({ error: 'not allowed' })
})

const PORT = process.env.PORT || 3000

const stateStore = new Map()
const tokenStore = {}
// Google accounts by number, from "1": { tokens, email, sessionId }
const googleAccounts = new Map()

// Finds the account a call names, or the first one.
app.use(['/api/google', '/api/proxy'], (req, res, next) => {
  req.account = String(req.headers['x-account'] || req.query.account || '1')
  req.google = googleAccounts.get(req.account)
  const everyAccount = req.path === '/photos' && !req.query.sessionId
  if (!req.google && !everyAccount) return res.status(401).send({ error: 'not authed' })
  next()
})

function googleAuthHeaders(google) {
  return { Authorization: `Bearer ${google.tokens.access_token}` }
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
  const { WEATHER_LATITUDE, WEATHER_LONGITUDE } = process.env
  // Both numbers may have been pasted on one line, as Google Maps copies them.
  const place = `${WEATHER_LATITUDE} ${WEATHER_LONGITUDE}`.match(/-?\d+(\.\d+)?/g) || []
  const [latitude, longitude] = place.length > 1 ? place.map(Number) : [null, null]
  res.json({
    latitude,
    longitude,
    google: googleAccounts.size > 0,
    accounts: [...googleAccounts].map(([id, { email }]) => ({ id, email, signedIn: true })),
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
    prompt: 'select_account consent',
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
    const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    })
    const { email = '' } = await userRes.json()
    const known = [...googleAccounts].find(([, account]) => account.email === email)
    let id = 1
    while (!known && googleAccounts.has(String(id))) id++
    googleAccounts.set(known ? known[0] : String(id), { ...known?.[1], tokens: tokenJson, email })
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

// The page gets addresses on this server, because Google's need the sign-in added.
async function pickedPhotos(id, { tokens, sessionId }) {
  if (!sessionId) return []
  const r = await fetch(`https://photospicker.googleapis.com/v1/mediaItems?sessionId=${encodeURIComponent(sessionId)}&pageSize=100`, {
    headers: googleAuthHeaders({ tokens }),
  })
  const data = await r.json()
  if (!r.ok) throw new Error(JSON.stringify(data))
  return (data.mediaItems || [])
    .map((m) => m.mediaFile?.baseUrl)
    .filter(Boolean)
    .map((url) => `/api/proxy/photo?${new URLSearchParams({ account: id, url: Buffer.from(`${url}=w1600-h900`).toString('base64') })}`)
}

// Every account's photos. A session named here becomes its account's photos.
app.route('/api/google/photos')
  .all((req, res, next) => {
    if (req.query.sessionId) req.google.sessionId = String(req.query.sessionId)
    if (req.method === 'DELETE' && req.google) req.google.sessionId = undefined
    next()
  }, async (req, res) => {
    try {
      const lists = await Promise.all([...googleAccounts].map(([id, account]) => pickedPhotos(id, account)))
      res.json(lists.flat())
    } catch (err) {
      console.error('[Photos] Error:', err)
      res.status(502).send({ error: 'failed' })
    }
  })

app.delete('/api/google/account', (req, res) => {
  googleAccounts.delete(req.account)
  res.json({})
})

// Proxy endpoint to fetch Google Photos images with proper auth headers
app.get('/api/proxy/photo', async (req, res) => {
  try {
    const { url } = req.query
    if (!url) return res.status(400).send({ error: 'missing url' })
    
    const decodedUrl = Buffer.from(String(url), 'base64').toString('utf-8')
    if (!isGooglePhotoUrl(decodedUrl)) return res.status(400).send({ error: 'not a Google Photos url' })
    console.log('[Proxy] Fetching photo:', decodedUrl.substring(0, 80))
    
    const photoRes = await fetch(decodedUrl, {
      headers: googleAuthHeaders(req.google),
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
  try {
    const r = await fetch('https://photospicker.googleapis.com/v1/sessions', {
      method: 'POST',
      headers: {
        ...googleAuthHeaders(req.google),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    })
    const data = await r.json()
    if (!r.ok) return res.status(r.status).json(data)
    res.json(data)
  } catch (err) {
    console.error('[Picker] Create session error:', err)
    res.status(500).json({ error: 'failed to create picker session' })
  }
})

// Check picker session status (mediaItemsSet indicates selection is complete).
app.get('/api/google/picker/session/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params
    const r = await fetch(`https://photospicker.googleapis.com/v1/sessions/${encodeURIComponent(sessionId)}`, {
      headers: googleAuthHeaders(req.google),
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
  pass(req, res, `https://www.googleapis.com/calendar/v3${req.path}`, `Bearer ${req.google.tokens.access_token}`)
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

// Only this computer can reach it, because it holds the sign-ins.
app.listen(PORT, 'localhost', () => console.log(`Auth server listening on http://localhost:${PORT}`))
