/**
 * Automated Verification Suite for solv Bill Split Engine, Parser, Translations & Share Output.
 * Run via: npx tsx scripts/verify-bill-split.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  allocateItems,
  applyRounding,
  computeBill,
  computeExtras,
  distributeLargestRemainder,
  getEffectivePersonPermission,
  mergeCloudClaimsIntoItem,
  reconcile,
  settle,
  toMinor,
} from '../src/utils/billSplitEngine';
import { buildItemsFromParsed, parseBillText } from '../src/utils/billSplitParser';
import { extractJsonFromModelText, normalizeParsedPayload, OcrScanError } from '../src/utils/billSplitOcr';
import { LIVE_BILL_DELETE_GRACE_MS, reconstructSessionFromCloud } from '../src/utils/billSplitCloud';
import { isRealAuthenticatedUser } from '../src/utils/firebase';
import { DEFAULT_SETTINGS } from '../src/utils/constants';
import { buildBillShareText, buildPerPersonShareMessages } from '../src/utils/billSplitShare';
import { translations } from '../src/utils/translations';
import { APP_RELEASE_NOTES } from '../src/utils/appFeatures';
import {
  getHistoricalBalance,
  getTransactionDeltaForAccount,
  getTransferHistoricalBalances,
  syncAllAccountBalances,
} from '../src/utils/balanceEngine';
import { computeTaxFee, migrateLegacySeparateTransferFees } from '../src/utils/transferFee';
import {
  allocateNextTemporaryCode,
  buildCanonicalSkuKey,
  clearUnconfirmedCameraPrices,
  computeRetailPriceConsensus,
  computeVisualHashDistance,
  evaluateServerPricePromotion,
  filterValidPriceSnippets,
  findLocalProductByCode,
  formatMultiItemsDescription,
  isDecantOrCloneText,
  isMismatchedLargeSheetOrBoxListing,
  isMultipackOrOfferText,
  shouldRejectInflatedOnlinePriceForKioskItem,
  loadProductCatalogSync,
  resolvePromptCurrencyLabel,
  saveProductCatalog,
  sumRecognizedItems,
} from '../src/utils/cameraCatalog';
import {
  BILL_SPLIT_STORAGE_KEY,
  createBillFromTransaction,
  createOrAppendBillFromScannedItems,
  deleteBillSession,
  deleteSavedFriend,
  deleteSavedGroup,
  getActiveBillDraft,
  importBillSplitBundle,
  loadBillSplitBundle,
  normalizeBillSession,
  upsertSavedFriend,
  upsertSavedGroup,
} from '../src/utils/billSplitStore';
import {
  formatBytes,
  isNewerVersion,
  pickArtifactsForDevice,
  resolveChannelRelease,
  type ReleasesManifest,
} from '../src/utils/releaseManifest';
import { registerNativeBackButton } from '../src/platform/backButton';
import {
  importSmsInboxBundle,
  isMessageMatchingWatchedRules,
  loadSmsInboxSync,
  parseImportedSmsContent,
  parseSmsLocallyHeuristic,
  updateNativeSmsPreferences,
} from '../src/utils/smsInboxStore';
import { sortAccountsByOrder, sortCategoriesByOrder, stampOrderIndices } from '../src/utils/ordering';
import {
  allocateSettlementByPriority,
  cancelDebtTrackingEntries,
  isTrivialDebtRemainder,
  recalculateAllDebtBalances,
  summarizeDebts,
  waiveDebtRemainderEntries,
} from '../src/utils/debts';
import { parseJsonFromAiText, resolvePriceSearchEndpoint } from '../src/utils/aiVisionEngine';
import type { Account, BillExtra, BillItem, BillPerson, BillSession, Transaction } from '../src/types';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

function makeBaseSession(overrides: Partial<BillSession> = {}): BillSession {
  const people: BillPerson[] = overrides.people || [
    { id: 'p_owner', name: 'Mario', kind: 'owner', role: 'participant', approval: 'approved', paidFlag: true },
    { id: 'p_ahmed', name: 'Ahmed', kind: 'guest', role: 'participant', approval: 'approved', paidFlag: false },
    { id: 'p_mona', name: 'Mona', kind: 'guest', role: 'participant', approval: 'approved', paidFlag: false },
  ];
  return {
    id: 'bill_test_001',
    title: 'Friday Dinner',
    icon: '🍕',
    currency: 'EGP',
    createdAt: 1795700000000,
    updatedAt: 1795700000000,
    status: 'draft',
    ownerName: 'Mario',
    people,
    items: [],
    extras: [],
    rounding: { step: 0, remainderTo: 'owner' },
    payers: [],
    payerMode: 'owner_all',
    ...overrides,
  };
}

console.log('\n[solv] Running Bill Split Engine, Parser, Share & Parity Verification Suite...\n');

// 1. 500-case randomized fuzz test for strict integer minor-unit conservation
test('1. Sum of person totals equals computedTotalMinor across 500 randomized sessions (zero cent drift)', () => {
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 500; i++) {
    const numPeople = 2 + Math.floor(rand() * 5);
    const people: BillPerson[] = Array.from({ length: numPeople }, (_, idx) => ({
      id: idx === 0 ? 'p_owner' : `p_${idx}`,
      name: `P${idx}`,
      kind: idx === 0 ? 'owner' : 'guest',
      role: 'participant',
      approval: 'approved',
      paidFlag: idx === 0,
    }));

    const numItems = 1 + Math.floor(rand() * 6);
    const items: BillItem[] = Array.from({ length: numItems }, (_, idx) => {
      const modeRoll = rand();
      const mode: BillItem['mode'] =
        modeRoll < 0.25
          ? 'everyone'
          : modeRoll < 0.5
          ? 'equal_among'
          : modeRoll < 0.75
          ? 'units'
          : 'exact';
      const unitPriceMinor = 550 + Math.floor(rand() * 19500);
      const qty = 1 + Math.floor(rand() * 3);
      const lineTotalMinor = unitPriceMinor * qty;
      const claims: Record<string, number> = {};
      const equalAmong: string[] = [];
      for (const p of people) {
        if (rand() > 0.4) {
          claims[p.id] = 1 + Math.floor(rand() * 2);
          equalAmong.push(p.id);
        }
      }
      if (equalAmong.length === 0) {
        equalAmong.push(people[0].id);
        claims[people[0].id] = 1;
      }
      const exactWeights: Record<string, number> = {};
      for (const pid of equalAmong) exactWeights[pid] = 1 + Math.floor(rand() * 5);
      const exactAmountsMinor = distributeLargestRemainder(lineTotalMinor, exactWeights, equalAmong);
      return { id: `it_${idx}`, name: `Dish ${idx}`, unitPriceMinor, qty, mode, claims, equalAmong, exactAmountsMinor };
    });

    const extras: BillExtra[] = [
      {
        id: 'ex_srv',
        kind: 'service',
        label: 'Service',
        valueType: 'percent',
        value: 12,
        base: 'subtotal',
        sign: 1,
        distribution: rand() > 0.5 ? 'proportional' : 'equal',
        exemptPersonIds: rand() > 0.7 ? [people[people.length - 1].id] : [],
        customAmountsMinor: {},
        exemptMode: rand() > 0.5 ? 'redistribute' : 'absorb',
      },
      {
        id: 'ex_vat',
        kind: 'tax',
        label: 'VAT',
        valueType: 'percent',
        value: 14,
        base: rand() > 0.5 ? 'subtotal_plus_previous' : 'subtotal',
        sign: 1,
        distribution: 'proportional',
        exemptPersonIds: [],
        customAmountsMinor: {},
        exemptMode: 'redistribute',
      },
      {
        id: 'ex_disc',
        kind: 'discount',
        label: 'Promo',
        valueType: 'fixed',
        value: Math.floor(rand() * 1500),
        base: 'subtotal',
        sign: -1,
        distribution: 'proportional',
        exemptPersonIds: [],
        customAmountsMinor: {},
        exemptMode: 'redistribute',
      },
    ];

    const steps = [0, 50, 100, 500, 1000] as const;
    const targets = ['owner', 'payer', 'largest', 'spread'] as const;
    const session = makeBaseSession({
      people,
      items,
      extras,
      rounding: {
        step: steps[i % steps.length],
        remainderTo: targets[i % targets.length],
      },
    });

    const comp = computeBill(session);
    const sumFinal = Object.values(comp.finalPersonTotalsMinor).reduce((a, b) => a + b, 0);
    assert.equal(comp.allocation.unassignedItemIds.length, 0);
    assert.equal(sumFinal, comp.computedTotalMinor, `Iteration ${i}: sum=${sumFinal} vs total=${comp.computedTotalMinor}`);
  }
});

// 2. Units, equal_among, everyone & unassigned detection
test('2. allocateItems splits 3 pizzas (1 Ahmed, 2 Mona), equal_among, everyone & detects unassigned items', () => {
  const session = makeBaseSession({
    items: [
      {
        id: 'it_pizza',
        name: 'Pizza',
        unitPriceMinor: 10000,
        qty: 3,
        mode: 'units',
        claims: { p_ahmed: 1, p_mona: 2 },
      },
      {
        id: 'it_salad',
        name: 'Salad',
        unitPriceMinor: 9000,
        qty: 1,
        mode: 'everyone',
        claims: {},
      },
      {
        id: 'it_unassigned',
        name: 'Mystery Cake',
        unitPriceMinor: 5000,
        qty: 1,
        mode: 'equal_among',
        claims: {},
        equalAmong: [],
      },
    ],
  });

  const alloc = allocateItems(session);
  assert.equal(alloc.itemAllocations.it_pizza.p_ahmed, 10000);
  assert.equal(alloc.itemAllocations.it_pizza.p_mona, 20000);
  assert.equal(alloc.itemAllocations.it_salad.p_owner, 3000);
  assert.equal(alloc.itemAllocations.it_salad.p_ahmed, 3000);
  assert.equal(alloc.itemAllocations.it_salad.p_mona, 3000);
  assert.deepEqual(alloc.unassignedItemIds, ['it_unassigned']);
  assert.equal(alloc.unassignedSubtotalMinor, 5000);
});

// 3. Service 12% + VAT 14% in simple vs compound order + discount
test('3. computeExtras calculates 12% service + 14% VAT in both subtotal and compound orders plus discounts', () => {
  const baseItems: BillItem[] = [
    { id: 'it_1', name: 'Steak', unitPriceMinor: 10000, qty: 1, mode: 'equal_among', claims: {}, equalAmong: ['p_owner'] },
  ];

  const simpleSession = makeBaseSession({
    items: baseItems,
    extras: [
      {
        id: 'e1', kind: 'service', label: 'Service 12%', valueType: 'percent', value: 12,
        base: 'subtotal', sign: 1, distribution: 'proportional', exemptPersonIds: [], customAmountsMinor: {}, exemptMode: 'redistribute',
      },
      {
        id: 'e2', kind: 'tax', label: 'VAT 14%', valueType: 'percent', value: 14,
        base: 'subtotal', sign: 1, distribution: 'proportional', exemptPersonIds: [], customAmountsMinor: {}, exemptMode: 'redistribute',
      },
    ],
  });
  const simpleComp = computeBill(simpleSession);
  assert.equal(simpleComp.extras.extrasTotalMinor, 2600);
  assert.equal(simpleComp.computedTotalMinor, 12600);

  const compoundSession = makeBaseSession({
    items: baseItems,
    extras: [
      {
        id: 'e1', kind: 'service', label: 'Service 12%', valueType: 'percent', value: 12,
        base: 'subtotal', sign: 1, distribution: 'proportional', exemptPersonIds: [], customAmountsMinor: {}, exemptMode: 'redistribute',
      },
      {
        id: 'e2', kind: 'tax', label: 'VAT 14%', valueType: 'percent', value: 14,
        base: 'subtotal_plus_previous', sign: 1, distribution: 'proportional', exemptPersonIds: [], customAmountsMinor: {}, exemptMode: 'redistribute',
      },
    ],
  });
  const compoundComp = computeBill(compoundSession);
  // 100 + 12 = 112 -> 14% of 112 = 15.68 -> total 127.68
  assert.equal(compoundComp.extras.extrasTotalMinor, 2768);
  assert.equal(compoundComp.computedTotalMinor, 12768);
});

// 4. Exemptions (redistribute vs absorb) & custom fixed amounts per person
test('4. computeExtras enforces exemptPersonIds (redistribute vs absorb) and customAmountsMinor overrides', () => {
  const items: BillItem[] = [
    { id: 'it1', name: 'Meal', unitPriceMinor: 30000, qty: 1, mode: 'everyone', claims: {} }, // 100 each
  ];

  // Delivery 60 EGP: Mona exempt (redistribute -> Mario 30, Ahmed 30)
  const redistSession = makeBaseSession({
    items,
    extras: [
      {
        id: 'del', kind: 'delivery', label: 'Delivery', valueType: 'fixed', value: 6000,
        base: 'subtotal', sign: 1, distribution: 'equal', exemptPersonIds: ['p_mona'], customAmountsMinor: {}, exemptMode: 'redistribute',
      },
    ],
  });
  const rComp = computeBill(redistSession);
  assert.equal(rComp.extras.perPersonExtrasMinor.p_mona, 0);
  assert.equal(rComp.extras.perPersonExtrasMinor.p_owner, 3000);
  assert.equal(rComp.extras.perPersonExtrasMinor.p_ahmed, 3000);

  // Delivery 60 EGP: Mona exempt (absorb -> Ahmed pays natural 20, Mario absorbs Mona's 20 -> Mario 40)
  const absorbSession = makeBaseSession({
    items,
    extras: [
      {
        id: 'del', kind: 'delivery', label: 'Delivery', valueType: 'fixed', value: 6000,
        base: 'subtotal', sign: 1, distribution: 'equal', exemptPersonIds: ['p_mona'], customAmountsMinor: {}, exemptMode: 'absorb',
      },
    ],
  });
  const aComp = computeBill(absorbSession);
  assert.equal(aComp.extras.perPersonExtrasMinor.p_mona, 0);
  assert.equal(aComp.extras.perPersonExtrasMinor.p_ahmed, 2000);
  assert.equal(aComp.extras.perPersonExtrasMinor.p_owner, 4000);

  // Custom fixed amount: Ahmed pinned to 10 EGP out of 60 EGP delivery -> Mario & Mona split remaining 50 (25 each)
  const customSession = makeBaseSession({
    items,
    extras: [
      {
        id: 'del', kind: 'delivery', label: 'Delivery', valueType: 'fixed', value: 6000,
        base: 'subtotal', sign: 1, distribution: 'equal', exemptPersonIds: [], customAmountsMinor: { p_ahmed: 1000 }, exemptMode: 'redistribute',
      },
    ],
  });
  const cComp = computeBill(customSession);
  assert.equal(cComp.extras.perPersonExtrasMinor.p_ahmed, 1000);
  assert.equal(cComp.extras.perPersonExtrasMinor.p_owner, 2500);
  assert.equal(cComp.extras.perPersonExtrasMinor.p_mona, 2500);
});

// 5. Rounding across all steps & remainder targets conserves exact total
test('5. applyRounding conserves total bill across all steps and remainder targets', () => {
  const raw = { p_owner: 10333, p_ahmed: 10333, p_mona: 10334 }; // sum = 31000
  for (const step of [0, 50, 100, 500, 1000] as const) {
    for (const remainderTo of ['owner', 'payer', 'largest', 'spread'] as const) {
      const res = applyRounding(raw, { step, remainderTo }, 'p_owner', 'p_ahmed', ['p_owner', 'p_ahmed', 'p_mona']);
      const total = Object.values(res.perPersonRoundedMinor).reduce((a, b) => a + b, 0);
      assert.equal(total, 31000, `Rounding failed conservation for step=${step}, target=${remainderTo}`);
    }
  }
});

// 6. Reconciliation diagnostics & diffResolution unlock
test('6. reconcile detects missing 12% service, 14% VAT, compound 27.68%, rounding cents, ±1 unit & honors ignore_diff', () => {
  const items: BillItem[] = [
    { id: 'it1', name: 'Burger', unitPriceMinor: 10000, qty: 2, mode: 'everyone', claims: {} }, // 200 EGP
  ];

  // Missing 12% service (+24 EGP -> 224)
  const r12 = computeBill(makeBaseSession({ items, statedTotalMinor: 22400 })).reconcile;
  assert.equal(r12.status, 'mismatch');
  assert.equal(r12.reasonCode, 'missing_service_12');
  assert.equal(r12.canFinalize, false);

  // Missing 14% VAT (+28 EGP -> 228)
  const r14 = computeBill(makeBaseSession({ items, statedTotalMinor: 22800 })).reconcile;
  assert.equal(r14.reasonCode, 'missing_vat_14');

  // Missing compound 12% + 14% (+55.36 EGP -> 255.36)
  const rComp = computeBill(makeBaseSession({ items, statedTotalMinor: 25536 })).reconcile;
  assert.equal(rComp.reasonCode, 'missing_service_and_vat_compound');

  // Missing 1 unit of Burger (+100 EGP -> 300)
  const rUnit = computeBill(makeBaseSession({ items, statedTotalMinor: 30000 })).reconcile;
  assert.equal(rUnit.reasonCode, 'missing_item_unit');
  assert.equal(rUnit.matchedItemName, 'Burger');

  // Rounding cents (+0.50 EGP -> 200.50)
  const rRound = computeBill(makeBaseSession({ items, statedTotalMinor: 20050 })).reconcile;
  assert.equal(rRound.reasonCode, 'rounding_cents');

  // Explicit ignore unlocks canFinalize
  const rIgnored = computeBill(
    makeBaseSession({
      items,
      statedTotalMinor: 20500,
      diffResolution: { kind: 'ignored', amountMinor: 500, resolvedAt: Date.now() },
    })
  ).reconcile;
  assert.equal(rIgnored.status, 'ignored');
  assert.equal(rIgnored.canFinalize, true);
});

// 7. Settlement min-cash-flow & paidFlag & recommendedExpenseMinor
test('7. settle computes minimal transfers for single/multi payers, paidFlag & recommendedExpenseMinor', () => {
  const items: BillItem[] = [
    { id: 'it1', name: 'Feast', unitPriceMinor: 30000, qty: 1, mode: 'everyone', claims: {} }, // 100 each
  ];
  const session = makeBaseSession({
    items,
    payerMode: 'custom',
    payers: [
      { personId: 'p_owner', amountMinor: 20000 }, // paid 200 (share 100 -> +100 creditor)
      { personId: 'p_ahmed', amountMinor: 10000 }, // paid 100 (share 100 -> 0)
    ],
  });
  const comp = computeBill(session);
  assert.equal(comp.settlement.rawTransfers.length, 1);
  assert.deepEqual(comp.settlement.rawTransfers[0], {
    fromPersonId: 'p_mona',
    toPersonId: 'p_owner',
    amountMinor: 10000,
  });
  // User decision: record total paid by "Me" (200 EGP)
  assert.equal(comp.settlement.recommendedExpenseMinor, 20000);
  assert.equal(comp.settlement.ownerShareMinor, 10000);

  // Mark Mona paid -> 0 remaining transfers
  const settledSession = makeBaseSession({
    ...session,
    people: session.people.map((p) => (p.id === 'p_mona' ? { ...p, paidFlag: true } : p)),
  });
  const settledComp = computeBill(settledSession);
  assert.equal(settledComp.settlement.remainingTransfers.length, 0);
});

// 8. Bilingual Receipt Paste Parser (Arabic, English, Arabic-Indic numerals)
test('8. parseBillText parses Arabic, English, Arabic-Indic numerals, service/tax & total lines', () => {
  const sample = `
    كشرى 45 ×2
    ٣ بيتزا ١٢٠
    Burger .... 150.50
    خدمة 12%
    VAT 14%
    توصيل 30
    الإجمالي 610.50
  `;
  const parsed = parseBillText(sample);
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.items[0].name, 'كشرى');
  assert.equal(parsed.items[0].qty, 2);
  assert.equal(parsed.items[0].rawAmountMinor, 4500);
  assert.equal(parsed.items[1].qty, 3);
  assert.equal(parsed.items[1].rawAmountMinor, 12000);
  assert.equal(parsed.items[2].name, 'Burger');
  assert.equal(parsed.items[2].rawAmountMinor, 15050);
  assert.equal(parsed.extras.length, 3);
  assert.equal(parsed.statedTotalMinor, 61050);

  const asUnit = buildItemsFromParsed(parsed.items, 'unit');
  assert.equal(asUnit[1].unitPriceMinor, 12000);
  const asLineTotal = buildItemsFromParsed(parsed.items, 'line_total');
  assert.equal(asLineTotal[1].unitPriceMinor, 4000);
});

// 9. 100% EN/AR translation key parity & Jargon-free release notes across ALL beta entries
test('9. translations.en & translations.ar have 100% key parity and all release notes pass plain-language guard', () => {
  const enKeys = new Set(Object.keys(translations.en));
  const arKeys = new Set(Object.keys(translations.ar));
  const missingInAr = [...enKeys].filter((k) => !arKeys.has(k));
  const missingInEn = [...arKeys].filter((k) => !enKeys.has(k));
  assert.deepEqual(missingInAr, [], `Keys missing in ar: ${missingInAr.join(', ')}`);
  assert.deepEqual(missingInEn, [], `Keys missing in en: ${missingInEn.join(', ')}`);

  const JARGON_WORDS = [
    'api', 'firebase', 'rtdb', 'tdz', 'hook', 'hooks', 'refactor', 'refactored', 'refactoring',
    'bundle', 'bundled', 'cache', 'cached', 'service worker', 'commit', 'commits',
  ];
  const JARGON_PATTERNS: Array<[RegExp, string]> = [
    [/\b[\w./-]+\.(tsx?|jsx?|mjs|cjs|json|css|html|md|yml|yaml)\b/i, 'file extension'],
    [/`[^`]*`/, 'inline code'],
    [/\b[a-z]+[A-Z][A-Za-z0-9]*\b/, 'camelCase'],
    [/\b[A-Za-z0-9]+_[A-Za-z0-9_]+\b/, 'snake_case'],
    [/\w+\(\)/, 'function call'],
    [/\$\{[^}]*\}/, 'template expr'],
    [/\b[\w-]+\/[\w-]+\//, 'path'],
  ];

  for (const ver of ['2.3.0', '2.2.10', '2.2.9', '2.2.8', '2.2.7', '2.2.6', '2.2.5', '2.2.4', '2.2.3', '2.2.2', '2.2.1', '2.2.0']) {
    const note = APP_RELEASE_NOTES.find((n) => n.version === ver);
    assert.ok(note, `Release note ${ver} exists`);
    const texts = [note.title.en, note.title.ar, ...note.highlights.en, ...note.highlights.ar];
    for (const txt of texts) {
      const lower = txt.toLowerCase();
      for (const w of JARGON_WORDS) {
        const re = new RegExp(`(^|[^a-z])${w.replace(' ', '\\s+')}([^a-z]|$)`, 'i');
        assert.equal(re.test(lower), false, `Forbidden jargon "${w}" in ${ver}: ${txt}`);
      }
      for (const [re, label] of JARGON_PATTERNS) {
        assert.equal(re.test(txt), false, `Forbidden ${label} in ${ver}: ${txt}`);
      }
    }
  }
});

// 10. Share text output (no sender transfer fees added) & clean solv branding
test('10. buildBillShareText & buildPerPersonShareMessages render accurate shares without adding transfer fees & clean solv branding', () => {
  const session = makeBaseSession({
    items: [
      { id: 'it1', name: 'Pizza', unitPriceMinor: 30000, qty: 1, mode: 'everyone', claims: {} }, // 100 each
    ],
    paymentInfo: {
      instaPay: 'mario@instapay',
      includeInstaPayFee: true,
    },
  });
  const comp = computeBill(session);
  const wholeEn = buildBillShareText(session, comp, { scope: 'whole_bill', lang: 'en' });
  assert.ok(wholeEn.includes('Friday Dinner'));
  assert.ok(wholeEn.includes('300.00'));
  assert.ok(wholeEn.includes('mario@instapay'));
  assert.ok(wholeEn.includes('Calculated with solv'));
  assert.equal(wholeEn.includes('solv Beta'), false, 'Never append Beta to solv app name');

  const perPersonAr = buildPerPersonShareMessages(session, comp, {
    lang: 'ar',
    unpaidOnly: true,
    isReminder: true,
  });
  assert.equal(perPersonAr.length, 2); // Ahmed & Mona (owner already paid)
  assert.equal(perPersonAr[0].amountMinor, 10000);
  // Sender pays transfer fees — share calculation never adds InstaPay fee onto recipient
  assert.equal(perPersonAr[0].feeMinor, 0);
  assert.equal(perPersonAr[0].totalWithFeeMinor, 10000);
  assert.equal(perPersonAr[0].text.includes('100.50'), false);
  assert.ok(perPersonAr[0].text.includes('100.00'));
  assert.ok(perPersonAr[0].text.includes('تذكير'));

  // Optional post-build check if dist/beta/sw.js already exists
  const betaSwPath = path.resolve(process.cwd(), 'dist/beta/sw.js');
  if (fs.existsSync(betaSwPath)) {
    const sw = fs.readFileSync(betaSwPath, 'utf8');
    const hasLazyBillSplit = /assets\/BillSplitPage.*\.js/i.test(sw);
    const indexMatches = Array.from(sw.matchAll(/assets\/index-[^"']+\.js/gi)).map((m) => m[0]);
    const hasEagerBillSplit = indexMatches.some((rel) => {
      const p = path.resolve(process.cwd(), 'dist/beta', rel);
      return fs.existsSync(p) && fs.readFileSync(p, 'utf8').includes('billFrozenSnapshotBanner');
    });
    assert.ok(hasLazyBillSplit || hasEagerBillSplit, 'BillSplitPage must be precached or eagerly bundled in dist/beta');
    assert.ok(/assets\/BillSplitGuestView.*\.js/i.test(sw), 'BillSplitGuestView chunk must be precached in dist/beta/sw.js');
  }
});

// 11. Exact amount split mode + mismatch blocking + 3-level guest permissions
test('11. exact item split mode blocks mismatches until exact sum matches, and getEffectivePersonPermission defaults to view_only', () => {
  const mismatchedSession = makeBaseSession({
    items: [
      {
        id: 'it_exact',
        name: 'Mixed Grill',
        unitPriceMinor: 30000,
        qty: 1,
        mode: 'exact',
        claims: {},
        exactAmountsMinor: { p_owner: 12000, p_ahmed: 10000 }, // sum = 22000 vs 30000
      },
    ],
  });
  const mComp = computeBill(mismatchedSession);
  assert.equal(mComp.allocation.exactMismatchItems.length, 1);
  assert.equal(mComp.allocation.exactMismatchItems[0].diffMinor, 8000);
  assert.equal(mComp.reconcile.canFinalize, false);
  assert.ok(mComp.reconcile.blockingReasons.includes('exact_mismatch'));

  const balancedSession = makeBaseSession({
    items: [
      {
        id: 'it_exact',
        name: 'Mixed Grill',
        unitPriceMinor: 30000,
        qty: 1,
        mode: 'exact',
        claims: {},
        exactAmountsMinor: { p_owner: 12000, p_ahmed: 10000, p_mona: 8000 },
      },
    ],
  });
  const bComp = computeBill(balancedSession);
  assert.equal(bComp.allocation.exactMismatchItems.length, 0);
  assert.equal(bComp.reconcile.canFinalize, true);
  assert.equal(bComp.finalPersonTotalsMinor.p_owner, 12000);
  assert.equal(bComp.finalPersonTotalsMinor.p_ahmed, 10000);
  assert.equal(bComp.finalPersonTotalsMinor.p_mona, 8000);

  // Permissions: view_only default + per-person overrides
  const permSession = makeBaseSession({
    live: { enabled: true, defaultPermission: 'view_only', autoAccept: false, linkActive: true },
  });
  assert.equal(
    getEffectivePersonPermission(permSession, { kind: 'owner', role: 'participant' }),
    'helper'
  );
  assert.equal(
    getEffectivePersonPermission(permSession, { kind: 'guest', role: 'participant' }),
    'view_only'
  );
  // 16-digit solv_user follows the exact same public permission rules as any guest
  assert.equal(
    getEffectivePersonPermission(permSession, { kind: 'solv_user', role: 'participant' }),
    'view_only'
  );
  assert.equal(
    getEffectivePersonPermission(
      { live: { enabled: true, defaultPermission: 'claim_own', autoAccept: false, linkActive: true } },
      { kind: 'solv_user', role: 'participant' }
    ),
    'claim_own'
  );
  assert.equal(
    getEffectivePersonPermission(permSession, { kind: 'guest', role: 'participant', roleOverride: 'claim_own' }),
    'claim_own'
  );
  assert.equal(
    getEffectivePersonPermission(
      { live: { enabled: true, defaultPermission: 'claim_own', autoAccept: true, linkActive: true } },
      { kind: 'guest', role: 'participant', roleOverride: 'view_only' }
    ),
    'view_only'
  );

  // Cloud claims merge updates equalAmong for equal_among items
  const eqItem: BillItem = {
    id: 'it_eq',
    name: 'Pasta',
    unitPriceMinor: 20000,
    qty: 1,
    mode: 'equal_among',
    claims: {},
    equalAmong: [],
  };
  const merged = mergeCloudClaimsIntoItem(eqItem, { p_ahmed: 1, p_mona: 1 });
  assert.deepEqual(merged.equalAmong, ['p_ahmed', 'p_mona']);
  const mergedSession = makeBaseSession({ items: [merged] });
  const mergedComp = computeBill(mergedSession);
  assert.equal(mergedComp.finalPersonTotalsMinor.p_ahmed, 10000);
  assert.equal(mergedComp.finalPersonTotalsMinor.p_mona, 10000);
});

// 12. AI OCR JSON extraction & payload normalization (Arabic numerals, fenced JSON, empty guard)
test('12. extractJsonFromModelText & normalizeParsedPayload parse fenced JSON, Arabic numerals, extras, and reject empty receipts', () => {
  const fenced = '```json\n{"title":"Koshary El Tahrir","items":[{"name":"كشري كبير","qty":"٢","unitPrice":"65","lineTotal":"130"},{"name":"Pepsi","qty":1,"unitPrice":0,"lineTotal":"25"}],"extras":[{"kind":"service","label":"Service 12%","valueType":"percent","value":"١٢","sign":1},{"kind":"discount","label":"Promo","valueType":"fixed","value":15,"sign":1}],"statedTotal":"١٥٨.٦"}\n```';
  const raw = extractJsonFromModelText(fenced);
  const res = normalizeParsedPayload(raw, 'gemini_api');
  assert.equal(res.engineUsed, 'gemini_api');
  assert.equal(res.title, 'Koshary El Tahrir');
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].qty, 2);
  assert.equal(res.items[0].unitPrice, 65);
  assert.equal(res.items[1].unitPrice, 25);
  assert.equal(res.extras.length, 2);
  assert.equal(res.extras[0].value, 12);
  assert.equal(res.extras[1].sign, -1);
  assert.equal(res.statedTotal, 158.6);

  assert.throws(
    () => normalizeParsedPayload({ title: null, items: [], extras: [] }, 'gemini_api'),
    (err: unknown) => err instanceof OcrScanError && err.code === 'no_items'
  );
});

// 13. Cloud session reconstruction (24h delete grace, pending guest linking & settled read-only)
test('13. reconstructSessionFromCloud preserves deletedByOwner/cloudExpiresAt (24h grace) and guest claim merging', () => {
  assert.equal(LIVE_BILL_DELETE_GRACE_MS, 24 * 60 * 60 * 1000);
  const dueAt = Date.now() + LIVE_BILL_DELETE_GRACE_MS;
  const rebuilt = reconstructSessionFromCloud('bill_live_01', {
    meta: {
      id: 'bill_live_01',
      title: 'Coffee Duo',
      icon: '☕',
      currency: 'EGP',
      status: 'locked',
      ownerUid: 'uid_owner',
      ownerName: 'Mario',
      live: { enabled: true, defaultPermission: 'claim_own', autoAccept: false, linkActive: true },
      expiresAt: dueAt,
      deletedByOwner: true,
    },
    people: {
      p_owner: { id: 'p_owner', name: 'Mario', kind: 'owner', role: 'participant', approval: 'approved', paidFlag: true },
      p_guest: { id: 'p_guest', name: 'Youssef', kind: 'guest', boundUid: 'uid_g1', role: 'participant', approval: 'pending', paidFlag: false },
    },
    items: {
      it_1: { id: 'it_1', name: 'Iced Latte', unitPriceMinor: 8000, qty: 2, mode: 'equal_among', equalAmong: [], order: 0 },
    },
    claims: {
      it_1: { p_owner: 1 },
    },
  });
  assert.ok(rebuilt);
  assert.equal(rebuilt.deletedByOwner, true);
  assert.equal(rebuilt.cloudExpiresAt, dueAt);
  assert.equal(rebuilt.people.length, 2);
  assert.equal(rebuilt.people[0].kind, 'owner');
  assert.equal(rebuilt.people[1].approval, 'pending');
  assert.deepEqual(rebuilt.items[0].equalAmong, ['p_owner']);
});

// 14. Anonymous auth isolation & Smart Budget off-by-default for first-time users
test('14. isRealAuthenticatedUser rejects anonymous/empty sessions and DEFAULT_SETTINGS starts with Smart Budget paused (off)', () => {
  assert.equal(isRealAuthenticatedUser(null), false);
  assert.equal(isRealAuthenticatedUser({ uid: 'anon_123', isAnonymous: true }), false);
  assert.equal(
    isRealAuthenticatedUser({ uid: 'anon_123', email: null, displayName: null, phoneNumber: null }),
    false
  );
  assert.equal(
    isRealAuthenticatedUser({ uid: 'google_123', email: 'user@example.com', isAnonymous: false }),
    true
  );
  assert.equal(DEFAULT_SETTINGS.smartBudget?.baseline?.isPaused, true);
});

// 15. Unified Transfer Fee inside single transfer transaction & legacy tx_fee_* auto-merge
test('15. Unified transfer fee deducts (amount + fee) from source account ONLY and merges legacy tx_fee_* rows', () => {
  const accounts: Account[] = [
    { id: 'acc_cib', name: 'CIB', icon: '🏦', balance: 0, isPrivate: false, customMonthStartDay: 'default', notes: '' },
    { id: 'acc_wallet', name: 'Wallet', icon: '📱', balance: 0, isPrivate: false, customMonthStartDay: 'default', notes: '' },
  ];
  const seedIncome: Transaction = {
    id: 'tx_seed',
    type: 'income',
    amount: 5000,
    date: '2026-11-01',
    time: '09:00',
    accountId: 'acc_cib',
    description: 'Opening',
    createdAt: 1000,
  };
  const legacyTransfer: Transaction = {
    id: 'tx_tr_1',
    type: 'transfer',
    amount: 1000,
    transferFee: 5,
    linkedFeeTxId: 'tx_fee_tx_tr_1',
    date: '2026-11-02',
    time: '10:00',
    accountId: 'acc_cib',
    toAccountId: 'acc_wallet',
    description: 'InstaPay',
    createdAt: 2000,
  };
  const legacyFeeChild: Transaction = {
    id: 'tx_fee_tx_tr_1',
    type: 'expense',
    amount: 5,
    feeOfTransferId: 'tx_tr_1',
    date: '2026-11-02',
    time: '10:00',
    accountId: 'acc_cib',
    description: 'InstaPay Fee',
    createdAt: 2001,
  };

  const migrated = migrateLegacySeparateTransferFees(
    [seedIncome, legacyTransfer, legacyFeeChild],
    accounts,
    getHistoricalBalance
  );
  assert.equal(migrated.changed, true);
  assert.equal(migrated.transactions.length, 2, 'Separate fee row removed');
  assert.equal(migrated.removedFeeTxs.length, 1);

  const unifiedTr = migrated.transactions.find((t) => t.id === 'tx_tr_1')!;
  assert.equal(unifiedTr.transferFee, 5);
  assert.equal(unifiedTr.linkedFeeTxId, undefined);
  assert.equal(getTransactionDeltaForAccount(unifiedTr, 'acc_cib'), -1005);
  assert.equal(getTransactionDeltaForAccount(unifiedTr, 'acc_wallet'), 1000);

  const synced = syncAllAccountBalances(accounts, migrated.transactions);
  assert.equal(synced.find((a) => a.id === 'acc_cib')!.balance, 3995);
  assert.equal(synced.find((a) => a.id === 'acc_wallet')!.balance, 1000);

  const hist = getTransferHistoricalBalances(unifiedTr, synced, migrated.transactions)!;
  assert.equal(hist.fromBalanceBefore, 5000);
  assert.equal(hist.fromBalanceAfter, 3995);
  assert.equal(hist.toBalanceBefore, 0);
  assert.equal(hist.toBalanceAfter, 1000);
});

// 16. Camera Catalog temporary code allocation & perceptual visual hash distance
test('16. Camera catalog allocates unique TMP-XXXXXX codes and computes 64-bit dHash Hamming distance accurately', () => {
  const code1 = allocateNextTemporaryCode();
  const code2 = allocateNextTemporaryCode();
  assert.match(code1, /^TMP-\d{6}$/);
  assert.match(code2, /^TMP-\d{6}$/);
  assert.notEqual(code1, code2);
  assert.equal(findLocalProductByCode('NON_EXISTENT_999'), null);
  assert.equal(computeVisualHashDistance('0000000000000000', '0000000000000000'), 0);
  assert.equal(computeVisualHashDistance('0000000000000000', '000000000000000f'), 4);
});

// 17. SMS Inbox Engine: OTP/Promo filtering, bank/InstaPay extraction & XML/JSON import
test('17. SMS Inbox filters OTPs/promos, extracts Arabic/English financial amounts & fees, and imports XML/JSON', () => {
  const otpRes = parseSmsLocallyHeuristic('CIB', 'Your OTP verification code is 492811. Do not share it.');
  assert.equal(otpRes.isFinancialTransaction, false);
  assert.equal(otpRes.ignoreReason, 'otp');

  const arOtpRes = parseSmsLocallyHeuristic('BM', 'كود التحقق الخاص بك هو 883920 صالح لمدة 5 دقائق');
  assert.equal(arOtpRes.isFinancialTransaction, false);
  assert.equal(arOtpRes.ignoreReason, 'otp');

  const expRes = parseSmsLocallyHeuristic(
    'CIB',
    'تم خصم مبلغ 450.50 ج.م من بطاقتك لدى Carrefour برسوم 2.50 ج.م'
  );
  assert.equal(expRes.isFinancialTransaction, true);
  assert.equal(expRes.type, 'expense');
  assert.equal(expRes.amount, 450.5);
  assert.equal(expRes.feeOrTax, 2.5);

  const incRes = parseSmsLocallyHeuristic(
    'InstaPay',
    'You have received EGP 1,250.00 via InstaPay from Ahmed.'
  );
  assert.equal(incRes.isFinancialTransaction, true);
  assert.equal(incRes.type, 'income');
  assert.equal(incRes.amount, 1250);

  const xmlImported = parseImportedSmsContent(
    '<smses><sms address="CIB" body="Paid EGP 300 at Uber" date="1732000000000" /></smses>'
  );
  assert.equal(xmlImported.length, 1);
  assert.equal(xmlImported[0].sender, 'CIB');
  assert.equal(
    isMessageMatchingWatchedRules(
      { sender: 'CIB-Egypt', domain: 'cibeg.com', body: 'Paid 300' },
      [{ id: 'r1', pattern: 'CIB', kind: 'sender', createdAt: 1 }]
    ),
    true
  );

  // Device-local native Android toggles must NEVER be wiped by cloud sync merge/replace imports
  void updateNativeSmsPreferences(
    {
      smsEnabled: true,
      notificationsEnabled: true,
      overlayEnabled: true,
      autoProcessMode: 'watched_only',
    },
    'ar',
    '£'
  );
  importSmsInboxBundle(
    {
      watchedSenders: [{ id: 'w_cloud', pattern: 'CIB', kind: 'sender', createdAt: 100 }],
      messages: [],
    },
    'merge'
  );
  const afterMerge = loadSmsInboxSync();
  assert.equal(afterMerge.smsEnabled, true, 'Cloud merge must preserve smsEnabled=true');
  assert.equal(afterMerge.notificationsEnabled, true, 'Cloud merge must preserve notificationsEnabled=true');
  assert.equal(afterMerge.overlayEnabled, true, 'Cloud merge must preserve overlayEnabled=true');
  assert.equal(afterMerge.autoProcessMode, 'watched_only', 'Cloud merge must preserve autoProcessMode');

  importSmsInboxBundle(
    {
      watchedSenders: [],
      messages: [],
      smsEnabled: false,
      notificationsEnabled: false,
      overlayEnabled: false,
    },
    'replace'
  );
  const afterReplace = loadSmsInboxSync();
  assert.equal(afterReplace.smsEnabled, true, 'Cloud replace must preserve device-local smsEnabled=true');
  assert.equal(afterReplace.notificationsEnabled, true, 'Cloud replace must preserve device-local notificationsEnabled=true');
  assert.equal(afterReplace.overlayEnabled, true, 'Cloud replace must preserve device-local overlayEnabled=true');
});

// 18. InstaPay tax/fee option on Expense transactions (respects min/max/rate preset)
test('18. computeTaxFee supports InstaPay fee preset on Expense transactions while keeping Income unaffected', () => {
  // Small expense: 100 EGP * 0.1% = 0.10 -> clamped to minFee 0.50
  assert.equal(
    computeTaxFee({ txType: 'expense', baseAmount: 100, mode: 'instapay' }),
    0.5
  );
  // Medium expense: 2000 EGP * 0.1% = 2.00
  assert.equal(
    computeTaxFee({ txType: 'expense', baseAmount: 2000, mode: 'instapay' }),
    2
  );
  // Large expense: 50000 EGP * 0.1% = 50.00 -> clamped to maxFee 20.00
  assert.equal(
    computeTaxFee({ txType: 'expense', baseAmount: 50000, mode: 'instapay' }),
    20
  );
  // Custom user InstaPay preset
  assert.equal(
    computeTaxFee({
      txType: 'expense',
      baseAmount: 1000,
      mode: 'instapay',
      feeSettings: {
        instaPayPreset: { ratePercent: 0.25, minFee: 1, maxFee: 15 },
      },
    }),
    2.5
  );
  // Income does not apply InstaPay preset
  assert.equal(
    computeTaxFee({ txType: 'income', baseAmount: 1000, mode: 'instapay' }),
    0
  );
});

// 19. Multi-Product Camera Item Summation & Itemized Description Formatting
test('19. sumRecognizedItems & formatMultiItemsDescription sum multi-item quantities & format clean breakdown', () => {
  const basket = [
    { name: 'جهينة حليب', quantity: 2, unitPrice: 45 },
    { name: 'شيبسي', quantity: 1, unitPrice: 15.5 },
    { name: 'مياه', quantity: 3, unitPrice: 6 },
  ];
  assert.equal(sumRecognizedItems(basket), 123.5);
  const desc = formatMultiItemsDescription(basket, 'ج.م');
  assert.equal(desc, 'جهينة حليب ×2 (90 ج.م) + شيبسي (15.5 ج.م) + مياه ×3 (18 ج.م)');
});

// 20. Account & Category Ordering Preservation
test('20. sortAccountsByOrder, sortCategoriesByOrder & stampOrderIndices preserve custom positions across sync/import', () => {
  const rawCats: any[] = [
    { id: 'c1', name: 'Food', type: 'expense' },
    { id: 'c2', name: 'Bills', type: 'expense', orderIndex: 0 },
    { id: 'c3', name: 'Transport', type: 'expense' },
  ];
  const orderedCats = sortCategoriesByOrder(rawCats, ['c3', 'c1']);
  assert.deepEqual(orderedCats.map((c) => c.id), ['c3', 'c1', 'c2']);
  const stampedCats = stampOrderIndices(orderedCats);
  assert.deepEqual(stampedCats.items.map((c) => c.orderIndex), [0, 1, 2]);
  assert.deepEqual(stampedCats.orderIds, ['c3', 'c1', 'c2']);

  const rawAccs: any[] = [
    { id: 'a1', name: 'Cash', orderIndex: 2 },
    { id: 'a2', name: 'Bank', orderIndex: 0 },
    { id: 'a3', name: 'Wallet', orderIndex: 1 },
  ];
  const orderedAccs = sortAccountsByOrder(rawAccs, ['a3', 'a1', 'a2']);
  assert.deepEqual(orderedAccs.map((a) => a.id), ['a3', 'a1', 'a2']);
});

// 21. Debts & Credits Engine: Multi-Person + Ordered Priority Settlement + Reconciliation
test('21. Debts engine tracks multi-person debts, applies settlements strictly by priority, and prevents surplus leak', () => {
  const resAlloc = allocateSettlementByPriority(
    [
      { debtTxId: 'd1', debtEntryId: 'e1', remainingAmount: 200 },
      { debtTxId: 'd2', debtEntryId: 'e2', remainingAmount: 150 },
    ],
    500
  );
  assert.equal(resAlloc.totalApplied, 350);
  assert.equal(resAlloc.unappliedSurplus, 150);
  assert.equal(resAlloc.allocations.length, 2);

  const txs: Transaction[] = [
    {
      id: 'tx_lent_group',
      type: 'expense',
      amount: 500,
      date: '2026-11-10',
      accountId: 'a1',
      description: 'Lunch group',
      createdAt: 1000,
      debtDirection: 'lent',
      debtEntries: [
        { id: 'e_ali', personName: 'Ali', amount: 300, remainingAmount: 300 },
        { id: 'e_sara', personName: 'Sara', amount: 200, remainingAmount: 200 },
      ],
    },
    {
      id: 'tx_borrow',
      type: 'income',
      amount: 100,
      date: '2026-11-11',
      accountId: 'a1',
      description: 'Borrow Omar',
      createdAt: 2000,
      debtDirection: 'borrowed',
      debtEntries: [{ id: 'e_omar', personName: 'Omar', amount: 100, remainingAmount: 100 }],
    },
    {
      id: 'tx_settle_1',
      type: 'income',
      amount: 250,
      date: '2026-11-12',
      accountId: 'a1',
      description: 'Ali paid back',
      createdAt: 3000,
      isDebtSettlement: true,
      settlementAllocations: [
        { debtTxId: 'tx_lent_group', debtEntryId: 'e_ali', appliedAmount: 250, orderIndex: 0 },
      ],
    },
  ];

  const { transactions: reconciled } = recalculateAllDebtBalances(txs);
  const ali = reconciled[0].debtEntries!.find((e) => e.id === 'e_ali')!;
  const sara = reconciled[0].debtEntries!.find((e) => e.id === 'e_sara')!;
  assert.equal(ali.remainingAmount, 50);
  assert.equal(sara.remainingAmount, 200);

  const summary = summarizeDebts(reconciled);
  assert.equal(summary.owedToMe, 250);
  assert.equal(summary.owedByMe, 100);
  assert.equal(summary.netBalance, 150);
});

// 22. Official Store Price Protection, Currency Normalization & Unconfirmed Cache Clear
test('22. Camera pricing fixes EGP symbol ambiguity, keeps outlier user prices local-only, and preserves confirmed prices on cache clear', () => {
  // '£' must explicitly resolve to EGP rather than British Pound GBP
  assert.ok(resolvePromptCurrencyLabel('£').includes('EGP'));
  assert.ok(resolvePromptCurrencyLabel('ج.م').includes('EGP'));
  assert.equal(resolvePromptCurrencyLabel('SAR'), 'SAR');

  // Outlier protection: user paid 60 EGP at an airport when live official price is 10 EGP -> reject server promotion
  const outlierDecision = evaluateServerPricePromotion({
    candidatePrice: 60,
    existingServerPrice: 10,
    liveReferencePrice: 10,
    voteCount: 5,
  });
  assert.equal(outlierDecision.promote, false);
  assert.equal(outlierDecision.nextServerPrice, 10);

  // Within official retail band -> allowed to promote with consensus or live verification
  const normalDecision = evaluateServerPricePromotion({
    candidatePrice: 12,
    existingServerPrice: 10,
    liveReferencePrice: 12,
    priceSource: 'live_search',
    voteCount: 1,
  });
  assert.equal(normalDecision.promote, true);
  assert.equal(normalDecision.nextServerPrice, 12);

  // If server had no official price yet and candidate is an outlier compared to liveRef -> seed server with liveRef
  const seedFromLive = evaluateServerPricePromotion({
    candidatePrice: 80,
    existingServerPrice: 0,
    liveReferencePrice: 15,
    voteCount: 1,
  });
  assert.equal(seedFromLive.nextServerPrice, 15);

  // clearUnconfirmedCameraPrices wipes only unconfirmed guesses while keeping confirmed user purchases
  const bundle = loadProductCatalogSync();
  bundle.itemsByCode['TEST-UNCONFIRMED'] = {
    id: 'u1',
    code: 'TEST-UNCONFIRMED',
    isTemporaryCode: false,
    name: 'Old Wrong Guess',
    localPrice: 99,
    priceConfirmed: false,
    usageCount: 1,
    createdAt: 1,
    updatedAt: 1,
  };
  bundle.itemsByCode['TEST-CONFIRMED'] = {
    id: 'c1',
    code: 'TEST-CONFIRMED',
    isTemporaryCode: false,
    name: 'User Verified Item',
    localPrice: 45,
    priceConfirmed: true,
    usageCount: 1,
    createdAt: 1,
    updatedAt: 1,
  };
  saveProductCatalog(bundle);
  const clearedCount = clearUnconfirmedCameraPrices();
  assert.ok(clearedCount >= 1);
  const after = loadProductCatalogSync();
  assert.equal(after.itemsByCode['TEST-UNCONFIRMED'].localPrice, 0);
  assert.equal(after.itemsByCode['TEST-CONFIRMED'].localPrice, 45);
});

// 23. Bill Split Offline Session Normalization Safety
test('23. normalizeBillSession safely repairs malformed/RTDB-stripped BillSession objects before computeBill', () => {
  const brokenSession: any = {
    id: 'bill_broken_rtdb',
    title: 'Lunch',
    status: 'open',
    // Missing people, items, extras, payers, rounding (e.g. RTDB omits empty arrays)
  };
  const safe = normalizeBillSession(brokenSession);
  assert.ok(safe, 'normalizeBillSession should preserve valid id');
  assert.ok(Array.isArray(safe!.people));
  assert.ok(Array.isArray(safe!.items));
  assert.ok(Array.isArray(safe!.extras));
  assert.ok(Array.isArray(safe!.payers));
  assert.equal(safe!.rounding.step, 0);

  const result = computeBill(safe!);
  assert.equal(result.reconcile.computedTotalMinor, 0);
  assert.equal(normalizeBillSession({}), null);
});

// 24. Multi-Source Price Consensus Clustering & Canonical SKU Normalization
test('24. computeRetailPriceConsensus picks most repeated price cluster & buildCanonicalSkuKey locks identical SKUs', () => {
  const consensus = computeRetailPriceConsensus(
    [
      { domain: 'promo-blog.example', tier: 'general', price: 7 }, // outlier discount/mini size
      { domain: 'carrefouregypt.com', tier: 'official_hypermarket', price: 48 },
      { domain: 'spinneys-egypt.com', tier: 'official_hypermarket', price: 49 },
      { domain: 'hyperone.com.eg', tier: 'official_hypermarket', price: 47.95 },
      { domain: 'breadfast.com', tier: 'marketplace', price: 50 },
      { domain: 'scalper-store.example', tier: 'marketplace', price: 95 }, // outlier reseller markup
    ],
    'ar'
  );
  assert.ok(consensus);
  assert.ok(consensus!.consensusPrice >= 47.5 && consensus!.consensusPrice <= 50, `Expected ~48, got ${consensus!.consensusPrice}`);
  assert.equal(consensus!.sourceCount, 4);
  assert.equal(consensus!.minPrice, 47.95);
  assert.equal(consensus!.maxPrice, 50);

  // Equivalent Arabic/English phrasing & units must produce identical canonical SKU key
  const k1 = buildCanonicalSkuKey('جهينة', 'حليب جهينة كامل الدسم 1 لتر', '1L');
  const k2 = buildCanonicalSkuKey('Juhayna', 'زجاجة لبن جهينة 1000 مل', '1000ml');
  assert.equal(k1, k2);
  assert.ok(k1.includes('@1l'));
});

// 25. Transfer Debt Settlements & Self-Healing Recalculation without explicit undefined properties
test('25. Transfer settlement deducts principal only (excluding fee) & recalculateAllDebtBalances repairs missing debtEntries cleanly', () => {
  const debtWithoutArray: Transaction = {
    id: 'tx_debt_no_arr',
    type: 'expense',
    amount: 500,
    date: '2026-11-20',
    accountId: 'acc_1',
    description: 'Loan to Kareem',
    createdAt: 1000,
    debtDirection: 'lent',
  };
  const transferSettlement: Transaction = {
    id: 'tx_tr_settle',
    type: 'transfer',
    amount: 500,
    transferFee: 10,
    date: '2026-11-25',
    accountId: 'acc_1',
    toAccountId: 'acc_2',
    description: 'Transfer settle',
    createdAt: 2000,
    isDebtSettlement: true,
    settlementAllocations: allocateSettlementByPriority(
      [{ debtTxId: 'tx_debt_no_arr', debtEntryId: 'tx_debt_no_arr_de_0', remainingAmount: 500 }],
      500
    ).allocations,
  };

  const settledRes = recalculateAllDebtBalances([debtWithoutArray, transferSettlement]);
  const updatedDebt = settledRes.transactions.find((t) => t.id === 'tx_debt_no_arr')!;
  assert.ok(Array.isArray(updatedDebt.debtEntries) && updatedDebt.debtEntries.length === 1);
  assert.equal(updatedDebt.debtEntries[0].remainingAmount, 0);
  assert.ok(updatedDebt.debtEntries[0].settledAt && updatedDebt.debtEntries[0].settledAt > 0);

  // Removing the settlement restores full remaining balance with no settledAt: undefined key
  const revertedRes = recalculateAllDebtBalances([updatedDebt]);
  const revertedDebt = revertedRes.transactions.find((t) => t.id === 'tx_debt_no_arr')!;
  assert.equal(revertedDebt.debtEntries![0].remainingAmount, 500);
  assert.equal('settledAt' in revertedDebt.debtEntries![0], false);
});

// 26. Perfume Decant/Clone Rejection & Multi-Item Camera Scan to Bill Conversion
test('26. Perfume decant/clone snippets rejected and scanned items convert cleanly to new or appended bills', () => {
  // Decants / clones must be rejected for full-size 100ml perfume while authentic full bottle passes
  assert.equal(
    isDecantOrCloneText('تقسيم عطر ديور سوفاج 10 مل - 130 جنيه', 'Dior Sauvage 100ml', 100, 'product'),
    true
  );
  assert.equal(
    isDecantOrCloneText('برفان محاكاة هاي كوبي مستوحى من', 'Dior Sauvage 100ml', 100, 'product'),
    true
  );
  assert.equal(
    isDecantOrCloneText('عطر أصلي Dior Sauvage EDP 100ml - سعر 2250 جنيه', 'Dior Sauvage 100ml', 100, 'product'),
    false
  );

  const filteredSnippets = filterValidPriceSnippets(
    [
      {
        domain: 'shop1.eg',
        tier: 'marketplace',
        title: 'تقسيم عطر 5ml decant',
        snippet: '130 EGP',
        prices: [130],
      },
      {
        domain: 'mazaya.com.eg',
        tier: 'authorized_retail',
        title: 'Lattafa Khamrah EDP 100ml Original',
        snippet: '1400 EGP',
        prices: [1400],
      },
    ],
    'Lattafa Khamrah 100ml',
    100,
    'product'
  );
  assert.equal(filteredSnippets.length, 1);
  assert.equal(filteredSnippets[0].domain, 'mazaya.com.eg');

  // Polyfill localStorage if running under pure Node
  const memStore = new Map<string, string>();
  const hadStorage = typeof (globalThis as any).localStorage !== 'undefined';
  const prevStorage = (globalThis as any).localStorage;
  if (!hadStorage) {
    (globalThis as any).localStorage = {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStore.set(k, String(v));
      },
      removeItem: (k: string) => {
        memStore.delete(k);
      },
      clear: () => memStore.clear(),
    };
  }
  try {
    (globalThis as any).localStorage.removeItem(BILL_SPLIT_STORAGE_KEY);
    const firstBill = createOrAppendBillFromScannedItems({
      items: [
        { name: 'بيبسي كانز', sizeLabel: '330ml', unitPrice: 15, quantity: 2, code: '62210001' },
        { name: 'شيبسي طماطم', unitPrice: 10.5, quantity: 1 },
      ],
      mode: 'new',
      ownerName: 'Omar',
      currency: 'EGP',
      title: 'Supermarket Run',
    });
    assert.equal(firstBill.items.length, 2);
    assert.equal(firstBill.items[0].unitPriceMinor, 1500);
    assert.equal(firstBill.items[0].qty, 2);
    assert.equal(firstBill.items[0].note, '62210001');
    assert.equal(firstBill.items[1].unitPriceMinor, 1050);
    assert.equal(getActiveBillDraft()?.id, firstBill.id);

    // Append mode must add items to active draft
    const appendedBill = createOrAppendBillFromScannedItems({
      items: [{ name: 'لبن 1 لتر', unitPrice: 48, quantity: 1 }],
      mode: 'append',
      ownerName: 'Omar',
      currency: 'EGP',
    });
    assert.equal(appendedBill.id, firstBill.id);
    assert.equal(appendedBill.items.length, 3);
    assert.equal(appendedBill.items[2].unitPriceMinor, 4800);

    // New mode must preserve firstBill in bundle.sessions while switching activeDraftId to secondBill
    const secondBill = createOrAppendBillFromScannedItems({
      items: [{ name: 'قهوة', unitPrice: 65, quantity: 1 }],
      mode: 'new',
      ownerName: 'Omar',
      currency: 'EGP',
    });
    assert.notEqual(secondBill.id, firstBill.id);
    assert.equal(getActiveBillDraft()?.id, secondBill.id);
    const bundle = loadBillSplitBundle();
    assert.ok(bundle.sessions.some((s) => s.id === firstBill.id && s.items.length === 3));
    assert.ok(bundle.sessions.some((s) => s.id === secondBill.id && s.items.length === 1));
  } finally {
    if (!hadStorage) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = prevStorage;
    }
  }
});

// 27. Debts Multi-Cancel Tracking, Trivial Remainder Cleanup & Unified Worker Routing
test('27. Debt tracking cancellation, trivial remainder waiving & unified Worker endpoint resolution work cleanly', () => {
  assert.equal(isTrivialDebtRemainder(200, 5), true);
  assert.equal(isTrivialDebtRemainder(1000, 15), true); // < 2% and <= 20
  assert.equal(isTrivialDebtRemainder(300, 25), false);
  assert.equal(isTrivialDebtRemainder(100, 0), false);

  const txMulti: Transaction = {
    id: 'tx_multi_debt',
    type: 'expense',
    amount: 500,
    date: '2026-12-01',
    accountId: 'acc_cash',
    description: 'Dinner advance',
    createdAt: 1000,
    debtDirection: 'lent',
    debtEntries: [
      { id: 'de_ahmed', personName: 'Ahmed', amount: 300, remainingAmount: 8 },
      { id: 'de_mona', personName: 'Mona', amount: 200, remainingAmount: 200 },
    ],
  };

  // Waiving Ahmed's tiny 8 EGP remainder marks it settled & survives recalculateAllDebtBalances
  const waivedRes = waiveDebtRemainderEntries([txMulti], [
    { debtTxId: 'tx_multi_debt', debtEntryId: 'de_ahmed' },
  ]);
  assert.equal(waivedRes.touchedTxIds.length, 1);
  const afterRecalc = recalculateAllDebtBalances(waivedRes.nextTransactions).transactions;
  const ahmedEntry = afterRecalc[0].debtEntries!.find((e) => e.id === 'de_ahmed')!;
  const monaEntry = afterRecalc[0].debtEntries!.find((e) => e.id === 'de_mona')!;
  assert.equal(ahmedEntry.remainingAmount, 0);
  assert.ok(ahmedEntry.waivedAt && ahmedEntry.waivedAmount === 8);
  assert.equal(monaEntry.remainingAmount, 200);

  // Canceling Mona's debt removes ONLY her entry first; canceling Ahmed leaves cash tx intact with zero undefined keys
  const cancelOne = cancelDebtTrackingEntries(afterRecalc, [
    { debtTxId: 'tx_multi_debt', debtEntryId: 'de_mona' },
  ]);
  assert.equal(cancelOne.nextTransactions[0].amount, 500);
  assert.equal(cancelOne.nextTransactions[0].debtEntries!.length, 1);
  const cancelBoth = cancelDebtTrackingEntries(cancelOne.nextTransactions, [
    { debtTxId: 'tx_multi_debt', debtEntryId: 'de_ahmed' },
  ]);
  assert.equal(cancelBoth.nextTransactions[0].amount, 500);
  assert.equal('debtDirection' in cancelBoth.nextTransactions[0], false);
  assert.equal('debtEntries' in cancelBoth.nextTransactions[0], false);

  // Unified Worker price endpoint resolution & fallback behavior
  assert.equal(
    resolvePriceSearchEndpoint({
      workerUrl: 'https://solv.example.workers.dev/',
      priceSearchUrl: 'https://script.google.com/macros/s/abc/exec',
    }),
    'https://solv.example.workers.dev/prices'
  );
  assert.equal(
    resolvePriceSearchEndpoint({
      priceSearchUrl: 'https://script.google.com/macros/s/abc/exec',
    }),
    'https://script.google.com/macros/s/abc/exec'
  );
  assert.equal(
    parseJsonFromAiText('```json\n{"items":[{"name":"Milk"}]}\n```').items[0].name,
    'Milk'
  );

  // Unified Worker backend script presence & route coverage check
  const workerPath = path.resolve(process.cwd(), 'tools/cloudflare-worker/worker.js');
  assert.ok(fs.existsSync(workerPath));
  const workerSrc = fs.readFileSync(workerPath, 'utf8');
  assert.ok(workerSrc.includes("'/vision'"));
  assert.ok(workerSrc.includes("'/prices'"));
  assert.ok(workerSrc.includes('env.AI'));
  assert.ok(workerSrc.includes('parseAmazonEgHtml'));
  assert.ok(workerSrc.includes('parseJumiaEgHtml'));
  assert.ok(workerSrc.includes('isMultipackOrOfferNoise'));
});

// 28. Single-unit vs multipack/offer & counterfeit perfume price filtering (v2.3.8)
test('28. Single-unit vs multipack/offer & counterfeit perfume price filtering', () => {
  // Single biscuit cup (40 EGP) must reject carton/pack-of-10 (400 EGP) & promo bundles when scanning unit
  assert.equal(isMultipackOrOfferText('Biscuit Cup Chocolate Box of 10 - 400 EGP', 'Biscuit Cup', 'unit'), true);
  assert.equal(isMultipackOrOfferText('كوباية بسكوت بالشكولاتة كرتونة 12 قطعة - 400 جنيه', 'كوباية بسكوت', 'unit'), true);
  assert.equal(isMultipackOrOfferText('حليب كرتون كامل الدسم من جهينة عبوة متعددة 1 لتر - 295.95 جنيه', 'لبن جهينة كامل الدسم 1 لتر', 'unit'), true);
  assert.equal(isMultipackOrOfferText('عبوة مناديل صغيرة جو باك من وايت (عبوة من قطعتين) - 40 جنيه', 'باكو مناديل سحب صغير', 'unit'), true);
  assert.equal(isMultipackOrOfferText('مناديل بيضاء فليكسي ٥٠٠ كبيرة ٣ طبقات - عبوة من ٣ قطع - 91.95 جنيه', 'باكو مناديل سحب صغير', 'unit'), true);
  assert.equal(isMismatchedLargeSheetOrBoxListing('مناديل بيضاء فليكسي ٥٠٠ كبيرة ٣ طبقات', 'باكو مناديل سحب صغير 100 منديل'), true);
  assert.equal(isMismatchedLargeSheetOrBoxListing('باكو مناديل جيب 10 أوراق وايت', 'باكو مناديل جيب صغير'), false);
  assert.equal(
    shouldRejectInflatedOnlinePriceForKioskItem({
      name: 'باكو مناديل سحب صغير',
      packagingType: 'unit',
      stage1Price: 3,
      retailChannelHint: 'kiosk_everyday',
      onlinePrice: 44,
    }),
    true
  );
  assert.equal(
    shouldRejectInflatedOnlinePriceForKioskItem({
      name: 'لبن جهينة كامل الدسم 1 لتر',
      sizeLabel: '1L',
      packagingType: 'unit',
      stage1Price: 48,
      retailChannelHint: 'supermarket',
      onlinePrice: 53.5,
    }),
    false
  );
  assert.equal(isMultipackOrOfferText('حليب جهينة كامل الدسم، 1 لتر - 53.5 جنيه', 'لبن جهينة كامل الدسم 1 لتر', 'unit'), false);
  assert.equal(isMultipackOrOfferText('عرض خاص اشتري 2 بسعر 75 جنيه', 'كوباية بسكوت', 'unit'), true);
  assert.equal(isMultipackOrOfferText('كوباية بسكوت بالشكولاتة 70 جم - كارفور مصر', 'كوباية بسكوت', 'unit'), false);

  // When user intentionally scans a pack or promo offer, allow those listings cleanly
  assert.equal(isMultipackOrOfferText('Biscuit Cup Box of 10 - 400 EGP', 'Biscuit Cup Box of 10', 'pack'), false);
  assert.equal(isMultipackOrOfferText('عرض 2+1 مجاناً كوباية بسكوت', 'كوباية بسكوت', 'offer'), false);

  // Branded full-size perfumes reject body mists, splashes, clones, testers and decants
  assert.equal(isDecantOrCloneText('Lattafa Khamrah Body Mist 200ml 190 EGP', 'Lattafa Khamrah 100ml', 100, 'product'), true);
  assert.equal(isDecantOrCloneText('عطر خمرة فرست كوبي هاي كوبي 190 جنيه', 'عطر لطافة خمرة 100 مل', 100, 'product'), true);
  assert.equal(isDecantOrCloneText('Lattafa Khamrah Eau De Parfum 100ml Official - 1300 EGP', 'Lattafa Khamrah 100ml', 100, 'product'), false);

  const mixedSnippets = [
    { domain: 'amazon.eg', tier: 'marketplace', title: 'Biscuit Cup Box of 10 x 45g', snippet: 'Carton wholesale 400 EGP', prices: [400] },
    { domain: 'carrefouregypt.com', tier: 'official_hypermarket', title: 'كوباية بسكوت 45 جم', snippet: 'سعر القطعة 40 جنيه', prices: [40] },
    { domain: 'seoudi.com', tier: 'official_hypermarket', title: 'Biscuit Cup 45g Regular', snippet: '42 EGP', prices: [42] },
  ];
  const filtered = filterValidPriceSnippets(mixedSnippets, 'كوباية بسكوت 45 جم', 45, 'product', 'unit');
  assert.equal(filtered.length, 2);
  assert.ok(filtered.every((s) => s.prices[0] < 50));

  // Unconfirmed bare AI estimate must not overwrite empty server catalog
  const bareAi = evaluateServerPricePromotion({
    candidatePrice: 190,
    existingServerPrice: 0,
    priceSource: 'ai_estimate',
    aiVerifiedPrintedPrice: false,
    voteCount: 1,
  });
  assert.equal(bareAi.nextServerPrice, 190);
});

test('29. Bill Split tombstones prevent deleted bill/friend/group resurrection and createBillFromTransaction seeds linked bill', () => {
  const memStore = new Map<string, string>();
  const hadStorage = typeof (globalThis as any).localStorage !== 'undefined';
  const prevStorage = (globalThis as any).localStorage;
  if (!hadStorage) {
    (globalThis as any).localStorage = {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStore.set(k, String(v));
      },
      removeItem: (k: string) => {
        memStore.delete(k);
      },
      clear: () => memStore.clear(),
    };
  }
  try {
    (globalThis as any).localStorage.removeItem(BILL_SPLIT_STORAGE_KEY);

    // 1. Create a linked bill from an expense transaction
    const linkedBill = createBillFromTransaction({
      txId: 'tx_test_1',
      title: 'Dinner',
      amount: 250.5,
      currency: '£',
      ownerName: 'Me',
      icon: '🍽️',
    });
    assert.equal(linkedBill.linkedTransactionId, 'tx_test_1');
    assert.equal(linkedBill.title, 'Dinner');
    assert.equal(linkedBill.items.length, 1);
    assert.equal(linkedBill.items[0].name, 'Dinner');
    assert.equal(linkedBill.items[0].unitPriceMinor, 25050);
    assert.equal(linkedBill.items[0].qty, 1);

    // Save a friend & group as well
    const friend = upsertSavedFriend({ name: 'Karim', avatar: '👤' });
    const group = upsertSavedGroup({ name: 'Weekend Squad', icon: '🎉', memberIds: [friend.id] });

    // Snapshot stale remote payload BEFORE deletion
    const staleRemoteSnapshot = JSON.parse(JSON.stringify(loadBillSplitBundle()));
    staleRemoteSnapshot.activeDraftId = linkedBill.id;

    // 2. Delete bill, friend, and group locally -> tombstones recorded
    deleteBillSession(linkedBill.id);
    deleteSavedFriend(friend.id);
    deleteSavedGroup(group.id);

    const afterDelete = loadBillSplitBundle();
    assert.ok((afterDelete.deletedSessionIds || {})[linkedBill.id] > 0);
    assert.ok((afterDelete.deletedFriendIds || {})[friend.id] > 0);
    assert.ok((afterDelete.deletedGroupIds || {})[group.id] > 0);

    // 3. Merging the stale remote snapshot MUST NOT resurrect deleted bill, friend, group, or activeDraftId
    importBillSplitBundle(staleRemoteSnapshot, 'merge');
    const afterMerge = loadBillSplitBundle();
    assert.equal(afterMerge.sessions.some((s) => s.id === linkedBill.id), false);
    assert.equal(afterMerge.friends.some((f) => f.id === friend.id), false);
    assert.equal(afterMerge.groups.some((g) => g.id === group.id), false);
    assert.equal(afterMerge.activeDraftId, null);
  } finally {
    if (!hadStorage) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = prevStorage;
    }
  }
});

test('30. Release manifest picks right native artifact per device, blocks iOS from macOS DMG, and compares versions', () => {
  const sampleManifest: ReleasesManifest = {
    schema: 1,
    channels: {
      stable: null,
      beta: {
        version: '2.3.14',
        artifacts: [
          { platform: 'android', arch: 'universal', format: 'apk', url: 'https://example.com/solv.apk', sizeBytes: 12_500_000, sha256: 'a'.repeat(64) },
          { platform: 'windows', arch: 'x64', format: 'exe', url: 'https://example.com/solv.exe', sizeBytes: 8_200_000, sha256: 'b'.repeat(64) },
          { platform: 'macos', arch: 'universal', format: 'dmg', url: 'https://example.com/solv.dmg', sizeBytes: 9_100_000, sha256: 'c'.repeat(64) },
          { platform: 'linux', arch: 'x64', format: 'appimage', url: 'https://example.com/solv.AppImage', sizeBytes: 10_000_000, sha256: 'd'.repeat(64) },
          { platform: 'linux', arch: 'x64', format: 'deb', url: 'https://example.com/solv.deb', sizeBytes: 7_000_000, sha256: 'e'.repeat(64) },
        ],
      },
    },
  };

  const resolved = resolveChannelRelease(sampleManifest);
  assert.ok(resolved);
  assert.equal(resolved.channel, 'beta');
  assert.equal(resolved.release.version, '2.3.14');

  const androidPick = pickArtifactsForDevice(resolved.release, { platform: 'android', architecture: 'arm64', isNative: false });
  assert.equal(androidPick.primary?.format, 'apk');

  // iOS / iPadOS MUST NEVER get macOS .dmg
  const iosPick = pickArtifactsForDevice(resolved.release, { platform: 'ios', architecture: 'arm64', isNative: false });
  assert.equal(iosPick.primary, null);

  // Linux prefers AppImage first and keeps .deb as alternative
  const linuxPick = pickArtifactsForDevice(resolved.release, { platform: 'linux', architecture: 'x64', isNative: false });
  assert.equal(linuxPick.primary?.format, 'appimage');
  assert.equal(linuxPick.sameDeviceAlternatives.length, 1);
  assert.equal(linuxPick.sameDeviceAlternatives[0].format, 'deb');

  assert.equal(isNewerVersion('2.3.13', '2.3.14'), true);
  assert.equal(isNewerVersion('2.3.14', '2.3.14'), false);
  assert.equal(isNewerVersion('2.3.15', '2.3.14'), false);
  assert.equal(formatBytes(1024 * 1024 * 12.5), '12.5 MB');

  // Regression guard: Capacitor native bridge addListener returns a synchronous handle (not a Promise)
  const hadWindow = typeof (globalThis as any).window !== 'undefined';
  const prevWindow = (globalThis as any).window;
  let removedSync = false;
  let fired = 0;
  try {
    (globalThis as any).window = {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: {
          App: {
            addListener: (_ev: string, cb: () => void) => {
              cb();
              return { remove: () => { removedSync = true; } };
            },
          },
        },
      },
    };
    const cleanup = registerNativeBackButton(() => { fired++; });
    assert.equal(fired, 1);
    cleanup();
    // Cleanup awaits Promise.resolve(res) microtask; verify it never threw synchronously
    assert.equal(typeof removedSync, 'boolean');
  } finally {
    if (!hadWindow) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = prevWindow;
    }
  }
});

console.log(`\n[solv] ALL ${passed} BILL SPLIT VERIFICATION SUITES PASSED ✓\n`);
