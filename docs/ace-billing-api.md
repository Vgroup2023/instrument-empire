# Billing API for the ACE platform

Globlexus is the ledger; ACE reads and writes it over HTTPS with an API key.

**Make a key:** `POST /api/api-keys` while signed in as an owner or administrator, body `{ "name": "ACE", "scopes": ["billing:write"] }`.
The key (`gx_live_...`) is in that response only. `GET /api/api-keys` lists keys, `DELETE /api/api-keys/{id}` revokes one.
Scopes: `billing:read`, `billing:write` (write includes read). Each key belongs to one organization.

**Call it:** `Authorization: Bearer gx_live_...` on `https://<host>/api/v1/billing/...`. 120 calls a minute per key.

| Path | Methods | Needs |
|---|---|---|
| `/overview` | GET | read |
| `/aging` | GET (receivable and payable) | read |
| `/invoices`, `/invoices/{id}` | GET, POST, PATCH, DELETE | read / write |
| `/customers`, `/customers/{id}` | GET, POST, PATCH | read / write |
| `/estimates`, `/estimates/{id}` | GET (POST on the list) | read / write |
| `/bills`, `/expenses`, `/accounts` | GET | read |
| `/export/invoices` | GET (CSV) | read |

List routes take `?limit=&offset=` for paging. Plain invoice bodies: `{ customerId, lines: [{ itemId, description, quantity, unitPrice }], txnDate?, dueDate?, poNumber?, entryNumber?, externalRef?, paymentTerms?, notes? }`.
A line's `itemId` is a catalog item; the item decides which account the line posts to. For brokerage billing use the customs call below, which picks the items for you.
Payroll, bill and expense writes are not in this version.

## Customs brokerage invoices (ACE)

`POST /api/v1/billing/customs-invoices` (write key). One call makes or updates an invoice and its importer:

```json
{
  "importer": { "displayName": "Meridian Apparel Co.", "externalRef": "ACE-IMP-77", "email": "ap@meridian.example",
                "contactName": "Dana Lee", "contactTitle": "Logistics", "contactPhone": "+1 555 0100",
                "billAddr": { "Line1": "9 Fashion Ave", "City": "New York", "Region": "NY", "Postal": "10018", "Country": "USA" },
                "shipAddr": { "Line1": "Dock 4", "City": "Elizabeth", "Region": "NJ" },
                "taxId": "12-3456789", "importerNumber": "IOR-1" },
  "invoiceNumber": "INV-1042313", "entryNumber": "S4R-1042313-6",
  "invoiceDate": "2026-12-19", "terms": "Net 15", "note": "optional",
  "charges": [
    { "description": "Line 001 — 6109.10.0012 Men's knit cotton T-shirts", "kind": "duty", "amount": 1.36 },
    { "description": "Merchandise Processing Fee (MPF, class 499)", "kind": "mpf", "amount": 34.58 },
    { "description": "Harbor Maintenance Fee (HMF, class 501)", "kind": "hmf", "amount": 0.01 },
    { "description": "Customs brokerage fee — entry summary", "kind": "brokerage_fee", "amount": 125 }
  ]
}
```

- **Charge kinds.** Pass-through (not income): `duty`, `mpf`, `hmf`, `government_fee`, `advance`. These post to the liability account "Customs duties & fees clearing". The brokerage's own fees (income): `brokerage_fee`, `isf_fee`, `other_fee`. A charge may send `passThrough: true/false` instead of a kind.
- **ACE's invoice number** is kept on the invoice as its reference (`ExternalRef`). Sending the same `invoiceNumber` again updates that invoice (HTTP 200) instead of making a second one (201 on first send). Globlexus still numbers its own invoices (INV-0001...) so its own sequence is never disturbed.
- **The importer** is found by `externalRef`, then by exact name, and made if new. Any customer fields sent are brought up to date. The due date comes from `dueDate`, or from "Net N" in `terms`.
- ACE keeps making its own PDFs; Globlexus stores the record only.

`GET /api/v1/billing/export/ace-invoices` returns the ACE spreadsheet as CSV: Invoice, Date, Importer, Entry, Duties & fees, Brokerage, Total.

Customers (`/customers`) also read and write `ContactName`, `ContactTitle`, `ContactPhone`, `BillAddr`, `ShipAddr`, `TaxId`, `ImporterNumber`, `Notes` and `ExternalRef` (send them as `contactName`, `billAddr` and so on).
