import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { safeEqual } from './util.mjs';

export function loadSecret(dataDir, name, bytes = 32) {
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, name);
  if (existsSync(file)) {
    const value = readFileSync(file, 'utf8').trim();
    if (value) return value;
  }
  const value = randomBytes(bytes).toString('hex');
  writeFileSync(file, value, { mode: 0o600 });
  return value;
}

export function sign(secret, value) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

export function signedValue(secret, value) {
  return `${value}.${sign(secret, value)}`;
}

export function verifySigned(secret, token) {
  if (typeof token !== 'string') return null;
  const index = token.lastIndexOf('.');
  if (index <= 0) return null;
  const value = token.slice(0, index);
  const signature = token.slice(index + 1);
  if (!safeEqual(sign(secret, value), signature)) return null;
  return value;
}

export function createSession(secret, ttlMs) {
  const expiry = Date.now() + ttlMs;
  return signedValue(secret, String(expiry));
}

export function sessionValid(secret, token) {
  const value = verifySigned(secret, token);
  if (!value) return false;
  const expiry = Number(value);
  return Number.isFinite(expiry) && expiry > Date.now();
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(String(password), salt, 32).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored) return false;
  const [scheme, salt, hash] = String(stored).split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = scryptSync(String(password), salt, 32);
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

export class RateLimiter {
  constructor(limit, windowMs) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.buckets = new Map();
    this.timer = setInterval(() => this.sweep(), Math.min(windowMs, 60000));
    this.timer.unref?.();
  }

  sweep() {
    const now = Date.now();
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }

  hit(key, amount = 1) {
    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + this.windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += amount;
    return {
      allowed: bucket.count <= this.limit,
      remaining: Math.max(0, this.limit - bucket.count),
      retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
    };
  }

  reset(key) {
    this.buckets.delete(key);
  }
}
