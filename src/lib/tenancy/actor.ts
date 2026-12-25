import { AsyncLocalStorage } from 'node:async_hooks';

// Who is making a change when it is not a signed-in person: an API key (the ACE platform) or a background job. The audit
// trail reads this; for an ordinary signed-in request it finds the person from the session instead.

export interface Actor { id: string | null; label: string }

// Stored on globalThis for the same reason as the tenant scope: Next can load a module more than once.
const g = globalThis as typeof globalThis & { __actorScope?: AsyncLocalStorage<Actor> };
const als = (g.__actorScope ??= new AsyncLocalStorage<Actor>());

export const currentActor = (): Actor | undefined => als.getStore();
export const runAsActor = <T>(actor: Actor, fn: () => PromiseLike<T> | T): Promise<T> => als.run(actor, async () => fn());
