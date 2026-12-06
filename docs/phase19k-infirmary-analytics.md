# Phase 19K — Infirmary branding and complaint analytics

Review date: 6 December 2026. Implemented on the existing local `main` branch. No commit, push or deployment was performed. Production records were not accessed or modified. No migration, dependency, permission-grant, cookie, API-path or service-worker identity changes were introduced.

## Implementation

OsagyefoCare remains the product name. Facility-facing text now uses **Infirmary Records** across authentication, navigation, patient/admission screens, notifications, offline and installation messages, browser title, manifest, PDF/CSV exports and documentation. The official logo, theme and PWA identity are unchanged. Internal migration names and configuration identifiers remain intact.

The Overview opens with **Presenting Complaints** and **Last 30 days**. It shows complaint occurrences, distinct records containing complaints, the leading category with tie information, and ten ranked horizontal bars with counts and percentages. Long names wrap, numeric values remain readable, and colors use existing light/dark tokens. A semantic list exposes every displayed label, count and percentage without relying on color or hover.

**Admissions & Discharges** remains an alternative view, with its existing chart, keyboard inspection and data table. Admission/workload cards and recent-stay functionality remain. Switching charts reuses the current response; it makes no extra reporting request.

Filters support 7, 30 and 90 days and inclusive custom dates up to 366 days. Dates are Ghana/GMT calendar dates, represented by the existing UTC API contract. Loading, empty, retry and stale-refresh states remain. A failed change of reporting period cannot display old complaint figures under the new period.

## Branding examples

| Before | After |
| --- | --- |
| OsagyefoCare – Hospital Records | OsagyefoCare – Infirmary Records |
| Authorized hospital staff only. | Authorized infirmary staff only. |
| Patients in hospital now | Patients in the infirmary now |
| Monitor hospital operations and current workload. | Monitor infirmary operations and current workload. |
| Hospital records are never stored on the device for offline use. | Infirmary records are never stored on the device for offline use. |
| OsagyefoCare Hospital Records in PDF headers/footers and CSV system labels | OsagyefoCare Infirmary Records |

## Aggregation and authorization

The dashboard calls the same `complaintCounts` aggregation as the management report. It executes one complaint aggregation query, including the distinct-record count; management-only clinical-record totals are queried only by management reports.

- Records are selected by `occurredAt` within the half-open `[from, to)` range. Draft and finalized records are included; voided records are excluded.
- Each complaint entry contributes an occurrence. Several complaints on one record contribute several occurrences but only one to the distinct-record total.
- Linked complaints use catalog names, including inactive entries. Historical unlinked text matches catalog names using the existing case/whitespace normalization. Unmatched text contributes only to the grouped historical count; its contents never leave the aggregation.
- The dashboard ranks catalog categories and the unmatched historical group together. Its top-ten caption identifies truncation; percentages always use all occurrences, including categories outside the ten displayed.
- Complaints are explicitly described as recorded presenting complaints, not diagnoses or disease prevalence.
- Existing session revalidation and role-specific dashboard permissions remain. Aggregate complaint access additionally requires existing `REPORT_OPERATIONAL_VIEW` or `CLINICAL_RECORD_READ`. Admin/Records use their existing aggregate-report access; Medical Officers use their existing clinical-read access. No permission grants changed, and Medical Officers still cannot access the management-report endpoint.
- The aggregate response contains no patient identifiers, patient names, record identifiers, notes, diagnoses or historical descriptions. Responses remain `no-store`; service-worker API exclusions are unchanged.

## Screenshots and PDF

These are local review artifacts from the production build using an isolated database with **10,000 synthetic clinical records**, not mocked dashboard responses. They are in the existing ignored `.release-*` scratch convention and are not proposed source assets.

| Viewport | Light | Dark |
| --- | --- | --- |
| Desktop, 1440 px | [Screenshot](../.release-phase19k/dashboard-light-1440.png) | [Screenshot](../.release-phase19k/dashboard-dark-1440.png) |
| Tablet, 768 px | [Screenshot](../.release-phase19k/dashboard-light-768.png) | [Screenshot](../.release-phase19k/dashboard-dark-768.png) |
| Mobile, 390 px | [Screenshot](../.release-phase19k/dashboard-light-390.png) | [Screenshot](../.release-phase19k/dashboard-dark-390.png) |

[Synthetic management PDF](../.release-phase19k/management-synthetic.pdf). All three pages were rendered with Poppler and visually inspected for branding, wrapping and clipping.

## Verification

Final automated results are recorded below after the remaining checks complete.

Browser automation used headless Microsoft Edge against the production build and the isolated PostgreSQL database. It verified the default view, 7/30/90-day requests, exact reconciliation with management reports, the alternative admissions view, custom empty periods, all six viewport/theme combinations without horizontal overflow, production worker registration, absence of API responses in Cache Storage, and replacement of the workspace with the offline state. No browser page errors were recorded. The screenshots and PDF renderings were also inspected visually.

Regression coverage includes multiple complaints per record, historical matching and unmatched-text privacy, inactive catalog categories, drafts/finalized/voided inclusion, zero periods, authorization/session rejection, date boundaries, client payload validation, retry/abort handling, top-ten denominators and existing PWA update protections. A pre-existing lazy-import race in a report-navigation test was fixed by waiting for the import before asserting the screen.

## Performance

The final browser run sampled five authenticated dashboard requests per period on 10,000 synthetic records: 7 days **45–61 ms**, 30 days **52–84 ms**, and 90 days **88–132 ms**. These are local end-to-end request timings, not production benchmarks or concurrent-load tests. The chart renders at most ten bars regardless of record volume. Existing reporting indexes are reused; no migration was needed. The existing one-minute refresh pauses while the tab is hidden. See [machine-readable browser results](../.release-phase19k/browser-results.json).

## Limitations and release checks

No physical-device, Safari, assistive-technology, operating-system installation or installed-Phase-19J-to-19K upgrade walkthrough was performed. Existing automated installation/update tests and production-worker/offline browser checks provide coverage, but the infirmary should still perform those device acceptance steps. Performance should be measured on staging with representative data volume and concurrency. Counts can change between separate dashboard and management requests if clinical records are edited between them; the aggregation rules are identical.

## Recommended deployment procedure

1. Review the diff and this evidence; run the normal staging/release checks. No schema migration is required for Phase 19K.
2. Deploy/restart the backend first so `/api/v1/dashboard` returns complaint aggregates and accepts the expanded range. Existing clients remain compatible with the added response field.
3. Publish the client production build using the existing atomic asset-release procedure. Preserve previous hashed assets and the Phase 19J service-worker/update protections; do not rename the manifest identity or force-clear installed applications.
4. In staging, reconcile dashboard and management counts for the same period, test all three staff roles, download a PDF/CSV, and check 7/30/90/custom periods and an empty period.
5. On the infirmary's installed devices, check light/dark layouts, installation branding, offline protection, and the normal update prompt while both an idle screen and an unsaved clinical form are open.
6. Monitor API latency and errors after release. If rollback is needed, restore the previous client/backend artifacts together using the existing runbook; no data rollback is introduced by this change.

## Files changed

78 source, test and documentation files changed or added. Review artifacts and test logs are excluded from this inventory.

- `README.md`
- `client/index.html`
- `client/public/manifest.webmanifest`
- `client/src/api/dashboard.ts`
- `client/src/api/patients.ts`
- `client/src/app/App.tsx`
- `client/src/components/branding/BrandMarks.tsx`
- `client/src/features/auth/AuthLayout.tsx`
- `client/src/features/auth/Login.tsx`
- `client/src/features/auth/sign-in-messages.ts`
- `client/src/features/dashboard/ComplaintChart.tsx`
- `client/src/features/dashboard/Overview.tsx`
- `client/src/features/dashboard/dashboard-utils.ts`
- `client/src/features/dashboard/dashboard.css`
- `client/src/features/patients/Patients.tsx`
- `client/src/features/patients/constants.ts`
- `client/src/features/report-registers/RegisterSections.tsx`
- `client/src/features/reports/ManagementReportView.tsx`
- `client/src/features/reports/Reports.tsx`
- `client/src/features/staff/AddStaffDialog.tsx`
- `client/src/features/staff/StaffActions.tsx`
- `client/src/features/staff/staff-utils.ts`
- `client/src/main.tsx`
- `client/src/pwa/PwaUi.tsx`
- `client/src/pwa/connectivity.ts`
- `client/src/pwa/install.ts`
- `client/tests/auth-polish.test.tsx`
- `client/tests/dashboard-ui.test.tsx`
- `client/tests/dashboard-utils.test.ts`
- `client/tests/detailed-reports.test.tsx`
- `client/tests/notification-app.test.tsx`
- `client/tests/product-stabilization.test.tsx`
- `client/tests/pwa.test.tsx`
- `client/tests/report-api.test.ts`
- `client/tests/report-fixtures.ts`
- `client/tests/reports-app.test.tsx`
- `client/tests/service-worker.test.ts`
- `client/tests/staff-utils.test.ts`
- `client/tests/ui-consistency.test.tsx`
- `docs/admissions-discharge.md`
- `docs/architecture.md`
- `docs/branding-dark-mode.md`
- `docs/clinical-records-api.md`
- `docs/dashboard-reports-api.md`
- `docs/data-model.md`
- `docs/final-product-ui-ux-review.md`
- `docs/final-release-acceptance.md`
- `docs/final-ui-ux-audit.md`
- `docs/final-ui-ux-review.md`
- `docs/first-login-security.md`
- `docs/frontend-appointment-integration.md`
- `docs/frontend-dashboard-reports.md`
- `docs/frontend-notification-integration.md`
- `docs/frontend-staff-administration.md`
- `docs/idempotency.md`
- `docs/medication-catalog-prescribing.md`
- `docs/phase19k-infirmary-analytics.md`
- `docs/product-ui-ux-audit.md`
- `docs/production-security-hardening.md`
- `docs/pwa-installation.md`
- `docs/release-acceptance-checklist.md`
- `docs/release-operations.md`
- `docs/release-readiness-report.md`
- `docs/reports-and-exports.md`
- `docs/staff-activity-monitoring.md`
- `docs/staff-release-guide.md`
- `server/src/modules/reports/pdf/document.ts`
- `server/src/modules/reports/report.csv.ts`
- `server/src/modules/reports/report.format.ts`
- `server/src/modules/reports/report.management.ts`
- `server/src/modules/reports/report.pdf.ts`
- `server/src/modules/reports/report.render.ts`
- `server/src/modules/reports/report.service.ts`
- `server/src/modules/reports/report.validation.ts`
- `server/tests/management-report.database.test.ts`
- `server/tests/report.database.test.ts`
- `server/tests/report.export.test.ts`
- `server/tests/report.validation.test.ts`
