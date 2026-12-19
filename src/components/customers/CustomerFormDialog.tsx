'use client';

import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Label, Input, Select } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import type { Customer, Address } from '@/lib/accounting/customers';
import type { Currency } from '@/lib/quickbooks/currencies';

export function CustomerFormDialog({
  open,
  onClose,
  customer,
  currencies,
  homeCurrency,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  customer?: Customer;
  currencies: Currency[];
  homeCurrency: Currency | null;
  onSaved: () => void;
}) {
  const { notify } = useToast();
  const isEdit = Boolean(customer);

  const [displayName, setDisplayName] = useState(customer?.DisplayName ?? '');
  const [companyName, setCompanyName] = useState(customer?.CompanyName ?? '');
  const [email, setEmail] = useState(customer?.PrimaryEmailAddr?.Address ?? '');
  const [phone, setPhone] = useState(customer?.PrimaryPhone?.FreeFormNumber ?? '');
  const [currencyCode, setCurrencyCode] = useState(customer?.CurrencyRef?.value ?? homeCurrency?.code ?? '');
  const [contactName, setContactName] = useState(customer?.ContactName ?? '');
  const [contactTitle, setContactTitle] = useState(customer?.ContactTitle ?? '');
  const [contactPhone, setContactPhone] = useState(customer?.ContactPhone ?? '');
  const [bill, setBill] = useState<Address>(customer?.BillAddr ?? {});
  const [ship, setShip] = useState<Address>(customer?.ShipAddr ?? {});
  const [taxId, setTaxId] = useState(customer?.TaxId ?? '');
  const [importerNumber, setImporterNumber] = useState(customer?.ImporterNumber ?? '');
  const [notes, setNotes] = useState(customer?.Notes ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Only companies with multi-currency enabled have more than one option here.
  const showCurrencyPicker = currencies.length > 1;

  // Empty strings are sent on purpose: on an edit they clear a field, on a new customer they are stored as empty.
  const extras = {
    contactName,
    contactTitle,
    contactPhone,
    billAddr: bill,
    shipAddr: ship,
    taxId,
    importerNumber,
    notes,
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(isEdit ? `/api/customers/${customer!.Id}` : '/api/customers', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isEdit
            ? {
                syncToken: customer!.SyncToken,
                displayName,
                companyName: companyName || undefined,
                email: email || undefined,
                phone: phone || undefined,
                ...extras,
              }
            : {
                displayName,
                companyName: companyName || undefined,
                email: email || undefined,
                phone: phone || undefined,
                currencyCode: showCurrencyPicker ? currencyCode || undefined : undefined,
                ...extras,
              },
        ),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to save customer.');
      }
      notify(isEdit ? 'Customer updated.' : 'Customer added.');
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? 'Edit customer' : 'Add a customer'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <Label htmlFor="displayName">Name</Label>
          <Input id="displayName" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
        </div>
        <div>
          <Label htmlFor="companyName">Company (optional)</Label>
          <Input id="companyName" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="phone">Phone</Label>
          <Input id="phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Contact person</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="contactName">Name</Label>
              <Input id="contactName" value={contactName} onChange={(e) => setContactName(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="contactTitle">Title</Label>
              <Input id="contactTitle" value={contactTitle} onChange={(e) => setContactTitle(e.target.value)} />
            </div>
          </div>
          <div>
            <Label htmlFor="contactPhone">Direct phone</Label>
            <Input id="contactPhone" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
          </div>
        </fieldset>
        <AddressFields legend="Billing address" prefix="bill" value={bill} onChange={setBill} />
        <AddressFields legend="Ship-to address" prefix="ship" value={ship} onChange={setShip} />
        <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Tax &amp; customs numbers</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="taxId">Tax ID / EIN</Label>
              <Input id="taxId" value={taxId} onChange={(e) => setTaxId(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="importerNumber">Importer number</Label>
              <Input id="importerNumber" value={importerNumber} onChange={(e) => setImporterNumber(e.target.value)} />
            </div>
          </div>
        </fieldset>
        <div>
          <Label htmlFor="customerNotes">Notes</Label>
          <Input id="customerNotes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {showCurrencyPicker ? (
          <div>
            <Label htmlFor="currency">Currency</Label>
            <Select
              id="currency"
              value={currencyCode}
              disabled={isEdit}
              onChange={(e) => setCurrencyCode(e.target.value)}
            >
              {currencies.map((currency) => (
                <option key={currency.code} value={currency.code}>
                  {currency.name} ({currency.code})
                </option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-slate-500">Can&apos;t be changed once this customer has a transaction.</p>
          </div>
        ) : null}
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button type="submit" loading={loading}>
            {isEdit ? 'Save changes' : 'Add customer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AddressFields({ legend, prefix, value, onChange }: { legend: string; prefix: string; value: Address; onChange: (a: Address) => void }) {
  const set = (key: keyof Address) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [key]: e.target.value });
  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3">
      <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{legend}</legend>
      <div>
        <Label htmlFor={`${prefix}Line1`}>Street</Label>
        <Input id={`${prefix}Line1`} value={value.Line1 ?? ''} onChange={set('Line1')} />
      </div>
      <div>
        <Label htmlFor={`${prefix}Line2`}>Suite, unit (optional)</Label>
        <Input id={`${prefix}Line2`} value={value.Line2 ?? ''} onChange={set('Line2')} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="col-span-2">
          <Label htmlFor={`${prefix}City`}>City</Label>
          <Input id={`${prefix}City`} value={value.City ?? ''} onChange={set('City')} />
        </div>
        <div>
          <Label htmlFor={`${prefix}Region`}>State</Label>
          <Input id={`${prefix}Region`} value={value.Region ?? ''} onChange={set('Region')} />
        </div>
        <div>
          <Label htmlFor={`${prefix}Postal`}>Postal code</Label>
          <Input id={`${prefix}Postal`} value={value.Postal ?? ''} onChange={set('Postal')} />
        </div>
      </div>
      <div>
        <Label htmlFor={`${prefix}Country`}>Country</Label>
        <Input id={`${prefix}Country`} value={value.Country ?? ''} onChange={set('Country')} />
      </div>
    </fieldset>
  );
}
