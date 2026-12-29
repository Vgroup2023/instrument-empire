// The bank-data provider (Plaid), called over plain HTTPS so no extra package is needed. Everything here runs on the
// server; the secret and every access token stay there. Without PLAID_CLIENT_ID and PLAID_SECRET the connection
// feature is simply off (accounts can still be added by hand and statements imported as before).

export type PlaidEnv = 'sandbox' | 'production';

export function plaidEnv(): PlaidEnv {
  return process.env.PLAID_ENV === 'production' ? 'production' : 'sandbox';
}

export function plaidConfigured(): boolean {
  return Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET);
}

export class ProviderError extends Error {
  constructor(message: string, readonly code?: string, readonly status?: number) {
    super(message);
    this.name = 'ProviderError';
  }
}

async function call<T>(path: string, body: Record<string, unknown>): Promise<T> {
  if (!plaidConfigured()) throw new ProviderError('Bank connections are not set up yet. Add the Plaid keys to the server settings first.', 'NOT_CONFIGURED');
  const res = await fetch(`https://${plaidEnv()}.plaid.com${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: process.env.PLAID_CLIENT_ID, secret: process.env.PLAID_SECRET, ...body }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = typeof json.error_code === 'string' ? json.error_code : undefined;
    const msg = typeof json.error_message === 'string' ? json.error_message : `The bank-data provider answered ${res.status}.`;
    throw new ProviderError(msg, code, res.status);
  }
  return json as T;
}

export interface PlaidAccount {
  account_id: string;
  name: string;
  official_name: string | null;
  mask: string | null;
  type: string;
  subtype: string | null;
  balances: { current: number | null; available: number | null; iso_currency_code: string | null };
}

export interface PlaidTxn {
  transaction_id: string;
  account_id: string;
  date: string;
  name: string;
  merchant_name?: string | null;
  /** Plaid: positive is money OUT of the account. */
  amount: number;
  pending: boolean;
}

export const createLinkToken = (userId: string, appName: string) =>
  call<{ link_token: string }>('/link/token/create', {
    user: { client_user_id: userId },
    client_name: appName,
    products: ['transactions'],
    country_codes: ['US', 'CA'],
    language: 'en',
  });

export const exchangePublicToken = (publicToken: string) => call<{ access_token: string; item_id: string }>('/item/public_token/exchange', { public_token: publicToken });

export const getAccounts = (accessToken: string) => call<{ accounts: PlaidAccount[]; item: { institution_id: string | null } }>('/accounts/get', { access_token: accessToken });

export const getInstitutionName = async (institutionId: string): Promise<string | null> => {
  try {
    const r = await call<{ institution: { name: string } }>('/institutions/get_by_id', { institution_id: institutionId, country_codes: ['US', 'CA'] });
    return r.institution.name;
  } catch {
    return null;
  }
};

export const syncTransactions = (accessToken: string, cursor: string | null) =>
  call<{ added: PlaidTxn[]; modified: PlaidTxn[]; removed: { transaction_id: string }[]; next_cursor: string; has_more: boolean }>('/transactions/sync', {
    access_token: accessToken,
    ...(cursor ? { cursor } : {}),
    count: 250,
  });

export const removeItem = (accessToken: string) => call<Record<string, never>>('/item/remove', { access_token: accessToken });
