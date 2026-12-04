import { getTabStatus } from '@/lib/tabStatus';
import { withTimeout } from '@/lib/withTimeout';

/** What the top bar's first two bells count: urgent agent findings, and work waiting on a person. Never throws: no number is better than a broken bar. */
export async function alertCounts(): Promise<{ urgent: number; waiting: number }> {
  try {
    const status = await withTimeout(getTabStatus(), 3500, 'Counts took too long.');
    const count = (label: string) => status.attention.find((a) => a.label === label)?.count ?? 0;
    return {
      urgent: count('Critical or high findings'),
      waiting: count('Orders to review or on hold') + count('Customer replies waiting') + count('Quotes waiting for estimator review'),
    };
  } catch {
    return { urgent: 0, waiting: 0 };
  }
}
