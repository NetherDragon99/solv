import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Minus,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  ScanLine,
  Sparkles,
  Trash2,
  WifiOff,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import { useAppData, useAppActions } from '../context/AppContext';
import { useBackInterceptor } from '../context/NavigationContext';
import { CatalogPriceSource, PendingTxPrefillDraft, PendingTxProductMeta } from '../types';
import { formatCurrency } from '../utils/dateCycle';
import { getLocalizedCurrencySymbol } from '../utils/currencies';
import { selectNumericInputOnFocus } from '../utils/formatters';
import { createOrAppendBillFromScannedItems, getActiveBillDraft } from '../utils/billSplitStore';
import { getRealCurrentUser } from '../utils/firebase';
import {
  allocateNextTemporaryCode,
  analyzeItemPhotoWithAi,
  analyzePhotoItemsWithAi,
  type CameraScanProgressUpdate,
  CONFIRMED_PRICE_REFRESH_TTL_MS,
  enqueueOfflineCameraScan,
  findLocalProductByCode,
  findLocalProductByVisualOrName,
  formatMultiItemsDescription,
  hydrateProductCatalogFromIndexedDB,
  lookupLiveRetailPriceForKnownItem,
  lookupProductFromServerAndGlobal,
  persistCatalogProductDecision,
  processCapturedCanvasOrFile,
  sumRecognizedItems,
  upgradeTemporaryCodeToRealCode,
} from '../utils/cameraCatalog';

interface DetectedCodeBox {
  rawValue: string;
  format: string;
  box?: { x: number; y: number; width: number; height: number }; // Normalized 0..1 relative to video element
}

interface CameraTransactionScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenPrefilledTransaction: (draft: PendingTxPrefillDraft) => void;
  /** When launched from inside TransactionModal, delivers scanned draft inline instead of opening a new modal. */
  onReturnScanResult?: (draft: PendingTxPrefillDraft) => void;
}

interface CameraBasketItem {
  uid: string;
  catalogId: string;
  code: string;
  isTemporaryCode: boolean;
  name: string;
  brand?: string;
  sizeLabel?: string;
  searchQuery?: string;
  quantity: number;
  unitPrice: number;
  packagingType?: 'unit' | 'pack' | 'offer';
  packCount?: number;
  authenticityNote?: string;
  categoryHint?: string;
  categoryId?: string;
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

type CameraFlashMode = 'off' | 'torch' | 'capture';
const CAMERA_FLASH_STORAGE_KEY = 'mm_camera_flash_mode';
const DARK_VIDEO_POSTER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'%3E%3Crect width='1' height='1' fill='%23000000'/%3E%3C/svg%3E";

const readInitialFlashMode = (): CameraFlashMode => {
  try {
    const saved = localStorage.getItem(CAMERA_FLASH_STORAGE_KEY);
    // Preserve capture-only preference; safely revert continuous torch back to off
    return saved === 'capture' ? 'capture' : 'off';
  } catch {
    return 'off';
  }
};

const saveFlashModePreference = (mode: CameraFlashMode) => {
  try {
    localStorage.setItem(CAMERA_FLASH_STORAGE_KEY, mode);
  } catch {}
};

export const CameraTransactionScannerModal: React.FC<CameraTransactionScannerModalProps> = ({
  isOpen,
  onClose,
  onOpenPrefilledTransaction,
  onReturnScanResult,
}) => {
  const { settings, categories, t } = useAppData();
  const { openBillSplit, showToast } = useAppActions();
  const isArabic = settings.language === 'ar';
  const currencySymbol = getLocalizedCurrencySymbol(settings.currencySymbol || '£', settings.language);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rafTimerRef = useRef<number | null>(null);
  const detectorRef = useRef<any>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [flashMode, setFlashMode] = useState<CameraFlashMode>(readInitialFlashMode);
  const flashModeRef = useRef<CameraFlashMode>(flashMode);
  const [torchSupported, setTorchSupported] = useState<boolean>(false);
  const [isCameraReady, setIsCameraReady] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState<boolean>(false);
  const [detectedCode, setDetectedCode] = useState<DetectedCodeBox | null>(null);
  const [manualCodeInput, setManualCodeInput] = useState<string>('');
  const [showManualCodeBox, setShowManualCodeBox] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [processingLabel, setProcessingLabel] = useState<string>('');
  const [scanProgress, setScanProgress] = useState<CameraScanProgressUpdate | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const scanRunIdRef = useRef<number>(0);
  const scanAbortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      scanRunIdRef.current += 1;
      scanAbortRef.current?.abort();
      scanAbortRef.current = null;
    };
  }, []);
  const [frozenFrameUrl, setFrozenFrameUrl] = useState<string | null>(null);
  const [cameraRestartTick, setCameraRestartTick] = useState<number>(0);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineCapturePendingChoice, setOfflineCapturePendingChoice] = useState<{
    mode: 'photo' | 'barcode';
    detectedCode?: string;
    base64: string;
    mimeType: string;
    thumbnailDataUrl: string;
    visualHash: string;
  } | null>(null);
  const [isMultiBasketMode, setIsMultiBasketMode] = useState<boolean>(false);
  const [basketItems, setBasketItems] = useState<CameraBasketItem[]>([]);
  const [showBasketReview, setShowBasketReview] = useState<boolean>(false);
  const [basketTxType, setBasketTxType] = useState<'expense' | 'income'>('expense');
  const [refreshingBasketUid, setRefreshingBasketUid] = useState<string | null>(null);
  const [pendingBillModeChoice, setPendingBillModeChoice] = useState<{
    draftTitle: string;
    itemsCount: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setPendingBillModeChoice(null);
      setScanProgress(null);
    }
  }, [isOpen]);

  const dispatchCameraResult = useCallback(
    (draft: PendingTxPrefillDraft) => {
      if (onReturnScanResult) {
        onReturnScanResult(draft);
        return;
      }
      onOpenPrefilledTransaction(draft);
    },
    [onOpenPrefilledTransaction, onReturnScanResult]
  );

  const handleCancelProcessing = useCallback(() => {
    scanRunIdRef.current += 1;
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }
    setIsProcessing(false);
    setProcessingLabel('');
    setScanProgress(null);
    setFrozenFrameUrl(null);
    setDetectedCode(null);
    setCameraRestartTick((k) => k + 1);
    showToast(t('camScanCancelledToast'), 'info');
  }, [showToast, t]);

  useBackInterceptor(
    'cam_processing_cancel',
    isOpen && isProcessing,
    handleCancelProcessing
  );

  useBackInterceptor(
    'cam_bill_mode_choice',
    isOpen && Boolean(pendingBillModeChoice),
    () => setPendingBillModeChoice(null)
  );

  useBackInterceptor('cam_guide', isOpen && showGuide, () => setShowGuide(false));
  useBackInterceptor(
    'cam_basket_review',
    isOpen && showBasketReview,
    () => {
      setShowBasketReview(false);
      setFrozenFrameUrl(null);
      setCameraRestartTick((k) => k + 1);
    }
  );
  useBackInterceptor(
    'cam_offline_choice',
    isOpen && Boolean(offlineCapturePendingChoice),
    () => {
      setOfflineCapturePendingChoice(null);
      setFrozenFrameUrl(null);
      setCameraRestartTick((k) => k + 1);
    }
  );

  const matchCategoryId = useCallback(
    (hint?: string, existingCatId?: string): string | undefined => {
      if (existingCatId && categories.some((c) => c.id === existingCatId)) {
        return existingCatId;
      }
      if (!hint) return undefined;
      const h = hint.toLowerCase();
      const expCats = categories.filter((c) => c.type === 'expense');
      const direct = expCats.find(
        (c) =>
          c.name.toLowerCase().includes(h) ||
          h.includes(c.name.toLowerCase()) ||
          (h.includes('food') && (c.name.toLowerCase().includes('food') || c.name.includes('طعام') || c.name.includes('أكل') || c.name.includes('مطاعم'))) ||
          (h.includes('transport') && (c.name.toLowerCase().includes('transport') || c.name.includes('مواصلات') || c.name.includes('نقل'))) ||
          (h.includes('shop') && (c.name.toLowerCase().includes('shop') || c.name.includes('تسوق') || c.name.includes('مشتريات'))) ||
          (h.includes('bill') && (c.name.toLowerCase().includes('bill') || c.name.includes('فواتير'))) ||
          (h.includes('health') && (c.name.toLowerCase().includes('health') || c.name.includes('صحة') || c.name.includes('علاج')))
      );
      return direct?.id;
    },
    [categories]
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    hydrateProductCatalogFromIndexedDB().catch(() => {});
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isProcessing) handleCancelProcessing();
        else if (showGuide) setShowGuide(false);
        else if (offlineCapturePendingChoice) setOfflineCapturePendingChoice(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isProcessing, handleCancelProcessing, showGuide, offlineCapturePendingChoice, onClose]);

  const applyTrackTorch = useCallback(async (enabled: boolean): Promise<boolean> => {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track) return false;
    try {
      const caps =
        typeof track.getCapabilities === 'function'
          ? (track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean })
          : undefined;
      if (!caps?.torch) return false;
      await track.applyConstraints({
        advanced: [{ torch: enabled } as MediaTrackConstraintSet & { torch?: boolean }],
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (rafTimerRef.current) {
      window.clearTimeout(rafTimerRef.current);
      rafTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => {
        try {
          if (tr.kind === 'video' && typeof (tr as any).getCapabilities === 'function') {
            const caps = tr.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
            if (caps?.torch) {
              tr.applyConstraints({
                advanced: [{ torch: false } as MediaTrackConstraintSet & { torch?: boolean }],
              }).catch(() => {});
            }
          }
        } catch {}
        tr.stop();
      });
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      scanRunIdRef.current += 1;
      if (scanAbortRef.current) {
        scanAbortRef.current.abort();
        scanAbortRef.current = null;
      }
      stopCamera();
      setDetectedCode(null);
      setOfflineCapturePendingChoice(null);
      setFrozenFrameUrl(null);
      setIsProcessing(false);
      setProcessingLabel('');
      setScanProgress(null);
      setShowBasketReview(false);
      setBasketItems([]);
      setIsMultiBasketMode(false);
      setBasketTxType('expense');
      setTorchSupported(false);
      setIsCameraReady(false);
      const nextInitial = readInitialFlashMode();
      flashModeRef.current = nextInitial;
      setFlashMode(nextInitial);
      return;
    }

    let cancelled = false;
    setIsCameraReady(false);
    setCameraError(null);
    setFrozenFrameUrl(null);

    // Initialize native BarcodeDetector when available in browser/WebView
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window && !detectorRef.current) {
      try {
        const BD = (window as any).BarcodeDetector;
        detectorRef.current = new BD({
          formats: [
            'qr_code',
            'ean_13',
            'ean_8',
            'upc_a',
            'upc_e',
            'code_128',
            'code_39',
            'itf',
            'codabar',
            'data_matrix',
            'pdf417',
          ],
        });
      } catch {
        try {
          const BD = (window as any).BarcodeDetector;
          detectorRef.current = new BD();
        } catch {}
      }
    }

    const startStream = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(t('camErrUnsupported'));
        return;
      }
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (cancelled) {
          media.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = media;
        const videoTrack = media.getVideoTracks()[0];
        let supportsTorch = false;
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          try {
            const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
            supportsTorch = Boolean(caps && caps.torch);
          } catch {
            supportsTorch = false;
          }
        }
        setTorchSupported(supportsTorch);
        if (!supportsTorch && flashModeRef.current === 'torch') {
          flashModeRef.current = 'off';
          setFlashMode('off');
        }
        if (videoRef.current) {
          videoRef.current.srcObject = media;
          await videoRef.current.play().catch(() => {});
          if (!cancelled && videoRef.current && videoRef.current.videoWidth > 0) {
            setIsCameraReady(true);
          }
        }
        if (supportsTorch && flashModeRef.current === 'torch') {
          applyTrackTorch(true);
        }

        // Start throttled live barcode/QR scan loop (~5 scans/sec)
        const scanTick = async () => {
          if (cancelled || !isOpen || !streamRef.current) return;
          const vid = videoRef.current;
          if (vid && detectorRef.current && vid.readyState >= 2 && vid.videoWidth > 0) {
            try {
              const results = await detectorRef.current.detect(vid);
              if (Array.isArray(results) && results.length > 0) {
                const top = results[0];
                const raw = String(top?.rawValue || '').trim();
                if (raw) {
                  const bb = top.boundingBox;
                  const vw = vid.videoWidth || 1;
                  const vh = vid.videoHeight || 1;
                  setDetectedCode({
                    rawValue: raw,
                    format: String(top.format || 'code'),
                    box: bb
                      ? {
                          x: Math.max(0, Math.min(0.92, bb.x / vw)),
                          y: Math.max(0, Math.min(0.92, bb.y / vh)),
                          width: Math.max(0.08, Math.min(1, bb.width / vw)),
                          height: Math.max(0.08, Math.min(1, bb.height / vh)),
                        }
                      : undefined,
                  });
                }
              }
            } catch {}
          }
          if (!cancelled && streamRef.current) {
            rafTimerRef.current = window.setTimeout(scanTick, 220);
          }
        };
        scanTick();
      } catch {
        if (!cancelled) {
          setCameraError(t('camErrPermission'));
        }
      }
    };

    startStream();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, facingMode, cameraRestartTick, stopCamera, applyTrackTorch, t]);

  // Keep continuous torch hardware state synchronized with active flash mode without restarting stream
  useEffect(() => {
    flashModeRef.current = flashMode;
    if (!isOpen || !streamRef.current || !torchSupported) return;
    if (frozenFrameUrl) {
      applyTrackTorch(false);
      return;
    }
    applyTrackTorch(flashMode === 'torch');
  }, [isOpen, flashMode, torchSupported, frozenFrameUrl, applyTrackTorch]);

  const handleCycleFlashMode = async () => {
    if (isProcessing || Boolean(cameraError) || Boolean(frozenFrameUrl)) return;
    if (!torchSupported) {
      if (flashMode === 'torch') {
        flashModeRef.current = 'off';
        setFlashMode('off');
      }
      showToast(t('camFlashUnsupportedToast'), 'info');
      return;
    }

    const nextMode: CameraFlashMode =
      flashMode === 'off' ? 'torch' : flashMode === 'torch' ? 'capture' : 'off';

    if (nextMode === 'torch') {
      const ok = await applyTrackTorch(true);
      if (!ok) {
        setTorchSupported(false);
        flashModeRef.current = 'off';
        setFlashMode('off');
        showToast(t('camFlashUnsupportedToast'), 'info');
        return;
      }
    } else {
      await applyTrackTorch(false);
    }

    flashModeRef.current = nextMode;
    setFlashMode(nextMode);
    saveFlashModePreference(nextMode);
  };

  // Multi-Product Basket helpers
  const appendBasketItems = useCallback(
    (incoming: CameraBasketItem[], openReviewSheet: boolean) => {
      if (incoming.length === 0) return;
      setBasketItems((prev) => {
        const next = [...prev];
        for (const item of incoming) {
          const matchIdx = next.findIndex(
            (ex) =>
              (!item.isTemporaryCode &&
                !ex.isTemporaryCode &&
                ex.code === item.code) ||
              (item.name.trim().toLowerCase() === ex.name.trim().toLowerCase() &&
                Math.abs(ex.unitPrice - item.unitPrice) < 0.01)
          );
          if (matchIdx >= 0) {
            next[matchIdx] = {
              ...next[matchIdx],
              quantity: Math.min(99, next[matchIdx].quantity + Math.max(1, item.quantity)),
            };
          } else {
            next.push(item);
          }
        }
        return next;
      });

      if (openReviewSheet) {
        setShowBasketReview(true);
      } else {
        showToast(
          t('camBasketAddedToast').replace('{name}', incoming[0].name),
          'success'
        );
        setFrozenFrameUrl(null);
        setCameraRestartTick((k) => k + 1);
      }
    },
    [showToast, t]
  );

  const handleConfirmBasketToTransaction = useCallback(() => {
    if (basketItems.length === 0) return;
    const totalAmount = sumRecognizedItems(basketItems);
    const itemizedDescription = formatMultiItemsDescription(basketItems, currencySymbol);

    // Pick category from the highest-spend item
    const topItem = [...basketItems].sort(
      (a, b) => b.unitPrice * b.quantity - a.unitPrice * a.quantity
    )[0];
    const resolvedCatId = matchCategoryId(topItem?.categoryHint, topItem?.categoryId);

    const productItems: PendingTxProductMeta[] = basketItems.map((it) => ({
      catalogId: it.catalogId,
      code: it.code,
      isTemporaryCode: it.isTemporaryCode,
      name: it.name.trim() || it.code,
      brand: it.brand,
      sizeLabel: it.sizeLabel,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      packagingType: it.packagingType,
      packCount: it.packCount,
      authenticityNote: it.authenticityNote,
      categoryHint: it.categoryHint,
      savedPrice: it.savedPrice,
      serverPrice: it.serverPrice,
      liveMarketPrice: it.liveMarketPrice,
      aiSuggestedPrice: it.aiSuggestedPrice,
      aiVerifiedPrintedPrice: it.aiVerifiedPrintedPrice,
      priceSource: it.priceSource,
      priceSourceLabel: it.priceSourceLabel,
      priceRangeMin: it.priceRangeMin,
      priceRangeMax: it.priceRangeMax,
      priceSourceCount: it.priceSourceCount,
      visualHash: it.visualHash,
      thumbnailDataUrl: it.thumbnailDataUrl,
      isNewItem: it.isNewItem,
    }));

    setShowBasketReview(false);
    stopCamera();
    onClose();
    dispatchCameraResult({
      source: 'camera',
      type: basketTxType,
      amount: totalAmount > 0 ? totalAmount : undefined,
      description: itemizedDescription,
      categoryId: resolvedCatId,
      categoryHint: topItem?.categoryHint,
      productItem: productItems.length === 1 ? productItems[0] : undefined,
      productItems,
    });
  }, [
    basketItems,
    basketTxType,
    currencySymbol,
    dispatchCameraResult,
    matchCategoryId,
    onClose,
    stopCamera,
  ]);

  const finalizeBillConversion = useCallback(
    (mode: 'new' | 'append') => {
      if (basketItems.length === 0) return;
      const realFb = getRealCurrentUser();
      const savedSession = createOrAppendBillFromScannedItems({
        items: basketItems.map((it) => ({
          name: it.name.trim() || it.code || (isArabic ? 'منتج' : 'Item'),
          unitPrice: it.unitPrice,
          quantity: it.quantity,
          code: it.code,
          sizeLabel: it.sizeLabel,
        })),
        mode,
        ownerName: settings.userProfile?.name || (isArabic ? 'أنا' : 'Me'),
        ownerAvatar: settings.userProfile?.avatarEmoji || '👤',
        ownerPhotoURL: settings.userProfile?.customAvatarUrl || realFb?.photoURL || undefined,
        ownerUid: realFb?.uid || settings.userProfile?.uid,
        ownerNumericId: settings.userProfile?.numericId,
        currency: settings.currencySymbol || '£',
      });
      setPendingBillModeChoice(null);
      setShowBasketReview(false);
      stopCamera();
      onClose();
      openBillSplit(savedSession.id);
    },
    [
      basketItems,
      isArabic,
      onClose,
      openBillSplit,
      settings.currencySymbol,
      settings.userProfile?.avatarEmoji,
      settings.userProfile?.customAvatarUrl,
      settings.userProfile?.name,
      settings.userProfile?.numericId,
      settings.userProfile?.uid,
      stopCamera,
    ]
  );

  const handleConvertBasketToBillClick = useCallback(() => {
    if (basketItems.length === 0) return;
    const existingDraft = getActiveBillDraft();
    if (existingDraft && existingDraft.items.length > 0) {
      setPendingBillModeChoice({
        draftTitle: existingDraft.title?.trim() || (isArabic ? 'فاتورة مفتوحة' : 'Open Bill Draft'),
        itemsCount: existingDraft.items.length,
      });
      return;
    }
    finalizeBillConversion('new');
  }, [basketItems.length, finalizeBillConversion, isArabic]);

  const handleRefreshBasketItemPrice = useCallback(
    async (item: CameraBasketItem) => {
      if (!isOnline || refreshingBasketUid) return;
      setRefreshingBasketUid(item.uid);
      try {
        const hit = await lookupLiveRetailPriceForKnownItem({
          name: item.name,
          brand: item.brand,
          altQuery: item.searchQuery,
          barcode: item.isTemporaryCode ? undefined : item.code,
          sizeLabel: item.sizeLabel,
          packagingType: item.packagingType || 'unit',
          packCount: item.packCount,
          categoryHint: item.categoryHint,
          forceRefresh: true,
          language: settings.language,
          currencySymbol,
        });
        if (hit && hit.price > 0) {
          setBasketItems((prev) =>
            prev.map((x) =>
              x.uid === item.uid
                ? {
                    ...x,
                    unitPrice: hit.price,
                    liveMarketPrice: hit.price,
                    priceSource: hit.priceSource,
                    priceSourceLabel: hit.priceSourceLabel,
                    priceRangeMin: hit.priceRangeMin,
                    priceRangeMax: hit.priceRangeMax,
                    priceSourceCount: hit.priceSourceCount,
                  }
                : x
            )
          );
          await persistCatalogProductDecision({
            code: item.code,
            isTemporaryCode: item.isTemporaryCode,
            name: item.name,
            brand: item.brand,
            price: hit.price,
            sizeLabel: item.sizeLabel,
            packagingType: item.packagingType || 'unit',
            categoryHint: item.categoryHint,
            updateSavedPrice: !item.savedPrice,
            userConfirmed: false,
            priceSource: 'live_search',
            priceSourceLabel: hit.priceSourceLabel,
            priceRangeMin: hit.priceRangeMin,
            priceRangeMax: hit.priceRangeMax,
            priceSourceCount: hit.priceSourceCount,
            liveReferencePrice: hit.price,
          }).catch(() => {});
          showToast(
            t('camPriceRefreshedToast').replace(
              '{price}',
              formatCurrency(hit.price, currencySymbol, settings.language)
            ),
            'success'
          );
        } else {
          showToast(t('camPriceRefreshNoResultToast'), 'info');
        }
      } catch {
        showToast(t('camPriceRefreshNoResultToast'), 'info');
      } finally {
        setRefreshingBasketUid(null);
      }
    },
    [currencySymbol, isOnline, refreshingBasketUid, settings.language, showToast, t]
  );

  // Handler 1: User taps "Use Code" for a detected Barcode / QR (or manual code)
  const handleUseDetectedCode = async (rawCodeToUse: string) => {
    const cleanCode = String(rawCodeToUse || '').trim();
    if (!cleanCode || isProcessing) return;

    const runId = ++scanRunIdRef.current;
    scanAbortRef.current?.abort();
    const abortController = new AbortController();
    scanAbortRef.current = abortController;
    const isRunStale = () =>
      !isMountedRef.current || scanRunIdRef.current !== runId || abortController.signal.aborted;

    const addToBasketMode = isMultiBasketMode || basketItems.length > 0;
    setIsProcessing(true);
    setProcessingLabel(t('camCheckingCodeMsg'));
    setScanProgress({
      stage: 'preparing',
      percent: 20,
      label: isArabic ? 'جاري فحص الكود والكتالوج المحلي...' : 'Checking barcode in local catalog...',
      detail: cleanCode,
    });

    // Immediately grab a still snapshot from the live camera and STOP the live camera stream!
    let captured: {
      base64: string;
      mimeType: string;
      thumbnailDataUrl: string;
      visualHash: string;
    } | null = null;
    if (videoRef.current && videoRef.current.videoWidth > 0) {
      try {
        captured = await processCapturedCanvasOrFile(videoRef.current);
        if (isRunStale()) return;
        setFrozenFrameUrl(`data:${captured.mimeType};base64,${captured.base64}`);
      } catch {}
    }
    if (isRunStale()) return;
    setDetectedCode(null);
    stopCamera();

    try {
      // 1. Check permanent local storage first (works 100% offline!)
      const localHit = findLocalProductByCode(cleanCode);

      // 2. If online, check server for updates or global lookup
      let resolvedEntry = localHit;
      if (isOnline) {
        setScanProgress({
          stage: 'identifying',
          percent: 45,
          label: localHit?.name
            ? isArabic
              ? `تم العثور على "${localHit.name}" — جاري التحقق السحابي...`
              : `Found "${localHit.name}" — checking cloud catalog...`
            : isArabic
            ? 'جاري البحث عن بيانات الباركود عالمياً...'
            : 'Looking up barcode product details...',
          detail: cleanCode,
          detectedItems: localHit?.name
            ? [{ name: localHit.name, quantity: 1, sizeLabel: localHit.sizeLabel, unitPrice: localHit.localPrice || undefined }]
            : undefined,
        });
        const serverHit = await lookupProductFromServerAndGlobal(cleanCode);
        if (isRunStale()) return;
        if (serverHit) {
          resolvedEntry = serverHit;
        }
      }

      if (resolvedEntry && resolvedEntry.name) {
        const isConfirmedSaved = Boolean(
          resolvedEntry.priceConfirmed && resolvedEntry.localPrice > 0
        );
        let effectiveSavedPrice = isConfirmedSaved
          ? resolvedEntry.localPrice
          : resolvedEntry.serverPrice && resolvedEntry.serverPrice > 0
          ? resolvedEntry.serverPrice
          : resolvedEntry.localPrice > 0
          ? resolvedEntry.localPrice
          : 0;
        let resolvedSource: CatalogPriceSource = isConfirmedSaved
          ? resolvedEntry.priceSource || 'user_confirmed'
          : resolvedEntry.serverPrice && resolvedEntry.serverPrice > 0
          ? 'server_verified'
          : resolvedEntry.priceSource || 'ai_estimate';
        let resolvedSourceLabel = resolvedEntry.priceSourceLabel;
        let resolvedRangeMin = resolvedEntry.priceRangeMin;
        let resolvedRangeMax = resolvedEntry.priceRangeMax;
        let resolvedSourceCount = resolvedEntry.priceSourceCount;
        let liveMarketPrice: number | undefined = undefined;

        // If unconfirmed legacy guess (or no price yet) while online, refresh via live multi-store consensus!
        if (isOnline && (!isConfirmedSaved || effectiveSavedPrice <= 0)) {
          setScanProgress({
            stage: 'pricing',
            percent: 75,
            label: isArabic ? 'جاري مقارنة الأسعار الحية في المتاجر...' : 'Comparing live retail prices...',
            detectedItems: [
              {
                name: resolvedEntry.name,
                quantity: 1,
                sizeLabel: resolvedEntry.sizeLabel,
                unitPrice: effectiveSavedPrice > 0 ? effectiveSavedPrice : undefined,
              },
            ],
          });
          const liveHit = await lookupLiveRetailPriceForKnownItem({
            name: resolvedEntry.name,
            brand: resolvedEntry.brand,
            barcode: resolvedEntry.isTemporaryCode ? undefined : resolvedEntry.code,
            sizeLabel: resolvedEntry.sizeLabel,
            packagingType: resolvedEntry.packagingType || 'unit',
            categoryHint: resolvedEntry.categoryHint,
            language: settings.language,
            currencySymbol,
          });
          if (liveHit && liveHit.price > 0) {
            effectiveSavedPrice = liveHit.price;
            resolvedSource = liveHit.priceSource;
            resolvedSourceLabel = liveHit.priceSourceLabel;
            resolvedRangeMin = liveHit.priceRangeMin;
            resolvedRangeMax = liveHit.priceRangeMax;
            resolvedSourceCount = liveHit.priceSourceCount;
            await persistCatalogProductDecision({
              code: resolvedEntry.code,
              isTemporaryCode: resolvedEntry.isTemporaryCode,
              name: resolvedEntry.name,
              brand: resolvedEntry.brand,
              price: liveHit.price,
              sizeLabel: resolvedEntry.sizeLabel,
              packagingType: resolvedEntry.packagingType || 'unit',
              categoryHint: resolvedEntry.categoryHint,
              updateSavedPrice: true,
              userConfirmed: false,
              priceSource: 'live_search',
              priceSourceLabel: liveHit.priceSourceLabel,
              priceRangeMin: liveHit.priceRangeMin,
              priceRangeMax: liveHit.priceRangeMax,
              priceSourceCount: liveHit.priceSourceCount,
              liveReferencePrice: liveHit.price,
            }).catch(() => {});
            if (isRunStale()) return;
          }
        } else if (
          isOnline &&
          isConfirmedSaved &&
          Date.now() - (resolvedEntry.liveVerifiedAt || 0) > CONFIRMED_PRICE_REFRESH_TTL_MS
        ) {
          // For confirmed user prices older than 7 days, softly fetch live price comparison without overriding user's price
          const liveHit = await lookupLiveRetailPriceForKnownItem({
            name: resolvedEntry.name,
            brand: resolvedEntry.brand,
            barcode: resolvedEntry.isTemporaryCode ? undefined : resolvedEntry.code,
            sizeLabel: resolvedEntry.sizeLabel,
            packagingType: resolvedEntry.packagingType || 'unit',
            categoryHint: resolvedEntry.categoryHint,
            language: settings.language,
            currencySymbol,
          }).catch(() => null);
          if (isRunStale()) return;
          if (liveHit && liveHit.price > 0 && Math.abs(liveHit.price - effectiveSavedPrice) >= 0.5) {
            liveMarketPrice = liveHit.price;
            if (!resolvedSourceLabel && liveHit.priceSourceLabel) {
              resolvedSourceLabel = liveHit.priceSourceLabel;
            }
          }
        }

        if (isRunStale()) return;
        if (addToBasketMode) {
          appendBasketItems(
            [
              {
                uid: `bi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                catalogId: resolvedEntry.id,
                code: resolvedEntry.code,
                isTemporaryCode: resolvedEntry.isTemporaryCode,
                name: resolvedEntry.name,
                sizeLabel: resolvedEntry.sizeLabel,
                quantity: 1,
                unitPrice: effectiveSavedPrice,
                categoryHint: resolvedEntry.categoryHint,
                categoryId: resolvedEntry.categoryId,
                savedPrice: isConfirmedSaved ? effectiveSavedPrice : undefined,
                serverPrice: resolvedEntry.serverPrice,
                liveMarketPrice,
                priceSource: resolvedSource,
                priceSourceLabel: resolvedSourceLabel,
                priceRangeMin: resolvedRangeMin,
                priceRangeMax: resolvedRangeMax,
                priceSourceCount: resolvedSourceCount,
                visualHash: resolvedEntry.visualHash,
                thumbnailDataUrl: resolvedEntry.thumbnailDataUrl,
                isNewItem: false,
              },
            ],
            false
          );
          return;
        }

        onClose();
        dispatchCameraResult({
          source: 'camera',
          type: 'expense',
          amount: effectiveSavedPrice > 0 ? effectiveSavedPrice : undefined,
          description: resolvedEntry.name,
          categoryId: matchCategoryId(resolvedEntry.categoryHint, resolvedEntry.categoryId),
          categoryHint: resolvedEntry.categoryHint,
          productItem: {
            catalogId: resolvedEntry.id,
            code: resolvedEntry.code,
            isTemporaryCode: resolvedEntry.isTemporaryCode,
            name: resolvedEntry.name,
            sizeLabel: resolvedEntry.sizeLabel,
            savedPrice: isConfirmedSaved ? effectiveSavedPrice : undefined,
            serverPrice: resolvedEntry.serverPrice,
            liveMarketPrice,
            priceSource: resolvedSource,
            priceSourceLabel: resolvedSourceLabel,
            priceRangeMin: resolvedRangeMin,
            priceRangeMax: resolvedRangeMax,
            priceSourceCount: resolvedSourceCount,
            visualHash: resolvedEntry.visualHash,
            thumbnailDataUrl: resolvedEntry.thumbnailDataUrl,
            isNewItem: false,
          },
        });
        return;
      }

      // 3. Brand-new unknown barcode/QR! Use the already-frozen camera frame
      if (!isOnline) {
        if (addToBasketMode) {
          appendBasketItems(
            [
              {
                uid: `bi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                catalogId: `prod_${Date.now()}`,
                code: cleanCode,
                isTemporaryCode: false,
                name: cleanCode,
                quantity: 1,
                unitPrice: 0,
                thumbnailDataUrl: captured?.thumbnailDataUrl,
                visualHash: captured?.visualHash,
                isNewItem: true,
              },
            ],
            false
          );
          return;
        }
        if (captured) {
          setOfflineCapturePendingChoice({
            mode: 'barcode',
            detectedCode: cleanCode,
            ...captured,
          });
          setIsProcessing(false);
          return;
        }
        // Offline without video frame: open TransactionModal directly with code attached
        onClose();
        dispatchCameraResult({
          source: 'camera',
          type: 'expense',
          description: '',
          productItem: {
            catalogId: `prod_${Date.now()}`,
            code: cleanCode,
            isTemporaryCode: false,
            name: cleanCode,
            isNewItem: true,
          },
        });
        return;
      }

      // Online unknown barcode/QR -> analyze frozen frame + code with AI!
      if (captured) {
        setProcessingLabel(t('camAnalyzingAiMsg'));
        const aiRes = await analyzeItemPhotoWithAi({
          base64: captured.base64,
          mimeType: captured.mimeType,
          knownBarcode: cleanCode,
          language: settings.language,
          currencySymbol,
          signal: abortController.signal,
          onProgress: (update) => {
            if (!isRunStale()) {
              setScanProgress(update);
              setProcessingLabel(update.label);
            }
          },
        });
        if (isRunStale()) return;

        // Upgrade any matching temporary code (TMP-*) with this real barcode!
        const tempCandidate = findLocalProductByVisualOrName(captured.visualHash, aiRes.name);
        if (tempCandidate && tempCandidate.isTemporaryCode) {
          await upgradeTemporaryCodeToRealCode(tempCandidate.code, cleanCode, {
            name: aiRes.name,
            categoryHint: aiRes.categoryHint,
            localPrice: aiRes.estimatedPrice || tempCandidate.localPrice,
            visualHash: captured.visualHash,
            thumbnailDataUrl: captured.thumbnailDataUrl,
          });
          if (isRunStale()) return;
        }

        const saved = await persistCatalogProductDecision({
          code: cleanCode,
          isTemporaryCode: false,
          name: aiRes.name,
          sizeLabel: aiRes.sizeLabel,
          price: aiRes.estimatedPrice || 0,
          categoryHint: aiRes.categoryHint,
          visualHash: captured.visualHash,
          thumbnailDataUrl: captured.thumbnailDataUrl,
          updateSavedPrice: aiRes.printedPriceVisible || aiRes.priceSource === 'live_search',
          userConfirmed: false,
          aiVerifiedPrintedPrice: aiRes.printedPriceVisible,
          priceSource: aiRes.priceSource,
          priceSourceLabel: aiRes.priceSourceLabel,
          liveReferencePrice: aiRes.priceSource === 'live_search' ? aiRes.estimatedPrice : undefined,
        });
        if (isRunStale()) return;

        const confirmedTempPrice =
          tempCandidate?.priceConfirmed && tempCandidate.localPrice > 0
            ? tempCandidate.localPrice
            : undefined;

        if (addToBasketMode) {
          setBasketTxType(aiRes.transactionType);
          appendBasketItems(
            [
              {
                uid: `bi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                catalogId: saved.id,
                code: cleanCode,
                isTemporaryCode: false,
                name: aiRes.name,
                sizeLabel: aiRes.sizeLabel,
                quantity: 1,
                unitPrice: confirmedTempPrice ?? (aiRes.estimatedPrice || 0),
                categoryHint: aiRes.categoryHint,
                savedPrice: confirmedTempPrice,
                serverPrice: saved.serverPrice,
                liveMarketPrice:
                  aiRes.priceSource === 'live_search' ? aiRes.estimatedPrice : undefined,
                aiSuggestedPrice: aiRes.estimatedPrice,
                aiVerifiedPrintedPrice: aiRes.printedPriceVisible,
                priceSource: confirmedTempPrice ? 'user_confirmed' : aiRes.priceSource,
                priceSourceLabel: aiRes.priceSourceLabel,
                visualHash: captured.visualHash,
                thumbnailDataUrl: captured.thumbnailDataUrl,
                isNewItem: !tempCandidate,
              },
            ],
            false
          );
          return;
        }

        onClose();
        dispatchCameraResult({
          source: 'camera',
          type: aiRes.transactionType,
          amount:
            confirmedTempPrice ??
            (aiRes.estimatedPrice > 0 ? aiRes.estimatedPrice : undefined),
          description: aiRes.name,
          categoryId: matchCategoryId(aiRes.categoryHint),
          categoryHint: aiRes.categoryHint,
          productItem: {
            catalogId: saved.id,
            code: cleanCode,
            isTemporaryCode: false,
            name: aiRes.name,
            sizeLabel: aiRes.sizeLabel,
            savedPrice: confirmedTempPrice,
            serverPrice: saved.serverPrice,
            liveMarketPrice:
              aiRes.priceSource === 'live_search' ? aiRes.estimatedPrice : undefined,
            aiSuggestedPrice: aiRes.estimatedPrice,
            aiVerifiedPrintedPrice: aiRes.printedPriceVisible,
            priceSource: confirmedTempPrice ? 'user_confirmed' : aiRes.priceSource,
            priceSourceLabel: aiRes.priceSourceLabel,
            visualHash: captured.visualHash,
            thumbnailDataUrl: captured.thumbnailDataUrl,
            isNewItem: !tempCandidate,
          },
        });
        return;
      }

      // Fallback when no camera frame (e.g. typed code manually)
      if (addToBasketMode) {
        appendBasketItems(
          [
            {
              uid: `bi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              catalogId: `prod_${Date.now()}`,
              code: cleanCode,
              isTemporaryCode: false,
              name: cleanCode,
              quantity: 1,
              unitPrice: 0,
              isNewItem: true,
            },
          ],
          false
        );
        return;
      }
      onClose();
      dispatchCameraResult({
        source: 'camera',
        type: 'expense',
        description: cleanCode,
        productItem: {
          catalogId: `prod_${Date.now()}`,
          code: cleanCode,
          isTemporaryCode: false,
          name: cleanCode,
          isNewItem: true,
        },
      });
    } catch {
      if (isRunStale()) return;
      showToast(t('camScanFailedToast'), 'error');
      setFrozenFrameUrl(null);
      setCameraRestartTick((k) => k + 1);
    } finally {
      if (scanRunIdRef.current === runId) {
        if (scanAbortRef.current === abortController) {
          scanAbortRef.current = null;
        }
        setIsProcessing(false);
        setScanProgress(null);
      }
    }
  };

  // Handler 2: User captures a real photo (Product / Ticket / Device / Anything) or picks from gallery
  const handleCapturePhotoSource = async (source: HTMLVideoElement | File) => {
    if (isProcessing) return;
    const runId = ++scanRunIdRef.current;
    scanAbortRef.current?.abort();
    const abortController = new AbortController();
    scanAbortRef.current = abortController;
    const isRunStale = () =>
      !isMountedRef.current || scanRunIdRef.current !== runId || abortController.signal.aborted;

    const priorDetectedBarcode = detectedCode?.rawValue;
    setIsProcessing(true);
    setProcessingLabel(t('camAnalyzingAiMsg'));
    setScanProgress({
      stage: 'preparing',
      percent: 12,
      label: isArabic ? 'جاري تجهيز الصورة...' : 'Preparing captured photo...',
    });

    try {
      // If live camera and On-Capture flash mode is active, pulse the hardware flash briefly before grabbing frame
      if (source instanceof HTMLVideoElement && flashMode === 'capture' && torchSupported) {
        const lit = await applyTrackTorch(true);
        if (lit) {
          await new Promise((resolve) => window.setTimeout(resolve, 280));
        }
        if (isRunStale() || !streamRef.current) {
          return;
        }
      }

      // Immediately freeze the captured image and STOP the live camera stream before AI analysis!
      const processed = await processCapturedCanvasOrFile(source);
      if (isRunStale()) return;
      setFrozenFrameUrl(`data:${processed.mimeType};base64,${processed.base64}`);
      setDetectedCode(null);
      stopCamera();

      // Also check if BarcodeDetector spots a barcode inside an uploaded/captured image
      let embeddedBarcode: string | undefined = priorDetectedBarcode;
      if (!embeddedBarcode && detectorRef.current && source instanceof File) {
        try {
          const bmp = await createImageBitmap(source);
          const codes = await detectorRef.current.detect(bmp);
          if (Array.isArray(codes) && codes[0]?.rawValue) {
            embeddedBarcode = String(codes[0].rawValue).trim();
          }
        } catch {}
      }
      if (isRunStale()) return;

      // Fast local visual match check (works even offline if photographed before!)
      const addToBasketMode = isMultiBasketMode || basketItems.length > 0;
      const visualHit = findLocalProductByVisualOrName(processed.visualHash);
      if (!isOnline) {
        if (visualHit) {
          if (addToBasketMode) {
            appendBasketItems(
              [
                {
                  uid: `bi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  catalogId: visualHit.id,
                  code: visualHit.code,
                  isTemporaryCode: visualHit.isTemporaryCode,
                  name: visualHit.name,
                  quantity: 1,
                  unitPrice: visualHit.localPrice > 0 ? visualHit.localPrice : 0,
                  categoryHint: visualHit.categoryHint,
                  categoryId: visualHit.categoryId,
                  savedPrice: visualHit.localPrice > 0 ? visualHit.localPrice : undefined,
                  serverPrice: visualHit.serverPrice,
                  visualHash: processed.visualHash,
                  thumbnailDataUrl: processed.thumbnailDataUrl,
                  isNewItem: false,
                },
              ],
              false
            );
            return;
          }
          onClose();
          dispatchCameraResult({
            source: 'camera',
            type: 'expense',
            amount: visualHit.localPrice > 0 ? visualHit.localPrice : undefined,
            description: visualHit.name,
            categoryId: matchCategoryId(visualHit.categoryHint, visualHit.categoryId),
            productItem: {
              catalogId: visualHit.id,
              code: visualHit.code,
              isTemporaryCode: visualHit.isTemporaryCode,
              name: visualHit.name,
              savedPrice: visualHit.localPrice > 0 ? visualHit.localPrice : undefined,
              serverPrice: visualHit.serverPrice,
              visualHash: processed.visualHash,
              thumbnailDataUrl: processed.thumbnailDataUrl,
              isNewItem: false,
            },
          });
          return;
        }
        // Offline & unseen photo -> give user explicit choice while keeping captured photo visible!
        setOfflineCapturePendingChoice({
          mode: 'photo',
          detectedCode: embeddedBarcode,
          ...processed,
        });
        setIsProcessing(false);
        return;
      }

      // Online: Analyze frozen photo with Cloud AI + real-time stage progress
      const aiMulti = await analyzePhotoItemsWithAi({
        base64: processed.base64,
        mimeType: processed.mimeType,
        knownBarcode: embeddedBarcode,
        language: settings.language,
        currencySymbol,
        signal: abortController.signal,
        onProgress: (update) => {
          if (!isRunStale()) {
            setScanProgress(update);
            setProcessingLabel(update.label);
          }
        },
      });
      if (isRunStale()) return;

      // Brief crisp 100% completion beat (~480ms) so the user sees final recognized results before entering tx modal
      await new Promise((resolve) => window.setTimeout(resolve, 480));
      if (isRunStale()) return;

      const isSingleStandalone =
        aiMulti.items.length === 1 && !addToBasketMode && (aiMulti.items[0].quantity || 1) === 1;

      if (isSingleStandalone) {
        const aiRes = aiMulti.items[0];
        const existingMatch =
          (aiRes.detectedCode ? findLocalProductByCode(aiRes.detectedCode) : null) ||
          findLocalProductByVisualOrName(
            processed.visualHash,
            aiRes.name,
            aiRes.brand,
            aiRes.sizeLabel
          );

        const finalCode =
          aiRes.detectedCode ||
          embeddedBarcode ||
          existingMatch?.code ||
          allocateNextTemporaryCode();
        const isTemp = finalCode.startsWith('TMP-');

        // If AI spotted a real barcode on an item that previously had a TMP-* code, upgrade it!
        if (!isTemp && existingMatch && existingMatch.isTemporaryCode && existingMatch.code !== finalCode) {
          await upgradeTemporaryCodeToRealCode(existingMatch.code, finalCode, {
            name: aiRes.name,
            brand: aiRes.brand,
            sizeLabel: aiRes.sizeLabel,
            categoryHint: aiRes.categoryHint,
            localPrice: existingMatch.localPrice || aiRes.unitPrice,
            visualHash: processed.visualHash,
            thumbnailDataUrl: processed.thumbnailDataUrl,
          });
        }

        const confirmedSavedPrice =
          existingMatch?.priceConfirmed && existingMatch.localPrice > 0
            ? existingMatch.localPrice
            : undefined;
        const verifiedFallbackPrice =
          confirmedSavedPrice ??
          (aiRes.priceSource === 'live_search'
            ? undefined
            : existingMatch?.serverPrice && existingMatch.serverPrice > 0
            ? existingMatch.serverPrice
            : undefined);

        const resolvedUnitPrice =
          aiRes.printedPriceVisible && aiRes.unitPrice > 0
            ? aiRes.unitPrice
            : verifiedFallbackPrice ?? (aiRes.unitPrice > 0 ? aiRes.unitPrice : 0);

        const resolvedSource: CatalogPriceSource =
          aiRes.printedPriceVisible && aiRes.unitPrice > 0
            ? 'printed_label'
            : confirmedSavedPrice
            ? existingMatch?.priceSource || 'user_confirmed'
            : aiRes.priceSource === 'live_search' && aiRes.unitPrice > 0
            ? 'live_search'
            : existingMatch?.serverPrice && existingMatch.serverPrice > 0
            ? 'server_verified'
            : aiRes.priceSource;

        const saved = await persistCatalogProductDecision({
          code: finalCode,
          isTemporaryCode: isTemp,
          name: aiRes.name,
          brand: aiRes.brand,
          sizeLabel: aiRes.sizeLabel,
          packagingType: aiRes.packagingType,
          price: resolvedUnitPrice,
          categoryHint: aiRes.categoryHint,
          visualHash: processed.visualHash,
          thumbnailDataUrl: processed.thumbnailDataUrl,
          updateSavedPrice:
            !confirmedSavedPrice &&
            (aiRes.printedPriceVisible || aiRes.priceSource === 'live_search'),
          userConfirmed: false,
          aiVerifiedPrintedPrice: aiRes.printedPriceVisible,
          priceSource: resolvedSource,
          priceSourceLabel: aiRes.priceSourceLabel || existingMatch?.priceSourceLabel,
          priceRangeMin: aiRes.priceRangeMin ?? existingMatch?.priceRangeMin,
          priceRangeMax: aiRes.priceRangeMax ?? existingMatch?.priceRangeMax,
          priceSourceCount: aiRes.priceSourceCount ?? existingMatch?.priceSourceCount,
          liveReferencePrice: aiRes.priceSource === 'live_search' ? aiRes.unitPrice : undefined,
        });
        if (isRunStale()) return;

        onClose();
        dispatchCameraResult({
          source: 'camera',
          type: aiMulti.transactionType,
          amount: resolvedUnitPrice > 0 ? resolvedUnitPrice : undefined,
          description: aiRes.name,
          categoryId: matchCategoryId(aiRes.categoryHint, existingMatch?.categoryId),
          categoryHint: aiRes.categoryHint,
          productItem: {
            catalogId: saved.id,
            code: saved.code,
            isTemporaryCode: saved.isTemporaryCode,
            name: aiRes.name,
            brand: aiRes.brand || existingMatch?.brand,
            sizeLabel: aiRes.sizeLabel || existingMatch?.sizeLabel,
            packagingType: aiRes.packagingType,
            packCount: aiRes.packCount,
            authenticityNote: aiRes.authenticityNote,
            savedPrice: confirmedSavedPrice,
            serverPrice: saved.serverPrice,
            liveMarketPrice:
              aiRes.priceSource === 'live_search' && aiRes.unitPrice > 0
                ? aiRes.unitPrice
                : undefined,
            aiSuggestedPrice: aiRes.unitPrice,
            aiVerifiedPrintedPrice: aiRes.printedPriceVisible,
            priceSource: resolvedSource,
            priceSourceLabel: aiRes.priceSourceLabel || existingMatch?.priceSourceLabel,
            priceRangeMin: aiRes.priceRangeMin ?? existingMatch?.priceRangeMin,
            priceRangeMax: aiRes.priceRangeMax ?? existingMatch?.priceRangeMax,
            priceSourceCount: aiRes.priceSourceCount ?? existingMatch?.priceSourceCount,
            visualHash: processed.visualHash,
            thumbnailDataUrl: processed.thumbnailDataUrl,
            isNewItem: !existingMatch,
          },
        });
        return;
      }

      // Multi-product photo OR sequential Basket mode OR quantity > 1 -> resolve each product individually
      const resolvedList: CameraBasketItem[] = [];
      const shareSingleVisualHash = aiMulti.items.length === 1;
      for (let i = 0; i < aiMulti.items.length; i++) {
        const entry = aiMulti.items[i];
        const vHashForItem = shareSingleVisualHash ? processed.visualHash : undefined;
        const existingMatch =
          (entry.detectedCode ? findLocalProductByCode(entry.detectedCode) : null) ||
          findLocalProductByVisualOrName(vHashForItem, entry.name, entry.brand, entry.sizeLabel);

        const finalCode =
          entry.detectedCode ||
          (i === 0 ? embeddedBarcode : undefined) ||
          existingMatch?.code ||
          allocateNextTemporaryCode();
        const isTemp = finalCode.startsWith('TMP-');

        if (!isTemp && existingMatch && existingMatch.isTemporaryCode && existingMatch.code !== finalCode) {
          await upgradeTemporaryCodeToRealCode(existingMatch.code, finalCode, {
            name: entry.name,
            brand: entry.brand,
            sizeLabel: entry.sizeLabel,
            categoryHint: entry.categoryHint,
            localPrice: existingMatch.localPrice || entry.unitPrice,
            visualHash: vHashForItem,
            thumbnailDataUrl: shareSingleVisualHash ? processed.thumbnailDataUrl : undefined,
          });
        }

        const confirmedSavedPrice =
          existingMatch?.priceConfirmed && existingMatch.localPrice > 0
            ? existingMatch.localPrice
            : undefined;
        const verifiedFallbackPrice =
          confirmedSavedPrice ??
          (entry.priceSource === 'live_search'
            ? undefined
            : existingMatch?.serverPrice && existingMatch.serverPrice > 0
            ? existingMatch.serverPrice
            : undefined);

        const effectivePrice =
          entry.printedPriceVisible && entry.unitPrice > 0
            ? entry.unitPrice
            : verifiedFallbackPrice ?? (entry.unitPrice > 0 ? entry.unitPrice : 0);

        const resolvedSource: CatalogPriceSource =
          entry.printedPriceVisible && entry.unitPrice > 0
            ? 'printed_label'
            : confirmedSavedPrice
            ? existingMatch?.priceSource || 'user_confirmed'
            : entry.priceSource === 'live_search' && entry.unitPrice > 0
            ? 'live_search'
            : existingMatch?.serverPrice && existingMatch.serverPrice > 0
            ? 'server_verified'
            : entry.priceSource;

        const saved = await persistCatalogProductDecision({
          code: finalCode,
          isTemporaryCode: isTemp,
          name: entry.name,
          brand: entry.brand,
          sizeLabel: entry.sizeLabel,
          packagingType: entry.packagingType,
          price: effectivePrice,
          categoryHint: entry.categoryHint,
          visualHash: vHashForItem,
          thumbnailDataUrl: shareSingleVisualHash ? processed.thumbnailDataUrl : undefined,
          updateSavedPrice:
            !confirmedSavedPrice &&
            (entry.printedPriceVisible || entry.priceSource === 'live_search'),
          userConfirmed: false,
          aiVerifiedPrintedPrice: entry.printedPriceVisible,
          priceSource: resolvedSource,
          priceSourceLabel: entry.priceSourceLabel || existingMatch?.priceSourceLabel,
          priceRangeMin: entry.priceRangeMin ?? existingMatch?.priceRangeMin,
          priceRangeMax: entry.priceRangeMax ?? existingMatch?.priceRangeMax,
          priceSourceCount: entry.priceSourceCount ?? existingMatch?.priceSourceCount,
          liveReferencePrice: entry.priceSource === 'live_search' ? entry.unitPrice : undefined,
        });

        resolvedList.push({
          uid: `bi_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          catalogId: saved.id,
          code: saved.code,
          isTemporaryCode: saved.isTemporaryCode,
          name: entry.name,
          brand: entry.brand || existingMatch?.brand,
          sizeLabel: entry.sizeLabel || existingMatch?.sizeLabel,
          searchQuery: entry.searchQueryEn || entry.searchQuery,
          quantity: entry.quantity || 1,
          unitPrice: effectivePrice,
          packagingType: entry.packagingType,
          packCount: entry.packCount,
          authenticityNote: entry.authenticityNote,
          categoryHint: entry.categoryHint,
          categoryId: existingMatch?.categoryId,
          savedPrice: confirmedSavedPrice,
          serverPrice: saved.serverPrice,
          liveMarketPrice:
            entry.priceSource === 'live_search' && entry.unitPrice > 0
              ? entry.unitPrice
              : undefined,
          aiSuggestedPrice: entry.unitPrice,
          aiVerifiedPrintedPrice: entry.printedPriceVisible,
          priceSource: resolvedSource,
          priceSourceLabel: entry.priceSourceLabel || existingMatch?.priceSourceLabel,
          priceRangeMin: entry.priceRangeMin ?? existingMatch?.priceRangeMin,
          priceRangeMax: entry.priceRangeMax ?? existingMatch?.priceRangeMax,
          priceSourceCount: entry.priceSourceCount ?? existingMatch?.priceSourceCount,
          visualHash: vHashForItem,
          thumbnailDataUrl: shareSingleVisualHash ? processed.thumbnailDataUrl : undefined,
          isNewItem: !existingMatch,
        });
      }

      if (isRunStale()) return;
      setBasketTxType(aiMulti.transactionType);
      // Automatically open Review Sheet when multiple items or qty > 1 detected in one shot; stay shooting if sequential 1-item basket
      appendBasketItems(
        resolvedList,
        aiMulti.items.length > 1 || (aiMulti.items[0]?.quantity || 1) > 1
      );
    } catch {
      if (isRunStale()) return;
      showToast(t('camScanFailedToast'), 'error');
      setFrozenFrameUrl(null);
      setCameraRestartTick((k) => k + 1);
    } finally {
      if (scanRunIdRef.current === runId) {
        if (scanAbortRef.current === abortController) {
          scanAbortRef.current = null;
        }
        setIsProcessing(false);
        setScanProgress(null);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-fullscreen="true"
      dir={isArabic ? 'rtl' : 'ltr'}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 h-[100dvh] max-h-[100dvh] w-full z-[300] bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col overflow-hidden"
    >
      {/* Top Camera Header */}
      <header
        style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}
        className="px-4 pb-3 bg-[var(--bg-secondary)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 z-20 shrink-0"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
            <ScanLine className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold truncate">
              {t('camModalTitle')}
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)] truncate">
              {isOnline ? t('camSubtitleOnline') : t('camSubtitleOffline')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            aria-label={t('camHowItWorksBtn')}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer active:scale-[0.97] ${
              showGuide
                ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--text-on-accent)]'
                : 'bg-[var(--bg-tertiary)] border-[var(--border-subtle)] text-[var(--text-primary)]'
            }`}
          >
            <HelpCircle className="w-4 h-4 shrink-0" />
            <span>{t('camHowItWorksBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
            aria-label={t('camFlipBtn')}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer active:scale-[0.97]"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('cancel')}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer active:scale-[0.97]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Collapsible Built-in Feature Explanation Panel inside Camera */}
      {showGuide && (
        <div className="px-4 py-3.5 bg-[var(--bg-secondary)] border-b border-[var(--border-strong)] space-y-2 text-xs leading-relaxed z-20 shrink-0">
          <div className="font-extrabold text-[var(--accent-primary)] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>{t('camGuideTitle')}</span>
          </div>
          <ul className="space-y-1.5 text-[var(--text-secondary)] list-disc ps-4">
            <li>{t('camGuidePointPhoto')}</li>
            <li>{t('camGuidePointCode')}</li>
            <li>{t('camGuidePointPrice')}</li>
            <li>{t('camGuidePointOffline')}</li>
          </ul>
        </div>
      )}

      {/* Main Live Camera Viewfinder (Freezes Immediately Onto Captured Photo Upon Capture) */}
      <div
        style={{ backgroundColor: '#000000' }}
        className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden"
      >
        {cameraError && !frozenFrameUrl ? (
          <div className="max-w-sm mx-4 p-5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-center space-y-3">
            <Camera className="w-10 h-10 mx-auto text-[var(--status-warning)]" />
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{cameraError}</p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
            >
              <ImageIcon className="w-4 h-4" />
              <span>{t('camPickGalleryBtn')}</span>
            </button>
          </div>
        ) : (
          <>
            {frozenFrameUrl ? (
              <img
                src={frozenFrameUrl}
                alt=""
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
                className="w-full h-full object-cover select-none"
              />
            ) : (
              <video
                ref={videoRef}
                poster={DARK_VIDEO_POSTER}
                playsInline
                muted
                autoPlay
                onLoadedData={(e) => {
                  if (e.currentTarget.videoWidth > 0) setIsCameraReady(true);
                }}
                onPlaying={(e) => {
                  if (e.currentTarget.videoWidth > 0) setIsCameraReady(true);
                }}
                style={{ backgroundColor: '#000000' }}
                className={`w-full h-full object-cover transition-opacity duration-200 ${
                  isCameraReady ? 'opacity-100' : 'opacity-0'
                }`}
              />
            )}

            {/* Framing Guide Reticle + Sleek Startup Loading Veil while Camera Stream Boots */}
            {!frozenFrameUrl && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                <div className="w-64 h-64 sm:w-72 sm:h-72 rounded-3xl border-2 border-white/35 relative flex flex-col items-center justify-center">
                  <span className="absolute -top-0.5 -start-0.5 w-6 h-6 border-t-4 border-s-4 border-[var(--accent-primary)] rounded-ss-2xl" />
                  <span className="absolute -top-0.5 -end-0.5 w-6 h-6 border-t-4 border-e-4 border-[var(--accent-primary)] rounded-se-2xl" />
                  <span className="absolute -bottom-0.5 -start-0.5 w-6 h-6 border-b-4 border-s-4 border-[var(--accent-primary)] rounded-es-2xl" />
                  <span className="absolute -bottom-0.5 -end-0.5 w-6 h-6 border-b-4 border-e-4 border-[var(--accent-primary)] rounded-ee-2xl" />

                  {!isCameraReady && (
                    <div className="flex flex-col items-center gap-3 px-4 py-3 rounded-2xl bg-zinc-950/85 border border-white/10 shadow-xl">
                      <div className="relative w-11 h-11 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
                        <Camera className="w-5 h-5" />
                        <span className="absolute inset-0 rounded-2xl border-2 border-[var(--accent-primary)]/50 animate-ping" />
                      </div>
                      <span className="text-xs font-bold text-white/90 tracking-tight">
                        {isArabic ? 'جاري تشغيل الكاميرا...' : 'Starting camera...'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Live Highlight Marker on Detected QR / Barcode */}
            {!frozenFrameUrl && detectedCode?.box && (
              <div
                style={{
                  transform: `translate3d(0, 0, 0)`,
                  insetInlineStart: `${detectedCode.box.x * 100}%`,
                  top: `${detectedCode.box.y * 100}%`,
                  width: `${detectedCode.box.width * 100}%`,
                  height: `${detectedCode.box.height * 100}%`,
                }}
                className="pointer-events-none absolute border-2 border-[var(--status-success)] bg-[var(--status-success)]/15 rounded-xl flex items-start justify-start p-1"
              >
                <span className="px-1.5 py-0.5 rounded-md bg-[var(--status-success)] text-black text-[10px] font-mono font-extrabold truncate max-w-full">
                  {detectedCode.rawValue}
                </span>
              </div>
            )}

            {/* Top Viewfinder Overlay: Offline Badge + Floating 3-Mode Flash Toggle */}
            {!frozenFrameUrl && (
              <div className="absolute top-3 inset-x-3 flex items-start justify-between gap-2 pointer-events-none z-10">
                {!isOnline ? (
                  <div className="px-3 py-1.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--status-warning)] text-[var(--status-warning)] text-[11px] font-bold flex items-center gap-1.5 shadow-lg min-w-0">
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t('camOfflineBadge')}</span>
                  </div>
                ) : (
                  <span />
                )}

                <button
                  type="button"
                  onClick={handleCycleFlashMode}
                  disabled={isProcessing}
                  aria-label={t('camFlashBtnAria')}
                  aria-pressed={torchSupported && flashMode !== 'off'}
                  className={`pointer-events-auto min-h-[44px] px-3.5 rounded-full border text-xs font-extrabold flex items-center gap-1.5 shadow-lg shrink-0 select-none cursor-pointer active:scale-[0.97] transition-transform disabled:opacity-45 ${
                    !torchSupported || flashMode === 'off'
                      ? `bg-[var(--bg-secondary)] border-[var(--border-strong)] text-[var(--text-primary)] ${
                          !torchSupported ? 'opacity-75' : ''
                        }`
                      : flashMode === 'torch'
                      ? 'bg-[var(--bg-secondary)] border-2 border-[var(--status-warning)] text-[var(--status-warning)]'
                      : 'bg-[var(--accent-primary)] border-2 border-[var(--accent-primary)] text-[var(--text-on-accent)]'
                  }`}
                >
                  {!torchSupported || flashMode === 'off' ? (
                    <ZapOff className="w-4 h-4 shrink-0" />
                  ) : flashMode === 'torch' ? (
                    <Zap className="w-4 h-4 shrink-0 fill-current" />
                  ) : (
                    <Zap className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {!torchSupported || flashMode === 'off'
                      ? t('camFlashOff')
                      : flashMode === 'torch'
                      ? t('camFlashTorch')
                      : t('camFlashOnShot')}
                  </span>
                </button>
              </div>
            )}

            {/* Floating "Use Code" Action Card when Barcode or QR is Spotted */}
            {!frozenFrameUrl && detectedCode && !isProcessing && (
              <div className="absolute bottom-4 inset-x-4 flex justify-center z-10">
                <div className="w-full max-w-md p-3 rounded-2xl bg-[var(--bg-secondary)] border-2 border-[var(--status-success)] shadow-2xl flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--status-success)] flex items-center justify-center shrink-0">
                      <QrCode className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-[var(--status-success)]">
                        {t('camCodeDetectedLabel')}
                      </div>
                      <div dir="ltr" className="text-xs font-mono font-bold text-[var(--text-primary)] truncate">
                        {detectedCode.rawValue}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleUseDetectedCode(detectedCode.rawValue)}
                      className="min-h-[44px] px-3.5 rounded-xl bg-[var(--status-success)] text-black text-xs font-extrabold cursor-pointer active:scale-[0.97]"
                    >
                      {t('camUseCodeBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetectedCode(null)}
                      aria-label={t('cancel')}
                      className="min-w-[38px] min-h-[44px] rounded-xl bg-[var(--bg-tertiary)] text-[var(--text-secondary)] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Live Step-by-Step Apple HIG Progress Overlay Over the Frozen Photo */}
            {isProcessing && (() => {
              const p = scanProgress || {
                stage: 'preparing' as const,
                percent: 15,
                label: processingLabel || t('camAnalyzingAiMsg'),
              };
              const stepOrder = ['preparing', 'identifying', 'pricing', 'done'] as const;
              const currentIdx = Math.max(0, stepOrder.indexOf(p.stage));
              const stepsList = [
                { key: 'preparing', title: isArabic ? 'تجهيز الصورة' : 'Prepare Photo' },
                { key: 'identifying', title: isArabic ? 'التعرف بالذكاء الاصطناعي' : 'AI Recognition' },
                { key: 'pricing', title: isArabic ? 'مقارنة الأسعار' : 'Compare Prices' },
              ];
              return (
                <div className="modal-safe-overlay fixed sm:absolute inset-0 bg-black/55 backdrop-blur-md flex items-center justify-center p-4 z-20">
                  <div
                    className="w-full max-w-sm rounded-[22px] border p-5 shadow-2xl space-y-4"
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {/* Header: Stage Badge + Tabular Percentage */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor:
                              p.stage === 'done'
                                ? 'color-mix(in srgb, var(--status-success) 16%, transparent)'
                                : 'var(--accent-soft)',
                            color: p.stage === 'done' ? 'var(--status-success)' : 'var(--accent-primary)',
                          }}
                        >
                          {p.stage === 'done' ? (
                            <Check className="w-5 h-5" />
                          ) : (
                            <Sparkles className="w-4.5 h-4.5 animate-pulse" />
                          )}
                        </div>
                        <div className="min-w-0 text-start">
                          <div className="text-xs sm:text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                            {p.label}
                          </div>
                          {p.detail && (
                            <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                              {p.detail}
                            </div>
                          )}
                        </div>
                      </div>
                      <span
                        className="text-xs font-mono tabular-nums font-extrabold px-2.5 py-1 rounded-full shrink-0"
                        style={{
                          backgroundColor: 'var(--bg-tertiary)',
                          color: p.stage === 'done' ? 'var(--status-success)' : 'var(--accent-primary)',
                        }}
                      >
                        {Math.round(p.percent)}%
                      </span>
                    </div>

                    {/* True GPU-Composited Progress Bar */}
                    <div
                      className="h-1.5 w-full rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--bg-tertiary)' }}
                    >
                      <div
                        className="h-full rounded-full transition-transform duration-300 ease-out"
                        style={{
                          backgroundColor: p.stage === 'done' ? 'var(--status-success)' : 'var(--accent-primary)',
                          transformOrigin: isArabic ? 'right center' : 'left center',
                          transform: `scaleX(${Math.max(0.05, Math.min(1, p.percent / 100))})`,
                        }}
                      />
                    </div>

                    {/* 3-Step Live Checklist */}
                    <div className="grid grid-cols-3 gap-1.5">
                      {stepsList.map((st, idx) => {
                        const isDoneStep = p.stage === 'done' || currentIdx > idx;
                        const isActiveStep = p.stage !== 'done' && currentIdx === idx;
                        return (
                          <div
                            key={st.key}
                            className="px-2 py-1.5 rounded-[10px] border text-center flex flex-col items-center gap-1"
                            style={{
                              backgroundColor: isActiveStep
                                ? 'var(--accent-soft)'
                                : isDoneStep
                                ? 'var(--bg-primary)'
                                : 'var(--bg-tertiary)',
                              borderColor: isActiveStep
                                ? 'var(--accent-primary)'
                                : isDoneStep
                                ? 'var(--status-success)'
                                : 'var(--border-subtle)',
                            }}
                          >
                            <div
                              className="w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold"
                              style={{
                                color: isDoneStep
                                  ? 'var(--status-success)'
                                  : isActiveStep
                                  ? 'var(--accent-primary)'
                                  : 'var(--text-tertiary)',
                              }}
                            >
                              {isDoneStep ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                            </div>
                            <span
                              className="text-[10px] font-semibold leading-tight"
                              style={{
                                color:
                                  isDoneStep || isActiveStep
                                    ? 'var(--text-primary)'
                                    : 'var(--text-tertiary)',
                              }}
                            >
                              {st.title}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Live Intermediate Recognized Products & Prices */}
                    {p.detectedItems && p.detectedItems.length > 0 && (
                      <div
                        className="p-3 rounded-[14px] border space-y-2 text-start"
                        style={{
                          backgroundColor: 'var(--bg-primary)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="text-[10px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                          {isArabic ? 'النتايج اللي وصلنالها لحد دلوقتي:' : 'Recognized so far:'}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {p.detectedItems.slice(0, 4).map((di, i) => (
                            <span
                              key={i}
                              className="px-2.5 py-1 rounded-full text-[11px] font-semibold border flex items-center gap-1.5 tabular-nums"
                              style={{
                                backgroundColor: 'var(--bg-secondary)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              <span>
                                {di.name}
                                {di.sizeLabel ? ` (${di.sizeLabel})` : ''}
                                {di.quantity > 1 ? ` ×${di.quantity}` : ''}
                              </span>
                              {typeof di.unitPrice === 'number' && di.unitPrice > 0 && (
                                <span className="font-mono font-bold" style={{ color: 'var(--accent-primary)' }}>
                                  ~{formatCurrency(di.unitPrice, currencySymbol)}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                        {p.priceSummary && (
                          <div className="text-[11px] font-semibold pt-0.5 tabular-nums" style={{ color: 'var(--status-success)' }}>
                            {p.priceSummary}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Cancel & Retake Button while analyzing */}
                    {p.stage !== 'done' && (
                      <button
                        type="button"
                        onClick={handleCancelProcessing}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-[14px] border text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
                        style={{
                          backgroundColor: 'color-mix(in srgb, var(--status-danger) 12%, var(--bg-tertiary))',
                          borderColor: 'color-mix(in srgb, var(--status-danger) 38%, transparent)',
                          color: 'var(--status-danger)',
                        }}
                      >
                        <X className="w-4 h-4 shrink-0" />
                        <span>{t('camCancelScanBtn')}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </>
        )}
      </div>

      {/* Manual Code Entry Bar (Optional fallback for browsers without BarcodeDetector or damaged print) */}
      {showManualCodeBox && (
        <div className="px-4 py-2.5 bg-[var(--bg-secondary)] border-t border-[var(--border-subtle)] flex items-center gap-2 shrink-0">
          <input
            type="text"
            dir="ltr"
            value={manualCodeInput}
            onChange={(e) => setManualCodeInput(e.target.value)}
            placeholder={t('camManualCodePlaceholder')}
            className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-base text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="button"
            disabled={!manualCodeInput.trim() || isProcessing}
            onClick={() => handleUseDetectedCode(manualCodeInput.trim())}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-extrabold disabled:opacity-45 cursor-pointer active:scale-[0.97]"
          >
            {t('camUseCodeBtn')}
          </button>
        </div>
      )}

      {/* Multi-Item Basket Bar Above Shutter Controls */}
      <div className="px-4 pt-2 pb-1 bg-[var(--bg-secondary)] border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0 z-20">
        <button
          type="button"
          onClick={() => setIsMultiBasketMode((v) => !v)}
          className={`min-h-[38px] px-3 rounded-full border text-xs font-extrabold flex items-center gap-1.5 cursor-pointer active:scale-[0.97] transition ${
            isMultiBasketMode
              ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--text-on-accent)]'
              : 'bg-[var(--bg-tertiary)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>{t('camMultiModeBtn')}</span>
        </button>

        {basketItems.length > 0 && (
          <button
            type="button"
            onClick={() => setShowBasketReview(true)}
            className="min-h-[38px] px-3.5 rounded-full bg-[var(--status-success)] text-black text-xs font-extrabold flex items-center gap-2 shadow-md cursor-pointer active:scale-[0.97] transition"
          >
            <span>
              {t('camBasketPillLabel').replace('{count}', String(basketItems.length))}
            </span>
            <span className="opacity-60">•</span>
            <span dir="ltr" className="font-mono tabular-nums">
              {formatCurrency(sumRecognizedItems(basketItems), currencySymbol, settings.language)}
            </span>
          </button>
        )}
      </div>

      {/* Bottom Camera Shutter & Controls Bar */}
      <div
        style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}
        className="px-5 pt-3 bg-[var(--bg-secondary)] border-t border-[var(--border-subtle)] flex items-center justify-between gap-4 shrink-0 z-20"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) handleCapturePhotoSource(f);
          }}
        />

        {/* Gallery Picker */}
        <button
          type="button"
          disabled={isProcessing}
          onClick={() => fileInputRef.current?.click()}
          className="min-w-[52px] min-h-[48px] px-3 rounded-2xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] flex flex-col items-center justify-center gap-0.5 text-[var(--text-primary)] text-[10px] font-bold cursor-pointer active:scale-[0.97] disabled:opacity-45"
        >
          <ImageIcon className="w-5 h-5" />
          <span>{t('camGalleryShort')}</span>
        </button>

        {/* Primary Photo Capture Shutter Button */}
        <button
          type="button"
          disabled={isProcessing || Boolean(cameraError)}
          onClick={() => {
            if (videoRef.current && videoRef.current.videoWidth > 0) {
              handleCapturePhotoSource(videoRef.current);
            }
          }}
          aria-label={t('camCapturePhotoBtn')}
          className="w-18 h-18 min-w-[68px] min-h-[68px] rounded-full p-1.5 border-4 border-[var(--accent-primary)] bg-[var(--bg-primary)] flex items-center justify-center cursor-pointer active:scale-[0.95] disabled:opacity-45 transition-transform"
        >
          <span className="w-full h-full rounded-full bg-[var(--accent-primary)] flex items-center justify-center text-white">
            <Camera className="w-7 h-7" />
          </span>
        </button>

        {/* Toggle Manual Barcode / QR Input */}
        <button
          type="button"
          disabled={isProcessing}
          onClick={() => setShowManualCodeBox((v) => !v)}
          className={`min-w-[52px] min-h-[48px] px-3 rounded-2xl border flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer active:scale-[0.97] disabled:opacity-45 ${
            showManualCodeBox
              ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
              : 'bg-[var(--bg-tertiary)] border-[var(--border-subtle)] text-[var(--text-primary)]'
          }`}
        >
          <QrCode className="w-5 h-5" />
          <span>{t('camTypeCodeShort')}</span>
        </button>
      </div>

      {/* Offline Capture Choice Sheet: Queue for Online AI vs Enter Manually Right Now */}
      {offlineCapturePendingChoice && (
        <div
          data-fullscreen="true"
          className="fixed inset-0 h-[100dvh] z-[320] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setOfflineCapturePendingChoice(null);
            setFrozenFrameUrl(null);
            setCameraRestartTick((k) => k + 1);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-[22px] sm:rounded-[22px] bg-[var(--bg-secondary)] border border-[var(--border-strong)] p-5 space-y-4 shadow-2xl"
            style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}
          >
            <div className="flex items-center gap-3">
              <img
                src={offlineCapturePendingChoice.thumbnailDataUrl}
                alt=""
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
                className="w-14 h-14 rounded-2xl object-cover border border-[var(--border-subtle)] shrink-0"
              />
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                  {t('camOfflineChoiceTitle')}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                  {t('camOfflineChoiceDesc')}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  enqueueOfflineCameraScan({
                    mode: offlineCapturePendingChoice.mode,
                    detectedCode: offlineCapturePendingChoice.detectedCode,
                    imageBase64: offlineCapturePendingChoice.base64,
                    mimeType: offlineCapturePendingChoice.mimeType,
                    thumbnailDataUrl: offlineCapturePendingChoice.thumbnailDataUrl,
                    visualHash: offlineCapturePendingChoice.visualHash,
                  });
                  setOfflineCapturePendingChoice(null);
                  stopCamera();
                  onClose();
                  showToast(t('camQueuedOfflineToast'), 'info');
                }}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-extrabold cursor-pointer active:scale-[0.97]"
              >
                {t('camQueueUntilOnlineBtn')}
              </button>

              <button
                type="button"
                onClick={() => {
                  const code =
                    offlineCapturePendingChoice.detectedCode || allocateNextTemporaryCode();
                  const isTemp = code.startsWith('TMP-');
                  const thumb = offlineCapturePendingChoice.thumbnailDataUrl;
                  const vHash = offlineCapturePendingChoice.visualHash;
                  setOfflineCapturePendingChoice(null);
                  stopCamera();
                  onClose();
                  dispatchCameraResult({
                    source: 'camera',
                    type: 'expense',
                    description: '',
                    productItem: {
                      catalogId: `prod_${Date.now()}`,
                      code,
                      isTemporaryCode: isTemp,
                      name: '',
                      visualHash: vHash,
                      thumbnailDataUrl: thumb,
                      isNewItem: true,
                    },
                  });
                }}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-bold cursor-pointer active:scale-[0.97]"
              >
                {t('camEnterManuallyNowBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Product Breakdown & Basket Review Sheet */}
      {showBasketReview && (
        <div
          data-fullscreen="true"
          className="fixed inset-0 h-[100dvh] z-[325] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setShowBasketReview(false);
            setFrozenFrameUrl(null);
            setCameraRestartTick((k) => k + 1);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            dir={isArabic ? 'rtl' : 'ltr'}
            className="w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[var(--bg-secondary)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
          >
            {/* Drag Handle on Mobile */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
              <span className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
            </div>

            {/* Sheet Header */}
            <div className="px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)] truncate">
                  {t('camBasketReviewTitle')}
                </h3>
                <p className="text-[11px] text-[var(--text-secondary)] truncate">
                  {t('camBasketPillLabel').replace('{count}', String(basketItems.length))}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {basketItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBasketItems([]);
                      setShowBasketReview(false);
                      setFrozenFrameUrl(null);
                      setCameraRestartTick((k) => k + 1);
                    }}
                    className="min-h-[40px] px-2.5 rounded-xl bg-[var(--bg-tertiary)] text-[var(--status-danger)] text-xs font-bold flex items-center gap-1 cursor-pointer active:scale-[0.97]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('camBasketClearBtn')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowBasketReview(false);
                    setFrozenFrameUrl(null);
                    setCameraRestartTick((k) => k + 1);
                  }}
                  aria-label={t('cancel')}
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--bg-tertiary)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer active:scale-[0.97]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Editable Detected Items List */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-2.5">
              {basketItems.map((item) => {
                const lineSum = Math.round(item.unitPrice * item.quantity * 100) / 100;
                return (
                  <div
                    key={item.uid}
                    className="p-3 rounded-2xl bg-[var(--bg-primary)] border border-[var(--border-subtle)] space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      {item.thumbnailDataUrl && (
                        <img
                          src={item.thumbnailDataUrl}
                          alt=""
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                          className="w-10 h-10 rounded-xl object-cover border border-[var(--border-subtle)] shrink-0"
                        />
                      )}
                      <input
                        type="text"
                        dir="auto"
                        value={item.name}
                        onChange={(e) => {
                          const val = e.target.value;
                          setBasketItems((prev) =>
                            prev.map((x) => (x.uid === item.uid ? { ...x, name: val } : x))
                          );
                        }}
                        placeholder={t('camBasketItemNamePlaceholder')}
                        className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-base sm:text-sm font-bold text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                      <button
                        type="button"
                        aria-label={t('camBasketRemoveAria')}
                        onClick={() =>
                          setBasketItems((prev) => prev.filter((x) => x.uid !== item.uid))
                        }
                        className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--bg-tertiary)] text-[var(--status-danger)] flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.95]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {/* Quantity Stepper */}
                      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
                        <button
                          type="button"
                          onClick={() =>
                            setBasketItems((prev) =>
                              prev.map((x) =>
                                x.uid === item.uid
                                  ? { ...x, quantity: Math.max(1, x.quantity - 1) }
                                  : x
                              )
                            )
                          }
                          className="min-w-[34px] min-h-[34px] rounded-lg bg-[var(--bg-tertiary)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer active:scale-[0.95]"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="min-w-[26px] text-center text-xs font-mono font-extrabold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setBasketItems((prev) =>
                              prev.map((x) =>
                                x.uid === item.uid
                                  ? { ...x, quantity: Math.min(99, x.quantity + 1) }
                                  : x
                              )
                            )
                          }
                          className="min-w-[34px] min-h-[34px] rounded-lg bg-[var(--bg-tertiary)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer active:scale-[0.95]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Unit Price Input & Metadata Badges */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.sizeLabel && (
                          <span dir="ltr" className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                            {item.sizeLabel}
                          </span>
                        )}
                        {item.priceSource === 'live_search' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                            🟢 {item.priceSourceLabel || t('camSourceLive')}
                          </span>
                        ) : item.priceSource === 'printed_label' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/35 text-sky-300">
                            🏷️ {t('camSourcePrinted')}
                          </span>
                        ) : item.priceSource === 'user_confirmed' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/35 text-blue-300">
                            🔵 {t('camSourceSaved')}
                          </span>
                        ) : item.priceSource === 'server_verified' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-500/15 border border-teal-500/35 text-teal-300">
                            ✓ {item.priceSourceLabel || t('camSourceServer')}
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300">
                            🟡 {t('camSourceEstimate')}
                          </span>
                        )}
                        {item.priceSourceCount &&
                          item.priceSourceCount > 0 &&
                          item.priceRangeMin &&
                          item.priceRangeMax && (
                            <span
                              dir="auto"
                              className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] tabular-nums"
                            >
                              {item.priceSourceCount > 1
                                ? t('camConsensusBadge')
                                    .replace('{count}', String(item.priceSourceCount))
                                    .replace('{min}', String(item.priceRangeMin))
                                    .replace('{max}', String(item.priceRangeMax))
                                : t('camConsensusSingleSource').replace('{min}', String(item.priceRangeMin))}
                            </span>
                          )}
                        {item.packagingType === 'pack' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/30 text-purple-300">
                            {item.packCount && item.packCount > 1
                              ? t('camPackBadge').replace('{count}', String(item.packCount))
                              : isArabic
                              ? 'علبة كاملة'
                              : 'Full Pack'}
                          </span>
                        )}
                        {item.packagingType === 'offer' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-pink-500/15 border border-pink-500/30 text-pink-300">
                            {isArabic ? '🎁 عرض خاص' : '🎁 Promo Offer'}
                          </span>
                        )}
                        {isOnline && (
                          <button
                            type="button"
                            disabled={Boolean(refreshingBasketUid)}
                            onClick={() => handleRefreshBasketItemPrice(item)}
                            title={t('camRefreshPriceBtn')}
                            aria-label={t('camRefreshPriceBtn')}
                            className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent-primary)] cursor-pointer active:scale-[0.95] disabled:opacity-45"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${refreshingBasketUid === item.uid ? 'animate-spin' : ''}`}
                            />
                            <span>{t('camRefreshPriceBtn')}</span>
                          </button>
                        )}
                        {item.authenticityNote && (
                          <span dir="auto" className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                            {item.authenticityNote}
                          </span>
                        )}
                        {item.liveMarketPrice &&
                          item.liveMarketPrice > 0 &&
                          Math.abs(item.liveMarketPrice - item.unitPrice) >= 0.5 && (
                            <button
                              type="button"
                              onClick={() =>
                                setBasketItems((prev) =>
                                  prev.map((x) =>
                                    x.uid === item.uid
                                      ? {
                                          ...x,
                                          unitPrice: item.liveMarketPrice!,
                                          priceSource: 'live_search',
                                        }
                                      : x
                                  )
                                )
                              }
                              className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 cursor-pointer active:scale-[0.96]"
                            >
                              {t('camUseLivePriceBtn').replace(
                                '{price}',
                                formatCurrency(item.liveMarketPrice, currencySymbol, settings.language)
                              )}
                            </button>
                          )}
                        <span className="text-[11px] font-mono text-[var(--text-tertiary)]">
                          {item.code}
                        </span>
                        <div className="flex items-center gap-1 px-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] focus-within:border-[var(--accent-primary)]">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            dir="ltr"
                            value={item.unitPrice === 0 ? '' : item.unitPrice}
                            placeholder="0"
                            onFocus={selectNumericInputOnFocus}
                            onChange={(e) => {
                              const n = parseFloat(e.target.value);
                              setBasketItems((prev) =>
                                prev.map((x) =>
                                  x.uid === item.uid
                                    ? {
                                        ...x,
                                        unitPrice: Number.isFinite(n) && n >= 0 ? n : 0,
                                        priceSource: 'user_confirmed',
                                      }
                                    : x
                                )
                              );
                            }}
                            className="w-20 min-h-[38px] bg-transparent text-base sm:text-sm font-mono font-extrabold tabular-nums text-[var(--text-primary)] text-end focus:outline-none placeholder:text-[var(--text-tertiary)]"
                          />
                          <span className="text-xs font-bold text-[var(--text-secondary)]">
                            {currencySymbol}
                          </span>
                        </div>
                        {item.quantity > 1 && (
                          <span dir="ltr" className="text-xs font-mono font-extrabold text-[var(--accent-primary)] tabular-nums">
                            = {formatCurrency(lineSum, currencySymbol, settings.language)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Summary & Confirm Actions */}
            <div
              style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}
              className="px-5 pt-3 border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] space-y-2.5 shrink-0"
            >
              <div className="flex items-center justify-between text-sm font-extrabold">
                <span className="text-[var(--text-secondary)]">{t('camBasketTotalLabel')}</span>
                <span dir="ltr" className="text-lg font-mono font-black tabular-nums text-[var(--accent-primary)]">
                  {formatCurrency(sumRecognizedItems(basketItems), currencySymbol, settings.language)}
                </span>
              </div>
              {basketItems.length > 0 && (
                <p dir="auto" className="text-[11px] text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                  {formatMultiItemsDescription(basketItems, currencySymbol)}
                </p>
              )}

              {onReturnScanResult ? (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMultiBasketMode(true);
                      setShowBasketReview(false);
                      setFrozenFrameUrl(null);
                      setCameraRestartTick((k) => k + 1);
                    }}
                    className="min-h-[46px] px-3 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.97]"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t('camBasketAddMoreBtn')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={basketItems.length === 0}
                    onClick={handleConfirmBasketToTransaction}
                    className="min-h-[46px] px-3 rounded-xl bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer active:scale-[0.97]"
                  >
                    <Check className="w-4 h-4" />
                    <span>{t('camBasketConfirmBtn')}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMultiBasketMode(true);
                      setShowBasketReview(false);
                      setFrozenFrameUrl(null);
                      setCameraRestartTick((k) => k + 1);
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.97]"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t('camBasketAddMoreBtn')}</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={basketItems.length === 0}
                      onClick={handleConfirmBasketToTransaction}
                      className="min-h-[46px] px-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer active:scale-[0.97]"
                    >
                      <Check className="w-4 h-4 shrink-0" />
                      <span className="truncate">{t('camToTxBtn')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={basketItems.length === 0}
                      onClick={handleConvertBasketToBillClick}
                      className="min-h-[46px] px-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-primary)]/40 text-[var(--accent-primary)] text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer active:scale-[0.97]"
                    >
                      <Receipt className="w-4 h-4 shrink-0" />
                      <span className="truncate">{t('camToBillBtn')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {pendingBillModeChoice && (
        <div
          className="fixed inset-0 z-[340] flex items-end sm:items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            e.stopPropagation();
            setPendingBillModeChoice(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[22px] bg-[var(--bg-secondary)] border border-[var(--border-subtle)] shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                <Receipt className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-sm font-extrabold text-[var(--text-primary)]">
                  {t('camBillChoiceTitle')}
                </h4>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                  {isArabic
                    ? `يوجد فاتورة مفتوحة حالياً (${pendingBillModeChoice.draftTitle} — ${pendingBillModeChoice.itemsCount} عناصر).`
                    : `An unsettled bill draft is open (${pendingBillModeChoice.draftTitle} — ${pendingBillModeChoice.itemsCount} items).`}
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => finalizeBillConversion('new')}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-xs font-extrabold text-start cursor-pointer active:scale-[0.98]"
              >
                <div>{t('camBillNewOption')}</div>
                <div className="text-[10px] font-medium opacity-85 mt-0.5">
                  {isArabic
                    ? 'يفتح فاتورة جديدة مع حفظ الفاتورة السابقة في السجل'
                    : 'Starts a new bill and keeps your previous draft in Bill History'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => finalizeBillConversion('append')}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-extrabold text-start cursor-pointer active:scale-[0.98]"
              >
                <div>{t('camBillAppendOption')}</div>
                <div className="text-[10px] text-[var(--text-secondary)] font-medium mt-0.5">
                  {isArabic
                    ? `إضافة العناصر الممسوحة إلى (${pendingBillModeChoice.draftTitle})`
                    : `Append scanned items into (${pendingBillModeChoice.draftTitle})`}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPendingBillModeChoice(null)}
                className="w-full min-h-[44px] rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] cursor-pointer"
              >
                {t('cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
