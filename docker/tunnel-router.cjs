// One address for all three emulators, so a single tunnel (`ngrok http 8100`) is enough for an APK on any network.
// Each request goes to the emulator that owns its path; bodies are streamed both ways, so Firestore's long-lived
// listen channels work. Started by docker/backend.sh; the app's tunnel mode is in src/firebase.ts.
const http = require('node:http');
const { readFileSync } = require('node:fs');

const PORT = 8100;
const project = JSON.parse(readFileSync('/workspace/.firebaserc', 'utf8')).projects.default;

const AUTH = 9099;
const FIRESTORE = 8080;
const FUNCTIONS = 5001;

function targetPort(pathname) {
  if (/^\/(identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|www\.googleapis\.com)\//.test(pathname)) return AUTH;
  if (pathname.startsWith('/emulator/auth/')) return AUTH;
  if (/^\/emulator\/v1\/projects\/[^/]+\/(config|oobCodes|verificationCodes|accounts)\b/.test(pathname)) return AUTH;
  if (/^\/emulator\/v1\/projects\/[^/]+\/databases\b/.test(pathname)) return FIRESTORE;
  if (pathname.startsWith('/google.firestore.') || pathname.startsWith('/v1/')) return FIRESTORE;
  if (pathname.startsWith(`/${project}/`)) return FUNCTIONS;
  return null;
}

http
  .createServer((req, res) => {
    const port = targetPort(new URL(req.url, 'http://x').pathname);
    if (!port) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end(`tunnel-router: no emulator serves ${req.url}\n`);
      return;
    }
    const upstream = http.request(
      { host: '127.0.0.1', port, method: req.method, path: req.url, headers: { ...req.headers, host: `127.0.0.1:${port}` } },
      (upRes) => {
        res.writeHead(upRes.statusCode || 502, upRes.headers);
        upRes.pipe(res);
      },
    );
    upstream.on('error', (err) => {
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end(`tunnel-router: emulator on :${port} unreachable (${err.message})\n`);
    });
    req.pipe(upstream);
  })
  .listen(PORT, '0.0.0.0', () => console.log(`tunnel-router: http://0.0.0.0:${PORT} → Auth :${AUTH}, Firestore :${FIRESTORE}, Functions :${FUNCTIONS}`));
