import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { savePayProfile } from '@/lib/payroll/service';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePUT(request: NextRequest, { params }: { params: Promise<{ employeeId: string }> }) {
  try {
    return NextResponse.json({ profile: await savePayProfile((await params).employeeId, await readJson(request)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const PUT = guarded({ resource: 'payroll', method: 'PUT' }, handlePUT);
