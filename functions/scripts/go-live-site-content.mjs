/**
 * Clears the temporary “not yet fully running” member-app blurb and writes
 * live booking copy to siteContent/current.heroBlurb.
 *
 * Uses the Firebase CLI login already on this machine (tom.gbtt@gmail.com).
 * Does not print tokens or secrets.
 *
 * Usage: node functions/scripts/go-live-site-content.mjs
 */
import { createRequire } from 'module'
import path from 'path'
import https from 'https'

const PROJECT_ID = 'gbtt-c1130'
const LIVE_HERO =
  'Sign in to lock your weekly sessions, drop in casually, or change a week when plans shift. The timetable above stays in sync with the studio.'

const require = createRequire(import.meta.url)
const firebaseToolsRoot = path.join(
  process.env.APPDATA || '',
  'npm',
  'node_modules',
  'firebase-tools',
)
const auth = require(path.join(firebaseToolsRoot, 'lib', 'auth.js'))

const account = auth.getGlobalDefaultAccount()
if (!account?.tokens) {
  console.error('Firebase CLI is not logged in. Run: firebase login')
  process.exit(1)
}

const tokenResult = await auth.getAccessToken(account.tokens, [])
const accessToken =
  typeof tokenResult === 'string'
    ? tokenResult
    : tokenResult?.access_token || tokenResult?.accessToken

if (!accessToken) {
  console.error('Could not refresh a Firebase access token.')
  process.exit(1)
}

function request(method, urlPath, body) {
  const payload = body ? JSON.stringify(body) : null
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: 'firestore.googleapis.com',
        path: urlPath,
        method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload),
              }
            : {}),
        },
      },
      (res) => {
        let data = ''
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, data })
        })
      },
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

const before = await request(
  'GET',
  `/v1/projects/${PROJECT_ID}/databases/(default)/documents/siteContent/current`,
)
if (before.status >= 400) {
  console.error(`Could not read site content (HTTP ${before.status}).`)
  process.exit(1)
}

let previous = ''
try {
  previous = JSON.parse(before.data)?.fields?.heroBlurb?.stringValue ?? ''
} catch {
  previous = ''
}

const patch = await request(
  'PATCH',
  `/v1/projects/${PROJECT_ID}/databases/(default)/documents/siteContent/current?updateMask.fieldPaths=heroBlurb`,
  {
    fields: {
      heroBlurb: { stringValue: LIVE_HERO },
    },
  },
)

if (patch.status < 200 || patch.status >= 300) {
  console.error(`Update failed (HTTP ${patch.status}): ${patch.data.slice(0, 400)}`)
  process.exit(1)
}

let next = ''
try {
  next = JSON.parse(patch.data)?.fields?.heroBlurb?.stringValue ?? ''
} catch {
  next = ''
}

if (next !== LIVE_HERO) {
  console.error('Update failed — heroBlurb did not match the live copy.')
  process.exit(1)
}

console.log('Updated siteContent/current.heroBlurb for go-live.')
if (
  /not yet fully running/i.test(previous) ||
  /No booking can be made until a later date/i.test(previous)
) {
  console.log('Removed the temporary under-construction booking notice.')
}
process.exit(0)
