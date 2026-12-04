import { getCurrentUser } from '@/lib/auth/current';
import type { ChatUser } from './rules';

/** The signed-in person, as chat sees them. Null when nobody is signed in. */
export async function chatUser(): Promise<ChatUser | null> {
  const me = await getCurrentUser().catch(() => null);
  return me ? { id: me.id, name: me.name, role: me.role, departments: me.departments } : null;
}
