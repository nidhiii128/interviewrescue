import { createHash, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { bad, limit } from './http.js';

const ACCESS_SEC = 15 * 60;
const REFRESH_SEC = 7 * 24 * 3600;
const REUSE_GRACE_MS = 10_000; // two tabs refreshing together is not theft

export const hashPassword = (pw, salt = randomBytes(16).toString('hex')) =>
  `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
export const checkPassword = (pw, stored) =>
  timingSafeEqual(Buffer.from(hashPassword(pw, stored.split(':')[0])), Buffer.from(stored));

export function loadSecret(dbFile) {
  const env = process.env.JWT_SECRET;
  if (env) {
    if (env.length < 32) throw new Error('JWT_SECRET needs at least 32 characters');
    return env;
  }
  if (process.env.NODE_ENV === 'production') throw new Error('Set JWT_SECRET in production');
  if (dbFile === ':memory:') return randomBytes(32).toString('hex');
  const file = join(dirname(dbFile), '.jwt-secret');
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
  return readFileSync(file, 'utf8').trim();
}

const cookie = (req, name) => new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.cookie ?? '')?.[1];
const options = (path) => ({
  httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path,
});

export function createAuth(db, secret, { mailer = null, google = null, devCodes = false } = {}) {
  const sign = (payload, seconds) => jwt.sign(payload, secret, { algorithm: 'HS256', expiresIn: seconds });
  const verify = (token, typ) => {
    try {
      const data = jwt.verify(token ?? '', secret, { algorithms: ['HS256'] });
      return data.typ === typ ? data : null;
    } catch {
      return null;
    }
  };
  const findUser = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id));

  function issue(res, user) {
    const jti = randomUUID();
    db.prepare('DELETE FROM refresh_tokens WHERE expires < ?').run(Date.now());
    db.prepare('INSERT INTO refresh_tokens (jti, user_id, expires) VALUES (?,?,?)')
      .run(jti, user.id, Date.now() + REFRESH_SEC * 1000);
    db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(Date.now(), user.id);
    const claims = { sub: String(user.id), ver: user.token_version };
    res.cookie('at', sign({ ...claims, typ: 'access' }, ACCESS_SEC), { ...options('/api'), maxAge: ACCESS_SEC * 1000 });
    res.cookie('rt', sign({ ...claims, typ: 'refresh', jti }, REFRESH_SEC), { ...options('/api/auth'), maxAge: REFRESH_SEC * 1000 });
  }
  const clear = (res) => res.clearCookie('at', options('/api')).clearCookie('rt', options('/api/auth'));

  const current = (req) => {
    const data = verify(cookie(req, 'at'), 'access');
    const user = data && findUser(data.sub);
    return user && user.token_version === data.ver ? user : null;
  };
  const requireLogin = (req, res, next) => {
    const user = current(req);
    if (!user) return res.status(401).json({ error: 'Please log in' });
    req.user = user;
    req.userId = user.id;
    next();
  };
  const requireUser = [requireLogin, (req, res, next) =>
    (req.user.verified ? next() : res.status(403).json({ error: 'Verify your email first' }))];
  const requireAdmin = [...requireUser, (req, res, next) =>
    (req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only' }))];

  const router = express.Router();
  const slow = limit(20, 15 * 60 * 1000);
  const me = (user) => ({
    email: user.email, role: user.role, verified: Boolean(user.verified), hasPassword: Boolean(user.has_password),
  });
  const codeHash = (code) => createHash('sha256').update(`${secret}:${code}`).digest('hex');
  const canVerify = () => {
    if (!mailer && !devCodes) throw bad('Email is not set up on this server. Use Google sign-in.', 503);
  };
  // Returns the code only in testing mode, when there is no mail server.
  async function sendCode(user) {
    canVerify();
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    db.prepare('UPDATE users SET code_hash = ?, code_expires = ?, code_tries = 0 WHERE id = ?')
      .run(codeHash(code), Date.now() + 10 * 60 * 1000, user.id);
    if (!mailer) return { testCode: code };
    try {
      await mailer.sendCode(user.email, code);
    } catch (e) {
      console.error('Email failed:', e.message);
      throw bad('Could not send the email. Try "Send a new code" in a minute.', 502);
    }
    return {};
  }
  const password = (value) => {
    const pw = String(value ?? '');
    if (pw.length < 8 || pw.length > 200) throw bad('Password needs at least 8 characters');
    return pw;
  };
  const credentials = (body) => {
    const email = String(body?.email ?? '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) throw bad('Enter a valid email');
    return { email, password: password(body?.password) };
  };

  router.get('/config', (req, res) => res.json({ google: google?.clientId ?? null }));
  router.post('/signup', slow, async (req, res) => {
    canVerify();
    const c = credentials(req.body);
    if (req.body.consent !== true) throw bad('Please accept the data notice');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(c.email)) throw bad('That email is already registered');
    const { lastInsertRowid } = db.prepare('INSERT INTO users (email, hash, verified) VALUES (?, ?, 0)').run(c.email, hashPassword(c.password));
    const user = findUser(lastInsertRowid);
    issue(res, user);
    res.json({ ...me(user), ...(await sendCode(user)) });
  });
  router.post('/login', slow, async (req, res) => {
    const c = credentials(req.body);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(c.email);
    if (!user || !checkPassword(c.password, user.hash)) throw bad('Wrong email or password', 401);
    issue(res, user);
    res.json({ ...me(user), ...(user.verified ? {} : await sendCode(user)) });
  });
  router.post('/verify', requireLogin, limit(20, 15 * 60 * 1000, (req) => req.userId), (req, res) => {
    const u = req.user;
    if (u.verified) return res.json(me(u));
    if (!u.code_hash || Date.now() > u.code_expires) throw bad('That code has expired. Send a new one.');
    if (u.code_tries >= 5) throw bad('Too many wrong tries. Send a new code.');
    if (codeHash(String(req.body?.code ?? '')) !== u.code_hash) {
      db.prepare('UPDATE users SET code_tries = code_tries + 1 WHERE id = ?').run(u.id);
      throw bad('Wrong code');
    }
    db.prepare('UPDATE users SET verified = 1, code_hash = NULL WHERE id = ?').run(u.id);
    res.json(me(findUser(u.id)));
  });
  router.post('/resend', requireLogin, limit(3, 15 * 60 * 1000, (req) => req.userId), async (req, res) => {
    if (req.user.verified) return res.json({});
    res.json(await sendCode(req.user));
  });
  router.post('/google', slow, async (req, res) => {
    if (!google) throw bad('Google sign-in is not set up', 503);
    let profile;
    try {
      profile = await google.verify(String(req.body?.credential ?? ''));
    } catch {
      throw bad('Google sign-in failed. Try again.', 401);
    }
    if (!profile?.sub || !profile.email || profile.email_verified !== true) throw bad('Google has not verified that email', 401);
    const email = profile.email.toLowerCase();
    let user = db.prepare('SELECT * FROM users WHERE google_id = ?').get(profile.sub)
      ?? db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const randomPassword = () => hashPassword(randomBytes(32).toString('hex'));
    if (!user) {
      if (req.body.consent !== true) throw bad('New here? Choose "Create a new account", tick the consent box, then use Google.');
      const { lastInsertRowid } = db.prepare('INSERT INTO users (email, hash, verified, google_id, has_password) VALUES (?,?,1,?,0)')
        .run(email, randomPassword(), profile.sub);
      user = findUser(lastInsertRowid);
    } else if (user.google_id && user.google_id !== profile.sub) {
      throw bad('That email is linked to a different Google account', 401);
    } else if (!user.verified) {
      // Nobody proved they own this email before now, so drop the old password and sessions.
      db.prepare('UPDATE users SET hash = ?, has_password = 0, verified = 1, google_id = ?, code_hash = NULL, token_version = token_version + 1 WHERE id = ?')
        .run(randomPassword(), profile.sub, user.id);
      db.prepare('DELETE FROM refresh_tokens WHERE user_id = ?').run(user.id);
      user = findUser(user.id);
    } else if (!user.google_id) {
      db.prepare('UPDATE users SET google_id = ? WHERE id = ?').run(profile.sub, user.id);
      user = findUser(user.id);
    }
    issue(res, user);
    res.json(me(user));
  });
  router.post('/refresh', (req, res) => {
    const data = verify(cookie(req, 'rt'), 'refresh');
    const user = data && findUser(data.sub);
    const row = data && db.prepare('SELECT * FROM refresh_tokens WHERE jti = ?').get(data.jti);
    if (!user || !row || user.token_version !== data.ver) {
      clear(res);
      throw bad('Please log in', 401);
    }
    if (row.used_at && Date.now() - row.used_at > REUSE_GRACE_MS) {
      // An old refresh token came back, so assume it was copied and end every session.
      db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(user.id);
      db.prepare('DELETE FROM refresh_tokens WHERE user_id = ?').run(user.id);
      clear(res);
      throw bad('Please log in again', 401);
    }
    db.prepare('UPDATE refresh_tokens SET used_at = COALESCE(used_at, ?) WHERE jti = ?').run(Date.now(), data.jti);
    issue(res, user);
    res.json(me(user));
  });
  router.post('/logout', (req, res) => {
    const data = verify(cookie(req, 'rt'), 'refresh');
    if (data) db.prepare('DELETE FROM refresh_tokens WHERE jti = ?').run(data.jti);
    clear(res);
    res.json({ ok: true });
  });
  router.post('/password', requireUser, slow, (req, res) => {
    if (!checkPassword(String(req.body?.current ?? ''), req.user.hash)) throw bad('Current password is wrong');
    db.prepare('UPDATE users SET hash = ?, token_version = token_version + 1 WHERE id = ?')
      .run(hashPassword(password(req.body?.next)), req.userId);
    db.prepare('DELETE FROM refresh_tokens WHERE user_id = ?').run(req.userId);
    issue(res, findUser(req.userId));
    res.json({ ok: true });
  });

  return { router, requireLogin, requireUser, requireAdmin, clear, me };
}
