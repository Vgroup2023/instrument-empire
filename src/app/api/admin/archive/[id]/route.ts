import { NextRequest, NextResponse } from 'next/server';
import { guarded } from '@/lib/tenancy/guard';
import { apiErrorResponse } from '@/lib/apiError';
import { cloudDownloadUrl } from '@/lib/retention/service';
import { uuid } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Sends the person to a short-lived download address for an archive kept in cloud storage. */
async function handleGET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const found = await cloudDownloadUrl(uuid((await params).id, 'Archive'));
    if (!found) return NextResponse.json({ error: 'That archive is not in cloud storage. Archives you downloaded are kept by you.' }, { status: 404 });
    return NextResponse.redirect(found.url, { status: 302 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ permission: 'org:settings', method: 'GET' }, handleGET);
