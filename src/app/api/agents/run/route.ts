import { asJob } from '@/lib/tenancy/jobs';
import { NextRequest, NextResponse } from 'next/server';
import { runAgentsNow } from '@/lib/agents/runner';
import { runDesk } from '@/lib/desk/agents';
import { runCrmAgents } from '@/lib/crm/agents';
import { runHandoffs } from '@/lib/agents/handoffs';
import { apiErrorResponse } from '@/lib/apiError';
import { getCurrentUser } from '@/lib/auth/current';
import { canAccess } from '@/lib/auth/permissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Runs the CRM, customer-desk and six trade agents in chain order, then the hand-offs between them. Called by the scheduler (Authorization: Bearer
 * $CRON_SECRET, same secret as /api/recurring/run-due) or by a signed-in user
 * clicking "Run now". The proxy lets this path through unauthenticated so the
 * scheduler can reach it, which means this handler must check access itself.
 */
async function handlePOST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const bearer = request.headers.get('authorization')?.replace('Bearer ', '');
  let allowed = Boolean(cronSecret) && bearer === cronSecret;
  if (!allowed) {
    // A signed-in person who may work in Operations and is not view-only.
    const user = await getCurrentUser();
    allowed = Boolean(user) && canAccess(user!, '/api/agents/run', 'POST');
  }
  if (!allowed) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    // The agents run in the order the work flows (see lib/agents/chain.ts): the CRM agents first, because a customer\u2019s
    // message starts everything, then the order desk, then the trade agents that check the shipment files, and last the
    // hand-offs that give the next team what the agents found. A problem in one step must not hide the others.
    const crm = await runCrmAgents().catch((err) => [{ agent: 'crm', handled: 0, error: err instanceof Error ? err.message : 'CRM agents failed' }]);
    const desk = await runDesk();
    const results = await runAgentsNow();
    const handoffs = await runHandoffs().catch((err) => ({ created: 0, error: err instanceof Error ? err.message : 'Hand-offs failed' }));
    return NextResponse.json({ results, desk, crm, handoffs });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = asJob(handlePOST);
