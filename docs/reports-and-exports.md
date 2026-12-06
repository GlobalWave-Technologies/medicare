# Reports and secure exports (Phase 19I)

OsagyefoCare has four reports. Three are operational, for Administrators and Records Officers; one is
clinical, for Medical Officers only. Every report and every download is produced by the server for a
signed-in staff member, from the server's own permission checks; hiding a button never grants or
removes access.

| Report | Administrator | Records Officer | Medical Officer | Contents |
| --- | --- | --- | --- | --- |
| Management report | Yes | Yes | No | Aggregate counts only |
| Patient register | Yes | Yes | No | Patient identity and admission status |
| Admissions and discharges | Yes | Yes | No | One row per admission, no clinical content |
| Clinical report | No | No | Yes | Finalized clinical records |

Administrators never gain clinical access through a report. Medical Officers export only finalized
records that they can already read on screen (every Medical Officer can read every clinical record;
drafts and voided records are never exported).

## Where staff find them

- **Administrators and Records Officers:** **Reports** has three tabs: **Patient register**,
  **Admissions and discharges** and **Management report**. The first two keep the earlier summary
  figures and charts at the top and add the detailed register below, with its own filters, pages and
  downloads.
- **Medical Officers:** **Reports** shows **Clinical activity** (the **Finalized clinical records**
  list, a summary of finalized records with a CSV download). Individual clinical PDFs are exported from
  the patient's medical record: **Export PDF** on a finalized record, **Export admission report** on an
  admission's record, and **Export clinical history** (a chosen period) on the patient's clinical history.
- **Narrow screens:** register tables scroll sideways inside their own focusable region (the page
  never does). Names wrap only between words; patient, admission and record numbers wrap only after a
  hyphen and copy as one unbroken number.

## Periods, time and dates

Periods are Last 7 days, Last 30 days, This month, Last 90 days or Custom dates (at most 366 days).
Ghana keeps Greenwich Mean Time all year, so a Ghana calendar date is the UTC date: timestamps are
stored in UTC as before and shown as **Ghana time (GMT)** on screen, in PDFs and in CSVs. Ages are
worked out on the date the report is generated (in the clinical activity summary, on the date of the
record): completed years; under one year, completed months; under one month, days.

## Exported fields

### Management report (PDF and CSV)

Unchanged in meaning from Phase 19H, now with draft and finalized records counted separately and a
"How these figures are counted" section.

- **PDF:** masthead (OsagyefoCare Infirmary Records, Kwame Nkrumah Hall Infirmary logo, title, period,
  generation time), the aggregate-data notice, patient activity (patients registered, admissions,
  discharges, clinical records written with finalized and draft counts, currently admitted), patient
  sex (registrations and admissions, Male, Female, Not recorded, shares), the ten most common
  complaints (then other listed complaints, older free-text complaints and the total), the admissions
  and discharges chart (up to 31 periods) and table, and how each figure is counted.
- **CSV:** one table, columns **Section, Item, Value, Percentage**. Sections: Report (title, system,
  period start and end as Ghana dates, grouping, generation time, contents, and a note when the
  period is empty), Patient activity (including "Clinical records written - finalized" and
  "- drafts"), Patient sex - patients registered, Patient sex - admissions, Complaints, the three Trend
  sections, and Definitions.

### Patient register

- **PDF (portrait):** summary tiles (patients listed, Male, Female, Sex not recorded, currently
  admitted) and a table of **Patient number, Full name, Sex, Date of birth, Age, Registered,
  Admission status** (Currently admitted, Not admitted or Archived).
- **CSV:** opening rows (the confidentiality notice, the report name, the registration period, the
  filters, the generation time and the number of patients), a blank row, then one table with
  **Patient number, Full name, Sex, Date of birth, Age (on the generation date), Registered (Ghana
  date), Admission status**.
- **Filters:** registration period, sex (including Not recorded), admission status, and a name or
  patient-number search. Complaints, diagnoses, clinical notes and medicines are never included.

### Admissions and discharges

- **Shows:** admissions in the period, discharges in the period (whenever the patient was admitted),
  or every patient currently admitted (the period does not apply). Filters: status (for admissions in
  the period), sex, room and a name, patient-number or admission-number search.
- **PDF (landscape):** tiles (admissions in the period, discharges in the period, currently admitted
  when generated, admissions listed, patients listed) and a table of **Admission number, Patient
  number, Patient name, Sex, Room, Admitted (GMT), Discharged (GMT), Length of stay, Status**.
- **CSV:** opening rows (notice, report, what is shown, filters, generation time and the same counts)
  then **Admission number, Patient number, Patient name, Sex, Room, Admitted (GMT), Discharged (GMT),
  Length of stay, Length of stay (hours), Status**.
- Each admission is its own row: a readmission is a new admission of the same patient, never a new
  registration, and "patients listed" counts each patient once. Length of stay runs from admission to
  discharge (or to the generation time, marked "so far") to the minute: "45 min", "6 h 20 min",
  "3 days 4 h"; the CSV also gives hours to one decimal. Room is the room at discharge or the current
  room. **Discharge notes are clinical and are never included.**

### Clinical report (Medical Officers, PDF)

One finalized record, all finalized records of one admission, or a patient's finalized records written
in a chosen period (at most one year and 100 records). The PDF is portrait, with the clinical notice
at the top and the patient number in every page footer. It contains, exactly as stored:

- **Patient:** full name, patient number, sex, date of birth, age.
- **Admission** (each admission separated): admission number, admitted, room, status, discharged and
  by whom, discharge notes.
- **Each record:** reference, time written, Medical Officer, time finalized, room; presenting
  complaints (including complaints typed before the complaint list, as written); history summary;
  clinical notes; diagnoses (description, code and notes); treatment plan; medications (**medicine,
  strength, dose, route, frequency, duration, instructions**); follow-up; and the **amendments**
  (time, author, reason, content) after the original content.

Nothing is generated or inferred: a field that was not recorded says "Not recorded".

### Clinical activity summary (Medical Officers, CSV)

Finalized records written in the period, everyone's or the Medical Officer's own, with an optional
patient or record search. Opening rows: the confidentiality and clinical notices, the report, the
period, whose records, the search (if any), the generation time, the number of records and what the
file contains. Then **Record reference, Written (GMT), Finalized (GMT), Patient number, Patient name,
Sex, Age at record, Admission number, Medical Officer, Presenting complaints, Diagnoses, Medicines
prescribed, Amendments** (a count). Clinical notes, history, treatment plans, medication instructions
and discharge notes are never in this file.

## File names

| Download | File name |
| --- | --- |
| Management report | `osagyefocare-management-report-2026-11.pdf` (a whole calendar month) or `…-2026-11-03-to-2026-11-09.csv` |
| Patient register | `osagyefocare-patient-register-<period>.pdf/.csv` |
| Admissions and discharges | `osagyefocare-admissions-<period>.pdf/.csv` |
| Clinical activity | `osagyefocare-clinical-activity-<period>.csv` |
| One clinical record | `osagyefocare-clinical-record-<record reference>.pdf` |
| An admission's records | `osagyefocare-clinical-admission-<admission number>.pdf` |
| A patient's history | `osagyefocare-clinical-history-<period>.pdf` |

Clinical file names never contain a patient's name or a diagnosis.

## Confidentiality

- Every patient-identifiable PDF has a **CONFIDENTIAL — AUTHORIZED HOSPITAL STAFF ONLY** badge and
  notice on the first page, "CONFIDENTIAL" in the running header and the notice in every footer.
  Every such CSV starts with the same notice.
- Clinical reports also say **Contains confidential patient medical information. Handle in accordance
  with infirmary confidentiality and data protection policies.**
- The management report keeps its aggregate-data notice and "AGGREGATE DATA" badge.

## PDF design and fonts

A4 portrait (landscape for the admissions register), the OsagyefoCare identity and the Kwame Nkrumah
Hall Infirmary logo (the client's own logo, `server/assets/report-logo.png`), the report title,
period and generation time, summary tiles, orange section headings, tables whose header repeats on
every page (a long cell continues on the next page rather than being cut), page numbers ("Page X of
Y"), and headings that never end a page alone.

Text uses **Noto Sans** (regular and bold), falling back to **DejaVu Sans** for the few symbols Noto
Sans lacks (arrows, ≤ and ≥). Both are embedded as subsets, so names such as Ɛfua, Kɔfi, Ɖzidzɔ or
Ŋkansah and notes such as "BP ≥ 140 → review" print exactly as recorded, and the text can be searched
and copied. Characters neither font has (for example Chinese or Arabic script) print as a replacement
mark (�), never as a misleading letter. The fonts and their licences (SIL Open Font License for Noto
Sans; the Bitstream Vera/Arev licence for DejaVu Sans) are in `server/assets/fonts/`.

## CSV safety

UTF-8 with a byte-order mark and Windows line endings, so Excel shows accented and Ghanaian letters
correctly. Fields containing commas, quotation marks or line breaks are quoted (quotes doubled), and a
cell that would start a spreadsheet formula (`=`, `+`, `-`, `@`, tab or carriage return) is prefixed
with `'`. Nothing is truncated.

## Limits

| Download | Most rows |
| --- | --- |
| Patient register, admissions (CSV) | 5,000 |
| Patient register, admissions (PDF) | 2,000 (about 45 pages) |
| Clinical activity (CSV) | 2,000 |
| Clinical history (PDF) | 100 records |

A larger result is **refused with its size** (`422 REPORT_TOO_LARGE` with `{ rows, limit }`), never
shortened; the screen says how many rows the report has and asks for narrower filters (or the CSV,
for a PDF). The screen also warns before a request when the total is already known to be too large.
Periods are at most 366 days; on-screen lists show 25 rows per page.

## Audit

Each generated file is recorded once, after it was produced and before it is sent, as its own action:
`MANAGEMENT_REPORT_EXPORTED`, `PATIENT_REGISTER_EXPORTED`, `ADMISSIONS_REPORT_EXPORTED`,
`CLINICAL_REPORT_EXPORTED` or `CLINICAL_ACTIVITY_EXPORTED`. The record holds the staff member, the
time, and metadata limited (also by a database check) to the format, the number of rows, the period
dates, the clinical scope (record, admission or history) and the **names** of filters used (never
their values: a search may be a patient's name). Register exports use the `REPORT` entity type with a
new identifier per file; clinical exports point at the record, admission or patient, as viewing them
already does. A refused export by a signed-in staff member is recorded as `REPORT_EXPORT_DENIED` with
the report type and format only. Viewing reports on screen is not audited (as before).

Staff Activity (category **Reports**) shows plain sentences: "Exported a management report",
"Exported a patient register report", "Exported an admissions report", "Exported a clinical report",
"Exported a clinical activity summary" and "Was refused a report export". It never shows the period,
filters, patients or contents. "Exported" means the server produced the file for that person, not
that it was opened or saved.

## Security

- Every report request is authenticated, refused for temporary-password accounts
  (`403 PASSWORD_CHANGE_REQUIRED`), and re-checked against the account's current role inside the
  database transaction. Filters are validated strictly (`400 VALIDATION_ERROR`).
- Record, admission and patient identifiers in clinical export URLs are checked like any clinical read:
  Administrators and Records Officers are refused for every identifier; a draft or voided record is
  refused (`409 RECORD_NOT_FINALIZED`).
- Reports and files are sent with `Cache-Control: no-store` and `Pragma: no-cache`, never stored on the
  server, never given a public URL, and never cached by the service worker (it never caches API
  responses). Request logs hold no URLs, query strings, names or report contents.

## Performance

Measured on a disposable database with 60,000 patients, 40,000 admissions, 40,000 clinical records and
76,000 complaints, using the production database client (3-second statement timeout):

- The Phase 19H management report for a whole year took 2.1–3.7 s, most of it one statement that
  matched every complaint by name. Complaints linked to the catalog are now counted by their link and
  only older typed complaints are matched by name, and records with complaints are counted in the same
  pass: a year now takes 1.3–1.6 s, and no single statement exceeds about 0.4 s. The 3-second timeout
  is unchanged.
- A new index, `Encounter_occurredAt_idx`, serves period queries over all clinical records as the
  history grows.
- Register pages take 25–330 ms; a full 5,000-row export query about 0.5–0.9 s.
- PDF generation was profiled and made 2–3 times faster (each string is shaped once, standard
  compression level); a 2,000-row PDF takes about a second on a busy machine.
- The reports screens load as a separate file only when opened, and React is in its own cached file,
  so the app's main file is about 296 kB (the 500 kB build warning is gone).

## Deploying (migrations and grants)

1. Back up the database.
2. Run `prisma migrate deploy`: two additive migrations.
   - `20261125090000_report_export_audit`: new audit actions and the `REPORT` entity type, and the
     audit metadata allowlist extended for export metadata. Existing audit rows stay valid.
   - `20261125090100_report_indexes`: `Encounter_occurredAt_idx`. It briefly blocks writes to
     clinical records while it builds; on a large table run it out of hours.
3. **No runtime grant changes**: no table was added, and the runtime role already inserts audit
   events. Re-running `server/ops/runtime-grants.sql` is harmless but not required for this release.
   `restore-check.sql` is unchanged.
4. Deploy the server **with its `server/assets` folder** (fonts and the report logo); the PDF writer
   reads them at run time. Deploy the client at the same time.

Rolling back needs a database restore (enum values cannot be removed).

## Acceptance checklist

See the Phase 19I rows in [release-acceptance-checklist.md](release-acceptance-checklist.md).
