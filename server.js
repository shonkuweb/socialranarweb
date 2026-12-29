'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 80);
const DATA_DIR = process.env.DATA_DIR || '/data';
const DATA_FILE = path.join(DATA_DIR, 'waitlist.jsonl');
const RESEND_API_KEY = (process.env.RESEND_API_KEY || '').trim();
const FROM_EMAIL = process.env.FROM_EMAIL || 'Social Ranar <noreply@socialranar.com>';
const INTERNAL_TEST_URL =
  process.env.INTERNAL_TEST_URL || 'https://play.google.com/apps/internaltest/4701511001749571602';
const NOTIFY_EMAIL = (process.env.NOTIFY_EMAIL || '').trim();
const ADMIN_TOKEN = (process.env.ADMIN_TOKEN || '').trim();

const PUBLIC_DIR = path.join(__dirname, 'public');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const ROUTES = {
  '/': 'index.html',
  '/waitlist': 'waitlist/index.html',
  '/waitlist/': 'waitlist/index.html',
  '/waitlist/admin': 'waitlist/admin/index.html',
  '/waitlist/admin/': 'waitlist/admin/index.html',
  '/privacy': 'privacy/index.html',
  '/privacy/': 'privacy/index.html',
  '/delete-account': 'delete-account/index.html',
  '/delete-account/': 'delete-account/index.html',
  '/child-safety': 'child-safety/index.html',
  '/child-safety/': 'child-safety/index.html',
};

// Connected SSE clients for real-time waitlist updates
const sseClients = new Set();

function broadcastSignup(record) {
  const payload = `event: signup\ndata: ${JSON.stringify(record)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

setInterval(() => {
  for (const client of sseClients) {
    try {
      client.write(': ping\n\n');
    } catch {
      sseClients.delete(client);
    }
  }
}, 25_000).unref();

// Simple in-memory rate limit: max 10 signups per IP per 10 minutes
const rateMap = new Map();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 10;

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  if (entry.count >= RATE_LIMIT) return true;
  entry.count += 1;
  return false;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of rateMap) {
    if (now > entry.resetAt) rateMap.delete(ip);
  }
}, 5 * 60 * 1000).unref();

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 16_384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Body too large'));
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
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function appendSignup(record) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.appendFileSync(DATA_FILE, JSON.stringify(record) + '\n', 'utf8');
}

function readSignups() {
  if (!fs.existsSync(DATA_FILE)) return [];
  const lines = fs.readFileSync(DATA_FILE, 'utf8').trim().split('\n').filter(Boolean);
  return lines.map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  }).filter(Boolean);
}

async function sendResendEmail({ to, subject, html }) {
  if (!RESEND_API_KEY) {
    return { sent: false, reason: 'RESEND_API_KEY not configured' };
  }
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Resend HTTP ${resp.status}: ${errText.slice(0, 300)}`);
  }
  return { sent: true };
}

function buildUserEmailHtml(name) {
  const firstName = escapeHtml(name.split(/\s+/)[0] || 'there');
  const testUrl = escapeHtml(INTERNAL_TEST_URL);
  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background:#09060b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#faf5f7;">
  <div style="max-width:520px;margin:0 auto;background:#140c16;border:1px solid rgba(255,160,195,0.2);border-radius:20px;padding:32px;">
    <img src="https://socialranar.com/logo.png?v=2" alt="Social Ranar" width="56" height="56" style="display:block;border-radius:14px;margin:0 0 16px;" />
    <h1 style="margin:0 0 6px;font-size:24px;color:#ffffff;">Welcome to Social Ranar</h1>
    <p style="margin:0 0 20px;color:#ff8ab2;font-size:14px;font-weight:600;">Early Access &middot; Internal Testing Invite</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#f3e8ee;">
      Hi ${firstName},
    </p>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#f3e8ee;">
      Thanks for joining the Social Ranar early access waitlist! Here is your Google Play internal testing download link:
    </p>
    <div style="text-align:center;margin:24px 0;">
      <a href="${testUrl}" style="display:inline-block;padding:14px 26px;border-radius:12px;background:linear-gradient(135deg,#ff5c93,#e11d60,#b80046);color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;">
        Download on Google Play
      </a>
    </div>
    <p style="margin:0 0 14px;font-size:13px;line-height:1.6;color:#b5a3ac;">
      Direct link: <a href="${testUrl}" style="color:#ff8ab2;word-break:break-all;">${testUrl}</a>
    </p>
    <p style="margin:0 0 18px;font-size:13px;line-height:1.6;color:#9aa3b5;">
      <strong>Note:</strong> Internal testing requires your Google Play email to be approved by our team. If you don&rsquo;t see the install button right away, we&rsquo;ll add your email within a few hours—just check back using the same link.
    </p>
    <hr style="border:0;border-top:1px solid #262c3a;margin:22px 0;" />
    <p style="margin:0;font-size:12px;color:#737d91;">
      Need help? Reply or email <a href="mailto:support@socialranar.com" style="color:#9aa3b5;">support@socialranar.com</a>.
    </p>
  </div>
</body>
</html>`;
}

function buildAdminNotifyHtml(name, email, joinedAt) {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.6;color:#111;">
  <h2 style="margin:0 0 8px;">New Social Ranar Waitlist Signup</h2>
  <p style="margin:0 0 4px;"><strong>Name:</strong> ${safeName}</p>
  <p style="margin:0 0 4px;"><strong>Email:</strong> ${safeEmail}</p>
  <p style="margin:0 0 12px;"><strong>Time:</strong> ${escapeHtml(joinedAt)}</p>
  <p style="margin:0;font-size:13px;color:#555;">Add this email to your Google Play Console <strong>Internal testing</strong> email list if they need immediate access.</p>
</div>`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;

  if (pathname === '/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, resendConfigured: Boolean(RESEND_API_KEY) });
  }

  if (pathname === '/api/waitlist/stream' && req.method === 'GET') {
    if (!ADMIN_TOKEN) {
      return sendJson(res, 403, { error: 'Admin stream disabled (ADMIN_TOKEN not set).' });
    }
    const authHeader = req.headers.authorization || '';
    const queryToken = url.searchParams.get('token') || '';
    if (authHeader !== `Bearer ${ADMIN_TOKEN}` && queryToken !== ADMIN_TOKEN) {
      return sendJson(res, 401, { error: 'Unauthorized' });
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (pathname === '/api/waitlist' && req.method === 'GET') {
    if (!ADMIN_TOKEN) {
      return sendJson(res, 403, { error: 'Admin listing disabled (ADMIN_TOKEN not set).' });
    }
    const auth = req.headers.authorization || '';
    if (auth !== `Bearer ${ADMIN_TOKEN}`) {
      return sendJson(res, 401, { error: 'Unauthorized' });
    }
    const signups = readSignups();
    return sendJson(res, 200, { count: signups.length, signups });
  }

  if (pathname === '/api/waitlist' && req.method === 'POST') {
    const ip =
      (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() ||
      req.socket.remoteAddress ||
      'unknown';

    if (isRateLimited(ip)) {
      return sendJson(res, 429, { error: 'Too many requests. Please try again in a few minutes.' });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }

    // Silently accept honeypot submissions from bots
    if (body.company_website) {
      return sendJson(res, 200, { ok: true, emailed: false });
    }

    const name = String(body.name || '').trim().slice(0, 100);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 160);

    if (name.length < 2) {
      return sendJson(res, 400, { error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!EMAIL_RE.test(email)) {
      return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    }

    const joinedAt = new Date().toISOString();
    let emailed = false;
    let emailError = null;

    try {
      const userResult = await sendResendEmail({
        to: email,
        subject: 'Your Social Ranar Early Access Download Link',
        html: buildUserEmailHtml(name),
      });
      emailed = userResult.sent;
      if (!emailed) emailError = userResult.reason;
    } catch (err) {
      emailError = err.message;
      console.error('Failed to send user waitlist email:', err.message);
    }

    if (NOTIFY_EMAIL && RESEND_API_KEY) {
      sendResendEmail({
        to: NOTIFY_EMAIL,
        subject: `New Waitlist Signup: ${email}`,
        html: buildAdminNotifyHtml(name, email, joinedAt),
      }).catch((err) => {
        console.error('Failed to send admin notify email:', err.message);
      });
    }

    const record = { name, email, joinedAt, emailed, emailError };
    try {
      appendSignup(record);
    } catch (err) {
      console.error('Failed to persist signup:', err.message);
      return sendJson(res, 500, { error: 'Could not save your signup. Please try again.' });
    }

    broadcastSignup(record);
    return sendJson(res, 200, { ok: true, emailed });
  }

  // Static image asset (also serve as /favicon.ico fallback)
  if ((req.method === 'GET' || req.method === 'HEAD') && (pathname === '/logo.png' || pathname === '/favicon.ico')) {
    const logoPath = path.join(PUBLIC_DIR, 'logo.png');
    if (fs.existsSync(logoPath)) {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=604800',
      });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(logoPath).pipe(res);
    }
  }

  // Static page routes
  if (req.method === 'GET' || req.method === 'HEAD') {
    const fileRel = ROUTES[pathname];
    if (fileRel) {
      const fullPath = path.join(PUBLIC_DIR, fileRel);
      if (fs.existsSync(fullPath)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(fullPath).pipe(res);
      }
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`socialranarweb listening on :${PORT} (resend=${Boolean(RESEND_API_KEY)}, data=${DATA_FILE})`);
});
