# Keeping records for 7 to 10 years

**Records & retention** (Administration menu, owners and administrators) is where this is managed.

## What it guarantees

- **A retention period of 7, 8, 9 or 10 years** (default 7). It is the period the organization commits to keep records; it is shown on every archive as "Keep until". The app never deletes records on a timer.
- **The books' change history is append-only.** Every change to an invoice, estimate, bill, expense, payment, customer, vendor, product, transfer, journal entry or account is recorded with who made it and the record before and after. The database itself refuses to edit or remove those rows (a trigger, plus no update or delete permission for the app), the same protection the people-and-access trail already had. A record deleted in the app therefore remains on file, exactly as it was.
- **Archives.** A complete copy of every record (the books, customers and vendors, CRM, orders and shipments, payroll and time records, both change histories) as one gzip file with one JSON line per row, a manifest on the first line, and a SHA-256 checksum recorded in the archive list. The list is itself append-only.

## Where the data lives

The app runs on one Postgres database through `DATABASE_URL`: a cloud database (Supabase) or one on your own machine or server. Nothing else changes between the two. The page says which one is in use, without showing the connection.

A cloud provider's own backups usually cover only recent weeks, so for retention measured in years keep archives as well:

1. **Download an archive** from the page and keep the file somewhere safe on your own computer or a storage you control. Do this at least once a year, and after any year-end close.
2. **Save to cloud storage** puts the archive in a private bucket (`erp-archives`) in your Supabase project. This needs `SUPABASE_SERVICE_ROLE_KEY` on the server, the same key the Files library uses.
3. **Monthly automatic copy.** `.github/workflows/archive-monthly.yml` calls `POST /api/archive/run` on the 1st of each month. It needs the repository secrets `APP_BASE_URL` and `CRON_SECRET` (the same ones the agent runner uses) and `SUPABASE_SERVICE_ROLE_KEY` on the server. It skips an organization that already has an archive from the last 25 days, and refuses to run at all without `CRON_SECRET`.

## Checking a copy

Work out the file's SHA-256 (`shasum -a 256 file` on Mac or Linux, `certutil -hashfile file SHA256` on Windows) and compare it with the checksum in the archive list. A different checksum means the file is not the one that was taken.

## What an archive does not contain

- Account passwords (they are not company records).
- The bytes of files kept in object storage (the Files library). Their names and storage keys are in the archive; the files stay in their bucket, which is never emptied by the app.
- Other organizations' records.

Archives hold personal data (including payroll details). Store them as you would the payroll records themselves.

## Not covered yet

Pay runs, tax returns, time entries and CRM records can still be deleted in the app without a before-snapshot in the change history. The books (invoices, bills, expenses, journal entries and the rest listed above) are covered.
