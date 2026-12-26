# Cloudflare Dev Tunnel & Automatic Clinic Subdomains (`ngititap.live`)

This guide explains how to expose your local NgitiTap development environment over HTTPS with automatic 1st-level clinic subdomains (`https://{slug}.ngititap.live`) using **Cloudflare Tunnel (`cloudflared`)**.

---

## Architecture Overview

```text
Browser (https://{slug}.ngititap.live)
   │  TLS 1.3 (Cloudflare Free Universal SSL for ngititap.live + *.ngititap.live)
   ▼
Cloudflare Edge (Proxied Wildcard CNAME -> <TUNNEL_UUID>.cfargotunnel.com)
   │  Adds X-Forwarded-Proto: https, X-Forwarded-For, CF-Connecting-IP
   ▼
Local cloudflared daemon (ngititap-dev tunnel)
   │  Routes ngititap.live & *.ngititap.live -> http://127.0.0.1:5173
   ▼
Vite Dev Server (VITE_TUNNEL_HTTPS=true -> HMR over WSS port 443)
   │  Proxies /api/* -> http://127.0.0.1:8000 (changeOrigin: false preserves Host header)
   ▼
Laravel API (TrustProxies + ResolveCloudflareClientIp + SetTenantContext)
   │  Resolves {slug} from route / X-Clinic-Slug / Host subdomain
   ▼
PostgreSQL 18 (ngititap_app with NOBYPASSRLS + transaction-local RLS)
```

> **Why 1st-level subdomains only?**
> Cloudflare Free Universal SSL covers the apex (`ngititap.live`) and 1st-level wildcard (`*.ngititap.live`). Second-level subdomains (e.g. `smilecare.dev.ngititap.live`) fail TLS handshakes unless Advanced Certificate Manager is purchased. Keep every clinic on `{slug}.ngititap.live`.

---

## 1. Prerequisites

- `ngititap.live` added as an active zone in your Cloudflare account.
- Local Docker services running (`docker compose up -d`), PostgreSQL migrated (`php artisan migrate --database=pgsql_migrations`), and seeded (`php artisan db:seed`).
- `cloudflared` CLI installed ([Cloudflare install docs](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)).

---

## 2. Create the `ngititap-dev` Tunnel & Wildcard DNS

Authenticate `cloudflared` with your Cloudflare account and create the named tunnel:

```bash
cloudflared tunnel login
cloudflared tunnel create ngititap-dev
```

Note the printed `<TUNNEL_UUID>` and credentials file path (`~/.cloudflared/<TUNNEL_UUID>.json`).

Create the proxied DNS `CNAME` records for both the apex and 1st-level wildcard:

```bash
cloudflared tunnel route dns ngititap-dev ngititap.live
cloudflared tunnel route dns ngititap-dev '*.ngititap.live'
```

*(Alternatively, in the Cloudflare Dashboard -> DNS -> Records, add two **Proxied** `CNAME` records — `@` and `*` — both targeting `<TUNNEL_UUID>.cfargotunnel.com`.)*

---

## 3. Configure `cloudflared` Locally

Copy the repository template to `~/.cloudflared/config.yml` and fill in your `<TUNNEL_UUID>` and `<USERNAME>`:

```bash
cp docker/cloudflared/config.example.yml ~/.cloudflared/config.yml
```

Validate the ingress rules before starting:

```bash
cloudflared tunnel ingress validate
```

---

## 4. Start Local Services with HTTPS Tunnel Mode

1. **Backend (`backend/`)**: Ensure `.env` includes:
   ```dotenv
   TRUSTED_PROXIES=*
   SANCTUM_STATEFUL_DOMAINS=localhost:5173,127.0.0.1:5173,*.lvh.me:5173,*.ngititap.localhost:5173,ngititap.live,*.ngititap.live
   ```
   Start Laravel:
   ```bash
   cd backend && php artisan serve --port=8000
   ```

2. **Frontend (`frontend/`)**: Enable HTTPS HMR (`clientPort: 443`) so Vite HMR connects over `wss://` through Cloudflare without breaking plain `localhost:5173`:
   ```bash
   cd frontend && VITE_TUNNEL_HTTPS=true npm run dev
   ```

3. **Cloudflare Tunnel**:
   ```bash
   cloudflared tunnel run ngititap-dev
   ```

4. **Verify**:
   - `https://smilecare.ngititap.live` -> SmileCare Dental Studio (Zone 1 landing)
   - `https://brighttooth.ngititap.live` -> BrightTooth Family & Braces (Zone 1 landing)
   - `https://nonexistent.ngititap.live` -> Clean 404 **Clinic Not Found** page

---

## 5. Provision a New Clinic (Zero Manual DNS Steps)

Because `*.ngititap.live` already resolves through the wildcard CNAME, provisioning a new clinic activates its subdomain immediately:

```bash
cd backend
php artisan clinic:provision makati-smiles "Makati Smiles Dental Clinic" \
  --owner-email="dr.lim@makatismiles.test" \
  --owner-password="Password123!" \
  --owner-name="Dr. Andrea Lim, DMD" \
  --owner-phone="09171234567"
```

Validation rules enforced automatically:
- **RFC 1035 DNS label**: lowercase letters, digits, internal hyphens, 1–63 characters (`/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/`).
- **Reserved labels blocked**: `www`, `api`, `app`, `admin`, `ngititap`, `mail`, `dev`, `staging`, `status`, `docs`, `support`, `billing`.
- **Single RLS-safe transaction**: Creates `clinics`, owner `users`, `clinic_memberships` (`owner`), default `clinic_landing_configs`, and an immutable `audit_logs` entry.

Open `https://makati-smiles.ngititap.live` immediately after running the command.

---

## 6. Optional: Restrict Dev Tunnel Access with Cloudflare Access (Zero Trust)

To prevent unauthenticated public visitors from reaching your local dev machine:

1. In Cloudflare Zero Trust -> **Access -> Applications -> Add an application (Self-hosted)**.
2. Set the application domain to `*.ngititap.live` (and optionally `ngititap.live`).
3. Add an **Allow** policy restricted to your team's email addresses or domain.
4. Keep `CF-Connecting-IP` and `X-Forwarded-Proto` enabled (Cloudflare default) so RA 10173 consent IP logging and rate limiting continue recording the real client IP.
