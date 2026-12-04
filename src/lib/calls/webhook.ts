import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { twilio } from '@/lib/crm/comms';
import { verifyTwilioSignature } from './twilio';

/** The address Twilio was given for this app, so a request's signature can be checked against the exact URL Twilio called. */
export const publicBase = (request: NextRequest) => (process.env.APP_BASE_URL ?? request.nextUrl.origin).replace(/\/$/, '');

export interface TwilioRequest {
  params: Record<string, string>;
  query: URLSearchParams;
  base: string;
}

/** Reads a Twilio webhook and checks it really came from Twilio. Anything else is refused: these addresses are open to the internet. */
export async function readTwilio(request: NextRequest): Promise<TwilioRequest | NextResponse> {
  if (!twilio.isConfigured) return NextResponse.json({ error: 'Calling is not set up.' }, { status: 503 });
  const params: Record<string, string> = {};
  for (const [k, v] of await request.formData()) if (typeof v === 'string') params[k] = v;
  const base = publicBase(request);
  const url = `${base}${request.nextUrl.pathname}${request.nextUrl.search}`;
  if (!verifyTwilioSignature(url, params, request.headers.get('x-twilio-signature'), twilio.token)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return { params, query: request.nextUrl.searchParams, base };
}

export const xmlResponse = (body: string) => new NextResponse(body, { headers: { 'Content-Type': 'text/xml' } });
export const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';
