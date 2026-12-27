// Admin authentication: scrypt password hash + HMAC-signed, HttpOnly session cookie.
import crypto from 'node:crypto';

const COOKIE = 'sbs_admin';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltB64, hashB64] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  if (!expected.length) return false;
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p,
  });
  return crypto.timingSafeEqual(expected, actual);
}

function safeEqualStr(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

const FAILED_LOGIN_DELAY_MS = 700;

// Without valid settings the public site keeps working; everything under /api/admin answers 503.
export function createAuth({ user: rawUser, passwordHash: rawHash, secret: rawSecret, secure }) {
  // Values pasted into a dashboard often pick up a trailing space or newline.
  const [user, passwordHash, secret] = [rawUser, rawHash, rawSecret].map((v) => (v ?? '').trim());
  const invalid = [];
  if (!user) invalid.push('ADMIN_USER is missing');
  if (!passwordHash) invalid.push('ADMIN_PASSWORD_HASH is missing');
  else if (!/^scrypt\$[\w+/=]+\$[\w+/=]+$/.test(passwordHash)) invalid.push('ADMIN_PASSWORD_HASH is not a value printed by "npm run hash-password"');
  if (!secret) invalid.push('SESSION_SECRET is missing');
  else if (secret.length < 32) invalid.push('SESSION_SECRET is shorter than 32 characters');
  const problem = invalid.length
    ? `Admin login is not configured. Set ADMIN_USER, ADMIN_PASSWORD_HASH and SESSION_SECRET. (${invalid.join('; ')}.)`
    : null;
  const refuse = (res) => res.status(503).json({ error: problem });

  const sign = (payload) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');

  function issue(res) {
    const payload = Buffer.from(JSON.stringify({ u: user, exp: Date.now() + SESSION_TTL_MS })).toString('base64url');
    res.cookie(COOKIE, `${payload}.${sign(payload)}`, {
      httpOnly: true,
      sameSite: 'strict',
      secure,
      path: '/',
      maxAge: SESSION_TTL_MS,
    });
  }

  function read(req) {
    const raw = parseCookies(req.headers.cookie)[COOKIE];
    if (!raw) return null;
    const [payload, sig] = raw.split('.');
    if (!payload || !sig || !safeEqualStr(sig, sign(payload))) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
      if (data.u !== user || typeof data.exp !== 'number' || data.exp < Date.now()) return null;
      return data;
    } catch {
      return null;
    }
  }

  // Brute-force guard: 5 failed logins per IP per 15 minutes, plus a delay on each failure.
  // The count lives in memory, so on serverless hosting it is per instance.
  const attempts = new Map();
  const WINDOW = 15 * 60 * 1000;
  const blocked = (ip) => {
    const a = attempts.get(ip);
    if (!a || Date.now() - a.first > WINDOW) return false;
    return a.count >= 5;
  };
  const recordFailure = (ip) => {
    if (attempts.size > 5000) attempts.clear(); // bound the memory a flood of addresses can use
    const a = attempts.get(ip);
    if (!a || Date.now() - a.first > WINDOW) attempts.set(ip, { first: Date.now(), count: 1 });
    else a.count += 1;
  };

  return {
    problem,
    async login(req, res) {
      if (problem) return refuse(res);
      const ip = req.ip || 'unknown';
      if (blocked(ip)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
      const { username, password } = req.body || {};
      if (typeof username !== 'string' || typeof password !== 'string' || password.length > 256) {
        return res.status(400).json({ error: 'Username and password are required.' });
      }
      // Always run scrypt so response time does not reveal whether the username matched.
      const passOk = verifyPassword(password, passwordHash);
      if (!safeEqualStr(username, user) || !passOk) {
        recordFailure(ip);
        await new Promise((resolve) => setTimeout(resolve, FAILED_LOGIN_DELAY_MS));
        return res.status(401).json({ error: 'Wrong username or password.' });
      }
      attempts.set(ip, { first: 0, count: 0 });
      issue(res);
      res.json({ user });
    },
    logout(_req, res) {
      res.clearCookie(COOKIE, { path: '/', httpOnly: true, sameSite: 'strict', secure });
      res.json({ ok: true });
    },
    me(req, res) {
      res.set('Cache-Control', 'no-store');
      if (problem) return refuse(res);
      const s = read(req);
      if (!s) return res.status(401).json({ error: 'Not signed in.' });
      res.json({ user: s.u });
    },
    // Guards every admin route. The custom header cannot be sent cross-site without a CORS
    // preflight (which this server never approves), so it adds CSRF protection on top of the
    // SameSite=Strict cookie.
    guard(req, res, next) {
      if (problem) return refuse(res);
      if (req.method !== 'GET' && req.get('x-admin-request') !== '1') {
        return res.status(403).json({ error: 'Missing admin request header.' });
      }
      if (!read(req)) return res.status(401).json({ error: 'Not signed in.' });
      next();
    },
  };
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      // ignore malformed cookie values
    }
  }
  return out;
}
