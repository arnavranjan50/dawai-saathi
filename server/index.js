// Production static + API server for Dawai Saathi (used by Docker & standalone Node deployments).
// Serves built frontend from dist/ on 0.0.0.0:PORT (default 3000), plus /api/tts, /api/stt, /api/ocr, /api/lan, and optional Twilio telephony routes.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleSpeechRoute } from './speechMiddleware.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const { TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM, PUBLIC_URL, PORT = 3000 } = process.env;
const calls = new Map(); // id -> { result }
const auth = 'Basic ' + Buffer.from(`${TWILIO_SID}:${TWILIO_TOKEN}`).toString('base64');
const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.tflite': 'application/octet-stream',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

async function twilio(endpoint, params) {
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_SID}/${endpoint}`, {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  return r.json();
}

const body = (req) => new Promise((res) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => res(d)); });
const send = (res, code, data, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
};

async function serveStaticOrSpa(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const relPath = decodeURIComponent(pathname === '/' ? '/index.html' : pathname).replace(/^\/+/, '');
  const candidate = path.resolve(DIST_DIR, relPath);
  if (!candidate.startsWith(DIST_DIR)) return false;

  try {
    const stat = await fs.stat(candidate);
    if (stat.isFile()) {
      const ext = path.extname(candidate).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const buf = await fs.readFile(candidate);
      const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
      res.writeHead(200, { 'Content-Type': mime, 'Content-Length': buf.length, 'Cache-Control': cache });
      res.end(req.method === 'HEAD' ? undefined : buf);
      return true;
    }
  } catch {
    // Fall through to SPA index.html if this looks like a client navigation route (no file extension)
  }

  if (!path.extname(relPath)) {
    try {
      const indexBuf = await fs.readFile(path.join(DIST_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': indexBuf.length, 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : indexBuf);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') return send(res, 204, '');
  if (await handleSpeechRoute(req, res)) return;

  if (req.method === 'POST' && url.pathname === '/api/call') {
    const { to, script, lang } = JSON.parse(await body(req));
    const id = Math.random().toString(36).slice(2);
    calls.set(id, {});
    const voiceLang = lang === 'kn' ? 'en-IN' : 'hi-IN';
    const twiml = `<Response><Gather input="dtmf speech" numDigits="1" timeout="8" language="${voiceLang}" action="${PUBLIC_URL}/twiml/gather?id=${id}"><Say language="${voiceLang}">${esc(script)}</Say></Gather><Redirect>${PUBLIC_URL}/twiml/gather?id=${id}</Redirect></Response>`;
    await twilio('Calls.json', { To: to, From: TWILIO_FROM, Twiml: twiml, StatusCallback: `${PUBLIC_URL}/twiml/status?id=${id}`, StatusCallbackEvent: 'completed' });
    return send(res, 200, { id });
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/call/')) return send(res, 200, calls.get(url.pathname.split('/').pop()) || {});
  if (req.method === 'POST' && url.pathname === '/twiml/gather') {
    const p = new URLSearchParams(await body(req));
    const id = url.searchParams.get('id');
    const speech = (p.get('SpeechResult') || '').toLowerCase();
    const result = p.get('Digits') === '1' || /haan|han|yes|हाँ|हां|ಹೌದು/.test(speech) ? 'taken' : p.get('Digits') === '2' || /baad|later|बाद|ನಂತರ/.test(speech) ? 'snooze' : 'no_answer';
    calls.set(id, { result });
    return send(res, 200, '<Response><Hangup/></Response>', 'text/xml');
  }
  if (req.method === 'POST' && url.pathname === '/twiml/status') {
    const p = new URLSearchParams(await body(req));
    const id = url.searchParams.get('id');
    if (!calls.get(id)?.result) calls.set(id, { result: 'no_answer', status: p.get('CallStatus') });
    return send(res, 200, '<Response/>', 'text/xml');
  }
  if (req.method === 'POST' && url.pathname === '/api/sms') {
    const { to, body: text } = JSON.parse(await body(req));
    const r = await twilio('Messages.json', { To: to, From: TWILIO_FROM, Body: text });
    return send(res, 200, { ok: !r.code, sid: r.sid });
  }

  if (await serveStaticOrSpa(req, res, url.pathname)) return;
  send(res, 404, { error: 'not found' });
}).listen(Number(PORT), '0.0.0.0', () => {
  console.log(`Dawai Saathi running at http://localhost:${PORT}`);
});
