import { INVOICE_BRAND } from '@/lib/invoiceBrand';
import type { Company } from './types';

/** Who the document is from: the same company details the invoice uses (INVOICE_COMPANY_* on the host). */
export function documentCompany(): Company {
  return { name: INVOICE_BRAND.name, slogan: INVOICE_BRAND.slogan, addressLines: INVOICE_BRAND.addressLines, phone: INVOICE_BRAND.phone, email: INVOICE_BRAND.email, website: INVOICE_BRAND.website };
}
