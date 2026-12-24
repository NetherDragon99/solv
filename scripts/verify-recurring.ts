/**
 * Regression verification suite for Recurring Transactions Engine & Public Share URLs.
 * Run: npx tsx scripts/verify-recurring.ts
 */
import assert from 'node:assert/strict';
import {
  buildOccurrenceKey,
  checkAndProcessRecurring,
  getNextNOccurrences,
  getNextScheduledOccurrence,
  isOccurrenceSkipped,
  migrateRecurringRule,
} from '../src/utils/recurring';
import { parseDeepLinkUrl } from '../src/platform/deepLinks';
import type { RecurringTransaction, Transaction } from '../src/types';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('[verify-recurring] Running recurring & deep-link regression suites...');

// 1. Early execution skips the upcoming scheduled cycle (no double-run)
test('Early manual execution fulfills current cycle and does NOT re-execute at scheduled time', () => {
  const baseRule: RecurringTransaction = migrateRecurringRule({
    id: 'rule_rent',
    type: 'expense',
    amount: 500,
    description: 'Daily Coffee',
    accountId: 'acc_1',
    categoryId: 'cat_1',
    frequency: 'daily',
    startDate: '2026-12-20',
    startTime: '18:00',
    nextDueDate: '2026-12-24',
    autoProcess: true,
    createdAt: new Date(2026, 11, 20, 8, 0).getTime(),
    lastRun: new Date(2026, 11, 23, 18, 0).getTime(),
    lastProcessed: new Date(2026, 11, 23, 18, 0).getTime(),
  });

  // At 14:00 on 2026-12-24, user taps "Execute Current Cycle Early"
  const nowEarlyMs = new Date(2026, 11, 24, 14, 0).getTime();
  const upcoming = getNextScheduledOccurrence(baseRule, new Date(nowEarlyMs - 1));
  const occKey = buildOccurrenceKey(baseRule.id, '2026-12-24', '18:00');
  assert.equal(upcoming.getHours(), 18);
  assert.equal(upcoming.getDate(), 24);

  const ruleAfterEarly: RecurringTransaction = {
    ...baseRule,
    skippedOccurrences: [occKey],
  };

  const earlyTx: Transaction = {
    id: `rec_${baseRule.id}_manual_${nowEarlyMs}_0`,
    occurrenceKey: occKey,
    type: 'expense',
    amount: 500,
    date: '2026-12-24',
    time: '14:00',
    accountId: 'acc_1',
    description: 'Daily Coffee',
    createdAt: nowEarlyMs,
    isFromRecurring: true,
    recurringRuleId: baseRule.id,
  };

  // Next scheduled occurrence jumps immediately to 2026-12-25 18:00
  const nextAfterEarly = getNextScheduledOccurrence(ruleAfterEarly, new Date(nowEarlyMs));
  assert.equal(nextAfterEarly.getDate(), 25);

  // At 19:00 on 2026-12-24 (AFTER 18:00 scheduled time), catch-up runs -> MUST add 0 transactions
  const resSameEvening = checkAndProcessRecurring(
    [ruleAfterEarly],
    [earlyTx],
    new Set(),
    new Date(2026, 11, 24, 19, 0).getTime()
  );
  assert.equal(resSameEvening.totalAdded, 0, 'Should NOT execute again at 18:00');

  // Next day at 18:05 on 2026-12-25 -> MUST execute 1 transaction for Dec 25
  const resNextDay = checkAndProcessRecurring(
    resSameEvening.updatedRecurring,
    [earlyTx],
    new Set(),
    new Date(2026, 11, 25, 18, 5).getTime()
  );
  assert.equal(resNextDay.totalAdded, 1, 'Should execute normally on Dec 25');
  assert.equal(resNextDay.newTransactions[0].date, '2026-12-25');
});

// 2. Extra one-off execution preserves scheduled cycle
test('Extra manual execution leaves upcoming scheduled cycle intact', () => {
  const baseRule: RecurringTransaction = migrateRecurringRule({
    id: 'rule_extra',
    type: 'expense',
    amount: 100,
    description: 'Snack',
    accountId: 'acc_1',
    frequency: 'daily',
    startDate: '2026-12-20',
    startTime: '18:00',
    nextDueDate: '2026-12-24',
    autoProcess: true,
    createdAt: new Date(2026, 11, 20, 8, 0).getTime(),
    lastRun: new Date(2026, 11, 23, 18, 0).getTime(),
    lastProcessed: new Date(2026, 11, 23, 18, 0).getTime(),
  });

  const extraTx: Transaction = {
    id: `rec_${baseRule.id}_manual_123_0`,
    occurrenceKey: buildOccurrenceKey(baseRule.id, '2026-12-24', '14:00'),
    type: 'expense',
    amount: 100,
    date: '2026-12-24',
    time: '14:00',
    accountId: 'acc_1',
    description: 'Snack',
    createdAt: new Date(2026, 11, 24, 14, 0).getTime(),
    isFromRecurring: true,
    recurringRuleId: baseRule.id,
  };

  // At 18:05, scheduled occurrence MUST still run because user chose Extra mode
  const res = checkAndProcessRecurring(
    [baseRule],
    [extraTx],
    new Set(),
    new Date(2026, 11, 24, 18, 5).getTime()
  );
  assert.equal(res.totalAdded, 1);
  assert.equal(res.newTransactions[0].time, '18:00');
});

// 3. Skipping a specific day removes it from Next 5 and never fires
test('Skipping a specific upcoming occurrence advances Next 5 and never fires', () => {
  const rule: RecurringTransaction = migrateRecurringRule({
    id: 'rule_skip',
    type: 'expense',
    amount: 250,
    description: 'Gym',
    accountId: 'acc_1',
    frequency: 'daily',
    startDate: '2026-12-20',
    startTime: '09:00',
    nextDueDate: '2026-12-25',
    autoProcess: true,
    createdAt: new Date(2026, 11, 20, 8, 0).getTime(),
    lastRun: new Date(2026, 11, 24, 9, 0).getTime(),
    lastProcessed: new Date(2026, 11, 24, 9, 0).getTime(),
    skippedOccurrences: [buildOccurrenceKey('rule_skip', '2026-12-25', '09:00')],
  });

  assert.equal(isOccurrenceSkipped(rule, '2026-12-25', '09:00'), true);

  const next5 = getNextNOccurrences(rule, 5, new Date(2026, 11, 24, 10, 0).getTime(), 'en');
  assert.equal(next5[0].date, '2026-12-26', 'Next 5 must skip 2026-12-25 immediately');
  assert.equal(next5.some((o) => o.date === '2026-12-25'), false);

  // When 2026-12-25 12:00 arrives, must generate 0 transactions and report rulesChanged if nextDueDate advanced
  const resSkipDay = checkAndProcessRecurring(
    [rule],
    [],
    new Set(),
    new Date(2026, 11, 25, 12, 0).getTime()
  );
  assert.equal(resSkipDay.totalAdded, 0);
  assert.equal(resSkipDay.updatedRecurring[0].nextDueDate, '2026-12-26');
});

// 4. Deleting a generated occurrence prevents resurrection via tombstones or skippedOccurrences
test('Tombstoned/deleted occurrence is never recreated on catch-up', () => {
  const rule: RecurringTransaction = migrateRecurringRule({
    id: 'rule_del',
    type: 'expense',
    amount: 50,
    description: 'Bus',
    accountId: 'acc_1',
    frequency: 'daily',
    startDate: '2026-12-20',
    startTime: '08:00',
    nextDueDate: '2026-12-24',
    autoProcess: true,
    createdAt: new Date(2026, 11, 20, 7, 0).getTime(),
    lastRun: new Date(2026, 11, 23, 8, 0).getTime(),
    lastProcessed: new Date(2026, 11, 23, 8, 0).getTime(),
  });

  const occKey = buildOccurrenceKey('rule_del', '2026-12-24', '08:00');
  const res = checkAndProcessRecurring(
    [rule],
    [],
    new Set([occKey]),
    new Date(2026, 11, 24, 12, 0).getTime()
  );
  assert.equal(res.totalAdded, 0);
  assert.equal(res.rulesChanged, true, 'Rule nextDueDate should advance even when due slot was tombstoned');
  assert.equal(res.updatedRecurring[0].nextDueDate, '2026-12-25');
});

// 5. Deep link parsing handles solv:// bills and shared accounts
test('parseDeepLinkUrl parses solv:// bill and share URLs cleanly', () => {
  const billParsed = parseDeepLinkUrl('solv://open?bill=bill_abc123');
  assert.deepEqual(billParsed, { billId: 'bill_abc123', shareId: undefined, sharedData: undefined });

  const shareParsed = parseDeepLinkUrl('solv://?share=link_xyz789');
  assert.deepEqual(shareParsed, { billId: undefined, shareId: 'link_xyz789', sharedData: undefined });

  const invalid = parseDeepLinkUrl('solv://empty');
  assert.equal(invalid, null);
});

console.log(`[verify-recurring] All ${passed} suites passed!`);
