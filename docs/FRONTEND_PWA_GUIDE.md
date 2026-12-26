# Frontend & PWA Architecture Guide

## Tech Stack
- **React 19** + **TypeScript (strict mode)**
- **Vite** + **Tailwind CSS v4**
- **React Router** (`react-router-dom`)
- **TanStack Query** (`@tanstack/react-query`)
- **Dexie.js** (IndexedDB wrapper for tenant-scoped offline cache/outbox)
- **`vite-plugin-pwa`** (Workbox service worker + Web App Manifest)

## Tenant Slug Resolution (`src/lib/tenant.ts`)
1. Explicit query parameter `?clinic=<slug>` (highest priority for instant `localhost:5173` testing without `/etc/hosts` edits; persisted in `sessionStorage` per tab so route navigation keeps the active clinic).
2. Subdomain of `lvh.me`, `ngititap.localhost`, or production domain (e.g., `smilecare.lvh.me` -> `smilecare`).
3. Fallback to `import.meta.env.VITE_DEFAULT_CLINIC_SLUG` (defaults to `smilecare`).

## Strict Three-Zone UI Layout

| Zone | Routes | Directory | Customization Policy |
| :--- | :--- | :--- | :--- |
| **Zone 1** | `/` | `src/features/landing/` | Renders `<ClinicLandingRenderer />`. Applies validated CSS custom properties (`--clinic-primary`, `--clinic-accent`) and safe font tokens only. Never uses `dangerouslySetInnerHTML`. |
| **Zone 2** | `/patient/signup`, `/login` | `src/features/system-auth/` | **Locked System UI**. Ignores clinic theme overrides. Displays only the verified clinic name & badge for trust context. Enforces RA 10173 consent checkbox before registration. |
| **Zone 3** | `/app/*` | `src/features/workspace/` | Protected `<ClinicWorkspaceShell />` with Online/Offline status pill, active clinic & role badge, and Phase-1 MVP navigation tabs. |

## Multi-Tenant PWA & Cache Safety
1. **TanStack Query**: Every query key includes the active tenant slug/ID, e.g., `['clinic', clinicSlug, 'landing']`. On logout or tenant switch, `queryClient.clear()` is called.
2. **Dexie IndexedDB**: Opened strictly per clinic UUID via `getClinicDb(clinicId)` using database name `ngititap_${clinicId}`. Never share a single global Dexie database across clinics.
3. **Service Worker (`vite.config.ts`)**:
   - Precache only static application shell assets (JS, CSS, HTML, icons).
   - **Never** cache `/api/v1/*` authenticated or clinical endpoints in Workbox runtime caching (`NetworkOnly` for `/api/v1/`).
   - Public landing config caching is handled server-side in Redis (`clinic:{id}:landing`) and in memory via tenant-keyed TanStack Query.
