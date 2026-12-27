# NgitiTap — UI/UX & Accessibility Optimization Tasks (`tasks-optimization.md`)

Prioritized frontend usability, responsiveness, and WCAG 2.1 AA accessibility backlog derived from the Staff Product Designer & Frontend Accessibility (a11y) Audit across `frontend/src/features/`.

> **Guardrails**:
> - **Zone 2 Uniformity**: Keep `/login`, `/patient/signup`, and `/reset-password` uniform across all clinics (zero `--clinic-primary` overrides).
> - **Dark Mode Fidelity**: All Zone 3 components MUST use Studio Ivory & Cobalt CSS variables (`--hc-card`, `--hc-surface-low`, `--hc-on-surface`, `--hc-on-muted`, `--hc-outline`) rather than hardcoded `bg-white` / `text-slate-900` / `text-slate-500`.
> - **Never auto-commit or push** — stage completed changes (`git add`) only.

---

## P0 — Critical WCAG 2.1 AA Accessibility Fixes

- [x] **A11Y-1: Build Reusable `<AccessibleModal>` (Focus Trap, `Escape` Dismissal, Initial & Return Focus)**
  - **Targets**: All 18 custom `role="dialog"` modals (`ClinicWorkspaceShell.tsx:1395`, `InventoryModals.tsx` [6 modals], `RosterModals.tsx` [2], `ScheduleQueueView.tsx:1916`, `ReportsCommissionsView.tsx:1391,1622`, `ChairsideConsentModal.tsx:218`, `BillingLedgerView.tsx:1201`, `PatientMediaGallery.tsx:497`, `OdontogramChartView.tsx:1313,1461`, `TreatmentPlansPanel.tsx:785`).
  - Wrap modals in a shared `<AccessibleModal>` (or native `<dialog>` with `showModal()`) that traps `Tab`/`Shift+Tab` focus, closes cleanly on `Escape` and backdrop click, locks background scroll, and restores focus to the triggering element on close.
- [x] **A11Y-2: Associate Explicit `<label htmlFor>` Elements with All Walk-In & Quick-Registration Inputs**
  - **Targets**: `frontend/src/features/patients/PatientDirectoryView.tsx:440-470`, `frontend/src/features/workspace/ClinicWorkspaceShell.tsx:1520-1610`
  - Replace placeholder-only `<input placeholder="First Name *">` fields with explicit visible `<label htmlFor="...">` elements and `aria-describedby` inline validation feedback so labels never vanish on input. Also allow optional `phone` in `PatientDirectoryView.tsx` walk-in form (matching the backend nullable `phone` update).
- [x] **A11Y-3: Add Keyboard-Accessible Stage Controls & `aria-live` Announcements to Draggable Queue Cards**
  - **Targets**: `frontend/src/features/schedule/ScheduleQueueView.tsx:1311-1350`, `frontend/src/features/overview/OperationsOverviewView.tsx:685-730`
  - Add a compact keyboard-accessible stage `<select aria-label="Move {patientName} to stage">` (or Prev/Next buttons) on every draggable Kanban card in `ScheduleQueueView.tsx` and announce status changes in an `aria-live="polite"` region so keyboard & screen-reader users can operate the queue board without mouse drag-and-drop.
- [x] **A11Y-4: Add Keyboard-Accessible Legal Name E-Signature Fallback to `ChairsideConsentModal.tsx`**
  - **Targets**: `frontend/src/features/consents/ChairsideConsentModal.tsx:537-545`
  - Pair the HTML5 `<canvas>` signature pad with a "Type legal name to sign" keyboard fallback that renders the typed signature onto the canvas (with `role="img"` + `aria-describedby` instructions) so users unable to use a pointer/touchscreen can still complete digital consent (WCAG 2.1 AA 2.1.1).
- [x] **A11Y-5: Add "Skip to Main Content" Links & `<main id="main-content">` Landmarks**
  - **Targets**: `frontend/src/features/workspace/ClinicWorkspaceShell.tsx`, `frontend/src/features/landing/components/LandingHeader.tsx`
  - Add `<a href="#main-content" className="sr-only focus:not-sr-only ...">Skip to main content</a>` as the first focusable element so keyboard users can bypass the 12-item Admin Sidebar and Zone 1 nav bar immediately (WCAG 2.1 AA 2.4.1).

---

## P1 — Dark Mode Contrast, Skeleton Loaders (CLS) & Touch Targets

- [x] **UX-DARK-1: Replace Hardcoded Light-Mode `bg-white` / `bg-slate-50` / `text-slate-500` Classes in Zone 3 Views**
  - **Targets**: `frontend/src/features/settings/ClinicProfilePanel.tsx:131-265`, `frontend/src/features/patients/PatientDirectoryView.tsx:435-540`, `frontend/src/features/schedule/ScheduleQueueView.tsx:1317-1346,1559`
  - Migrate hardcoded light Tailwind classes (`bg-white`, `bg-slate-50`, `text-slate-900`, `text-slate-500`, `border-slate-200`) inside Zone 3 cards, forms, and Kanban cards to Studio Ivory & Cobalt CSS variables (`var(--hc-card)`, `var(--hc-surface-low)`, `var(--hc-on-surface)`, `var(--hc-on-muted)`, `var(--hc-outline)`) so Dark Mode meets WCAG AA `>= 4.5:1` contrast everywhere.
- [x] **UX-CLS-1: Replace Single-Line Text Loading Strings with Geometry-Matched Skeleton Loaders (`aria-busy`)**
  - **Targets**: `PatientDirectoryView.tsx:534`, `ScheduleQueueView.tsx:1559`, `PatientPortalView.tsx:84`, `PostProcedureCareTab.tsx:88`, `TreatmentHistoryTab.tsx:46`, `XraysFilesTab.tsx:136`, `NotificationsBell.tsx:195`, `ReportsCommissionsView.tsx:1670`
  - Replace plain `<p>Loading…</p>` text with height-matched pulsing skeleton placeholders (`role="status" aria-busy="true" aria-label="Loading ..."`) to eliminate Cumulative Layout Shift (CLS) on data arrival.
- [x] **UX-TOUCH-1: Enforce Minimum `44×44px` Touch Targets on Modal Close & Mobile Action Buttons**
  - **Targets**: `ClinicWorkspaceShell.tsx:1408` (`p-1` close button = `24×24px`), `InventoryModals.tsx`, `ScheduleQueueView.tsx`, `RosterModals.tsx`
  - Upgrade modal close icon buttons and mobile action controls to `min-h-[44px] min-w-[44px]` (or `h-10 w-10` on desktop, `h-11 w-11` on touch viewports) with visible `focus-visible:ring-2` outlines.
- [x] **UX-EMPTY-1: Add Actionable Empty-State Cards with Primary CTAs Across Filtered Views**
  - **Targets**: `PatientDirectoryView.tsx`, `ScheduleQueueView.tsx`, `InventoryLabView.tsx`, `ReportsCommissionsView.tsx`
  - Ensure zero-state views (e.g., no matching patients, no appointments for selected dentist, no HMO claims) display a clean icon + explanation + one-click recovery CTA (e.g., `Clear Filters` or `+ Register Walk-In Patient`).
