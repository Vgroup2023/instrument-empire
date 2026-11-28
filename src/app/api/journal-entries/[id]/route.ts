import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import {
  deleteJournalEntry,
  getJournalEntry,
  updateJournalEntry,
  type UpdateJournalEntryInput,
} from '@/lib/accounting/journalEntries';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const journalEntry = await getJournalEntry(id);
    return NextResponse.json({ journalEntry });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await readJson(request)) as unknown as Omit<UpdateJournalEntryInput, 'id'>;
    const journalEntry = await updateJournalEntry({ id, ...body });
    return NextResponse.json({ journalEntry });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handleDELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await deleteJournalEntry(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'journal', method: 'GET' }, handleGET);
export const PATCH = guarded({ resource: 'journal', method: 'PATCH' }, handlePATCH);
export const DELETE = guarded({ resource: 'journal', method: 'DELETE' }, handleDELETE);
