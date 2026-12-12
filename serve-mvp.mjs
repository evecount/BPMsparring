import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILD_STAMP, INTENSITIES, PADS, PLAY_MODES, ROUND_DURATION_SEC, SCORING, TIMING } from './mvp/js/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.join(__dirname, 'mvp');
const NOTES_FILE = path.resolve(__dirname, '..', 'conduit_notes.md');
const UNITY_DISPATCH_FILE = 'C:\\Users\\User\\Documents\\tuang_project\\UNITY_OS\\vault\\ide_dispatch.json';
const PORT = Number(process.env.PORT || 8765);
const HOST = '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const MODULES_SUMMARY = [
  { file: 'js/config.js', role: 'BUILD_STAMP, MediaPipe CDN URLs, TIMING, SCORING, INTENSITIES, PADS' },
  { file: 'js/coords.js', role: 'aspectDist() + ViewportMapper letterboxed coordinate space' },
  { file: 'js/one-euro.js', role: 'OneEuroFilter + WristFilter (unpredicted hit coords, 40ms predicted visual coords)' },
  { file: 'js/tracker.js', role: 'VisionTracker (Pose Lite, HandLandmarker, Mouse), soft getUserMedia fallback, knuckle-forward computation' },
  { file: 'js/calibration.js', role: 'isDeskLayout(), buildPadLayout() with face keep-out, CalibrationManager 4-step flow' },
  { file: 'js/hit-detection.js', role: 'Aspect-corrected swept segment collision, Sparring anti-wave-cat vs Flow/Gentle elder-care, earliest hit window, 1.6x re-arm hysteresis' },
  { file: 'js/audio.js', role: 'AudioEngine lookahead scheduler (Groove/Metronome/Mute), pad-pitched thock SFX, milestone chimes' },
  { file: 'js/music-sync.js', role: 'BeatGridPLL + MusicSyncEngine (Tab/System audio, Room Mic, Local File, spectral-flux onset + predicted beat grid, Tap-Beat rescue, silence detection)' },
  { file: 'js/choreography.js', role: 'RoundDirector 180s pacing, warm-up/rest bars, One-Arm combo pools, pause-safe cue shifting' },
  { file: 'js/particles.js', role: 'Pre-rendered offscreen 96x96 emoji sprites, 120-particle pool rendered under cues' },
  { file: 'js/renderer.js', role: 'GameRenderer stream-driven mirrored video, big knuckle markers, debug grid + 1:1 hit outline' },
  { file: 'js/main.js', role: 'State machine, transactional mode switching, Punch-Any-Pad-to-Start, getSnapshot(), local conduit bridge' },
];

let liveState = null;
let liveStateAt = 0;
const recentNotes = [];

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, status, payload) {
  setCorsHeaders(res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload, null, 2));
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (req.method === 'OPTIONS' && pathname.startsWith('/conduit/')) {
      setCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && pathname === '/conduit/state.json') {
      const now = Date.now();
      sendJson(res, 200, {
        ok: true,
        serverTime: new Date(now).toISOString(),
        liveState,
        liveStateAgeMs: liveState ? now - liveStateAt : null,
        notesCount: recentNotes.length,
        recentNotes: recentNotes.slice(-10),
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/conduit/state') {
      const body = await readJsonBody(req, 64 * 1024);
      liveState = body;
      liveStateAt = Date.now();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'GET' && pathname === '/conduit/notes.json') {
      sendJson(res, 200, {
        ok: true,
        notes: recentNotes,
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/conduit/note') {
      const body = await readJsonBody(req, 32 * 1024);
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) {
        sendJson(res, 400, { ok: false, error: 'Field "message" must be a non-empty string.' });
        return;
      }
      const note = {
        id: recentNotes.length + 1,
        timestamp: new Date().toISOString(),
        sender: typeof body.sender === 'string' && body.sender.trim() ? body.sender.trim() : 'jelly',
        tags: Array.isArray(body.tags) ? body.tags.map(String).slice(0, 10) : [],
        message,
      };
      recentNotes.push(note);
      if (recentNotes.length > 50) recentNotes.shift();

      const tagSuffix = note.tags.length ? ` [${note.tags.join(', ')}]` : '';
      const mdLine = `\n## ${note.timestamp} — ${note.sender}${tagSuffix}\n${note.message}\n`;
      await fs.appendFile(NOTES_FILE, mdLine, 'utf8');

      sendJson(res, 200, { ok: true, note });
      return;
    }

    if (req.method === 'GET' && pathname === '/conduit/logic.json') {
      sendJson(res, 200, {
        ok: true,
        buildStamp: BUILD_STAMP,
        roundDurationSec: ROUND_DURATION_SEC,
        timing: TIMING,
        scoring: SCORING,
        playModes: PLAY_MODES,
        intensities: INTENSITIES,
        pads: PADS,
        endpoints: {
          state: 'GET /conduit/state.json',
          pushState: 'POST /conduit/state',
          notes: 'GET /conduit/notes.json',
          postNote: 'POST /conduit/note',
          dispatches: 'GET /conduit/dispatches.json',
          logic: 'GET /conduit/logic.json',
        },
        modules: MODULES_SUMMARY,
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/conduit/dispatches.json') {
      let dispatches = [];
      try {
        const raw = await fs.readFile(UNITY_DISPATCH_FILE, 'utf8');
        const cleaned = raw.replace(/^\uFEFF/, '');
        const parsed = JSON.parse(cleaned);
        if (Array.isArray(parsed)) dispatches = parsed.slice(-10);
      } catch {
        dispatches = [];
      }
      sendJson(res, 200, { ok: true, count: dispatches.length, dispatches });
      return;
    }

    let relPath = pathname;
    if (relPath === '/') relPath = '/index.html';

    const resolved = path.resolve(ROOT_DIR, '.' + relPath);
    if (!resolved.startsWith(ROOT_DIR)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    const stat = await fs.stat(resolved).catch(() => null);
    const targetPath = stat && stat.isDirectory() ? path.join(resolved, 'index.html') : resolved;
    const data = await fs.readFile(targetPath);
    const ext = path.extname(targetPath).toLowerCase();

    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  } catch (err) {
    if (err && err.status) {
      sendJson(res, err.status, { ok: false, error: err.message });
      return;
    }
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`BPMsparring MVP + Bean Conduit listening at http://${HOST}:${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
