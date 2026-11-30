import {
  formatDisplayNumber,
  parseFormattedNumber,
  handleNumericInputChange,
  selectNumericInputOnFocus,
} from '../utils/formatters';
import React, { useState, useEffect, useRef } from 'react';
import { navigateBack } from '../context/NavigationContext';
import { useApp } from '../context/AppContext';
import { X, Trash2, AlertTriangle, Link, Link2Off } from 'lucide-react';
import { Category, TransactionType } from '../types';
import { EMOJI_PICKER_GROUPS } from '../utils/constants';

export const CategoryModal: React.FC = () => {
  const {
    isCategoryModalOpen,
    editingCategory,
    defaultCategoryType,
    closeCategoryModal,
    addCategory,
    updateCategory,
    deleteCategory,
    openEmojiPicker,
    t,
    settings,
    showToast,
    syncCategorySmartBudgetLink,
  } = useApp();

  const [name, setName] = useState('');
  const [icon, setIcon] = useState('🛍️');
  const [type, setType] = useState<TransactionType>('expense');
  const [budgetLimit, setBudgetLimit] = useState('');
  const [smartBudgetLinked, setSmartBudgetLinked] = useState(false);
  const [smartBudgetPool, setSmartBudgetPool] = useState<'daily' | 'fixed' | 'outings' | 'oneoff'>('daily');
  const [smartBudgetSyncAmount, setSmartBudgetSyncAmount] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const prevOpenRef = useRef(false);
  const prevEditingIdRef = useRef<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const budgetInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setShowDeleteConfirm(false);
    const isOpening = isCategoryModalOpen && !prevOpenRef.current;
    const isDifferentCategory = editingCategory?.id !== prevEditingIdRef.current;

    if (isOpening || isDifferentCategory) {
      if (editingCategory) {
        setName(editingCategory.name);
        setIcon(editingCategory.icon || '🛍️');
        setType(editingCategory.type);
        setBudgetLimit(editingCategory.budgetLimit ? String(editingCategory.budgetLimit) : '');
        setSmartBudgetLinked(editingCategory.smartBudgetLinked ?? false);
        setSmartBudgetPool(
          editingCategory.smartBudgetPool === 'fixed' ||
            editingCategory.smartBudgetPool === 'outings' ||
            editingCategory.smartBudgetPool === 'oneoff'
            ? editingCategory.smartBudgetPool
            : 'daily'
        );
        setSmartBudgetSyncAmount(editingCategory.smartBudgetSyncedAmount != null);
      } else {
        setName('');
        setIcon(defaultCategoryType === 'income' ? '💵' : '🛍️');
        setType(defaultCategoryType || 'expense');
        setBudgetLimit('');
        setSmartBudgetLinked(false);
        setSmartBudgetPool('daily');
        setSmartBudgetSyncAmount(false);
      }
    } else if (isCategoryModalOpen && editingCategory) {
      // Live context update / background sync: NEVER overwrite fields while the user is actively focused or typing!
      if (document.activeElement !== nameInputRef.current && editingCategory.name) {
        setName(editingCategory.name);
      }
      if (document.activeElement !== budgetInputRef.current && editingCategory.budgetLimit !== undefined) {
        setBudgetLimit(editingCategory.budgetLimit ? String(editingCategory.budgetLimit) : '');
      }
      if (editingCategory.icon) setIcon(editingCategory.icon);
      if (editingCategory.type) setType(editingCategory.type);
    }

    prevOpenRef.current = isCategoryModalOpen;
    prevEditingIdRef.current = editingCategory?.id || null;
  }, [editingCategory, isCategoryModalOpen, defaultCategoryType]);

  if (!isCategoryModalOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedBudget = parseFormattedNumber(budgetLimit);
    const trimmedName = name.trim() || 'Category';

    if (editingCategory) {
      const updated: Category = {
        ...editingCategory,
        name: trimmedName,
        icon,
        type: type === 'income' ? 'income' : 'expense',
        budgetLimit: parsedBudget,
        ...(type === 'expense' ? {
          smartBudgetLinked,
          smartBudgetPool: smartBudgetLinked ? smartBudgetPool : undefined,
          smartBudgetSyncedAmount: (smartBudgetLinked && smartBudgetSyncAmount) ? parsedBudget : undefined,
        } : {
          smartBudgetLinked: false,
          smartBudgetPool: undefined,
          smartBudgetSyncedAmount: undefined,
        }),
      };
      updateCategory(updated);
      if (syncCategorySmartBudgetLink) syncCategorySmartBudgetLink(updated, editingCategory);
      showToast(
        type === 'income'
          ? (settings.language === 'ar' ? 'تم حفظ الفئة كـ فئة واردة بنجاح' : 'Category updated and saved to Income Categories')
          : (settings.language === 'ar' ? 'تم تحديث الفئة بنجاح' : 'Category updated successfully'),
        'success'
      );
    } else {
      const resolvedType: 'income' | 'expense' = type === 'income' ? 'income' : 'expense';
      const catData: Omit<Category, 'id'> = {
        name: trimmedName,
        icon,
        type: resolvedType,
        budgetLimit: parsedBudget,
        ...(resolvedType === 'expense' ? {
          smartBudgetLinked,
          smartBudgetPool: smartBudgetLinked ? smartBudgetPool : undefined,
          smartBudgetSyncedAmount: (smartBudgetLinked && smartBudgetSyncAmount) ? parsedBudget : undefined,
        } : {}),
      };
      const savedCat = addCategory(catData);
      if (syncCategorySmartBudgetLink && savedCat) syncCategorySmartBudgetLink(savedCat as Category, undefined);
      showToast(
        type === 'income'
          ? (settings.language === 'ar' ? 'تمت إضافة الفئة الواردة بنجاح' : 'Income category added successfully')
          : (settings.language === 'ar' ? 'تمت إضافة الفئة بنجاح' : 'Category added successfully'),
        'success'
      );
    }
    closeCategoryModal();
  };

  const handleConfirmDelete = () => {
    if (editingCategory) {
      deleteCategory(editingCategory.id);
      showToast(
        settings.language === 'ar' ? 'تم حذف الفئة بنجاح' : 'Category deleted successfully',
        'success'
      );
      navigateBack();
    }
  };

  const handleAnimatedClose = () => {
    setIsClosing(true);
    setTimeout(() => {
      setIsClosing(false);
      navigateBack();
    }, 180);
  };

  return (
    <div
      onClick={handleAnimatedClose}
      onTouchMove={(e) => e.stopPropagation()}
      className={`fixed inset-0 z-[80] flex items-end sm:items-center landscape:items-center justify-center bg-black/60 backdrop-blur-md p-0 sm:p-4 landscape:p-2 overflow-y-auto overscroll-contain transition-all duration-200 ${
        isClosing ? 'modal-backdrop-closing' : 'modal-backdrop-anim'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg max-h-[92dvh] my-auto flex flex-col rounded-t-3xl sm:rounded-3xl landscape:rounded-3xl bg-zinc-950/95 backdrop-blur-2xl border border-zinc-800/80 shadow-2xl overflow-hidden text-white transition-all duration-200 ${
          isClosing ? 'modal-container-closing' : 'modal-container-anim'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80">
          <h3 className="text-lg font-bold">
            {editingCategory ? t('editCategory') : t('addCategory')}
          </h3>
          <div className="flex items-center gap-2">
            {editingCategory && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                title="Delete category"
                className="p-2 rounded-full text-red-400 hover:bg-red-500/10 hover:text-red-300 transition cursor-pointer"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleAnimatedClose}
              className="p-2 rounded-full text-zinc-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* In-Modal Delete Confirmation Banner */}
        {showDeleteConfirm && (
          <div className="mx-6 mt-4 p-4 rounded-2xl bg-red-950/50 border border-red-800/80 text-white space-y-3 animate-in fade-in">
            <div className="flex items-center gap-2.5 text-red-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <p className="text-xs font-bold">
                {settings.language === 'ar'
                  ? `هل أنت متأكد من حذف الفئة "${name || editingCategory?.name}"؟`
                  : `Are you sure you want to delete "${name || editingCategory?.name}"?`}
              </p>
            </div>
            <p className="text-[11px] text-zinc-300 leading-normal">
              {settings.language === 'ar'
                ? 'لن يتم حذف المعاملات السابقة المرتبطة بهذه الفئة.'
                : 'Existing past transactions linked to this category will be preserved.'}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-300 transition"
              >
                {settings.language === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="flex-1 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-bold text-white transition shadow-lg shadow-red-900/30"
              >
                {settings.language === 'ar' ? 'نعم، احذف الفئة' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {/* Top: Large circular preview of currently selected Emoji (Clickable to open 180+ Icon Picker) */}
          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openEmojiPicker((em) => setIcon(em));
              }}
              title="Change Emoji"
              className="w-20 h-20 rounded-full bg-zinc-900 border-2 border-blue-500/80 hover:border-blue-400 hover:scale-105 active:scale-95 flex items-center justify-center text-4xl shadow-xl transition cursor-pointer group"
            >
              <span>{icon}</span>
            </button>
            <span className="text-[10px] text-zinc-400 mt-1.5 font-medium">
              {settings.language === 'ar' ? 'انقر لتغيير الأيقونة' : 'Tap to change icon'}
            </span>
          </div>

          {/* Type Toggle: Expense or Income (strictly synced with current app language) */}
          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">
              {settings.language === 'ar' ? 'نوع الفئة' : 'Category Type'}
            </label>
            <div className="flex p-1 rounded-2xl bg-zinc-900 border border-zinc-800">
              <button
                type="button"
                onClick={() => setType('expense')}
                className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition cursor-pointer ${
                  type === 'expense'
                    ? 'bg-red-600 text-white shadow-md'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t('expense')}
              </button>
              <button
                type="button"
                onClick={() => setType('income')}
                className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition cursor-pointer ${
                  type === 'income'
                    ? 'bg-emerald-600 text-white shadow-md'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t('income')}
              </button>
            </div>
            {type === 'income' && (
              <p className="text-[11px] text-emerald-400 mt-1.5 px-1">
                {settings.language === 'ar'
                  ? '✓ ستظهر هذه الفئة في تبويب الفئات الواردة وعند تسجيل الدخل.'
                  : '✓ This category will be saved under Income Categories and income transactions.'}
              </p>
            )}
          </div>

          {/* Category Name */}
          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">
              {settings.language === 'ar' ? 'اسم الفئة' : 'Category Name'}
            </label>
            <input
              ref={nameInputRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={settings.language === 'ar' ? 'مثال: الراتب، البقالة، الإيجار' : 'e.g. Salary, Groceries, Rent'}
              className="w-full px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800 focus:border-blue-500 text-white text-sm outline-none transition"
              required
            />
          </div>

          {/* Expected Spend / Expected Income (for both expense & income) */}
          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">
              {type === 'income'
                ? (settings.language === 'ar' ? 'الدخل المتوقع' : 'Expected Income')
                : (settings.language === 'ar' ? 'الإنفاق المتوقع' : 'Expected Spend')}
              {' '}({settings.currencySymbol || '£'})
            </label>
            <input
              ref={budgetInputRef}
              type="text"
              inputMode="decimal"
              value={budgetLimit === '' || budgetLimit === '0' ? '' : formatDisplayNumber(budgetLimit)}
              onFocus={selectNumericInputOnFocus}
              onBlur={() => {
                if (budgetLimit.trim() === '0') setBudgetLimit('');
              }}
              onChange={(e) => {
                handleNumericInputChange(e, (cleaned) => {
                  setBudgetLimit(cleaned);
                });
              }}
              placeholder={settings.language === 'ar' ? '0 (بدون حد)' : '0 (No limit)'}
              className="w-full px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800 focus:border-blue-500 text-white text-base sm:text-sm font-mono outline-none transition placeholder:text-zinc-500"
            />
          </div>

          {/* Smart Budget Link Toggle (expense only) */}
          {type === 'expense' && (
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-3.5 space-y-3">
              {/* Toggle Row */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  {smartBudgetLinked
                    ? <Link className="w-4 h-4 text-blue-400 shrink-0" />
                    : <Link2Off className="w-4 h-4 text-zinc-500 shrink-0" />}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-zinc-200 leading-tight">
                      {settings.language === 'ar' ? 'ربط بالميزانية الذكية' : 'Link to Smart Budget'}
                    </p>
                    {smartBudgetLinked && (
                      <p className="text-[10px] text-zinc-500 mt-0.5 leading-tight">
                        {settings.language === 'ar'
                          ? 'المبالغ ستُحتسب تلقائياً في البند المحدد'
                          : 'Spending auto-counts in the selected pool'}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSmartBudgetLinked((p) => !p)}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                    smartBudgetLinked ? 'bg-blue-600' : 'bg-zinc-700'
                  }`}
                  aria-pressed={smartBudgetLinked}
                >
                  <span
                    className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      smartBudgetLinked ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0.5 rtl:translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Pool Selector & Sync Amount (visible only when linked) */}
              {smartBudgetLinked && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['daily', 'fixed', 'outings', 'oneoff'] as const).map((pool) => {
                      const labels: Record<string, [string, string]> = {
                        daily: ['يومي', 'Daily'],
                        fixed: ['فواتير', 'Bills'],
                        outings: ['ترفيه', 'Outings'],
                        oneoff: ['طارئ', 'One-off'],
                      };
                      const [ar, en] = labels[pool];
                      return (
                        <button
                          key={pool}
                          type="button"
                          onClick={() => setSmartBudgetPool(pool)}
                          className={`py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                            smartBudgetPool === pool
                              ? 'bg-blue-600 text-white shadow-md'
                              : 'bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-700'
                          }`}
                        >
                          {settings.language === 'ar' ? ar : en}
                        </button>
                      );
                    })}
                  </div>

                  {/* Sync Amount Toggle */}
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <div className="relative flex items-center">
                      <input
                        type="checkbox"
                        checked={smartBudgetSyncAmount}
                        onChange={(e) => setSmartBudgetSyncAmount(e.target.checked)}
                        className="sr-only"
                      />
                      <div className={`w-4 h-4 rounded-md border-2 flex items-center justify-center transition ${
                        smartBudgetSyncAmount ? 'bg-blue-600 border-blue-600' : 'border-zinc-600 bg-zinc-800'
                      }`}>
                        {smartBudgetSyncAmount && (
                          <svg viewBox="0 0 12 10" className="w-2.5 h-2.5 text-white fill-none stroke-current stroke-[2]">
                            <polyline points="1,5 4,8 11,1" />
                          </svg>
                        )}
                      </div>
                    </div>
                    <span className="text-xs text-zinc-300">
                      {settings.language === 'ar'
                        ? 'مزامنة المبلغ المتوقع مع هذا البند'
                        : 'Sync expected amount to this pool'}
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Categorized Emoji Picker Grid */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-bold text-zinc-400 uppercase tracking-wider">
                {t('chooseEmoji')}
              </label>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openEmojiPicker((em) => setIcon(em));
                }}
                className="text-[11px] font-bold text-blue-400 hover:text-blue-300 transition cursor-pointer"
              >
                {settings.language === 'ar' ? '🔍 180+ أيقونة والبحث' : '🔍 180+ Icons & Search'}
              </button>
            </div>
            <div className="max-h-52 overflow-y-auto pr-2 space-y-4 rounded-2xl bg-zinc-900/60 p-3 border border-zinc-800/80">
              {Object.entries(EMOJI_PICKER_GROUPS).map(([groupTitle, emojis]) => (
                <div key={groupTitle}>
                  <div className="text-[11px] font-semibold text-zinc-500 mb-1.5 px-1">
                    {groupTitle}
                  </div>
                  <div className="grid grid-cols-7 gap-2">
                    {emojis.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => setIcon(em)}
                        className={`h-10 rounded-xl flex items-center justify-center text-xl transition active:scale-90 ${
                          icon === em
                            ? 'bg-blue-600/30 border-2 border-blue-500 scale-105'
                            : 'bg-zinc-900 border border-zinc-800 hover:bg-zinc-850'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Submit Action */}
          <div className="pt-2 pb-4">
            <button
              type="submit"
              className="w-full py-3.5 rounded-full bg-blue-600 hover:bg-blue-500 active:scale-98 text-white font-bold text-sm shadow-lg shadow-blue-900/40 transition cursor-pointer"
            >
              {editingCategory
                ? (settings.language === 'ar' ? 'تحديث الفئة' : 'Update Category')
                : (settings.language === 'ar' ? 'حفظ الفئة' : 'Save Category')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
