import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { loadDrafts, loadThreads } from '@/lib/mail/load';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The mailbox: conversations built from the email on every contact's timeline, and the drafts waiting to be sent. */
async function handleGET() {
  try {
    const [threads, drafts] = await Promise.all([loadThreads(), loadDrafts()]);
    return NextResponse.json({ threads, drafts }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'crm', method: 'GET' }, handleGET);
