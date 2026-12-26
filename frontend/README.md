# NgitiTap Frontend (React 19 + TypeScript + Vite PWA)

Multi-tenant, offline-resilient Web PWA for **NgitiTap** implementing the Three-Zone UI:
- **Zone 1 (`/`)**: Customizable public clinic landing page (`ClinicLandingRenderer`) with sanitized hex colors and font tokens.
- **Zone 2 (`/patient/signup`, `/login`)**: Locked system authentication UI (`src/features/system-auth/`) enforcing RA 10173 privacy consent.
- **Zone 3 (`/app/*`)**: Authenticated staff workspace shell and patient portal with tenant-isolated Dexie storage (`ngititap_${clinicId}`).

---

## Development Commands

```bash
# Install dependencies
npm install

# Start Vite dev server (proxies /api to http://127.0.0.1:8000)
npm run dev

# Lint, typecheck, and production PWA build
npm run lint
npx tsc --noEmit
npm run build
```

---

## Automated Tests

### Unit Tests (Vitest + Testing Library)

Covers tenant slug resolution (`?clinic=`, `*.lvh.me`, `*.ngititap.localhost`, `*.ngititap.live`, RFC 1035 limits, reserved subdomains, fallback), hex color & font token sanitization, and Philippine BIR VAT / Non-VAT / RA 9994 & RA 10754 SC/PWD centavo billing math.

```bash
# Single run (CI mode)
npm test

# Interactive watch mode
npm run test:watch
```

### End-to-End Tests (Playwright)

Playwright specs live in `e2e/` and cover:
- `e2e/zone1-branding.spec.ts` — Side-by-side Zone 1 branding (`smilecare` vs `brighttooth`) and 404 "Clinic Not Found" state.
- `e2e/zone2-patient-signup.spec.ts` — Zone 2 locked layout invariance, verified clinic trust badge, RA 10173 consent gate rejection, and successful signup.
- `e2e/zone3-workspace-isolation.spec.ts` — Zone 3 staff login, walk-in patient creation with persistent red `AllergyAlertBanner`, and cross-tenant isolation (`smilecare` vs `brighttooth`).

#### Running E2E Tests Locally

1. Ensure PostgreSQL/Redis/MinIO are running and the backend is migrated, seeded, and serving on `http://127.0.0.1:8000`:
   ```bash
   docker compose up -d
   cd ../backend
   php artisan migrate --database=pgsql_migrations
   php artisan db:seed
   php artisan serve --port=8000
   ```
2. Start the frontend dev server on `http://localhost:5173`:
   ```bash
   cd ../frontend
   npm run dev
   ```
3. Install Playwright's headless Chromium browser once (if not already installed):
   ```bash
   npx playwright install chromium
   ```
4. Run the E2E suite:
   ```bash
   npm run test:e2e
   ```

Optional environment variables:
- `PLAYWRIGHT_BASE_URL` — Override frontend URL (defaults to `http://localhost:5173`).
- `PLAYWRIGHT_CHANNEL` — Use a locally installed browser channel (e.g., `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`) if Google Chrome is already installed on your machine.
