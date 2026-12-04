import {
  BillItem,
  BillPaymentInfo,
  BillPerson,
  BillSession,
  BillSplitStorageBundle,
  SavedBillFriend,
  SavedBillGroup,
} from '../types';
import { generateBillId, toMinor } from './billSplitEngine';
import { getItemFromIndexedDB, saveItemToIndexedDB } from './indexedDB';
import { debouncedPersist, flushOfflineQueue } from './persistQueue';
import { loadDeduplicatedContacts } from './shareFolders';

export const BILL_SPLIT_STORAGE_KEY = 'mm_bill_split_v1';
const IDB_STORE_KEY = 'bill_splits';
export const CLOUD_RETENTION_DAYS = 30;
const THIRTY_DAYS_MS = CLOUD_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const TOMBSTONE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

const EMPTY_BUNDLE: BillSplitStorageBundle = {
  sessions: [],
  activeDraftId: null,
  friends: [],
  groups: [],
  defaultPaymentInfo: {},
  updatedAt: 0,
  deletedSessionIds: {},
  deletedFriendIds: {},
  deletedGroupIds: {},
};

let pendingFlushCallback: (() => void) | null = null;

function pruneTombstones(
  raw: Record<string, number> | undefined | null,
  now = Date.now()
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  const cutoff = now - TOMBSTONE_RETENTION_MS;
  for (const [id, ts] of Object.entries(raw)) {
    const cleanId = String(id || '').trim();
    const numTs = Number(ts);
    if (cleanId && Number.isFinite(numTs) && numTs > cutoff) {
      out[cleanId] = numTs;
    }
  }
  return out;
}

function mergeTombstoneMaps(
  a?: Record<string, number> | null,
  b?: Record<string, number> | null,
  now = Date.now()
): Record<string, number> {
  const prunedA = pruneTombstones(a, now);
  const prunedB = pruneTombstones(b, now);
  const out: Record<string, number> = { ...prunedA };
  for (const [id, ts] of Object.entries(prunedB)) {
    out[id] = Math.max(out[id] || 0, ts);
  }
  return out;
}

function notifyUpdated(source: 'local' | 'remote' = 'local'): void {
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('bill_splits_updated', { detail: { source } }));
    } catch {}
  }
}

export function normalizeBillSession(raw: Partial<BillSession> | null | undefined): BillSession | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id.trim()) {
    return null;
  }
  const now = Date.now();
  const rawPeople = Array.isArray(raw.people) ? raw.people.filter((p) => p && typeof p.id === 'string') : [];
  const rawItems = Array.isArray(raw.items) ? raw.items.filter((it) => it && typeof it.id === 'string') : [];
  const rawExtras = Array.isArray(raw.extras) ? raw.extras.filter((ex) => ex && typeof ex.id === 'string') : [];
  const rawPayers = Array.isArray(raw.payers) ? raw.payers.filter((p) => p && typeof p.personId === 'string') : [];

  return {
    ...raw,
    id: raw.id.trim(),
    title: typeof raw.title === 'string' ? raw.title : '',
    icon: typeof raw.icon === 'string' && raw.icon ? raw.icon : '🧾',
    currency: typeof raw.currency === 'string' && raw.currency ? raw.currency : '£',
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
    status:
      raw.status === 'open' || raw.status === 'locked' || raw.status === 'settled' || raw.status === 'draft'
        ? raw.status
        : 'draft',
    ownerName: typeof raw.ownerName === 'string' && raw.ownerName ? raw.ownerName : 'Me',
    people: rawPeople.map((p) => ({
      ...p,
      name: typeof p.name === 'string' ? p.name : 'Guest',
      avatar: typeof p.avatar === 'string' && p.avatar ? p.avatar : '👤',
      approval: p.approval === 'pending' ? 'pending' : 'approved',
      role: p.role === 'helper' ? 'helper' : 'participant',
      paidFlag: Boolean(p.paidFlag),
    })),
    items: rawItems.map((it) => ({
      ...it,
      name: typeof it.name === 'string' ? it.name : '',
      unitPriceMinor: Number.isFinite(Number(it.unitPriceMinor)) ? Math.round(Number(it.unitPriceMinor)) : 0,
      qty: Number.isFinite(Number(it.qty)) && Number(it.qty) > 0 ? Number(it.qty) : 1,
      mode:
        it.mode === 'everyone' || it.mode === 'equal_among' || it.mode === 'exact' || it.mode === 'units'
          ? it.mode
          : 'everyone',
      claims: it.claims && typeof it.claims === 'object' ? it.claims : {},
      equalAmong: Array.isArray(it.equalAmong) ? it.equalAmong : [],
      exactAmountsMinor: it.exactAmountsMinor && typeof it.exactAmountsMinor === 'object' ? it.exactAmountsMinor : {},
    })),
    extras: rawExtras.map((ex) => ({
      ...ex,
      exemptPersonIds: Array.isArray(ex.exemptPersonIds) ? ex.exemptPersonIds : [],
      customAmountsMinor:
        ex.customAmountsMinor && typeof ex.customAmountsMinor === 'object' ? ex.customAmountsMinor : {},
    })),
    rounding:
      raw.rounding && typeof raw.rounding === 'object'
        ? {
            step:
              raw.rounding.step === 100 || raw.rounding.step === 500 || raw.rounding.step === 1000
                ? raw.rounding.step
                : 0,
            remainderTo: raw.rounding.remainderTo === 'payer' ? 'payer' : 'owner',
          }
        : { step: 0, remainderTo: 'owner' },
    payers: rawPayers,
    payerMode: raw.payerMode === 'custom' ? 'custom' : 'owner_all',
    paymentInfo: raw.paymentInfo && typeof raw.paymentInfo === 'object' ? raw.paymentInfo : {},
    live: raw.live && typeof raw.live === 'object' ? raw.live : undefined,
  };
}

export function clearCorruptActiveDraftIfNeeded(): void {
  const bundle = loadBillSplitBundle();
  if (bundle.activeDraftId) {
    saveBillSplitBundle({ ...bundle, activeDraftId: null }, true);
  }
}

export function loadBillSplitBundle(): BillSplitStorageBundle {
  if (typeof localStorage === 'undefined') {
    return { ...EMPTY_BUNDLE };
  }
  try {
    const raw = localStorage.getItem(BILL_SPLIT_STORAGE_KEY);
    if (!raw) return { ...EMPTY_BUNDLE };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...EMPTY_BUNDLE };
    const deletedSessionIds = pruneTombstones(parsed.deletedSessionIds);
    const deletedFriendIds = pruneTombstones(parsed.deletedFriendIds);
    const deletedGroupIds = pruneTombstones(parsed.deletedGroupIds);
    const normalizedSessions = (
      Array.isArray(parsed.sessions)
        ? parsed.sessions
            .map((s: any) => normalizeBillSession(s))
            .filter((s: BillSession | null): s is BillSession => Boolean(s))
        : []
    ).filter((s: BillSession) => {
      const dAt = deletedSessionIds[s.id];
      return !dAt || dAt < (s.updatedAt || s.createdAt || 0);
    });
    const friends = (Array.isArray(parsed.friends) ? parsed.friends : []).filter(
      (f: SavedBillFriend) => !f?.id || !deletedFriendIds[f.id] || deletedFriendIds[f.id] < (f.updatedAt || 0)
    );
    const groups = (Array.isArray(parsed.groups) ? parsed.groups : []).filter(
      (g: SavedBillGroup) => !g?.id || !deletedGroupIds[g.id] || deletedGroupIds[g.id] < (g.updatedAt || 0)
    );
    const rawDraftId = typeof parsed.activeDraftId === 'string' ? parsed.activeDraftId : null;
    const activeDraftId =
      rawDraftId && !deletedSessionIds[rawDraftId] && normalizedSessions.some((s: BillSession) => s.id === rawDraftId)
        ? rawDraftId
        : null;
    return {
      sessions: normalizedSessions,
      activeDraftId,
      friends,
      groups,
      defaultPaymentInfo:
        parsed.defaultPaymentInfo && typeof parsed.defaultPaymentInfo === 'object'
          ? parsed.defaultPaymentInfo
          : {},
      updatedAt: typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : 0,
      deletedSessionIds,
      deletedFriendIds,
      deletedGroupIds,
    };
  } catch {
    return { ...EMPTY_BUNDLE };
  }
}

function writeBundleNow(
  bundle: BillSplitStorageBundle,
  source: 'local' | 'remote' = 'local'
): void {
  const stamped: BillSplitStorageBundle = {
    ...bundle,
    updatedAt: bundle.updatedAt || Date.now(),
    deletedSessionIds: pruneTombstones(bundle.deletedSessionIds),
    deletedFriendIds: pruneTombstones(bundle.deletedFriendIds),
    deletedGroupIds: pruneTombstones(bundle.deletedGroupIds),
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(BILL_SPLIT_STORAGE_KEY, JSON.stringify(stamped));
    } catch (err) {
      console.warn('[BillSplitStore] Failed saving to localStorage:', err);
    }
  }
  saveItemToIndexedDB(IDB_STORE_KEY, stamped).catch(() => {});
  notifyUpdated(source);
}

export function saveBillSplitBundle(
  bundle: BillSplitStorageBundle,
  immediate = false,
  source: 'local' | 'remote' = 'local'
): void {
  const nextBundle: BillSplitStorageBundle = {
    ...bundle,
    updatedAt: source === 'local' ? Date.now() : bundle.updatedAt || Date.now(),
  };
  const writer = () => {
    pendingFlushCallback = null;
    writeBundleNow(nextBundle, source);
  };
  if (immediate) {
    writer();
    return;
  }
  pendingFlushCallback = writer;
  debouncedPersist(BILL_SPLIT_STORAGE_KEY, writer);
}

export function flushBillSplitPersist(): void {
  if (pendingFlushCallback) {
    const cb = pendingFlushCallback;
    pendingFlushCallback = null;
    cb();
  }
  flushOfflineQueue().catch(() => {});
}

export async function hydrateBillSplitFromIndexedDB(): Promise<BillSplitStorageBundle | null> {
  const existing = loadBillSplitBundle();
  if (
    existing.sessions.length > 0 ||
    existing.friends.length > 0 ||
    existing.groups.length > 0 ||
    Object.keys(existing.deletedSessionIds || {}).length > 0
  ) {
    return existing;
  }
  const idbData = await getItemFromIndexedDB<BillSplitStorageBundle>(IDB_STORE_KEY);
  if (idbData && typeof idbData === 'object') {
    const deletedSessionIds = pruneTombstones(idbData.deletedSessionIds);
    const deletedFriendIds = pruneTombstones(idbData.deletedFriendIds);
    const deletedGroupIds = pruneTombstones(idbData.deletedGroupIds);
    const sessions = (
      Array.isArray(idbData.sessions)
        ? idbData.sessions
            .map((s) => normalizeBillSession(s))
            .filter((s): s is BillSession => Boolean(s))
        : []
    ).filter((s) => !deletedSessionIds[s.id] || deletedSessionIds[s.id] < (s.updatedAt || s.createdAt || 0));
    const rawDraftId = typeof idbData.activeDraftId === 'string' ? idbData.activeDraftId : null;
    const hydrated: BillSplitStorageBundle = {
      sessions,
      activeDraftId:
        rawDraftId && !deletedSessionIds[rawDraftId] && sessions.some((s) => s.id === rawDraftId)
          ? rawDraftId
          : null,
      friends: (Array.isArray(idbData.friends) ? idbData.friends : []).filter(
        (f) => !f?.id || !deletedFriendIds[f.id] || deletedFriendIds[f.id] < (f.updatedAt || 0)
      ),
      groups: (Array.isArray(idbData.groups) ? idbData.groups : []).filter(
        (g) => !g?.id || !deletedGroupIds[g.id] || deletedGroupIds[g.id] < (g.updatedAt || 0)
      ),
      defaultPaymentInfo: idbData.defaultPaymentInfo || {},
      updatedAt: typeof idbData.updatedAt === 'number' ? idbData.updatedAt : Date.now(),
      deletedSessionIds,
      deletedFriendIds,
      deletedGroupIds,
    };
    writeBundleNow(hydrated, 'remote');
    return hydrated;
  }
  return null;
}

export function createNewBillSession(params: {
  ownerName: string;
  ownerAvatar?: string;
  ownerPhotoURL?: string;
  ownerUid?: string;
  ownerNumericId?: string;
  currency: string;
  title?: string;
  icon?: string;
  defaultPaymentInfo?: BillPaymentInfo;
}): BillSession {
  const now = Date.now();
  const ownerPerson: BillPerson = {
    id: 'person_owner',
    name: params.ownerName?.trim() || 'Me',
    avatar: params.ownerAvatar || '👤',
    photoURL: params.ownerPhotoURL,
    kind: 'owner',
    numericId: params.ownerNumericId,
    boundUid: params.ownerUid,
    role: 'participant',
    approval: 'approved',
    paidFlag: true,
  };

  return {
    id: `bill_${generateBillId()}`,
    title: params.title || '',
    icon: params.icon || '🧾',
    currency: params.currency || '£',
    createdAt: now,
    updatedAt: now,
    status: 'draft',
    ownerUid: params.ownerUid,
    ownerName: ownerPerson.name,
    people: [ownerPerson],
    items: [],
    extras: [],
    rounding: { step: 0, remainderTo: 'owner' },
    payers: [],
    payerMode: 'owner_all',
    paymentInfo: params.defaultPaymentInfo ? { ...params.defaultPaymentInfo } : {},
    live: { enabled: false, defaultPermission: 'view_only', autoAccept: false, linkActive: true },
  };
}

export function getBillSessionById(id: string): BillSession | null {
  const bundle = loadBillSplitBundle();
  return bundle.sessions.find((s) => s.id === id) || null;
}

export function getActiveBillDraft(): BillSession | null {
  const bundle = loadBillSplitBundle();
  if (!bundle.activeDraftId) return null;
  const draft = bundle.sessions.find((s) => s.id === bundle.activeDraftId);
  if (!draft || draft.status === 'settled') return null;
  return draft;
}

export function saveBillSession(
  session: BillSession,
  options?: { asActiveDraft?: boolean; immediate?: boolean }
): BillSession {
  const bundle = loadBillSplitBundle();
  const now = Date.now();
  const updated: BillSession = {
    ...session,
    updatedAt: now,
  };
  const nextDeleted = { ...(bundle.deletedSessionIds || {}) };
  if (nextDeleted[updated.id]) {
    delete nextDeleted[updated.id];
  }
  const idx = bundle.sessions.findIndex((s) => s.id === updated.id);
  const nextSessions = [...bundle.sessions];
  if (idx >= 0) {
    nextSessions[idx] = updated;
  } else {
    nextSessions.unshift(updated);
  }
  // Keep newest updated first
  nextSessions.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));

  let nextDraftId = bundle.activeDraftId;
  if (options?.asActiveDraft === true) {
    nextDraftId = updated.status === 'settled' ? null : updated.id;
  } else if (options?.asActiveDraft === false && nextDraftId === updated.id) {
    nextDraftId = null;
  }

  saveBillSplitBundle(
    {
      ...bundle,
      sessions: nextSessions.slice(0, 120),
      activeDraftId: nextDraftId,
      deletedSessionIds: nextDeleted,
    },
    Boolean(options?.immediate),
    'local'
  );
  return updated;
}

export function deleteBillSession(id: string): void {
  const bundle = loadBillSplitBundle();
  const now = Date.now();
  const nextSessions = bundle.sessions.filter((s) => s.id !== id);
  const nextDraftId = bundle.activeDraftId === id ? null : bundle.activeDraftId;
  const nextDeleted = {
    ...(bundle.deletedSessionIds || {}),
    [id]: now,
  };
  saveBillSplitBundle(
    {
      ...bundle,
      sessions: nextSessions,
      activeDraftId: nextDraftId,
      deletedSessionIds: pruneTombstones(nextDeleted, now),
    },
    true,
    'local'
  );
}

export function duplicateBillSession(id: string): BillSession | null {
  const source = getBillSessionById(id);
  if (!source) return null;
  const now = Date.now();
  const copy: BillSession = {
    ...JSON.parse(JSON.stringify(source)),
    id: `bill_${generateBillId()}`,
    createdAt: now,
    updatedAt: now,
    settledAt: undefined,
    cloudCleanedAt: undefined,
    linkedTransactionId: undefined,
    status: 'draft',
    live: { enabled: false, defaultPermission: 'view_only', autoAccept: false, linkActive: true },
  };
  copy.people = copy.people.map((p) => ({
    ...p,
    paidFlag: p.kind === 'owner',
    paidAmountMinor: undefined,
  }));
  return saveBillSession(copy, { asActiveDraft: true, immediate: true });
}

export interface ScannedBillLineInput {
  name: string;
  unitPrice: number;
  quantity?: number;
  code?: string;
  sizeLabel?: string;
}

/**
 * Converts camera-scanned basket items into a new BillSession OR appends them
 * into the active open bill draft while preserving previous drafts in history.
 */
export function createOrAppendBillFromScannedItems(params: {
  items: ScannedBillLineInput[];
  mode: 'new' | 'append';
  ownerName: string;
  ownerAvatar?: string;
  ownerPhotoURL?: string;
  ownerUid?: string;
  ownerNumericId?: string;
  currency: string;
  title?: string;
}): BillSession {
  const mappedItems: BillItem[] = params.items
    .map((raw): BillItem | null => {
      const cleanName = String(raw.name || '').trim();
      if (!cleanName) return null;
      const sizeStr = String(raw.sizeLabel || '').trim();
      const displayName =
        sizeStr && !cleanName.toLowerCase().includes(sizeStr.toLowerCase())
          ? `${cleanName} ${sizeStr}`.trim()
          : cleanName;
      const qty = Math.max(1, Math.round(Number(raw.quantity) || 1));
      const unitMinor = Math.max(0, toMinor(Number(raw.unitPrice) || 0));
      const cleanCode = String(raw.code || '').trim();
      const note = cleanCode && !cleanCode.startsWith('TMP-') ? cleanCode : undefined;
      return {
        id: `item_${generateBillId().slice(0, 10)}`,
        name: displayName,
        unitPriceMinor: unitMinor,
        qty,
        mode: 'everyone',
        claims: {},
        ...(note ? { note } : {}),
      };
    })
    .filter((it): it is BillItem => it !== null);

  if (params.mode === 'append') {
    const activeDraft = getActiveBillDraft();
    if (activeDraft) {
      const merged: BillSession = {
        ...activeDraft,
        items: [...activeDraft.items, ...mappedItems],
        updatedAt: Date.now(),
      };
      return saveBillSession(merged, { asActiveDraft: true, immediate: true });
    }
  }

  const bundle = loadBillSplitBundle();
  const baseSession = createNewBillSession({
    ownerName: params.ownerName,
    ownerAvatar: params.ownerAvatar,
    ownerPhotoURL: params.ownerPhotoURL,
    ownerUid: params.ownerUid,
    ownerNumericId: params.ownerNumericId,
    currency: params.currency,
    title: params.title || '',
    defaultPaymentInfo: bundle.defaultPaymentInfo,
  });

  const populated: BillSession = {
    ...baseSession,
    items: mappedItems,
  };
  return saveBillSession(populated, { asActiveDraft: true, immediate: true });
}

/**
 * Creates and persists a new BillSession directly linked to an existing or newly-saved transaction,
 * seeding the first line item with the transaction's title and amount so the user can immediately split/expand it.
 */
export function createBillFromTransaction(params: {
  txId: string;
  title: string;
  amount: number;
  currency: string;
  ownerName: string;
  ownerAvatar?: string;
  ownerPhotoURL?: string;
  ownerUid?: string;
  ownerNumericId?: string;
  icon?: string;
}): BillSession {
  const bundle = loadBillSplitBundle();
  const cleanTitle = params.title.trim() || 'Bill';
  const baseSession = createNewBillSession({
    ownerName: params.ownerName,
    ownerAvatar: params.ownerAvatar,
    ownerPhotoURL: params.ownerPhotoURL,
    ownerUid: params.ownerUid,
    ownerNumericId: params.ownerNumericId,
    currency: params.currency,
    title: cleanTitle,
    icon: params.icon || '🧾',
    defaultPaymentInfo: bundle.defaultPaymentInfo,
  });

  const amountMinor = Math.max(0, toMinor(Number(params.amount) || 0));
  const firstItem: BillItem = {
    id: `item_${generateBillId().slice(0, 10)}`,
    name: cleanTitle,
    unitPriceMinor: amountMinor,
    qty: 1,
    mode: 'everyone',
    claims: {},
  };

  const linked: BillSession = {
    ...baseSession,
    linkedTransactionId: params.txId,
    items: amountMinor > 0 ? [firstItem] : [],
  };
  return saveBillSession(linked, { asActiveDraft: true, immediate: true });
}

export function getUnpaidSummaryFromSessions(
  computeShareFn: (s: BillSession) => Record<string, number>
): { billsCount: number; unpaidPeopleCount: number; unpaidAmountMinor: number } {
  const bundle = loadBillSplitBundle();
  let billsCount = 0;
  let unpaidPeopleCount = 0;
  let unpaidAmountMinor = 0;

  for (const s of bundle.sessions) {
    if (s.status !== 'settled' && s.status !== 'locked') continue;
    const totals = computeShareFn(s);
    const unpaidPeople = s.people.filter(
      (p) => p.kind !== 'owner' && p.approval === 'approved' && !p.paidFlag && (totals[p.id] || 0) > 0
    );
    if (unpaidPeople.length > 0) {
      billsCount++;
      unpaidPeopleCount += unpaidPeople.length;
      unpaidAmountMinor += unpaidPeople.reduce((acc, p) => acc + (totals[p.id] || 0), 0);
    }
  }
  return { billsCount, unpaidPeopleCount, unpaidAmountMinor };
}

/**
 * Merges Bill Split saved friends with contacts known from Shared Accounts without modifying shareFolders.
 */
export function getMergedSavedFriends(excludeNumericId?: string): SavedBillFriend[] {
  const bundle = loadBillSplitBundle();
  const map = new Map<string, SavedBillFriend>();

  for (const f of bundle.friends) {
    const key = f.numericId ? `id_${f.numericId}` : `name_${f.name.trim().toLowerCase()}`;
    map.set(key, f);
  }

  try {
    const shareContacts = loadDeduplicatedContacts(excludeNumericId);
    for (const c of shareContacts) {
      const key = c.numericId ? `id_${c.numericId}` : `name_${c.name.trim().toLowerCase()}`;
      if (!map.has(key)) {
        map.set(key, {
          id: `friend_${c.numericId}`,
          name: c.name,
          avatar: c.avatar || '👤',
          numericId: c.numericId,
          usageCount: 0,
          updatedAt: c.updatedAt || Date.now(),
        });
      }
    }
  } catch {}

  return Array.from(map.values()).sort(
    (a, b) => (b.usageCount || 0) - (a.usageCount || 0) || (b.updatedAt || 0) - (a.updatedAt || 0)
  );
}

export function upsertSavedFriend(
  friend: Omit<SavedBillFriend, 'id' | 'usageCount' | 'updatedAt'> & { id?: string; bumpUsage?: boolean }
): SavedBillFriend {
  const bundle = loadBillSplitBundle();
  const cleanName = friend.name.trim();
  const now = Date.now();
  const existingIdx = bundle.friends.findIndex(
    (f) =>
      (friend.id && f.id === friend.id) ||
      (friend.numericId && f.numericId === friend.numericId) ||
      f.name.trim().toLowerCase() === cleanName.toLowerCase()
  );

  let saved: SavedBillFriend;
  const nextFriends = [...bundle.friends];
  if (existingIdx >= 0) {
    const prev = nextFriends[existingIdx];
    saved = {
      ...prev,
      name: cleanName || prev.name,
      avatar: friend.avatar || prev.avatar,
      photoURL: friend.photoURL || prev.photoURL,
      numericId: friend.numericId || prev.numericId,
      uid: friend.uid || prev.uid,
      instaPay: friend.instaPay ?? prev.instaPay,
      wallet: friend.wallet ?? prev.wallet,
      usageCount: friend.bumpUsage ? (prev.usageCount || 0) + 1 : prev.usageCount || 0,
      updatedAt: now,
    };
    nextFriends[existingIdx] = saved;
  } else {
    saved = {
      id: friend.id || `friend_${generateBillId().slice(0, 10)}`,
      name: cleanName,
      avatar: friend.avatar || '👤',
      photoURL: friend.photoURL,
      numericId: friend.numericId,
      uid: friend.uid,
      instaPay: friend.instaPay,
      wallet: friend.wallet,
      usageCount: friend.bumpUsage ? 1 : 0,
      updatedAt: now,
    };
    nextFriends.unshift(saved);
  }

  saveBillSplitBundle({ ...bundle, friends: nextFriends }, true);
  return saved;
}

export function deleteSavedFriend(friendId: string): void {
  const bundle = loadBillSplitBundle();
  const now = Date.now();
  const nextFriends = bundle.friends.filter((f) => f.id !== friendId);
  const nextGroups = bundle.groups.map((g) => ({
    ...g,
    memberIds: g.memberIds.filter((id) => id !== friendId),
  }));
  const nextDeleted = pruneTombstones(
    { ...(bundle.deletedFriendIds || {}), [friendId]: now },
    now
  );
  saveBillSplitBundle(
    { ...bundle, friends: nextFriends, groups: nextGroups, deletedFriendIds: nextDeleted },
    true,
    'local'
  );
}

export function upsertSavedGroup(group: Omit<SavedBillGroup, 'id' | 'updatedAt'> & { id?: string }): SavedBillGroup {
  const bundle = loadBillSplitBundle();
  const now = Date.now();
  const existingIdx = group.id ? bundle.groups.findIndex((g) => g.id === group.id) : -1;
  const nextGroup: SavedBillGroup = {
    id: group.id || `grp_${generateBillId().slice(0, 10)}`,
    name: group.name.trim(),
    icon: group.icon || '👥',
    memberIds: Array.from(new Set(group.memberIds)),
    updatedAt: now,
  };
  const nextGroups = [...bundle.groups];
  if (existingIdx >= 0) nextGroups[existingIdx] = nextGroup;
  else nextGroups.unshift(nextGroup);
  saveBillSplitBundle({ ...bundle, groups: nextGroups }, true, 'local');
  return nextGroup;
}

export function deleteSavedGroup(groupId: string): void {
  const bundle = loadBillSplitBundle();
  const now = Date.now();
  const nextDeleted = pruneTombstones(
    { ...(bundle.deletedGroupIds || {}), [groupId]: now },
    now
  );
  saveBillSplitBundle(
    {
      ...bundle,
      groups: bundle.groups.filter((g) => g.id !== groupId),
      deletedGroupIds: nextDeleted,
    },
    true,
    'local'
  );
}

export function saveDefaultPaymentInfo(info: BillPaymentInfo): void {
  const bundle = loadBillSplitBundle();
  saveBillSplitBundle({ ...bundle, defaultPaymentInfo: { ...info } }, true, 'local');
}

export function importBillSplitBundle(
  incoming: Partial<BillSplitStorageBundle> | null | undefined,
  mode: 'merge' | 'replace' = 'merge'
): number {
  if (!incoming || typeof incoming !== 'object') return 0;
  const now = Date.now();
  const current = loadBillSplitBundle();
  const incSessions = Array.isArray(incoming.sessions)
    ? incoming.sessions
        .map((s) => normalizeBillSession(s))
        .filter((s): s is BillSession => Boolean(s))
    : [];
  const incFriends = Array.isArray(incoming.friends) ? incoming.friends : [];
  const incGroups = Array.isArray(incoming.groups) ? incoming.groups : [];

  if (mode === 'replace') {
    const repDelSessions = pruneTombstones(incoming.deletedSessionIds, now);
    const repDelFriends = pruneTombstones(incoming.deletedFriendIds, now);
    const repDelGroups = pruneTombstones(incoming.deletedGroupIds, now);
    const survivingSessions = incSessions.filter(
      (s) => !repDelSessions[s.id] || repDelSessions[s.id] < (s.updatedAt || s.createdAt || 0)
    );
    const rawDraftId = typeof incoming.activeDraftId === 'string' ? incoming.activeDraftId : null;
    const replaced: BillSplitStorageBundle = {
      sessions: survivingSessions,
      activeDraftId:
        rawDraftId && !repDelSessions[rawDraftId] && survivingSessions.some((s) => s.id === rawDraftId)
          ? rawDraftId
          : null,
      friends: incFriends.filter(
        (f) => !f?.id || !repDelFriends[f.id] || repDelFriends[f.id] < (f.updatedAt || 0)
      ),
      groups: incGroups.filter(
        (g) => !g?.id || !repDelGroups[g.id] || repDelGroups[g.id] < (g.updatedAt || 0)
      ),
      defaultPaymentInfo: incoming.defaultPaymentInfo || current.defaultPaymentInfo || {},
      updatedAt: Math.max(now, Number(incoming.updatedAt || 0)),
      deletedSessionIds: repDelSessions,
      deletedFriendIds: repDelFriends,
      deletedGroupIds: repDelGroups,
    };
    saveBillSplitBundle(replaced, true, 'remote');
    return survivingSessions.length;
  }

  const deletedSessionIds = mergeTombstoneMaps(current.deletedSessionIds, incoming.deletedSessionIds, now);
  const deletedFriendIds = mergeTombstoneMaps(current.deletedFriendIds, incoming.deletedFriendIds, now);
  const deletedGroupIds = mergeTombstoneMaps(current.deletedGroupIds, incoming.deletedGroupIds, now);

  const sessMap = new Map<string, BillSession>();
  for (const s of current.sessions) {
    const dAt = deletedSessionIds[s.id];
    if (!dAt || dAt < (s.updatedAt || s.createdAt || 0)) {
      sessMap.set(s.id, s);
    }
  }
  for (const s of incSessions) {
    if (!s || !s.id) continue;
    const dAt = deletedSessionIds[s.id];
    const sTs = s.updatedAt || s.createdAt || 0;
    if (dAt && dAt >= sTs) continue;
    const prev = sessMap.get(s.id);
    if (!prev || sTs > (prev.updatedAt || prev.createdAt || 0)) {
      sessMap.set(s.id, s);
    }
  }

  const friendMap = new Map<string, SavedBillFriend>();
  for (const f of current.friends) {
    const dAt = deletedFriendIds[f.id];
    if (!dAt || dAt < (f.updatedAt || 0)) {
      friendMap.set(f.id, f);
    }
  }
  for (const f of incFriends) {
    if (!f || !f.id) continue;
    const dAt = deletedFriendIds[f.id];
    if (dAt && dAt >= (f.updatedAt || 0)) continue;
    const prev = friendMap.get(f.id);
    if (!prev || (f.updatedAt || 0) > (prev.updatedAt || 0)) {
      friendMap.set(f.id, f);
    }
  }

  const groupMap = new Map<string, SavedBillGroup>();
  for (const g of current.groups) {
    const dAt = deletedGroupIds[g.id];
    if (!dAt || dAt < (g.updatedAt || 0)) {
      groupMap.set(g.id, g);
    }
  }
  for (const g of incGroups) {
    if (!g || !g.id) continue;
    const dAt = deletedGroupIds[g.id];
    if (dAt && dAt >= (g.updatedAt || 0)) continue;
    const prev = groupMap.get(g.id);
    if (!prev || (g.updatedAt || 0) > (prev.updatedAt || 0)) {
      groupMap.set(g.id, g);
    }
  }

  const mergedSessions = Array.from(sessMap.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const candDraftId = current.activeDraftId || incoming.activeDraftId || null;
  const activeDraftId =
    candDraftId && !deletedSessionIds[candDraftId] && mergedSessions.some((s) => s.id === candDraftId)
      ? candDraftId
      : null;

  saveBillSplitBundle(
    {
      sessions: mergedSessions,
      activeDraftId,
      friends: Array.from(friendMap.values()),
      groups: Array.from(groupMap.values()),
      defaultPaymentInfo: {
        ...(incoming.defaultPaymentInfo || {}),
        ...(current.defaultPaymentInfo || {}),
      },
      updatedAt: Math.max(Number(current.updatedAt || 0), Number(incoming.updatedAt || 0)),
      deletedSessionIds,
      deletedFriendIds,
      deletedGroupIds,
    },
    true,
    'remote'
  );

  return mergedSessions.length;
}

/**
 * Client-side 30-day cloud cleanup: removes live RTDB mirrors for bills settled > 30 days ago
 * when the owner is online and opens Bill Split / History, while preserving local history intact.
 */
export async function cleanupExpiredCloudBillsClientSide(
  onRemoveCloudNode?: (billId: string) => Promise<void>
): Promise<string[]> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];
  const bundle = loadBillSplitBundle();
  const cutoff = Date.now() - THIRTY_DAYS_MS;
  const cleanedIds: string[] = [];

  for (const s of bundle.sessions) {
    const settledTs = s.settledAt || (s.status === 'settled' ? s.updatedAt : undefined);
    if (
      s.status === 'settled' &&
      settledTs &&
      settledTs < cutoff &&
      s.live?.enabled &&
      !s.cloudCleanedAt
    ) {
      try {
        if (onRemoveCloudNode) {
          await onRemoveCloudNode(s.id);
        }
        cleanedIds.push(s.id);
      } catch (err) {
        console.warn(`[BillSplitStore] Deferred cloud cleanup for ${s.id}:`, err);
      }
    }
  }

  if (cleanedIds.length > 0) {
    const now = Date.now();
    const cleanedSet = new Set(cleanedIds);
    saveBillSplitBundle(
      {
        ...bundle,
        sessions: bundle.sessions.map((s) =>
          cleanedSet.has(s.id)
            ? {
                ...s,
                cloudCleanedAt: now,
                live: s.live ? { ...s.live, linkActive: false, enabled: false } : undefined,
              }
            : s
        ),
      },
      true
    );
  }

  return cleanedIds;
}
