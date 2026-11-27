# Complaint catalog and patient sex (Phase 19H)

Medical Officers now choose a clinical record's presenting complaints from a controlled list, the
**complaint catalog**, instead of typing them. Staff also record each new patient's **Sex**. Both
feed the aggregate management report (see [dashboard and reports](dashboard-reports-api.md#management-report-phase-19h)).
The catalog follows the [medication catalog](medication-catalog-prescribing.md) exactly: the same
rules, roles and screens, with complaint names instead of medicine names.

## What existed before

- Each clinical record already had complaints, stored as rows of `EncounterComplaint` (free text,
  1–200 characters, unique per record, typed into one text box per complaint).
- A database trigger already made complaints permanent once the record is finalized.
- The client had an unused list of the client's complaints (from the previous system) that nothing
  read; it has been removed now that the server holds the catalog.

Nothing that worked was replaced: `EncounterComplaint` stays, gains a link to the catalog, and keeps
its own copy of the name.

## Initial catalog

The client's list, with consistent capitalisation, seeded by the migration (re-running it adds
nothing): Abdominal Pain, Allergic Reaction, Asthmatic Attack, Boils/Rashes/Itches, Burns, Chest Pains,
Chills, Cold/Running Nose, Coughs, Diarrhoea, Earache, Fever, General Body Pain, Headache, Heartburns,
**Lightheadedness** (supplied as "Lightheadness"; same meaning, standard spelling), Menstrual Pain,
Neck Pain, Sore Throat, Stomach Ache, Ulcer, Wounds. No name changed meaning.

## Data model

- **`Complaint`**: `id`, `name` (1–200 characters), `active`, `createdAt`, `updatedAt`. Names are
  stored trimmed with single spaces, are **unique ignoring capitals** (a unique index on
  `lower(name)`: "Headache", "headache", "HEADACHE" and " Headache " are one complaint), and are
  **permanent** (a trigger refuses renaming). Entries are deactivated, never deleted: a foreign key
  refuses deleting a complaint that was ever recorded, and the runtime role has no `DELETE`.
- **`EncounterComplaint`** gains `complaintId` (foreign key to the catalog). A trigger requires every
  new complaint to name a catalog entry and keeps `description` equal to that entry's name: a
  snapshot of the name as recorded, so history reads the same whatever happens to the catalog. The
  existing draft-only trigger still freezes complaints once the record is finalized.
- **`Patient.sex`**: `MALE` or `FEMALE`, nullable. See [Patient sex](#patient-sex).

## Existing complaints (migration approach)

The migration **rewrites no existing row**. Complaints written before the catalog keep their text,
keep `complaintId = NULL`, and stay exactly as recorded; finalized records are untouched.

- **Reading:** they appear on clinical records as before.
- **Drafts:** a draft keeps them through any other edit. If a Medical Officer changes that draft's
  complaints, the form asks them to remove the older typed complaint and choose the matching one
  from the list; nothing is matched or replaced automatically on a clinical record.
- **Reports:** an older typed complaint is counted under a catalog entry only when its text is the
  same name apart from capitals and spacing (for example "FEVER" counts as Fever). Any other typed
  text is counted in one figure, "Recorded as free text before the complaint list", and is never
  listed, because it could describe an individual patient. Nothing is guessed.

## Permissions

| | Administrator | Records Officer | Medical Officer |
| --- | --- | --- | --- |
| Read the catalog (`COMPLAINT_CATALOG_READ`) | Yes | No | Yes |
| Add a complaint (`COMPLAINT_CATALOG_ADD`) | Yes (Complaint Catalog page) | No | Yes (from the clinical record) |
| Deactivate, reactivate; the Complaint Catalog page (`COMPLAINT_CATALOG_MANAGE`) | Yes | No | No |
| Record complaints on clinical records (`CLINICAL_RECORD_CREATE`) | No | No | Yes |

The server checks each permission on the route and again inside the catalog transaction against the
account's current role. A temporary-password account is refused (`403 PASSWORD_CHANGE_REQUIRED`)
until the password is changed. The catalog lists names only and gives no access to clinical records.

## API

| Method and path | Permission | Purpose |
| --- | --- | --- |
| `GET /api/v1/complaints` | `COMPLAINT_CATALOG_READ` | List: `status` (`active` default, `inactive`, `all`), `search`, `page`, `limit` ≤ 100; sorted ignoring capitals |
| `GET /api/v1/complaints/options` | `COMPLAINT_CATALOG_READ` | Every active complaint (`id`, `name`), for the picker; at most 1,000 |
| `POST /api/v1/complaints` | `COMPLAINT_CATALOG_ADD` | Add `{ name }`. `201`; `409 COMPLAINT_ALREADY_EXISTS` (active, any capitals or spacing); `409 COMPLAINT_EXISTS_INACTIVE` (never reactivated by adding) |
| `POST /api/v1/complaints/:id/deactivate` | `COMPLAINT_CATALOG_MANAGE` | Hide from new records. Repeating changes nothing |
| `POST /api/v1/complaints/:id/reactivate` | `COMPLAINT_CATALOG_MANAGE` | Offer again |

All routes require a session and send `Cache-Control: no-store`; changes require the CSRF token. There
is no rename or delete route. A clinical record's complaints are now sent as
`"complaints": [{ "complaintId": "…" }]`; typed descriptions are refused (`400`). A new complaint must be
active (`409 COMPLAINT_INACTIVE`) and exist (`404 COMPLAINT_NOT_FOUND`); one already on a draft may
stay after it is deactivated.

## Screens

- **Clinical record → Complaints (Medical Officer):** chosen complaints appear as chips with a named
  **Remove …** button; below them, **Add a complaint** is a searchable list (an ARIA combobox) that
  ignores capitals and extra spaces, offers active complaints not yet chosen, and works by keyboard
  (arrows, Enter, Escape) and touch. Several complaints can be chosen; the list closes after each
  choice and reopens as you type. Typing alone never records a complaint. On a small screen the list
  is scrolled into view when it opens, clear of the record's pinned footer (the medicine list in the
  same form now does the same).
- **A missing complaint:** when nothing matches, the form says "No complaints match “…”. Check the
  spelling, or add it to the catalog." with **Add “…” to catalog** (it stays after the list closes,
  so it can be reached with Tab). The **Add complaint to catalog** dialog opens over the record, with
  **Complaint name** filled in; **Save complaint** adds it and selects it at once. Notes, diagnoses,
  treatment, medications and other chosen complaints are untouched; only the name is sent.
  - Already in the catalog: "This complaint already exists in the catalog." with **Use …**.
  - Inactive: "This complaint already exists but is inactive. Contact an Administrator to reactivate it."
  - Typed text that matches a complaint already on the record says "Already chosen for this record: …" and offers no add.
- **Name preview (Phase 19I):** while a complaint name is typed (on the record or the Complaint
  Catalog page) the form shows exactly what will be saved. When the name is not capitalised word by
  word like the rest of the list, it offers **Use “…”** with a suggestion; nothing changes unless that
  is chosen. Only words typed entirely in lower case are capitalised: abbreviations and anything with a
  capital, digit or symbol ("UTI", "pH") stay as typed, and short joining words stay lower case.
  Existing catalog names are never renamed.
- **Complaint Catalog (Administrator menu):** add, search, Active / Inactive / All, **Deactivate**
  (with confirmation) and **Reactivate**, exactly as the Medication Catalog.

## Audit and privacy

| Event | Audit action | Metadata |
| --- | --- | --- |
| Complaint added (Administrator or Medical Officer) | `COMPLAINT_CREATED` (entity `COMPLAINT`, actor = who added it) | `{ "source": "API" }` |
| Complaint deactivated / reactivated | `COMPLAINT_DEACTIVATED` / `COMPLAINT_REACTIVATED` | `{ "source": "API" }` |

No complaint name, patient, record, diagnosis or medicine goes into audit metadata or logs. Staff
Activity shows "Added a complaint to the catalog" (category Catalogs) without the name, exactly as
for medicines.

## Patient sex

- **Label and values:** "Sex", Male or Female. Stored as the `PatientSex` enum (`MALE`, `FEMALE`).
- **New registrations:** Sex is required (`400 VALIDATION_ERROR` without it). The registration form
  shows a labelled group of two radio buttons, marked required; a missing choice is marked on the
  field ("Choose Male or Female.") and focus moves to it.
- **Existing patients:** the column is nullable and was left empty by the migration. They show
  **Not recorded**; nothing is guessed from names, titles or other data.
- **Editing:** follows the existing demographic permission (`PATIENT_UPDATE`: Administrators and
  Records Officers). They can record or correct Sex for any patient, but not clear it once recorded.
  Medical Officers register patients (choosing Sex) but do not edit demographics, as before.
- **Where it shows:** the patient record (header and details), the medical record banner and the
  clinical record form's header (admission summaries include it), and the management report as
  Male / Female / Not recorded counts. It is not added to lists or tables where it does not help.

## Deploying

1. Back up, then `npm run prisma:migrate:deploy`: two migrations,
   `20261123090000_complaint_catalog_enums` and `20261123090100_complaint_catalog_patient_sex`.
2. **Re-run `server/ops/runtime-grants.sql`** (as the migration owner): it grants the new `Complaint`
   table `SELECT, INSERT, UPDATE` (no `DELETE`). Without it the API cannot read or add complaints.
3. `server/ops/restore-check.sql` now includes the `Complaint` table.
4. Deploy the server and the client together (the clinical record now sends complaint ids).
5. Ask Records staff to record Sex for current patients as they are next seen; it is never filled in automatically.
