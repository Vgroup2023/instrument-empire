/** What both people are told at the start of a call, or null when nothing is recorded or transcribed. Kept apart from the Twilio code so the browser can use it. */
export function callNotice(record: boolean, transcribe: boolean): string | null {
  if (record && transcribe) return 'This call may be recorded and transcribed.';
  if (record) return 'This call may be recorded.';
  if (transcribe) return 'This call may be transcribed.';
  return null;
}
