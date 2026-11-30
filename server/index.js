// Minimal Twilio bridge for real reminder calls + caregiver SMS. No dependencies (Node 18+).
// env: TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM, PUBLIC_URL (https URL Twilio can reach), PORT
import http from 'node:http';
import { handleSpeechRoute } from './speechMiddleware.js';

const { TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM, PUBLIC_URL, PORT = 8787 } = process.env;
const calls = new Map(); // id -> { result }
const auth = 'Basic ' + Buffer.from(`${TWILIO_SID}:${TWILIO_TOKEN}`).toString('base64');
const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

async function twilio(path, params) {
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_SID}/${path}`, {
    method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params),
  });
  return r.json();
}

const body = (req) => new Promise((res) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => res(d)); });
const send = (res, code, data, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' });
  res.end(type === 'application/json' ? JSON.stringify(data) : data);
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') return send(res, 204, {});
  if (await handleSpeechRoute(req, res)) return;
  if (req.method === 'POST' && url.pathname === '/api/call') {
    const { to, script, lang } = JSON.parse(await body(req));
    const id = Math.random().toString(36).slice(2);
    calls.set(id, {});
    // Twilio <Say> has hi-IN voices; Kannada needs pre-rendered audio (<Play>) from an Indic TTS.
    const voiceLang = lang === 'kn' ? 'en-IN' : 'hi-IN';
    const twiml = `<Response><Gather input="dtmf speech" numDigits="1" timeout="8" language="${voiceLang}" action="${PUBLIC_URL}/twiml/gather?id=${id}"><Say language="${voiceLang}">${esc(script)}</Say></Gather><Redirect>${PUBLIC_URL}/twiml/gather?id=${id}</Redirect></Response>`;
    await twilio('Calls.json', { To: to, From: TWILIO_FROM, Twiml: twiml, StatusCallback: `${PUBLIC_URL}/twiml/status?id=${id}`, StatusCallbackEvent: 'completed' });
    return send(res, 200, { id });
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/call/')) return send(res, 200, calls.get(url.pathname.split('/').pop()) || {});
  if (req.method === 'POST' && url.pathname === '/twiml/gather') {
    const p = new URLSearchParams(await body(req)); const id = url.searchParams.get('id');
    const speech = (p.get('SpeechResult') || '').toLowerCase();
    const result = p.get('Digits') === '1' || /haan|han|yes|हाँ|हां|ಹೌದು/.test(speech) ? 'taken' : p.get('Digits') === '2' || /baad|later|बाद|ನಂತರ/.test(speech) ? 'snooze' : 'no_answer';
    calls.set(id, { result });
    return send(res, 200, '<Response><Hangup/></Response>', 'text/xml');
  }
  if (req.method === 'POST' && url.pathname === '/twiml/status') {
    const p = new URLSearchParams(await body(req)); const id = url.searchParams.get('id');
    if (!calls.get(id)?.result) calls.set(id, { result: 'no_answer', status: p.get('CallStatus') });
    return send(res, 200, '<Response/>', 'text/xml');
  }
  if (req.method === 'POST' && url.pathname === '/api/sms') {
    const { to, body: text } = JSON.parse(await body(req));
    const r = await twilio('Messages.json', { To: to, From: TWILIO_FROM, Body: text });
    return send(res, 200, { ok: !r.code, sid: r.sid });
  }
  send(res, 404, { error: 'not found' });
}).listen(PORT, () => console.log(`Dawai Saathi telephony bridge on :${PORT}`));
