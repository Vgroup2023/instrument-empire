# ACE → Globlexus connector

One file, `globlexus-client.cjs`, for ACE's Node.js backend (Node 18+, no packages). It sends each finished brokerage invoice to
Globlexus, where it becomes an invoice with the importer's address and contacts, and keeps the books right: duties, taxes,
government fees and advances are pass-through (a liability), only the brokerage's own fees are income.

## 1. Set it up (once)

1. In Globlexus open **Settings → API keys**, make a key named "ACE platform" with **Can create and edit**, and copy it.
2. On ACE's server set two environment variables (never in the front end, never in git):
   ```
   GLOBLEXUS_URL=https://globlexus.globlexai.com
   GLOBLEXUS_API_KEY=gx_live_...
   ```
3. Copy `globlexus-client.cjs` into ACE's backend.

## 2. Send an invoice when ACE generates it

ACE's front end is plain JavaScript, so it never talks to Globlexus. It calls ACE's own server as it does today; the server
then calls Globlexus. In the route that handles **Generate invoice** (Express shown; any framework is the same):

```js
const { pushInvoice } = require('./globlexus-client.cjs');

app.post('/api/invoices/:id/generate', async (req, res) => {
  const invoice = await generateInvoice(req.params.id);          // ACE's existing code
  res.json(invoice);                                              // the person is never kept waiting on Globlexus

  pushInvoice(toAceShape(invoice))                                // see the shape in the file's header comment
    .then((r) => markSynced(invoice.id, r.id))                    // keep Globlexus's id in ACE's database
    .catch((e) => markFailed(invoice.id, e.message));             // it will be retried by step 3
});
```

`toAceShape` just renames ACE's own fields to the shape described at the top of `globlexus-client.cjs`
(`number`, `date`, `terms`, `importer`, `entry.lines`, `entry.mpf`, `entry.hmf`, `advances`, `fees`). The amounts come straight
from the screen: duties per entry line, MPF, HMF, additional advances, and the brokerage and other fees ("Our fee").

Sending the same invoice number again **updates** the invoice in Globlexus instead of making a second one, so it is safe to
retry and safe to resend after an edit.

## 3. Catch up after an outage

Globlexus being down must never stop ACE issuing invoices. Add two columns to ACE's invoices table (`globlexus_id`,
`globlexus_synced_at`) and run this every few minutes:

```js
const { syncPending } = require('./globlexus-client.cjs');

setInterval(() => {
  syncPending({
    listUnsynced: async () => (await db.invoices.whereNull('globlexus_synced_at')).map(toAceShape),
    markSynced:   async (inv, r) => db.invoices.markSynced(inv.number, r.id),
    markFailed:   async (inv, e) => console.error('Globlexus sync failed for', inv.number, e.message),
  }).catch(console.error);
}, 5 * 60 * 1000);
```

## 4. The ACE spreadsheet

`fetchAceExport()` returns the Invoice / Date / Importer / Entry / Duties & fees / Brokerage / Total sheet as CSV, built from
the books, so ACE's export and Globlexus always agree.

## What each charge becomes

| ACE | Globlexus kind | Counts as |
|---|---|---|
| Duty on an entry line | `duty` | pass-through (liability) |
| MPF, HMF | `mpf`, `hmf` | pass-through |
| Additional advances, a fee with type "Advance" | `advance` | pass-through |
| Customs brokerage fee, any fee with type "Our fee" | `brokerage_fee` / `other_fee` | income |
| ISF filing fee | `isf_fee` | income |

Pass an explicit `kind` on a fee to override the guess.

## Test it

`node --test integrations/ace/globlexus-client.test.cjs` (uses a local fake server; needs no key).
