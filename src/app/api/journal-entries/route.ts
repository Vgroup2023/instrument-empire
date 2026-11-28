import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { createJournalEntry, listJournalEntries, listJournalEntriesPage, type CreateJournalEntryInput } from '@/lib/accounting/journalEntries';
import { parsePaging } from '@/lib/paging';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request: NextRequest) {
  try {
    const paging = parsePaging(request.nextUrl.searchParams);
    if (paging) {
      const { items, total } = await listJournalEntriesPage(paging.limit, paging.offset);
      return NextResponse.json({ journalEntries: items, total });
    }
    const journalEntries = await listJournalEntries();
    return NextResponse.json({ journalEntries });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePOST(request: NextRequest) {
  try {
    const body = (await readJson(request)) as unknown as CreateJournalEntryInput;
    const journalEntry = await createJournalEntry(body);
    return NextResponse.json({ journalEntry });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'journal', method: 'GET' }, handleGET);
export const POST = guarded({ resource: 'journal', method: 'POST' }, handlePOST);
