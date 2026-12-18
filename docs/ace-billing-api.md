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

List routes take `?limit=&offset=` for paging. Invoice bodies match the in-app form: `{ customerId, lines: [{ description, quantity, unitPrice }], txnDate?, dueDate?, poNumber?, notes? }`.
Payroll, bill and expense writes are not in this first version.
