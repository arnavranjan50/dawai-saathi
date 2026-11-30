// Shared local middleware for Vite dev/preview and server/index.js:
// 1. GET /api/tts?lang=hi|kn&q=... -> streams native Hindi/Kannada MP3 audio.
// 2. POST /api/stt?lang=hi|kn -> recognizes 16kHz 16-bit mono WAV in Hindi (hi-IN), Kannada (kn-IN), & Hinglish
//    via Chromium Indic Speech API (works in Brave, Antigravity WebView, Firefox, Chrome, Edge!) + Windows offline fallback.
// 3. POST /api/ocr -> runs Windows built-in WinRT OcrEngine on captured prescription / medicine strip photos.
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';

const ttsCache = new Map();
const CHROMIUM_SPEECH_KEY = 'AIzaSyBOti4mM-6x9WDnZIjIeyEU21OpBXqWBgw';
let activeTunnelUrl = '';
let tunnelProc = null;

function getRankedLanIps() {
  const nets = os.networkInterfaces();
  const realWifi = [];
  const other = [];
  for (const [name, list] of Object.entries(nets)) {
    const isVirtual = /vmware|virtualbox|vbox|vethernet|wsl|hyper-v|loopback|docker|bluetooth/i.test(name);
    for (const ni of list || []) {
      if (ni.family !== 'IPv4' || ni.internal) continue;
      // Host-only virtual adapters almost always end in .1 (e.g. 192.168.189.1, 192.168.102.1)
      if (!isVirtual && !ni.address.endsWith('.1')) realWifi.push(ni.address);
      else if (!isVirtual) other.unshift(ni.address);
      else other.push(ni.address);
    }
  }
  return [...realWifi, ...other];
}

async function ensureMobileHttpsTunnel(port = 5173) {
  if (activeTunnelUrl || tunnelProc || process.env.VITEST || process.env.VERCEL || process.env.CI) return;
  try {
    const cf = await import('cloudflared');
    if (!fsSync.existsSync(cf.bin)) {
      await cf.install(cf.bin);
    }
    const child = spawn(
      cf.bin,
      ['tunnel', '--url', `http://localhost:${port}`, '--no-autoupdate'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    tunnelProc = child;
    const onChunk = (buf) => {
      const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m && !activeTunnelUrl) {
        activeTunnelUrl = m[0];
        console.log(`\n  📱 Mobile HTTPS App & QR URL: ${activeTunnelUrl}\n`);
      }
    };
    child.stdout?.on('data', onChunk);
    child.stderr?.on('data', onChunk);
    child.on('exit', () => { tunnelProc = null; activeTunnelUrl = ''; });
    process.on('exit', () => { try { child.kill(); } catch { /* ignore */ } });
  } catch {
    // Tunnel optional; Wi-Fi IP still returned
  }
}

/**
 * Recognizes a 16kHz 16-bit mono WAV buffer in Hindi (hi-IN) or Kannada (kn-IN) with n-best alternatives.
 */
export async function recognizeIndicWav(wavBuffer, lang = 'hi') {
  if (!wavBuffer || wavBuffer.length <= 44) return { transcripts: [] };
  const pcm = wavBuffer.subarray(44); // Strip 44-byte RIFF WAV header -> raw s16le 16kHz mono PCM
  const primaryBcp = lang === 'kn' ? 'kn-IN' : 'hi-IN';

  const queryGoogle = async (bcp) => {
    const res = await fetch(
      `https://www.google.com/speech-api/v2/recognize?output=json&lang=${encodeURIComponent(bcp)}&maxresults=4&pfilter=0&key=${CHROMIUM_SPEECH_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'audio/l16; rate=16000;', 'User-Agent': 'Mozilla/5.0' },
        body: pcm,
        signal: AbortSignal.timeout(7000),
      },
    );
    if (!res.ok) return [];
    const raw = await res.text();
    const out = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        for (const r of obj.result || []) {
          for (const alt of r.alternative || []) {
            const text = (alt.transcript || '').trim();
            if (text) out.push({ text, confidence: alt.confidence > 0 ? Math.max(0.75, alt.confidence) : 0.85 });
          }
        }
      } catch { /* ignore */ }
    }
    return out;
  };

  try {
    // Query native Indic model (hi-IN / kn-IN) + Indian English (en-IN) in parallel for seamless Hinglish/drug-name code-switching!
    const [indicAlts, enAlts] = await Promise.all([
      queryGoogle(primaryBcp).catch(() => []),
      queryGoogle('en-IN').catch(() => []),
    ]);
    const merged = [];
    for (const alt of [...indicAlts, ...enAlts]) {
      if (!merged.some((t) => t.text.toLowerCase() === alt.text.toLowerCase())) merged.push(alt);
    }
    if (merged.length) return { transcripts: merged };
  } catch {
    // Fall through to offline Windows recognizer if offline
  }

  // Offline fallback via Windows System.Speech
  const tmp = path.join(os.tmpdir(), `dawai-stt-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
  try {
    await fs.writeFile(tmp, wavBuffer);
    return await recognizeWavOnWindows(tmp);
  } finally {
    fs.unlink(tmp).catch(() => {});
  }
}

const PS_STT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Speech
  $installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
  if ($installed.Count -eq 0) { Write-Output '{"transcripts":[]}'; exit 0 }
  $rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine($installed[0].Culture)
  $rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $rec.SetInputToWaveFile($env:DAWAI_WAV)
  $parts = @()
  $confs = @()
  while ($true) {
    $r = $rec.Recognize()
    if ($null -eq $r) { break }
    if ($r.Text) {
      $parts += $r.Text
      $confs += [double]$r.Confidence
    }
  }
  $rec.Dispose()
  $full = ($parts -join ' ').Trim()
  if ($full.Length -eq 0) {
    Write-Output '{"transcripts":[]}'
  } else {
    $avg = ($confs | Measure-Object -Average).Average
    $obj = @{ transcripts = @(@{ text = $full; confidence = [math]::Max(0.75, [math]::Round($avg, 3)) }) }
    Write-Output ($obj | ConvertTo-Json -Compress)
  }
} catch {
  Write-Output '{"transcripts":[]}'
}
`;

const PS_OCR = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]

  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
  })[0]
  function AwaitOp($op, [Type]$t) {
    $m = $asTaskGeneric.MakeGenericMethod($t)
    $tk = $m.Invoke($null, @($op))
    $tk.Wait(-1) | Out-Null
    return $tk.Result
  }

  $file = AwaitOp ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:DAWAI_IMG)) ([Windows.Storage.StorageFile])
  $stream = AwaitOp ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $dec = AwaitOp ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bmp = AwaitOp ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $eng) {
    $langs = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
    if ($langs.Count -gt 0) { $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($langs[0]) }
  }
  $res = AwaitOp ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
  $lines = @($res.Lines | ForEach-Object { $_.Text })
  $stream.Dispose()
  Write-Output (@{ text = ($lines -join [Environment]::NewLine); lines = $lines } | ConvertTo-Json -Compress)
} catch {
  Write-Output (@{ text = ''; lines = @(); error = $_.Exception.Message } | ConvertTo-Json -Compress)
}
`;

export function recognizeWavOnWindows(wavPath) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ transcripts: [] });
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', PS_STT],
      { timeout: 10000, windowsHide: true, env: { ...process.env, DAWAI_WAV: wavPath } },
      (err, stdout) => {
        if (err) return resolve({ transcripts: [] });
        try {
          const line = String(stdout).trim().split(/\r?\n/).pop() || '{"transcripts":[]}';
          resolve(JSON.parse(line));
        } catch {
          resolve({ transcripts: [] });
        }
      },
    );
  });
}

export function runOcrOnWindows(imgPath) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ text: '', lines: [] });
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', PS_OCR],
      { timeout: 12000, windowsHide: true, env: { ...process.env, DAWAI_IMG: imgPath } },
      (err, stdout) => {
        if (err) return resolve({ text: '', lines: [] });
        try {
          const line = String(stdout).trim().split(/\r?\n/).pop() || '{"text":"","lines":[]}';
          resolve(JSON.parse(line));
        } catch {
          resolve({ text: '', lines: [] });
        }
      },
    );
  });
}

const readBuffer = async (req) => {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (req.body instanceof Uint8Array) return Buffer.from(req.body);
  if (typeof req.body === 'string') return Buffer.from(req.body);
  if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
    return Buffer.from(JSON.stringify(req.body));
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
};

export async function handleSpeechRoute(req, res) {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/api/lan') {
    if (process.env.VERCEL) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ ips: [], wifiIp: '', tunnelUrl: '' }));
      return true;
    }
    const ips = getRankedLanIps();
    if (!activeTunnelUrl && !tunnelProc) {
      const hostHeader = req.headers.host || 'localhost:5173';
      const port = Number(hostHeader.split(':')[1]) || 5173;
      ensureMobileHttpsTunnel(port);
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ ips, wifiIp: ips[0] || '', tunnelUrl: activeTunnelUrl }));
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/tts') {
    const lang = url.searchParams.get('lang') === 'kn' ? 'kn' : 'hi';
    const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
    if (!q) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'empty' }));
      return true;
    }
    const cacheKey = `${lang}:${q}`;
    if (ttsCache.has(cacheKey)) {
      const buf = ttsCache.get(cacheKey);
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(buf);
      return true;
    }
    try {
      const upstream = await fetch(
        `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(q)}`,
        { headers: { 'User-Agent': 'Mozilla/5.0' } },
      );
      if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (ttsCache.size > 300) ttsCache.delete(ttsCache.keys().next().value);
      ttsCache.set(cacheKey, buf);
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(buf);
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: String(e.message || e) }));
    }
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/stt') {
    const lang = url.searchParams.get('lang') === 'kn' ? 'kn' : 'hi';
    const wav = await readBuffer(req);
    if (wav.length < 100) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ transcripts: [] }));
      return true;
    }
    const out = await recognizeIndicWav(wav, lang);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(out));
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/ocr') {
    try {
      const bodyStr = (await readBuffer(req)).toString('utf8');
      const { image } = JSON.parse(bodyStr || '{}');
      const m = String(image || '').match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
      if (!m) {
        res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ text: '', lines: [] }));
        return true;
      }
      const ext = m[1].toLowerCase().startsWith('png') ? 'png' : 'jpg';
      const tmp = path.join(os.tmpdir(), `dawai-ocr-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`);
      try {
        await fs.writeFile(tmp, Buffer.from(m[2], 'base64'));
        const out = await runOcrOnWindows(tmp);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify(out));
      } finally {
        fs.unlink(tmp).catch(() => {});
      }
    } catch {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ text: '', lines: [] }));
    }
    return true;
  }

  return false;
}

export function speechVitePlugin() {
  const attach = (server) => {
    server.httpServer?.once('listening', () => {
      const addr = server.httpServer.address();
      const port = (typeof addr === 'object' && addr?.port) || 5173;
      ensureMobileHttpsTunnel(port);
    });
    server.middlewares.use(async (req, res, next) => {
      if (req.url?.startsWith('/api/tts') || req.url?.startsWith('/api/stt') || req.url?.startsWith('/api/ocr') || req.url?.startsWith('/api/lan')) {
        const handled = await handleSpeechRoute(req, res);
        if (handled) return;
      }
      next();
    });
  };
  return {
    name: 'dawai-speech-middleware',
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
