import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { asRecord } from '@/lib/validation';
import { deleteMessage, editMessage } from '@/lib/chat/service';
import { chatUser } from '@/lib/chat/user';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** { body }: edits your own message. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return NextResponse.json({ message: await editMessage(await chatUser(), id, asRecord(await readJson(request), 'The message').body) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Deletes your own message (an owner or admin may delete anyone's). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return NextResponse.json({ message: await deleteMessage(await chatUser(), id) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
