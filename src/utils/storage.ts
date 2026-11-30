import { parseFormattedNumber } from './formatters';
import { Account, Category, Transaction, AppSettings, AppData, RecurringTransaction, BillSplitStorageBundle } from '../types';
import { DEFAULT_ACCOUNTS, INITIAL_CATEGORIES, DEFAULT_SETTINGS } from './constants';
import { isStrictSeededDailyExpressCategory, CORRECTED_SEEDED_EXPENSE_CATEGORY_NAME } from './categoryMigration';
import { syncAllAccountBalances, getHistoricalBalance } from './balanceEngine';
import { migrateLegacySeparateTransferFees } from './transferFee';
import { saveItemToIndexedDB, saveFullDataToIndexedDB } from './indexedDB';
import { debouncedPersist } from './persistQueue';
import { loadRecurringTransactions, migrateRecurringRule } from './recurring';
import { writeCurrentSchemaVersion } from './schemaGuard';
import { formatVersionLabel, CURRENT_APP_VERSION } from './versionChecker';
import { loadBillSplitBundle, importBillSplitBundle } from './billSplitStore';
import { loadProductCatalogSync, importProductCatalogBundle, ProductCatalogBundle } from './cameraCatalog';
import { loadSmsInboxSync, importSmsInboxBundle, SmsInboxStorageBundle } from './smsInboxStore';
import { sortAccountsByOrder, sortCategoriesByOrder } from './ordering';
import {
  loadMyShareFolders,
  saveMyShareFolders,
  loadReceivedShareFolders,
  saveReceivedShareFolders,
  ShareFolder,
} from './shareFolders';

const ACCOUNTS_KEY = 'pwa_finance_accounts';
const CATEGORIES_KEY = 'pwa_finance_categories';
const TRANSACTIONS_KEY = 'pwa_finance_transactions';
const SETTINGS_KEY = 'pwa_finance_settings';

export function loadInitialData(): AppData {
  try {
    const rawAccounts = localStorage.getItem(ACCOUNTS_KEY);
    const rawCategories = localStorage.getItem(CATEGORIES_KEY);
    const rawTransactions = localStorage.getItem(TRANSACTIONS_KEY);
    const rawSettings = localStorage.getItem(SETTINGS_KEY);

    let accounts: Account[] = DEFAULT_ACCOUNTS;
    let categories: Category[] = INITIAL_CATEGORIES;
    let transactions: Transaction[] = [];
    let settings: AppSettings = DEFAULT_SETTINGS;

    try {
      if (rawAccounts) {
        const parsed = JSON.parse(rawAccounts);
        if (Array.isArray(parsed) && parsed.length > 0) accounts = parsed;
      }
    } catch {}

    try {
      if (rawCategories) {
        const parsed = JSON.parse(rawCategories);
        if (Array.isArray(parsed) && parsed.length > 0) categories = parsed;
      }
    } catch {}

    try {
      if (rawTransactions) {
        const parsed = JSON.parse(rawTransactions);
        if (Array.isArray(parsed)) transactions = parsed;
      }
    } catch {}

    try {
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings);
        if (parsed && typeof parsed === 'object') {
          settings = { ...DEFAULT_SETTINGS, ...parsed };
        }
      }
    } catch {}

    // Merge any legacy standalone transfer-fee transactions into their parent transfer
    const feeMigration = migrateLegacySeparateTransferFees(transactions, accounts, getHistoricalBalance);
    if (feeMigration.changed) {
      transactions = feeMigration.transactions;
    }

    // Always ensure balances accurately match transaction history & preserve custom user order
    accounts = sortAccountsByOrder(
      syncAllAccountBalances(accounts, transactions),
      settings.accountOrder
    );
    categories = sortCategoriesByOrder(categories, settings.categoryOrder);

    return { accounts, categories, transactions, settings };
  } catch (error) {
    console.error('Error loading data from localStorage:', error);
    return {
      accounts: DEFAULT_ACCOUNTS,
      categories: INITIAL_CATEGORIES,
      transactions: [],
      settings: DEFAULT_SETTINGS,
    };
  }
}

// Immediate writers (used by the debounced queue)
function writeNow(key: string, storeName: 'accounts' | 'categories' | 'transactions' | 'settings', value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    writeCurrentSchemaVersion();
  } catch (err) {
    console.error(`Failed to save ${storeName} to localStorage:`, err);
  }
  // Permanently sync to IndexedDB
  saveItemToIndexedDB(storeName, value as any);
}

// Debounced (400ms) persistence so JSON serialization never blocks UI interactions
export function saveAccounts(accounts: Account[]): void {
  debouncedPersist(ACCOUNTS_KEY, () => writeNow(ACCOUNTS_KEY, 'accounts', accounts));
}

export function saveCategories(categories: Category[]): void {
  debouncedPersist(CATEGORIES_KEY, () => writeNow(CATEGORIES_KEY, 'categories', categories));
}

export function saveTransactions(transactions: Transaction[]): void {
  debouncedPersist(TRANSACTIONS_KEY, () => writeNow(TRANSACTIONS_KEY, 'transactions', transactions));
}

export function saveSettings(settings: AppSettings): void {
  debouncedPersist(SETTINGS_KEY, () => writeNow(SETTINGS_KEY, 'settings', settings));
}

/**
 * Exports full app data as a downloadable JSON file
 */
export function exportAllDataAsJSON(
  data: AppData & {
    recurringTransactions?: RecurringTransaction[];
    billSplitData?: BillSplitStorageBundle;
    productCatalog?: ProductCatalogBundle;
    smsInboxData?: SmsInboxStorageBundle;
    sharedSpaces?: { myFolders: ShareFolder[]; receivedFolders: ShareFolder[] };
  }
): void {
  const recurring = (data.recurringTransactions || loadRecurringTransactions()).map(migrateRecurringRule);
  const exportPayload = {
    version: CURRENT_APP_VERSION,
    versionLabel: formatVersionLabel(CURRENT_APP_VERSION),
    appName: 'solv',
    exportDate: new Date().toISOString(),
    ...data,
    recurringTransactions: recurring,
    billSplitData: data.billSplitData || loadBillSplitBundle(),
    productCatalog: data.productCatalog || loadProductCatalogSync(),
    smsInboxData: data.smsInboxData || loadSmsInboxSync(),
    sharedSpaces: data.sharedSpaces || {
      myFolders: loadMyShareFolders(),
      receivedFolders: loadReceivedShareFolders(),
    },
  };
  const jsonStr = JSON.stringify(exportPayload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `finance_tracker_backup_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Exports single account data and its transactions
 */
export function exportAccountAsJSON(account: Account, allTransactions: Transaction[]): void {
  const accountTransactions = allTransactions.filter(
    (tx) => tx.accountId === account.id || tx.toAccountId === account.id
  );
  const payload = {
    version: CURRENT_APP_VERSION,
    versionLabel: formatVersionLabel(CURRENT_APP_VERSION),
    type: 'single_account_backup',
    exportDate: new Date().toISOString(),
    account,
    transactions: accountTransactions,
  };
  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = account.name.toLowerCase().replace(/[^a-z0-9]/g, '_');
  a.download = `account_${safeName}_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface ParsedBackupPreview {
  valid: boolean;
  error?: string;
  version?: string;
  exportDate?: string;
  appName?: string;
  accountsCount: number;
  categoriesCount: number;
  transactionsCount: number;
  recurringCount?: number;
  budgetsCount: number;
  sharedSpacesCount: number;
  hasSettings?: boolean;
  addonsCount?: number;
  rawPayload?: any;
}

export interface CustomImportConfig {
  importAccounts: boolean;
  importCategories: boolean;
  importTransactions: boolean;
  importBudgets: boolean;
  importSharedSpaces: boolean;
  importSettings?: boolean;
  importAddons?: boolean;
  mode: 'merge' | 'replace';
}

export interface CustomImportResult {
  updatedAccounts: Account[];
  updatedCategories: Category[];
  updatedTransactions: Transaction[];
  updatedRecurring?: RecurringTransaction[];
  updatedSettings?: AppSettings;
  importedCounts: {
    accounts: number;
    categories: number;
    transactions: number;
    budgets: number;
    sharedSpaces: number;
    settings?: number;
    addons?: number;
  };
}

/**
 * Safely parses and inspects any backup/export JSON file,
 * detecting counts of accounts, categories, transactions, budgets, and shared spaces.
 */
export function parseBackupFile(jsonString: string): ParsedBackupPreview {
  try {
    if (!jsonString || typeof jsonString !== 'string') {
      return {
        valid: false,
        error: 'Empty or invalid file content',
        accountsCount: 0,
        categoriesCount: 0,
        transactionsCount: 0,
        budgetsCount: 0,
        sharedSpacesCount: 0,
      };
    }

    const parsed = JSON.parse(jsonString);
    if (!parsed || typeof parsed !== 'object') {
      return {
        valid: false,
        error: 'JSON root must be an object',
        accountsCount: 0,
        categoriesCount: 0,
        transactionsCount: 0,
        budgetsCount: 0,
        sharedSpacesCount: 0,
      };
    }

    const accountsCount = Array.isArray(parsed.accounts)
      ? parsed.accounts.length
      : parsed.account && typeof parsed.account === 'object'
      ? 1
      : 0;

    const categoriesCount = Array.isArray(parsed.categories) ? parsed.categories.length : 0;

    const transactionsCount = Array.isArray(parsed.transactions) ? parsed.transactions.length : 0;

    const recurringCount = Array.isArray(parsed.recurringTransactions)
      ? parsed.recurringTransactions.length
      : Array.isArray(parsed.recurring)
      ? parsed.recurring.length
      : 0;

    let budgetsCount = 0;
    if (Array.isArray(parsed.budgets)) {
      budgetsCount = parsed.budgets.length;
    } else if (Array.isArray(parsed.categories)) {
      budgetsCount = parsed.categories.filter(
        (c: any) => c && typeof c.budgetLimit === 'number' && c.budgetLimit > 0
      ).length;
    }

    let sharedSpacesCount = 0;
    if (parsed.sharedSpaces && typeof parsed.sharedSpaces === 'object') {
      const myCount = Array.isArray(parsed.sharedSpaces.myFolders) ? parsed.sharedSpaces.myFolders.length : 0;
      const recvCount = Array.isArray(parsed.sharedSpaces.receivedFolders)
        ? parsed.sharedSpaces.receivedFolders.length
        : 0;
      sharedSpacesCount = myCount + recvCount;
    } else if (Array.isArray(parsed.sharedFolders)) {
      sharedSpacesCount = parsed.sharedFolders.length;
    } else {
      const myCount = Array.isArray(parsed.myFolders) ? parsed.myFolders.length : 0;
      const recvCount = Array.isArray(parsed.receivedFolders) ? parsed.receivedFolders.length : 0;
      sharedSpacesCount = myCount + recvCount;
    }

    const hasSettings = Boolean(parsed.settings && typeof parsed.settings === 'object');
    const catalogCount = parsed.productCatalog?.itemsByCode
      ? Object.keys(parsed.productCatalog.itemsByCode).length
      : 0;
    const smsCount =
      (Array.isArray(parsed.smsInboxData?.watchedSenders) ? parsed.smsInboxData.watchedSenders.length : 0) +
      (Array.isArray(parsed.smsInboxData?.messages) ? parsed.smsInboxData.messages.length : 0);
    const billCount =
      (Array.isArray(parsed.billSplitData?.sessions) ? parsed.billSplitData.sessions.length : 0) +
      (Array.isArray(parsed.billSplitData?.friends) ? parsed.billSplitData.friends.length : 0);
    const addonsCount = catalogCount + smsCount + billCount;

    return {
      valid: true,
      version: parsed.version,
      exportDate: parsed.exportDate || parsed.backupDate,
      appName: parsed.appName,
      accountsCount,
      categoriesCount,
      transactionsCount,
      recurringCount,
      budgetsCount,
      sharedSpacesCount,
      hasSettings,
      addonsCount,
      rawPayload: parsed,
    };
  } catch (err: any) {
    return {
      valid: false,
      error: err?.message || 'Failed to parse JSON file',
      accountsCount: 0,
      categoriesCount: 0,
      transactionsCount: 0,
      budgetsCount: 0,
      sharedSpacesCount: 0,
    };
  }
}

/**
 * Executes granular custom import, merging or replacing selected sections,
 * synchronizing account balances, and updating localStorage and IndexedDB immediately.
 */
export function executeCustomDataImport(
  currentState: AppData & { recurringTransactions?: RecurringTransaction[] },
  payload: any,
  config: CustomImportConfig
): CustomImportResult {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid payload provided for import');
  }

  let finalAccounts = [...currentState.accounts];
  let finalCategories = [...currentState.categories];
  let finalTransactions = [...currentState.transactions];
  let finalRecurring = currentState.recurringTransactions ? [...currentState.recurringTransactions] : [];
  let finalSettings: AppSettings = { ...currentState.settings };

  let importedAccountsCount = 0;
  let importedCategoriesCount = 0;
  let importedTransactionsCount = 0;
  let importedBudgetsCount = 0;
  let importedSharedSpacesCount = 0;
  let importedSettingsCount = 0;
  let importedAddonsCount = 0;

  // 1. ACCOUNTS IMPORT
  if (config.importAccounts) {
    const incomingAccounts: Account[] = Array.isArray(payload.accounts)
      ? payload.accounts
      : payload.account && typeof payload.account === 'object'
      ? [payload.account]
      : [];

    if (config.mode === 'replace') {
      if (incomingAccounts.length > 0) {
        finalAccounts = incomingAccounts.map((a) => ({
          ...a,
          accountRole: a.accountRole || 'spending',
          balance: parseFormattedNumber(a.balance),
        }));
        importedAccountsCount = incomingAccounts.length;
      }
    } else {
      // Merge mode: Deduplicate by account.id
      for (const incAcc of incomingAccounts) {
        if (!incAcc || !incAcc.id) continue;
        const existingIdx = finalAccounts.findIndex((a) => a.id === incAcc.id);
        const cleanAcc: Account = {
          ...incAcc,
          accountRole: incAcc.accountRole || (existingIdx >= 0 ? finalAccounts[existingIdx].accountRole : undefined) || 'spending',
          balance: parseFormattedNumber(incAcc.balance),
        };
        if (existingIdx >= 0) {
          finalAccounts[existingIdx] = { ...finalAccounts[existingIdx], ...cleanAcc };
        } else {
          finalAccounts.push(cleanAcc);
        }
        importedAccountsCount++;
      }
    }
  }

  // 2. CATEGORIES & BUDGETS IMPORT
  if (config.importCategories) {
    const rawIncoming: Category[] = Array.isArray(payload.categories) ? payload.categories : [];
    const incomingCategories: Category[] = rawIncoming.map((cat) => {
      if (isStrictSeededDailyExpressCategory(cat)) {
        return { ...cat, name: CORRECTED_SEEDED_EXPENSE_CATEGORY_NAME, updatedAt: Date.now() };
      }
      return cat;
    });

    if (config.mode === 'replace') {
      if (incomingCategories.length > 0) {
        finalCategories = incomingCategories.map((cat) => ({
          ...cat,
          budgetLimit: config.importBudgets ? (typeof cat.budgetLimit === 'number' ? cat.budgetLimit : 0) : 0,
        }));
        importedCategoriesCount = incomingCategories.length;
        if (config.importBudgets) {
          importedBudgetsCount = finalCategories.filter((c) => c.budgetLimit > 0).length;
        }
      }
    } else {
      // Merge mode: Deduplicate by id or matching normalized name and type
      for (const incCat of incomingCategories) {
        if (!incCat || !incCat.name) continue;
        const existingIdx = finalCategories.findIndex(
          (c) =>
            c.id === incCat.id ||
            (c.name.trim().toLowerCase() === incCat.name.trim().toLowerCase() && c.type === incCat.type)
        );

        if (existingIdx >= 0) {
          const existingLimit = finalCategories[existingIdx].budgetLimit || 0;
          finalCategories[existingIdx] = {
            ...finalCategories[existingIdx],
            ...incCat,
            budgetLimit: config.importBudgets
              ? (typeof incCat.budgetLimit === 'number' ? incCat.budgetLimit : existingLimit)
              : existingLimit,
          };
        } else {
          finalCategories.push({
            ...incCat,
            budgetLimit: config.importBudgets
              ? (typeof incCat.budgetLimit === 'number' ? incCat.budgetLimit : 0)
              : 0,
          });
        }
        importedCategoriesCount++;
        if (config.importBudgets && typeof incCat.budgetLimit === 'number' && incCat.budgetLimit > 0) {
          importedBudgetsCount++;
        }
      }
    }
  } else if (config.importBudgets) {
    // If user selected ONLY budgets without replacing categories, update existing categories' budget limits
    const incomingCategories: Category[] = Array.isArray(payload.categories) ? payload.categories : [];
    for (const incCat of incomingCategories) {
      if (!incCat || typeof incCat.budgetLimit !== 'number' || incCat.budgetLimit <= 0) continue;
      const existingIdx = finalCategories.findIndex(
        (c) =>
          c.id === incCat.id ||
          (c.name.trim().toLowerCase() === incCat.name.trim().toLowerCase() && c.type === incCat.type)
      );
      if (existingIdx >= 0) {
        finalCategories[existingIdx] = {
          ...finalCategories[existingIdx],
          budgetLimit: incCat.budgetLimit,
        };
        importedBudgetsCount++;
      }
    }
  }

  // 3. TRANSACTIONS IMPORT
  if (config.importTransactions) {
    const incomingTxs: Transaction[] = Array.isArray(payload.transactions) ? payload.transactions : [];

    const sanitizedTxs = incomingTxs.map((tx) => ({
      ...tx,
      amount: parseFormattedNumber(tx.amount),
    }));
    const incomingRecurringRaw = Array.isArray(payload.recurringTransactions)
      ? payload.recurringTransactions
      : Array.isArray(payload.recurring)
      ? payload.recurring
      : null;

    if (config.mode === 'replace') {
      finalTransactions = sanitizedTxs;
      importedTransactionsCount = sanitizedTxs.length;

      // Also replace recurring transactions if present in backup (migrated with full schedule fidelity)
      if (incomingRecurringRaw) {
        finalRecurring = incomingRecurringRaw.map(migrateRecurringRule);
      }
    } else {
      // Merge mode: Deduplicate by transaction.id
      const existingTxIds = new Set(finalTransactions.map((t) => t.id));
      for (const rawTx of incomingTxs) {
        if (!rawTx || !rawTx.id) continue;
        const tx = {
          ...rawTx,
          amount: parseFormattedNumber(rawTx.amount),
        };
        if (!existingTxIds.has(tx.id)) {
          finalTransactions.push(tx);
          existingTxIds.add(tx.id);
          importedTransactionsCount++;
        }
      }

      // Merge recurring rules with full schema migration
      if (incomingRecurringRaw) {
        const existingRecurIds = new Set(finalRecurring.map((r) => r.id));
        for (const recur of incomingRecurringRaw) {
          if (recur && recur.id && !existingRecurIds.has(recur.id)) {
            finalRecurring.push(migrateRecurringRule(recur));
            existingRecurIds.add(recur.id);
          }
        }
      }
    }
  }

  // 4. SHARED SPACES IMPORT
  if (config.importSharedSpaces) {
    const incomingMyFolders: ShareFolder[] =
      payload.sharedSpaces?.myFolders ||
      payload.myFolders ||
      (Array.isArray(payload.sharedFolders) ? payload.sharedFolders : []);
    const incomingRecvFolders: ShareFolder[] =
      payload.sharedSpaces?.receivedFolders || payload.receivedFolders || [];

    if (config.mode === 'replace') {
      if (Array.isArray(incomingMyFolders)) {
        saveMyShareFolders(incomingMyFolders);
        importedSharedSpacesCount += incomingMyFolders.length;
      }
      if (Array.isArray(incomingRecvFolders)) {
        saveReceivedShareFolders(incomingRecvFolders);
        importedSharedSpacesCount += incomingRecvFolders.length;
      }
    } else {
      // Merge mode: deduplicate by folder.id
      if (Array.isArray(incomingMyFolders) && incomingMyFolders.length > 0) {
        const currentMy = loadMyShareFolders();
        const map = new Map<string, ShareFolder>();
        currentMy.forEach((f) => map.set(f.id, f));
        incomingMyFolders.forEach((f) => {
          if (f && f.id) {
            map.set(f.id, { ...(map.get(f.id) || {}), ...f });
            importedSharedSpacesCount++;
          }
        });
        saveMyShareFolders(Array.from(map.values()));
      }

      if (Array.isArray(incomingRecvFolders) && incomingRecvFolders.length > 0) {
        const currentRecv = loadReceivedShareFolders();
        const map = new Map<string, ShareFolder>();
        currentRecv.forEach((f) => map.set(f.id, f));
        incomingRecvFolders.forEach((f) => {
          if (f && f.id) {
            map.set(f.id, { ...(map.get(f.id) || {}), ...f });
            importedSharedSpacesCount++;
          }
        });
        saveReceivedShareFolders(Array.from(map.values()));
      }
    }

    try {
      window.dispatchEvent(new CustomEvent('shared_folders_updated'));
    } catch {}
  }

  // 4b. SETTINGS, SMART BUDGET & CUSTOM ORDERING IMPORT
  if (config.importSettings !== false && payload.settings && typeof payload.settings === 'object') {
    const { joinBeta: _localBetaIgnored, ...safeIncomingSettings } = payload.settings as AppSettings;
    if (config.mode === 'replace') {
      finalSettings = {
        ...DEFAULT_SETTINGS,
        ...safeIncomingSettings,
        joinBeta: currentState.settings.joinBeta,
        userProfile: safeIncomingSettings.userProfile
          ? { ...currentState.settings.userProfile, ...safeIncomingSettings.userProfile }
          : currentState.settings.userProfile,
      };
    } else {
      finalSettings = {
        ...finalSettings,
        ...safeIncomingSettings,
        joinBeta: currentState.settings.joinBeta,
        accountOrder:
          Array.isArray(safeIncomingSettings.accountOrder) && safeIncomingSettings.accountOrder.length > 0
            ? safeIncomingSettings.accountOrder
            : finalSettings.accountOrder,
        categoryOrder:
          Array.isArray(safeIncomingSettings.categoryOrder) && safeIncomingSettings.categoryOrder.length > 0
            ? safeIncomingSettings.categoryOrder
            : finalSettings.categoryOrder,
        smartBudget: safeIncomingSettings.smartBudget || finalSettings.smartBudget,
        userProfile: safeIncomingSettings.userProfile
          ? { ...finalSettings.userProfile, ...safeIncomingSettings.userProfile }
          : finalSettings.userProfile,
      };
    }
    importedSettingsCount = 1;
  } else {
    // Even if user unchecked settings, preserve explicit accountOrder/categoryOrder if importing those sections in replace mode
    if (config.importAccounts && Array.isArray(payload.settings?.accountOrder)) {
      finalSettings = { ...finalSettings, accountOrder: payload.settings.accountOrder };
    }
    if (config.importCategories && Array.isArray(payload.settings?.categoryOrder)) {
      finalSettings = { ...finalSettings, categoryOrder: payload.settings.categoryOrder };
    }
  }

  // 4c. ADD-ONS IMPORT (Bill Splits, Camera Product Catalog, Device Messages / Watched Senders)
  const shouldImportAddons = config.importAddons !== false;
  if (shouldImportAddons && payload.billSplitData && typeof payload.billSplitData === 'object') {
    importedAddonsCount += importBillSplitBundle(payload.billSplitData, config.mode);
  }
  if (shouldImportAddons && payload.productCatalog && typeof payload.productCatalog === 'object') {
    importedAddonsCount += importProductCatalogBundle(payload.productCatalog, config.mode);
  }
  if (shouldImportAddons && payload.smsInboxData && typeof payload.smsInboxData === 'object') {
    importedAddonsCount += importSmsInboxBundle(payload.smsInboxData, config.mode);
  }

  // 5. ACCURATE BALANCE RECALCULATION & CUSTOM ORDER RESTORATION
  finalAccounts = sortAccountsByOrder(
    syncAllAccountBalances(finalAccounts, finalTransactions),
    finalSettings.accountOrder
  );
  finalCategories = sortCategoriesByOrder(finalCategories, finalSettings.categoryOrder);

  // 6. IMMEDIATE STORAGE & INDEXEDDB SYNCHRONIZATION
  writeNow(ACCOUNTS_KEY, 'accounts', finalAccounts);
  writeNow(CATEGORIES_KEY, 'categories', finalCategories);
  writeNow(TRANSACTIONS_KEY, 'transactions', finalTransactions);
  writeNow(SETTINGS_KEY, 'settings', finalSettings);
  if (finalRecurring.length > 0) {
    try {
      localStorage.setItem('pwa_finance_recurring_transactions', JSON.stringify(finalRecurring));
    } catch {}
  }

  saveFullDataToIndexedDB({
    accounts: finalAccounts,
    categories: finalCategories,
    transactions: finalTransactions,
    settings: finalSettings,
  });

  return {
    updatedAccounts: finalAccounts,
    updatedCategories: finalCategories,
    updatedTransactions: finalTransactions,
    updatedRecurring: finalRecurring,
    updatedSettings: finalSettings,
    importedCounts: {
      accounts: importedAccountsCount,
      categories: importedCategoriesCount,
      transactions: importedTransactionsCount,
      budgets: importedBudgetsCount,
      sharedSpaces: importedSharedSpacesCount,
      settings: importedSettingsCount,
      addons: importedAddonsCount,
    },
  };
}
