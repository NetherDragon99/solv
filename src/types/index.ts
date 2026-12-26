import type { TransactionBillSplitRef } from './billSplit';
export * from './billSplit';

export type TransactionType = 'expense' | 'income' | 'transfer';
export type TabType = 'home' | 'budget' | 'insights' | 'accounts' | 'calculator';
export type AccountRole = 'spending' | 'savings' | 'saving' | 'investment' | 'investing' | 'customise';
export type SavingsWithdrawalChoice = 'emergency_expense' | 'add_to_spending' | 'just_moving';
export type TaxFeeMode = 'none' | 'instapay' | 'vat14' | 'manual' | 'default_rule';
export type TransferFeeMode = TaxFeeMode;
export type ManualFeeInputType = 'amount' | 'percent';
export type ExpenseBudgetPool = 'daily' | 'fixed' | 'outings' | 'oneoff' | 'savings';
export type OneOffFundingSource = 'daily' | 'savings' | 'outings';
export type SmartBudgetPoolKey = 'savings' | 'fixed' | 'outings' | 'oneoff' | 'daily';
export type DebtDirection = 'lent' | 'borrowed';

export interface DebtPersonEntry {
  id: string;
  personName: string;
  amount: number;
  remainingAmount: number;
  settledAt?: number;
  waivedAmount?: number;
  waivedAt?: number;
}

export interface DebtSettlementAllocation {
  debtTxId: string;
  debtEntryId?: string;
  appliedAmount: number;
  orderIndex: number;
}

export interface InstaPayFeePreset {
  ratePercent: number; // default 0.1
  minFee: number; // default 0.50
  maxFee: number; // default 20.00
}

export interface DefaultTransferFeeRule {
  enabled: boolean;
  ruleType: 'none' | 'instapay' | 'percent_caps' | 'fixed';
  ratePercent: number;
  minCap: number;
  maxCap: number;
  fixedAmount: number;
}

export interface TransferFeeSettings {
  instaPayPreset: InstaPayFeePreset;
  defaultRule: DefaultTransferFeeRule;
}

export interface BudgetAdjustment {
  id: string;
  linkedTransferId: string;
  date: string; // YYYY-MM-DD
  amount: number; // major units (principal X)
  amountMinor: number; // integer minor units
  choice: SavingsWithdrawalChoice;
  fromAccountId: string;
  toAccountId: string;
  createdAt: number;
  updatedAt: number;
}

export interface Account {
  id: string;
  name: string;
  icon: string; // Emoji
  balance: number; // Current balance
  isPrivate: boolean; // if true, exclude from Home & Insights totals; if false, include in Public totals
  customMonthStartDay: number | 'default'; // 1-31 or 'default'
  notes: string;
  color?: string;
  currency?: string; // Optional account currency (defaults to app base currency)
  accountRole?: AccountRole; // Defaults to 'spending' for existing accounts
  orderIndex?: number;
  updatedAt?: number;
}

export interface Category {
  id: string;
  name: string;
  icon: string; // Emoji
  type: 'expense' | 'income';
  budgetLimit: number; // 0 means no expected spend
  orderIndex?: number;
  smartBudgetLinked?: boolean;
  smartBudgetPool?: ExpenseBudgetPool;
  /** Last amount actually synced from this category into the linked Smart Budget pool */
  smartBudgetSyncedAmount?: number;
  updatedAt?: number;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm or ''
  accountId: string; // Source account (or primary account)
  toAccountId?: string; // Destination account for transfers
  categoryId?: string;
  categoryName?: string;
  categoryIcon?: string;
  description: string;
  isUneditable?: boolean; // For automatic manual balance adjustments
  isAdjustment?: boolean; // Tag for manual balance adjustments
  isFromRecurring?: boolean; // Tag for automated recurring transactions
  recurringRuleId?: string; // ID of the generating recurring rule
  occurrenceKey?: string; // Deterministic occurrence key (ruleId + scheduled local date/time)
  isIndividuallyEdited?: boolean; // Flag when a generated recurring occurrence was individually edited
  budgetPool?: ExpenseBudgetPool; // Standardized smart budget pool attribution ('daily' | 'fixed' | 'outings' | 'oneoff')
  taxAmount?: number; // Optional tax or extra fee for regular expenses and incomes
  taxMode?: TaxFeeMode;
  taxInputType?: ManualFeeInputType;
  taxRawValue?: number;
  isSalary?: boolean; // Tag for income transactions representing regular salary
  isSavingsAllocation?: boolean; // When true on a transfer, counts principal amount toward cycle's Savings target
  transferFee?: number; // Optional transfer fee (never counted toward Savings target)
  transferFeeMode?: TransferFeeMode;
  transferFeeInputType?: ManualFeeInputType;
  transferFeeRawValue?: number;
  transferFeeBudgetPool?: ExpenseBudgetPool;
  linkedFeeTxId?: string; // On parent transfer: ID of auto-generated fee expense transaction
  feeOfTransferId?: string; // On fee expense transaction: ID of parent transfer transaction
  savingsWithdrawalChoice?: SavingsWithdrawalChoice; // Choice when transferring out of savings/investment into spending
  linkedAdjustmentId?: string; // ID of linked reversible BudgetAdjustment
  budgetAdjustment?: BudgetAdjustment; // Embedded reversible adjustment for atomic cross-device sync
  createdAt: number;
  updatedAt?: number;
  fromBalanceBefore?: number;
  fromBalanceAfter?: number;
  toBalanceBefore?: number;
  toBalanceAfter?: number;
  fromAccountName?: string;
  fromAccountIcon?: string;
  toAccountName?: string;
  toAccountIcon?: string;
  note?: string;
  balanceBefore?: number;
  balanceAfter?: number;
  delta?: number;
  sender16Id?: string;
  shareId?: string;
  excludedShareIds?: string[]; // IDs of shared spaces where this transaction was deleted by owner and should not be propagated
  billSplit?: TransactionBillSplitRef;
  scannedProductCode?: string;
  sourceSmsId?: string;
  // Optional Debt & Credit fields (only attached when Debt/Settlement feature is enabled on this transaction)
  debtDirection?: DebtDirection;
  debtEntries?: DebtPersonEntry[];
  isDebtSettlement?: boolean;
  settlementAllocations?: DebtSettlementAllocation[];
}

export type CatalogPriceSource =
  | 'user_confirmed'
  | 'printed_label'
  | 'live_search'
  | 'server_verified'
  | 'ai_estimate';

export interface PendingTxProductMeta {
  catalogId: string;
  code: string;
  isTemporaryCode: boolean;
  name: string;
  brand?: string;
  sizeLabel?: string;
  quantity?: number;
  unitPrice?: number;
  packagingType?: 'unit' | 'pack' | 'offer';
  packCount?: number;
  authenticityNote?: string;
  categoryHint?: string;
  savedPrice?: number;
  serverPrice?: number;
  liveMarketPrice?: number;
  aiSuggestedPrice?: number;
  aiVerifiedPrintedPrice?: boolean;
  priceSource?: CatalogPriceSource;
  priceSourceLabel?: string;
  priceRangeMin?: number;
  priceRangeMax?: number;
  priceSourceCount?: number;
  visualHash?: string;
  thumbnailDataUrl?: string;
  isNewItem?: boolean;
}

export interface PendingTxPrefillDraft {
  source: 'camera' | 'sms' | 'debt';
  type?: TransactionType;
  amount?: number;
  taxOrFeeAmount?: number;
  description?: string;
  categoryId?: string;
  categoryHint?: string;
  accountId?: string;
  toAccountId?: string;
  date?: string;
  time?: string;
  productItem?: PendingTxProductMeta;
  productItems?: PendingTxProductMeta[];
  smsMessageId?: string;
  debtPreset?: {
    enabled: boolean;
    direction?: DebtDirection;
    isSettlement?: boolean;
    personName?: string;
    suggestedAmount?: number;
    preselectedDebts?: Array<{ debtTxId: string; debtEntryId?: string }>;
  };
}

export type WeekStartDay = 'saturday' | 'sunday' | 'monday';

export type PeriodFilterType =
  | 'today'
  | 'app_month'
  | 'all_time'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'calendar_month'
  | '3_months'
  | 'this_year'
  | 'custom';

export interface DateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  startTime?: string; // HH:mm
  endTime?: string; // HH:mm
}

export interface AdvancedFilter {
  accountIds: string[];
  categoryIds: string[];
  minAmount?: number;
  maxAmount?: number;
  type: 'all' | 'expense' | 'income' | 'transfer';
  searchQuery?: string;
  budgetPools?: ('daily' | 'fixed' | 'outings' | 'oneoff' | 'savings')[];
  sortBy?: TransactionSortBy;
  recurringFilter?: 'all' | 'recurring' | 'non_recurring';
  hasNotesOnly?: boolean;
  hasTaxOrFeeOnly?: boolean;
  accountVisibility?: 'all' | 'public' | 'private';
}

export type TransactionSortBy = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

export interface UserProfile {
  name: string;
  avatarEmoji: string;
  customAvatarUrl?: string;
  photoURL?: string;
  numericId?: string;
  uid?: string;
  driveAccessGranted?: boolean;
  drivePromptResolved?: boolean;
  updatedAt?: number;
}

export interface AdvancedScheduleConfig {
  isAdvanced?: boolean;
  scheduleType?: 'multiple_times_daily' | 'weekly_days' | 'monthly_days' | 'advanced' | string;
  useWeekdayFilter?: boolean;
  daysOfWeek?: number[];
  intervalWeeks?: number; // 1 to 12 (default: 1), anchored to the rule's start week
  useMonthDayFilter?: boolean;
  daysOfMonth?: number[];
  timesOfDay?: string[];
  defaultTimes?: string[];
  unifiedTime?: string;
  customDayTimes?: Record<number, string>;
  weekdayTimes?: Record<number, string[]>;
  monthDayTimes?: Record<number, string[]>;
  hasCustomTimes?: boolean;
  timeOfMonth?: string;
}

export type RecurringFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';

export interface RecurringTransaction {
  id: string;
  type: TransactionType;
  amount: number;
  description: string;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  categoryName?: string;
  categoryIcon?: string;
  frequency: RecurringFrequency;
  startDate: string; // YYYY-MM-DD
  nextDueDate: string; // YYYY-MM-DD
  startTime?: string;
  nextRun?: number;
  lastRun?: number;
  lastProcessed?: number;
  effectiveFrom?: number;
  skippedOccurrences?: string[];
  useWeekdayFilter?: boolean;
  useMonthDayFilter?: boolean;
  advancedSchedule?: AdvancedScheduleConfig;
  autoProcess: boolean;
  createdAt: number;
  lastProcessedDate?: string;
  updatedAt?: number;
  isSavingsAllocation?: boolean;
  savingsWithdrawalChoice?: SavingsWithdrawalChoice;
  transferFee?: number;
  transferFeeMode?: TransferFeeMode;
  transferFeeInputType?: ManualFeeInputType;
  transferFeeRawValue?: number;
  transferFeeBudgetPool?: ExpenseBudgetPool;
  budgetPool?: ExpenseBudgetPool;
  taxAmount?: number; // Optional tax or extra fee for regular recurring expenses and incomes
  taxMode?: TaxFeeMode;
  taxInputType?: ManualFeeInputType;
  taxRawValue?: number;
}

export interface SecuritySettings {
  isLockEnabled: boolean;
  pinHash: string; // Stored 4-digit PIN hash
  isBiometricEnabled: boolean;
  requireLockOnResume: boolean;
}

export interface PoolAllocationConfig {
  minorUnits: number;
  percent: number;
  mode: 'percent' | 'amount';
}

export type SmartBudgetCycleStartMode = 'app_default' | 'calendar_month' | 'from_today' | 'custom';

export interface SmartBudgetBaselineConfig {
  isPaused?: boolean;
  startDay?: number | 'auto';
  plannedIncome?: number;
  savings?: { type: 'percent'; value: number } | { type: 'fixed'; value: number };
  plannedFixedObligations?: number;
  fixedCategoryIds?: string[];
  categoryPoolMap?: Record<string, ExpenseBudgetPool>;
  outingsBudget?: number;
  weekdayWeights?: Partial<Record<number, number>>;
  rolloverSetting?: 'spread' | 'sweep_to_savings';
  baseCurrency?: string;
  includedAccountIds?: string[];
  includePrivateAccounts?: boolean;
  minorPerMajor?: number;
  headsUpThresholdRatio?: number; // Fraction of planned daily allowance below which status becomes 'heads_up' (default 0.7)
  poolsConfig?: {
    savings: PoolAllocationConfig;
    fixed: PoolAllocationConfig;
    outings: PoolAllocationConfig;
    oneoff?: PoolAllocationConfig;
  };
  oneOffBudget?: number;
  oneOffFundingSource?: OneOffFundingSource;
  calculationMode?: 'full_cycle' | 'from_today';
  fromTodayConfig?: FromTodayConfig;
  cycleStartMode?: SmartBudgetCycleStartMode;
  customStartDay?: number;
  customStartDate?: string;
}

export interface FromTodayConfig {
  fromDate: string; // YYYY-MM-DD
  remainingMoney?: number; // in major units (calculated dynamically from linked accounts + manualAdjustment)
  remainingMoneyMinor?: number; // deprecated snapshot field (engine always recalculates live)
  linkedAccountIds?: string[]; // IDs of accounts linked to fund the Smart Budget
  manualAdjustment?: number; // Extra outside cash adjustment (+/-)
  startOfDayBudgetMinor?: number;
  todayLinkedNetOutflowMinor?: number;
}

export interface SmartBudgetCycleOverride extends Partial<SmartBudgetBaselineConfig> {
  appliedScenario?: 'A' | 'B' | 'C' | 'outings' | 'savings' | 'fixed' | string;
  isCustomPlan?: boolean;
  appliedAt?: number;
  calculationMode?: 'full_cycle' | 'from_today';
  fromTodayConfig?: FromTodayConfig;
  isPaused?: boolean;
  cycleStartMode?: SmartBudgetCycleStartMode;
  customStartDay?: number;
  customStartDate?: string;
  manualProgressAdjustments?: Partial<Record<SmartBudgetPoolKey, number>>;
  oneOffBudget?: number;
  oneOffFundingSource?: OneOffFundingSource;
  extraCycleDays?: number; // Temporary exception: extend this cycle's end date by N extra days (0..60)
}

export interface SmartBudgetSettings {
  baseline: SmartBudgetBaselineConfig;
  overrides?: Record<string, SmartBudgetCycleOverride>; // Keyed by cycle startDate 'YYYY-MM-DD'
  adjustments?: Record<string, BudgetAdjustment>; // Keyed by adjustment ID (e.g. adj_tx_<transferId>)
  updatedAt: number;
}

export type ThemeMode = 'dark' | 'light' | 'system';
export type MessageLanguageMode = 'app' | 'en' | 'ar_eg';
export type ResolvedMessageLanguage = 'en' | 'ar_eg';

export interface AppSettings {
  weekStartDay: WeekStartDay;
  defaultMonthStartDay: number; // 1 to 31 (default: 1)
  language: 'en' | 'ar';
  messageLanguage?: MessageLanguageMode;
  themeMode: ThemeMode;
  currencySymbol: string;
  userProfile: UserProfile;
  categoryOrder?: string[];
  accountOrder?: string[];
  resetStartDate?: string; // ISO date/time if reset period counter was triggered
  budgetAlertsEnabled?: boolean;
  budgetAlertThreshold?: number; // default 80
  toastDurationSeconds?: number; // 3 to 15 seconds (default: 5)
  toastManualDismissOnly?: boolean; // when true, toasts stay until manually dismissed
  security?: SecuritySettings;
  joinBeta?: boolean;
  smartBudget?: SmartBudgetSettings;
  transferFeeSettings?: TransferFeeSettings;
  updatedAt?: number;
}

export interface AppData {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  settings: AppSettings;
  recurringTransactions?: RecurringTransaction[];
  tombstones?: Record<string, Tombstone>;
}

export interface HistoricalBalanceResult {
  balanceBefore: number;
  transactionAmount: number; // signed
  balanceAfter: number;
}

export interface TransferBalancesResult {
  fromAccountName: string;
  fromAccountIcon?: string;
  fromBalanceBefore: number;
  fromBalanceAfter: number;
  toAccountName: string;
  toAccountIcon?: string;
  toBalanceBefore: number;
  toBalanceAfter: number;
  amount: number;
}



export interface Budget {
  id: string;
  categoryId?: string;
  amount: number;
  month?: string; // YYYY-MM
  updatedAt?: number;
}

export interface Tombstone {
  id: string;
  collection: 'transactions' | 'recurring' | 'accounts' | 'categories' | 'budgets' | string;
  deletedAt: number;
  occurrenceKey?: string;
}


export interface GranularDirtyQueueItem {
  collection: 'transactions' | 'recurring' | 'accounts' | 'categories' | 'budgets' | 'settings' | 'profile' | 'billSplit' | string;
  id: string;
  action: 'upsert' | 'delete';
  data?: any;
  updatedAt: number;
}


export type SyncState = 'syncing' | 'synced' | 'offline' | 'awaiting_choice';

export interface SyncStatus {
  state: SyncState;
  lastSyncedAt: number | null;
  dirtyCount: number;
  text: {
    en: string;
    ar: string;
  };
}


export interface ReleaseNote {
  version: string;
  releaseDate: string;
  title: { en: string; ar: string };
  /** Short, plain-language user-benefit lines (English and friendly Egyptian Arabic). */
  highlights: { en: string[]; ar: string[] };
  /** True for entries that only exist in the Beta channel (not yet an official release). */
  isBeta?: boolean;
  /** Set on a beta entry once it was merged into this official stable version. */
  rolledUpInto?: string;
}

export interface FeatureItem {
  id: string;
  icon: string;
  category: 'core' | 'finance' | 'pwa' | 'customization';
  title: { en: string; ar: string };
  subtitle: { en: string; ar: string }; // 2-to-5-word summary subtitle (Grid Only)
  description: { en: string; ar: string }; // Thorough practical description
  whereToFind?: { en: string; ar: string }; // Dedicated "Where to Find It" path & location
  howToUse: { en: string[]; ar: string[] }; // Step-by-step practical guide
  proTip?: { en: string; ar: string }; // Strictly optional genuine helpful tip
}
