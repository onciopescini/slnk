# slnk

[![CI](https://github.com/onciopescini/slnk/actions/workflows/ci.yml/badge.svg)](https://github.com/onciopescini/slnk/actions/workflows/ci.yml)
[![Node 22.13+](https://img.shields.io/badge/node-%3E%3D22.13-brightgreen.svg)](package.json)
[![Dependencies: 0](https://img.shields.io/badge/dependencies-zero-brightgreen.svg)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Self-hosted URL shortener with privacy-respecting first-party analytics, SVG & PNG QR codes, password-protected and expiring links, API keys, and an admin web UI — built on a **100% zero-dependency Node.js 22.13+ runtime**.

No `node_modules`. No supply-chain churn. No external database process.

---

## Highlights

- **Zero dependencies (`dependencies: {}`, `devDependencies: {}`)** — Uses only built-in Node.js primitives: `node:http`, `node:sqlite`, `node:crypto`, `node:zlib`, and `node:test`.
- **From-scratch QR & PNG encoders** — Pure JavaScript ISO/IEC 18004 Reed-Solomon QR generator (`lib/qr.mjs`) paired with a native binary PNG encoder (`lib/png.mjs`) and crisp SVG output. No `canvas`, `sharp`, or native C++ addons.
- **Privacy-first click analytics (`lib/analytics.mjs`)** — Stores no raw IP addresses; computes salted hashes for unique-visitor estimation, honors `DNT: 1` (`RESPECT_DNT=true` by default), supports automatic retention pruning (`CLICK_RETENTION_DAYS`), and exports clean CSVs.
- **Link controls & REST API** — Custom or random slugs, tags, expiration timestamps, optional per-link password unlock pages, and bearer API keys for programmatic shortening.
- **Hardened out of the box** — Strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `HttpOnly` + `SameSite=Lax` signed session cookies, timing-safe secret comparison, and built-in sliding-window rate limiters on login, unlock, link creation, and API routes.

---

## Quick start

Requires **Node.js 22.13+** (which includes built-in `node:sqlite`).

```bash
git clone https://github.com/onciopescini/slnk.git
cd slnk
npm start
```

On first boot, if `ADMIN_PASSWORD` is not set in the environment, `slnk` generates a random password in `data/admin-password.txt` (`0600` permissions) along with `session.key`, `salt.key`, and `slnk.db`, and listens on `http://localhost:3000`.

### Run the test suite

```bash
npm test
```

Tests cover URL normalization, cookie/signature cryptography, SQLite persistence & analytics aggregation, Reed-Solomon QR + PNG binary encoding, rate limiting, password-protected links, and HTTP endpoints.

---

## Configuration

All configuration is optional via environment variables:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP port to bind |
| `HOST` | `0.0.0.0` | Bind address |
| `DATA_DIR` | `./data` | Directory for `slnk.db` and generated secrets |
| `BASE_URL` | *(inferred from request)* | Canonical public origin (e.g. `https://s.example.com`) |
| `ADMIN_PASSWORD` | *(auto-generated)* | Admin dashboard password |
| `CLICK_RETENTION_DAYS` | `365` | Days to retain click analytics rows |
| `TRUST_PROXY` | `true` | Trust `X-Forwarded-Proto` / `X-Forwarded-For` behind a reverse proxy |
| `RESPECT_DNT` | `true` | Skip recording detailed click telemetry when `DNT: 1` is set |

---

## Layout

```text
server.mjs          HTTP server, routing, security headers, rate limiters
lib/
  db.mjs            node:sqlite schema, migrations, link/key/click store
  qr.mjs            Reed-Solomon & ISO/IEC 18004 QR matrix + SVG renderer
  png.mjs           Pure JS zlib-compressed PNG encoder for QR codes
  auth.mjs          Password hashing, HMAC session tokens, RateLimiter
  analytics.mjs     Referrer/UA classification & salted visitor hashing
  views.mjs         Server-rendered admin UI, detail charts & unlock pages
  util.mjs          Slug/URL validation, CSV serializer, safe comparisons
public/             Zero-framework client CSS, JS & favicon
test/               Native node:test unit & full HTTP integration tests
```

## License

MIT — see [LICENSE](LICENSE).
