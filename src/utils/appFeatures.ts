import { FeatureItem, ReleaseNote } from '../types';
import { IS_BETA_BUILD } from './channel';

export type { FeatureItem, ReleaseNote };

/**
 * Returns the release notes visible for the running build channel.
 * Driven ONLY by IS_BETA_BUILD (never by the mm_join_beta flag):
 * - Stable build: official entries only (isBeta !== true) and never entries merged via rolledUpInto.
 * - Beta build: the full chronological timeline.
 */
export function getReleaseNotesForChannel(
  notes: ReleaseNote[] = APP_RELEASE_NOTES,
  isBetaBuild: boolean = IS_BETA_BUILD
): ReleaseNote[] {
  if (isBetaBuild) return notes;
  return notes.filter((n) => n.isBeta !== true && !n.rolledUpInto);
}

export const APP_RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '2.4.0',
    isBeta: false,
    releaseDate: 'December 26, 2026',
    title: {
      en: 'Version 2.4.0: Standalone Android App, Debts Tracker & Smarter Everyday Finance',
      ar: 'إصدار 2.4.0 الرسمي: تطبيق أندرويد المستقل، نظام الدائن والمدين، وتطوير شامل للتجربة',
    },
    highlights: {
      en: [
        'Standalone Android App & Automatic In-App Updates: Install solv as a full standalone Android app with smooth Google Sign-In, silent background updates, one-tap app upgrades, and a smart Download window that picks the best option for your device.',
        'Android Bank Messages, Notifications & Optional Floating Popup: On the Android app, read recent SMS and bank or wallet notifications, review multiple detected transactions one by one or in bulk (Select, Accept All, Reject All), and optionally enable a floating popup outside the app to add or edit incoming transactions in one tap.',
        'Full Debts & Credits Tracker: Record money you lent or borrowed in any transaction or transfer (including splitting across multiple people), repay debts in your chosen priority order, multi-select or swipe to cancel with 5-second Undo, and clear trivial leftover remainders easily.',
        'Upgraded Smart Camera & Accurate Market Pricing: Control 3-mode camera flash, snap multiple items or use Basket mode with live step-by-step progress and instant cancel, launch the camera right inside Add or Edit Transaction, convert scanned items straight into a Split Bill, and get accurate single-item Egyptian retail prices with faster cloud reading and smooth camera startup.',
        'Smarter Recurring Transactions: Running a recurring item early now lets you choose between fulfilling the current cycle early (preventing duplicate runs) or logging an extra run, skip any upcoming date right from the Next 5 list, and access all recurring rules when editing any transaction.',
        'Smarter Budget Control & New Deficit Recovery Sheet: Assign any Transfer to Savings, Fixed Obligations, Outings, One-Off, or Normal Transfer, link category Expected Spend directly to Smart Budget, and fix deficits using a clean new sheet with live daily previews and custom split options.',
        'Clearer, Redesigned Transfer Cards: Transfer cards now stand out immediately with a full-size transfer icon, distinct blue tone and side accent stripe in Light and Dark modes, and a clean From-to-To route bar showing both account names clearly even on small phones.',
        'Instant Offline Bills & Real Mobile Sharing: Open Bill Split reliably anytime online or offline, convert any expense into a bill in one tap, sync and permanently delete bills across devices, share real public links from mobile, and save, copy, or share receipt images straight to your phone Gallery and apps.',
        'Desktop Experience, Complete Backups & Self-Repair: Scroll horizontal bars and switch tabs smoothly with the mouse wheel on desktop, preserve custom account and category order in cloud and local backups, rebuild balances or budgets anytime with the one-tap Repair tool in Settings, and enjoy faster, more reliable startup.',
      ],
      ar: [
        'تطبيق أندرويد المستقل والتحديث التلقائي من الداخل: ثبّت solv كتطبيق أندرويد مستقل بالكامل مع تسجيل دخول سلس بحساب جوجل وتحديثات داخلية صامتة في الخلفية وترقية بضغطة واحدة، ونافذة تحميل ذكية تختار أنسب نسخة لجهازك.',
        'قراءة رسائل وإشعارات البنوك والمحافظ على أندرويد مع نافذة عائمة اختيارية: اقرأ أحدث رسائل SMS وإشعارات التطبيقات المالية من تطبيق أندرويد، وراجع المعاملات واحدة واحدة أو بالتحديد الجماعي (قبول أو رفض الكل)، ومع خيار تفعيل نافذة عائمة من خارج التطبيق لإضافة المعاملة فوراً أول ما توصل.',
        'نظام الدائن والمدين الكامل: سجّل الفلوس اللي ليك أو عليك داخل أي معاملة أو تحويل (حتى لأكثر من شخص في نفس المعاملة)، وسدّد الديون بالترتيب اللي تحدده، مع التحديد المتعدد أو السحب للإلغاء وتراجع خلال 5 ثواني وتصفير البواقي البسيطة بسهولة.',
        'تطوير شامل للكاميرا الذكية ودقة أسعار السوق: فلاش بـ 3 أوضاع، وتصوير أكثر من منتج أو وضع السلة مع متابعة حية للخطوات وزر إلغاء فوري، وفتح الكاميرا من داخل شاشة المعاملة وتحويل المنتجات الممسوحة لفاتورة، مع جلب أدق لأسعار القطعة الواحدة في السوق المصري وفتح أسرع وأنعم للكاميرا.',
        'تحكم أذكى في المعاملات المتكررة: لما تدوس "نفذ الآن" قبل الميعاد تقدر تختار تنفيذ الدورة الحالية بدري (عشان ما تتكررش تاني في وقتها) أو تنفيذ إضافي، مع زر "تخطي" مباشر جنب كل موعد في قائمة الـ 5 القادمة، وإتاحة كل إعدادات التكرار عند تعديل أي معاملة.',
        'تحكم أدق في الميزانية الذكية وشاشة علاج العجز الجديدة: اختار بوضوح نوع أي تحويل (عادي، تحويش، التزامات ثابتة، مرة واحدة، أو خروجات)، واربط الإنفاق المتوقع للفئات مباشرة بالميزانية، وعالج أي عجز من شاشة جديدة فيها معاينة فورية لليومية وتوزيع مخصص.',
        'تصميم جديد وأوضح لكروت التحويلات: كارت التحويل بقى واضح فوراً وسط المعاملات بأيقونة كبيرة ودرجة لون أزرق مميزة وخط جانبي في الوضع الليلي والنهاري، مع شريط مسار أنيق يعرض الحساب المحوّل منه وإليه بوضوح حتى على الشاشات الصغيرة.',
        'فواتير فورية أوفلاين ومشاركة حقيقية على الموبايل: فتح صفحة تقسيم الفواتير فوراً مع نت أو أوفلاين، وتحويل أي مصروف لفاتورة بضغطة واحدة، ومزامنة وحذف نهائي للفواتير، مع روابط مشاركة حقيقية من تطبيق الموبايل وحفظ صور الفواتير في معرض الصور ومشاركتها ونسخها مباشرة.',
        'تحسينات الكمبيوتر والباكاب الشامل وأداة الإصلاح: تمرير القوائم الأفقية والتنقل بين الصفحات ببكرة الماوس على الكمبيوتر، وحفظ ترتيب الحسابات والفئات بالكامل في النسخ الاحتياطي، وزر إصلاح سريع في الإعدادات لإعادة ضبط الأرصدة والديون والميزانية، مع تشغيل أسرع وأكثر استقراراً.',
      ],
    },
  },
  {
    version: '2.3.23',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 25, 2026',
    title: {
      en: 'Beta v2.3.23: Cleaner, More Compact Transfer Cards',
      ar: 'بيتا v2.3.23: كروت تحويلات أنضف وأخف بدون تفاصيل رصيد زائدة',
    },
    highlights: {
      en: [
        'Cleaner Transfer Cards in the List: Removed the extra before-and-after balance strip from the outside of transfer cards so each card stays compact with its bold transfer icon and clear From-to-To route (full balance details remain one tap away inside transaction details).',
      ],
      ar: [
        'كروت تحويلات أنضف وأبسط في القائمة: شيلنا سطر الرصيد قبل وبعد من برة كارت التحويل عشان الكارت يبقى خفيف ومرتّب بالأيقونة الكبيرة وتحتها الحساب المحوّل منه وإليه بس (وتقدر دايماً تشوف تفاصيل الرصيد قبل وبعد لما تضغط على المعاملة).',
      ],
    },
  },
  {
    version: '2.3.22',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 25, 2026',
    title: {
      en: 'Beta v2.3.22: Faster, More Reliable App Startup',
      ar: 'بيتا v2.3.22: تشغيل أسرع وأكثر استقراراً للتطبيق',
    },
    highlights: {
      en: [
        'Smoother Startup Without False Error Screens: Fixed a startup redirect and asset loading hiccup that could show a false startup error screen when opening the app, so solv opens reliably right away.',
      ],
      ar: [
        'تشغيل أسرع بدون رسائل خطأ وهمية: صلحنا مشكلة كانت ممكن تظهر رسالة تعذر بدء التشغيل أو تسبب إعادة توجيه غلط وقت فتح التطبيق، عشان solv يفتح معاك فوراً بثبات.',
      ],
    },
  },
  {
    version: '2.3.21',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 25, 2026',
    title: {
      en: 'Beta v2.3.21: Clearer, Redesigned Transfer Cards',
      ar: 'بيتا v2.3.21: تصميم جديد وأوضح لكروت التحويلات بين الحسابات',
    },
    highlights: {
      en: [
        'Redesigned Transfer Cards That Stand Out Immediately: Transfer cards now feature a full-size transfer icon matching your expense and income cards, a distinct cool blue card tone and side accent stripe in both Dark and Light modes, and a dedicated From-to-To route bar so both account names stay clearly visible even on small screens.',
      ],
      ar: [
        'تصميم جديد وأوضح لكروت التحويلات: كارت التحويل بقى ليه أيقونة كبيرة بنفس حجم أيقونات المصروفات والدخل عشان يبان فوراً وسط المعاملات، مع درجة لون أزرق مميزة وخط جانبي واضح في الوضع الليلي والنهاري، وشريط مسار واضح بيعرض اسم الحساب المحوّل منه وإليه بالكامل حتى على شاشات الموبايل الصغيرة.',
      ],
    },
  },
  {
    version: '2.3.20',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 24, 2026',
    title: {
      en: 'Beta v2.3.20: Smarter Recurring Controls, Native Android Invoice Sharing & Smooth Camera Startup',
      ar: 'بيتا v2.3.20: تحكم أذكى في المعاملات المتكررة + حفظ ومشاركة الفواتير على أندرويد وكاميرا أنعم',
    },
    highlights: {
      en: [
        'Smarter Recurring Transactions: Running a recurring item early now lets you choose between running the current cycle early (so it will not double-run at its scheduled time) or logging an extra run, and you can skip any single upcoming date right from the Next 5 list.',
        'Real Shareable Links & Native Receipt Saving on Android: Bill Split and shared account links sent from the mobile app now always open as real public links, and you can save invoice images straight to your Gallery, copy them, share them directly to WhatsApp and other apps, and export backups to Downloads.',
        'Android Device Messages, Bank Notifications & Optional Floating Popup: Read recent SMS and bank/wallet notifications right on Android, choose automatic or watched-sender processing, review multiple transactions one by one or with Select / Accept All / Reject All, and optionally turn on a floating popup outside the app to add or edit incoming transactions in one tap (hidden on Web where browsers cannot read device messages).',
        'Clean Camera Startup & Smoother In-App Updates: Removed the brief white camera screen while the camera opens, added live progress when upgrading the Android app with a clear update badge in the side menu, and cleaned up unused files across the app for snappier performance.',
      ],
      ar: [
        'تحكم أدق في المعاملات المتكررة: دلوقتي لما تدوس "نفذ الآن" قبل الميعاد تقدر تختار تنفيذ الدورة الحالية بدري (عشان ما تتكررش تاني في ميعادها الأساسي) أو تنفيذ إضافي، وكمان بقى فيه زر "تخطي" مباشر جنب كل موعد في قائمة الـ 5 القادمة عشان تلغي يوم معين بضغطة واحدة.',
        'روابط مشاركة شغالة 100% وحفظ صور الفواتير في معرض الصور على أندرويد: أي لينك فاتورة أو حساب مشترك بتبعته من تطبيق الموبايل بقى رابط حقيقي شغال للكل، وكمان تحميل صورة الفاتورة بيحفظها مباشرة في معرض الصور، والمشاركة والنسخ وتصدير النسخة الاحتياطية بقوا شغالين بسلاسة من داخل التطبيق.',
        'قراءة رسائل وإشعارات البنوك والمحافظ على أندرويد + نافذة عائمة اختيارية: بقى تقدر على تطبيق أندرويد تقرأ أحدث رسائل SMS وإشعارات التطبيقات المالية وتتحكم في المعالجة التلقائية، وتراجع المعاملات واحدة واحدة أو بالتحديد أو قبول/رفض الكل، وكمان تقدر تفعّل نافذة عائمة من خارج التطبيق تسألك تضيف المعاملة فوراً أول ما توصل (وتم إخفاؤها من نسخة الويب لعدم دعم المتصفحات لها).',
        'فتح أنعم للكاميرا وتحديث أوضح للتطبيق: شيلنا شاشة الكاميرا البيضاء اللي كانت بتظهر ثواني قبل ما الكاميرا تفتح وخليناها تفتح بسلاسة، وضيفنا شريط تقدم مباشر لتحديث التطبيق مع تنبيه واضح في القائمة الجانبية، وتنضيف شامل للتطبيق عشان يبقى أسرع وأخف.',
      ],
    },
  },
  {
    version: '2.3.19',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 7, 2026',
    title: {
      en: 'Beta v2.3.19: 5 Smart Budget Transfer Choices & Silent Internal Android Updates',
      ar: 'بيتا v2.3.19: اختيار نوع التحويل وربطه بالسمارت بادجت + تحديث داخلي صامت لأندرويد',
    },
    highlights: {
      en: [
        'Choose Any Smart Budget Pool for Transfers: When creating or editing a Transfer, pick between Normal Transfer, Savings, Fixed Obligations, One-Off, or Outings—directly linked to Smart Budget progress, live impact previews, and filters.',
        'Silent Background Android Updates with Update Now Button: Regular updates now download quietly in the background without rebuilding or downloading a whole new Android file—simply tap Update Now when ready (or let it apply automatically next time you open solv), and Check & Refresh in the sidebar checks internal updates directly.',
      ],
      ar: [
        'تحديد نوع التحويل وربطه بالسمارت بادجت: دلوقتي وإنت بتعمل أو تعدّل أي تحويل تقدر تختار بوضوح بين (تحويل عادي • تحويش/ادخار • التزامات ثابتة • مرة واحدة • خروجات)، وكل اختيار بيسمّع فوراً في السمارت بادجت وتحليل الأثر والفلاتر.',
        'تحديث داخلي صامت لأندرويد بدون ملف جديد كل مرة: التحديثات العادية بقت تتحمّل في الخلفية بهدوء ويظهرلك إشعار فيه زرار "تحديث الآن" (ولو تجاهلته بيتطبق تلقائياً أول ما تفتح التطبيق تاني)، وكمان زرار "فحص وتحديث" في القائمة الجانبية بقى يفحص ويطبّق التحديث الداخلي مباشرة.',
      ],
    },
  },
  {
    version: '2.3.18',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 5, 2026',
    title: {
      en: 'Beta v2.3.18: Always Serve the Highest Latest Android Release Version',
      ar: 'بيتا v2.3.18: ضمان تحميل أحدث وأعلى إصدار دائماً على أندرويد',
    },
    highlights: {
      en: [
        'Latest Version Selection Fix: The Download window and in-app updater now always pick the highest version number available so you never get offered an older Android file.',
      ],
      ar: [
        'إصلاح اختيار أحدث إصدار: نافذة التحميل ونظام التحديث التلقائي بقوا دايماً يختاروا أعلى رقم إصدار متاح عشان عمره ما يعرضلك نسخة أندرويد قديمة تاني.',
      ],
    },
  },
  {
    version: '2.3.17',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 5, 2026',
    title: {
      en: 'Beta v2.3.17: Automatic In-App Updates for Android & Instant Release Publishing',
      ar: 'بيتا v2.3.17: التحديث التلقائي المباشر من داخل تطبيق أندرويد ونشر فوري للإصدارات',
    },
    highlights: {
      en: [
        'Automatic In-App Updates on Android: When Auto-Update is turned on inside the standalone Android app, everyday improvements now download and apply silently inside the app with built-in rollback protection—no manual re-downloading needed.',
        'One-Tap Direct App Upgrades: Whenever a bigger Android upgrade is published, the app downloads and verifies it directly inside solv and opens the one-tap Update prompt for you automatically.',
      ],
      ar: [
        'التحديث التلقائي المباشر جوه تطبيق أندرويد: لما خيار التحديث التلقائي يكون شغّال في تطبيق أندرويد المستقل، التحديثات اليومية دلوقتي بتنزل وتتطبق تلقائياً من جوه التطبيق مع حماية تلقائية ضد أي تعطل بدون ما تحتاج تحمّل الملف بنفسك كل مرة.',
        'ترقية فورية بضغطة واحدة للإصدارات الكبيرة: لو فيه تحديث كبير لتطبيق أندرويد، التطبيق بيحمّله ويتحقق من سلامته من جوه solv ويفتحلك شاشة التحديث بضغطة واحدة تلقائياً.',
      ],
    },
  },
  {
    version: '2.3.16',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 5, 2026',
    title: {
      en: 'Beta v2.3.16: Smooth Google Sign-In on Android App & Focused Android + Web App Downloads',
      ar: 'بيتا v2.3.16: تسجيل دخول سلس بحساب جوجل على تطبيق أندرويد + تبسيط التحميل لأندرويد والويب',
    },
    highlights: {
      en: [
        'Seamless Google Sign-In on Android: Signing into your account inside the standalone Android app now opens your phone’s native Google account picker directly—no browser errors or dead-end tabs.',
        'Focused Android App & Light Web App Downloads: Android phones offer both the full standalone app and the lightweight web app, while computers and iPhones go straight to instant lightweight app installation for faster, lighter updates.',
      ],
      ar: [
        'تسجيل دخول جوجل بسلاسة على تطبيق أندرويد: دلوقتي لما تسجل دخولك بحسابك من جوه تطبيق أندرويد المستقل بيفتحلك اختيار حساب جوجل الأصلي بتاع الموبايل مباشرة بدون أي رسائل خطأ أو فتح للمتصفح.',
        'تبسيط التحميل والتركيز على أندرويد والنسخة الخفيفة: على موبايلات أندرويد بتختار بين التطبيق المستقل الكامل أو النسخة الخفيفة، وعلى الكمبيوتر والآيفون التثبيت بقى مباشر وسريع بالنسخة الخفيفة بدون ملفات تقيلة.',
      ],
    },
  },
  {
    version: '2.3.15',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 5, 2026',
    title: {
      en: 'Beta v2.3.15: Android Startup Fix + Standalone Apps for Windows, macOS & Linux',
      ar: 'بيتا v2.3.15: إصلاح فتح تطبيق أندرويد + دعم التطبيق المستقل لويندوز وماك ولينكس',
    },
    highlights: {
      en: [
        'Fixed Android App Launch Crash: Resolved the startup error on Android phones so the standalone app opens smoothly and handles your phone back button reliably.',
        'Standalone Desktop Apps for Windows, macOS & Linux: You can now download dedicated installers for Windows, macOS, and Linux right from the Download window—completely independent from any browser, with tray support and offline access.',
      ],
      ar: [
        'إصلاح خطأ فتح تطبيق أندرويد: تم حل المشكلة التي كانت تظهر عند تشغيل تطبيق أندرويد المستقل ليفتح بسلاسة تامة مع عمل زرار الرجوع بشكل سليم.',
        'تطبيق مستقل لويندوز وماك ولينكس: دلوقتي تقدر تحمّل ملف التطبيق الكامل لأنظمة Windows و macOS و Linux مباشرة من نافذة التحميل، شغّال لوحده تماماً بدون أي متصفح مع أيقونة في شريط المهام وعمل كامل أوفلاين.',
      ],
    },
  },
  {
    version: '2.3.14',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 4, 2026',
    title: {
      en: 'Beta v2.3.14: Smart Download Picker (Full App vs Light Web App) & Standalone Android Foundation',
      ar: 'بيتا v2.3.14: نافذة اختيار التحميل الذكية (ملف تطبيق كامل أو نسخة ويب خفيفة) وتأسيس تطبيق أندرويد المستقل',
    },
    highlights: {
      en: [
        'Choose How You Install: Tapping Download now opens a clean picker letting you choose between the full standalone app file for your device or the lightweight web app, with exact file sizes and quick install steps.',
        'Browser & Device Smart Detection: Automatically detects your device, protects you when opening links inside chat apps like WhatsApp or Facebook, and lets you browse installers for other devices anytime.',
        'Standalone Android App Ready: Built the dedicated offline Android app foundation so you can install Beta right alongside the official release with native back-button handling and zero browser dependency.',
      ],
      ar: [
        'اختيار طريقة التحميل بحرية: زرار التحميل دلوقتي بيفتحلك شاشة واضحة تختار منها بين تحميل ملف التطبيق المستقل الكامل لجهازك أو تثبيت نسخة الويب الخفيفة، مع حجم الملف وخطوات التثبيت.',
        'اكتشاف ذكي لجهازك والمتصفح: التطبيق بيعرف نوع جهازك تلقائياً، وبينبّهك لو فاتح الرابط من جوه واتساب أو فيسبوك مع زرار نسخ سريع، وكمان تقدر تختار نسخة أي جهاز تاني من نفس الشاشة.',
        'تأسيس تطبيق أندرويد المستقل بالكامل: تم تجهيز النسخة المستقلة لأندرويد بحيث تشتغل بدون أي متصفح وتشتغل أوفلاين وتقدر تثبت نسخة البيتا جنب النسخة الرسمية بسهولة مع دعم كامل لزر الرجوع.',
      ],
    },
  },
  {
    version: '2.3.13',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 4, 2026',
    title: {
      en: 'Beta v2.3.13: Instant Bill Sync, Convert Any Expense to a Bill & Cancelable Camera Scans',
      ar: 'بيتا v2.3.13: مزامنة فورية للفواتير + تحويل أي مصروف لفاتورة + زر إلغاء أثناء تصوير المنتجات',
    },
    highlights: {
      en: [
        'Reliable Cloud Sync & Permanent Bill Deletion: Saved bills, friends, and groups now stay synced across your devices automatically, and once you delete a bill it stays gone permanently and never returns when you reopen the app.',
        'Convert Any Expense to a Bill: Every expense now includes a Convert to Bill switch that reveals a quick button to jump straight into the Bill Split page with the item pre-filled for adding people and sharing.',
        'Cancel & Retake Anytime While Scanning: While the camera is analyzing a photo, tap Cancel & Retake to stop the scan and shoot again immediately—and pressing your phone Back button cancels the active scan first before closing the camera.',
      ],
      ar: [
        'مزامنة فورية ومسح نهائي للفواتير: صفحة الفواتير والأصدقاء والمجموعات بقت تتزامن تلقائياً أول بأول على حسابك، وأي فاتورة تمسحها بتتمسح نهائياً ومستحيل ترجع تاني لما تقفل التطبيق وتفتحه.',
        'تحويل أي مصروف لفاتورة بضغطة واحدة: في خيارات أي معاملة مصروف دلوقتي تقدر تفعّل اختيار "تحويل المعاملة لفاتورة" وهيظهرلك زرار يفتحلك صفحة الفاتورة فوراً عشان تقسّمها وتتحكم فيها براحتك.',
        'إلغاء المسح وإعادة التصوير بالكاميرا: أثناء ما الصورة بتتحلل، تقدر تدوس على زرار "إلغاء وإعادة التصوير" عشان توقف البحث وتصور تاني فوراً، ولو دوست زرار الرجوع في الموبايل بيلغي التحليل الأول قبل ما يخرج من الكاميرا.',
      ],
    },
  },
  {
    version: '2.3.12',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 4, 2026',
    title: {
      en: 'Beta v2.3.12: Accurate Savings Transfers, New Deficit Recovery Sheet, Live Camera Steps & Kiosk Pricing',
      ar: 'بيتا v2.3.12: دقة تحويلات الادخار + شاشة علاج العجز الجديدة + متابعة حية لتصوير المنتجات وأسعار الكشك',
    },
    highlights: {
      en: [
        'Your Choice Always Wins in Smart Budget: Budget tracking now strictly follows the bucket or savings toggle you choose inside each transaction—so moving money between your linked accounts never wipes out your Savings progress or causes a phantom deficit, and the reserved obligations card now breaks down each pool clearly.',
        'Redesigned Theme-Native Deficit Recovery Sheet: Tapping Fix Deficit now opens a dedicated clean sheet matching Light and Dark modes, with clear cause details, live Before vs After daily previews, and a Custom Mix option to balance Savings, Outings, and Bills your way.',
        'Live Step-by-Step Camera Progress: Scanning a photo or barcode now shows live progress stages and lists recognized items and prices as they arrive.',
        'Realistic Prices for Small Kiosk Items: Pocket and mini pull tissue packs and everyday kiosk items now reject inflated online multi-pack bundles and large boxes to show everyday prices (~3–10 EGP instead of 44 EGP).',
      ],
      ar: [
        'اختيارك في المعاملة هو الأساس في الميزانية الذكية: الميزانية بقت تعتمد أولاً على الاختيار اللي حدّدته في المعاملة نفسها، والتحويل العادي بين حساباتك المربوطة مش هيصفّر هدف الادخار أو يعمل عجز وهمي، مع تفصيل واضح للمبلغ المحجوز (ادخار / فواتير).',
        'تصميم جديد كلياً لعلاج العجز متوافق مع الثيم: زرار "عالج العجز" بقى يفتح صفحة فرعية أنيقة بتوضحلك سبب الفارق ومعاينة فورية لليومية قبل وبعد، مع خيار "توزيع مخصص" تقسّم بيه الفارق براحتك بين الادخار والخروجات والفواتير.',
        'متابعة حية أثناء تصوير المنتجات: بدل الانتظار على شريط ثابت، الكاميرا بقت تعرضلك نسبة التقدم وكل خطوة والمنتجات والأسعار اللي اتعرفت عليها أول بأول لحد ما تخلص 100%.',
        'أسعار واقعية للمنتجات الصغيرة والأكشاك: باكو المناديل الصغير وسلع الكشك اليومية بقت تستبعد عروض العبوات المتعددة والكراتين الأونلاين عشان يظهرلك السعر الطبيعي الحقيقي.',
      ],
    },
  },
  {
    version: '2.3.11',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 4, 2026',
    title: {
      en: 'Beta v2.3.11: Faster Cloud Photo & Receipt Reading Across All 4 Verified Engines',
      ar: 'بيتا v2.3.11: تصوير وقراءة فواتير أسرع عبر كل المحركات السحابية الموثّقة',
    },
    highlights: {
      en: [
        'Instant Cloud Response with Zero Retired Engines: Removed older retired photo engines and prioritized the fastest live-verified cloud readers so product and receipt scans return results much quicker.',
        'All 4 Cloud Backup Layers Active: Primary and backup cloud photo engines are tuned and ordered by real-world speed so scanning keeps working smoothly even during heavy traffic.',
      ],
      ar: [
        'استجابة أسرع بدون انتظار محركات قديمة: تم إزالة المحركات القديمة المتوقفة وترتيب أسرع المحركات السحابية النشطة أولاً عشان تصوير المنتجات والفواتير يرجّعلك النتيجة أسرع بكتير.',
        'تفعيل كل طبقات التحليل الاحتياطية: الأربعة محركات السحابية بقوا مرتّبين حسب السرعة الفعلية عشان التصوير يفضل شغال بسلاسة حتى في أوقات الضغط.',
      ],
    },
  },
  {
    version: '2.3.10',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 4, 2026',
    title: {
      en: 'Beta v2.3.10: Sharper Single-Item Price Filtering & Refreshed Cloud Photo Engines',
      ar: 'بيتا v2.3.10: فلترة أدق لأسعار القطعة الواحدة وتحديث محركات التصوير السحابية',
    },
    highlights: {
      en: [
        'Stricter Arabic Multi-Pack Filtering: Scanning a single grocery item (such as a 1L milk carton) now cleanly skips Arabic multi-pack and wholesale listings so you always see the true everyday single-item price.',
        'Upgraded Cloud Photo Backup Engines: Refreshed the cloud backup photo-reading models with automatic live model discovery so scanning stays fast and reliable even during peak hours.',
      ],
      ar: [
        'فلترة أدق للعبوات المتعددة بالعربي: لما تصوّر قطعة واحدة (زي لتر لبن)، التطبيق بقى يستبعد عروض "عبوة متعددة" والكراتين بالعربي بدقة أعلى عشان يجيبلك سعر القطعة الواحدة الحقيقي.',
        'تحديث محركات التحليل الاحتياطية: تم تحديث محركات قراءة الصور والفواتير على السحابة مع اكتشاف تلقائي لأحدث النماذج المجانية المتاحة عشان التصوير يفضل شغال بسلاسة بدون توقف.',
      ],
    },
  },
  {
    version: '2.3.9',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 3, 2026',
    title: {
      en: 'Beta v2.3.9: Debt Multi-Cancel & Undo + Tiny Remainder Cleanup + Transfer Menus & Fast Cloud Camera',
      ar: 'بيتا v2.3.9: تحديد ومسح الديون مع التراجع + تصفير البواقي البسيطة + تحسين منيو التحويلات + كاميرا سحابية أسرع',
    },
    highlights: {
      en: [
        'Debts Multi-Select, Swipe & 5s Undo: Long-press or tap Select in Debts & Credits to cancel one or multiple debts without altering your account balance—or swipe sideways on any debt card—complete with a 5-second Undo bar.',
        'Settlement Cap & Tiny Remainder Cleanup: Selecting people to settle stops once your entered amount is covered, and any trivial leftover debt balance pops up asking if you want to clear and close it.',
        'Spacious Transfer Account Menus: Opening From/To accounts during a Transfer now opens wide, clear rows with icons and live balances matching Income and Expense.',
        'Faster Cloud Photo & Price Scanning: Product and receipt scanning now runs through a faster cloud service with multiple backup engines and zero battery or processor load on your phone.',
      ],
      ar: [
        'تحديد ومسح الديون مع شريط تراجع 5 ثواني: تقدر تضغط مطوّلاً أو تختار "تحديد متعدد" في صفحة الديون وتلغي دين أو أكتر (أو تسحب الكارت بالجنب) مع بقاء رصيد حسابك كما هو وإتاحة التراجع لمدة 5 ثواني.',
        'حد ذكي لتسديد الديون وتصفير البواقي البسيطة: تحديد الأشخاص بيقف تلقائياً أول ما المبلغ يتغطى مع تنبيه بسيط، ولو اتبقى مبلغ عبيط التطبيق هيسألك لو حابب تشيله وتقفل الدين.',
        'توسيع منيو الحسابات في التحويلات: قوائم اختيار "من حساب" و"إلى حساب" بقت عريضة ومريحة وتعرض الأيقونات والأرصدة بوضوح.',
        'تصوير وتحليل سحابي أسرع بدون حمل على الموبايل: مسح المنتجات والفواتير بقى يشتغل بالكامل على السحابة بالتبديل بين أكتر من محرك مجاني بدون ما يقف على رصيد واحد أو يستهلك بطارية موبايلك.',
      ],
    },
  },
  {
    version: '2.3.8',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 1, 2026',
    title: {
      en: 'Beta v2.3.8: Instant In-Transaction Camera + Single-Item vs Offer Pricing + Working Bill Conversion',
      ar: 'بيتا v2.3.8: تشغيل الكاميرا من داخل المعاملة + دقة سعر القطعة الواحدة والبرفانات + تفعيل التحويل لفاتورة',
    },
    highlights: {
      en: [
        'Camera Inside Transactions Fixed: Capturing a photo or picking one from your gallery inside Add/Edit Transaction now processes cleanly and fills the transaction without ever closing the window.',
        'True Normal Single-Item Pricing: Scanning one single item now ignores wholesale boxes, multi-item cartons, temporary promo offers, and cheap knockoff/body-mist perfume listings—while still pricing packs or offers accurately when you actually scan a full pack or bundle. Added a one-tap "Re-check price" button and automatically cleared old unconfirmed price guesses.',
        'Convert Scans to Bill Fixed: Tapping "Convert to Bill" with multiple scanned items now pops up cleanly every time, even when you already have an open bill draft.',
      ],
      ar: [
        'إصلاح فتح الكاميرا من داخل صفحة المعاملة: التقاط صورة أو اختيار صورة من المعرض من جوا المعاملة بقى يشتغل بسلاسة ويرجع بالسعر والبيانات للمعاملة بدون ما يقفل الصفحة.',
        'تسعير أدق للقطعة الواحدة والعطور الأصلية: لو صورت منتج واحد، التطبيق بيتجاهل أسعار الكراتين المجمعة والعروض المؤقتة ونسخ الكوبي والبادي ميست، ويجيب السعر الطبيعي للقطعة الواحدة (أو سعر الباكدج/العرض لو فعلاً صورت علبة كاملة أو عرض). مع زر "إعادة بحث السعر" وتصفير التخمينات القديمة غير المؤكدة.',
        'إصلاح زر التحويل لفاتورة (Convert to Bill): عند تصوير أكتر من منتج والضغط على تحويل لفاتورة، الاختيار بقى يظهر ويفتح شاشة الفاتورة مباشرة حتى لو عندك فاتورة تانية مفتوحة.',
      ],
    },
  },
  {
    version: '2.3.7',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 1, 2026',
    title: {
      en: 'Beta v2.3.7: Consistent Perfume & Barcode Pricing + Camera in Transactions + Convert Scans to Bills',
      ar: 'بيتا v2.3.7: توحيد أسعار الكاميرا والباركود + كاميرا جوا صفحة المعاملات + تحويل المسح لفاتورة',
    },
    highlights: {
      en: [
        'Accurate Barcode & Perfume Pricing: Scanning a product photo or barcode now identifies the exact full-size original product first and compares real Egyptian store listings while excluding tiny decants, samples, and cheap clones.',
        'Camera Shortcut Inside Transactions: A new Camera icon inside the Add/Edit Transaction window lets you snap a product anytime—if fields already have data, it asks whether to replace the details or update just the amount.',
        'Regular Transaction or Split Bill: When scanning multiple products with the camera, you can now choose directly between saving a Regular Transaction or converting the items into a Split Bill (starting a new bill or adding to an open bill).',
      ],
      ar: [
        'تطابق ودقة أسعار التصوير والباركود (خصوصاً البرفانات والمنتجات الأصلية): عند تصوير المنتج أو مسح الباركود، التطبيق بيتعرف على المنتج الأصلي وحجمه الحقيقي الأول وبيقارن الأسعار الحقيقية في المتاجر المصرية مع استبعاد عينات التقسيم والتستر والكوبي.',
        'أيقونة الكاميرا جوا صفحة المعاملة: تقدر دلوقتي تفتح الكاميرا من داخل شاشة إضافة أو تعديل المعاملة مباشرة، ولو الشاشة فيها بيانات مكتوبة التطبيق هيسألك لو حابب تستبدل كل البيانات ولا تحدث المبلغ فقط.',
        'تحويل المسح لفاتورة أو معاملة عادية: لما تصور أكتر من منتج بالكاميرا، هتلاقي اختيار واضح بين حفظها كـ (معاملة عادية) أو (تحويل لفاتورة) مع إمكانية فتح فاتورة جديدة أو إضافتها لفاتورة مفتوحة.',
      ],
    },
  },
  {
    version: '2.3.6',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 1, 2026',
    title: {
      en: 'Beta v2.3.6: Debts & Settlement in Transfers + Instant Live Debt Sync',
      ar: 'بيتا v2.3.6: ربط التحويلات بنظام الدائن والمدين وتحديث فوري لصفحة الديون',
    },
    highlights: {
      en: [
        'Debts & Settlements Inside Transfers: When recording any transfer between accounts, you can now link it as money lent, money borrowed, or a debt settlement—filtering between what you owe and what is owed to you, with only the principal transfer amount applied toward settling the debt.',
        'Instant Debts Screen Updates: Settling, editing, or deleting a debt transaction now refreshes your Debts & Credits screen immediately and syncs across devices without needing to run Repair, plus quick one-tap Settle buttons right on each open debt card.',
        'Smooth Window Layering Inside Debts: Opening a debt’s details or adding a new loan from inside the Debts screen now pops cleanly on top and responds smoothly to Back.',
      ],
      ar: [
        'نظام الدائن والمدين داخل صفحة التحويلات: تقدر دلوقتي تربط أي تحويل بين الحسابات كـ (سلّفت / اقترضت / تسديد دين) وتختار ما بين ديون "عليّ" أو "ليا"، مع خصم مبلغ التحويل الأساسي فقط من الدين بدون خصم رسوم التحويل.',
        'تحديث فوري لصفحة الديون بدون تعليق: عند تسديد أو تعديل أو حذف أي معاملة دين، صفحة الديون بتتحدث فوراً في نفس اللحظة وبتتزامن تلقائياً بدون الحاجة لتشغيل "الإصلاح"، مع أزرار "تسديد" سريعة بضغطة واحدة على كل دين مفتوح.',
        'فتح نوافذ الديون بسلاسة: فتح تفاصيل أي دين أو إضافة دين جديد من داخل صفحة الديون بقى يظهر فوق الصفحة مباشرة ويستجيب لزر الرجوع بشكل طبيعي.',
      ],
    },
  },
  {
    version: '2.3.5',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'December 1, 2026',
    title: {
      en: 'Beta v2.3.5: Instant Offline Bills & Consensus Multi-Store Pricing',
      ar: 'بيتا v2.3.5: فتح الفواتير أوفلاين وأونلاين فوراً وتسعير الإجماع متعدد المصادر',
    },
    highlights: {
      en: [
        'Instant Offline & Online Bills: Bill Split now loads directly from the core app with zero external chunk dependencies and automatic draft protection, so splitting bills opens reliably anytime with or without internet.',
        'Multi-Source Consensus Pricing: Smart Camera now compares prices across multiple Egyptian hypermarkets, everyday stores, pharmacies, and authorized brand retailers, filters out promo savings and mismatched sizes, and picks the most repeated consumer price with a source count and range badge.',
        'Consistent Repeat Scans: Scanning the same product again from a different angle matches your product cleanly by brand, name, and package size and locks the verified price consistently for 24 hours.',
      ],
      ar: [
        'فتح صفحة تقسيم الفواتير (Bills) فوراً أوفلاين وأونلاين: تم دمج الصفحة في قلب التطبيق وحماية المسودات تلقائياً بحيث تفتح معاك دايماً في أي وقت بدون نت أو مع وجود نت بدون أي تعطل.',
        'مقارنة الأسعار من أكتر من مصدر واختيار السعر الأكثر تكراراً: الكاميرا بقت بتدور في الهايبر ماركت والسوبرماركت والمحلات والصيدليات والبراندات، وتستبعد أرقام الخصومات أو الأحجام المختلفة، وتجيبلك السعر المتكرر بين المصادر مع إظهار عدد المصادر ونطاق السعر.',
        'ثبات السعر عند إعادة التصوير: تصوير نفس المنتج أكتر من مرة أو من زاوية تانية بيتعرف عليه بالعلامة والحجم ويثبّتلك نفس السعر الدقيق لمدة 24 ساعة.',
      ],
    },
  },
  {
    version: '2.3.4',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'November 30, 2026',
    title: {
      en: 'Beta v2.3.4: Live Official Store Prices & Smart Price Protection',
      ar: 'بيتا v2.3.4: جلب الأسعار الرسمية الحية وحماية أسعار السيرفر',
    },
    highlights: {
      en: [
        'Live Official Consumer Pricing: Camera scans now check live Egyptian retail store prices (supermarkets, official pharmacies, and authorized dealers) without delivery markups or inflated third-party sellers.',
        'Clear Price Source & Size Badges: Every scanned item shows where its price came from (Live Official Market, Printed Label, Your Saved Price, or Smart Estimate) along with package size and a one-tap update button when market prices change.',
        'Personal vs. Community Price Protection: If you buy an item for a higher or lower price at a special venue, your own saved price updates privately while the shared catalog stays accurate for everyone else, plus a quick button in Settings to refresh old unconfirmed estimates.',
      ],
      ar: [
        'الأسعار الرسمية الحية من السوق المصري: عند تصوير أي منتج، يبحث التطبيق عن السعر الرسمي المتداول للمستهلك في السوبرماركت الكبيرة والصيدليات والمتاجر المعتمدة بدون عمولات التوصيل أو مغالاة البائعين.',
        'توضيح مصدر السعر وحجم العبوة: كل منتج ممسوح بيظهر لك جنبه مصدر السعر (بحث حي رسمي، مطبوع، سعرك المحفوظ، أو تقدير ذكي) مع الحجم وزر سريع لتحديث السعر لو اتغير في السوق.',
        'حماية أسعارك الشخصية وأسعار الجميع: لو اشتريت حاجة بسعر أغلى أو مختلف من مكان معين، السعر بيتحفظ عندك أنت فقط بدون ما يغيّر السعر الرسمي عند باقي المستخدمين، مع زر في الإعدادات لتحديث التخمينات القديمة بضغطة واحدة.',
      ],
    },
  },
  {
    version: '2.3.3',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'November 30, 2026',
    title: {
      en: 'Beta v2.3.3: Debts Tracker, Smart Camera Pricing, Desktop Experience & Full Backups',
      ar: 'بيتا v2.3.3: نظام الدائن والمدين، تسعير الكاميرا الدقيق، تجربة الكمبيوتر والباكاب الشامل',
    },
    highlights: {
      en: [
        'Debts & Credits Tracker: Track money you lent or borrowed right inside any transaction (including splitting one loan across multiple people), repay multiple debts in your chosen priority order, and view everything in the dedicated Debts screen from the sidebar.',
        'Smarter Camera Pricing & Grouping: Now estimates current Egyptian retail prices, distinguishes full boxes and packs from single items, shows authenticity notes when counterfeits exist, and automatically combines repeated identical items into a single quantity.',
        'Desktop & Laptop Polish: Mouse wheel and click-drag now scroll horizontal category and filter bars, mouse wheel over the bottom bar switches tabs, wide-screen layouts fit cleanly across desktop windows, and collapsed keypad spacing is neat and compact.',
        'Expected Spend & Instant Smart Budget Linking: Manage Expected Spend per category with an inline Smart Budget link toggle that automatically keeps pool allocations in sync when edited or turned off.',
        'Smart Budget Fixes & Account Self-Repair: Resets now ask for confirmation first, editing Bills recalculates remaining obligations accurately with live preview, and a one-tap Repair tool in Settings rebuilds balances, budgets, debts, and custom order.',
        'Complete Cloud & Local Backups: Backups and cloud sync now preserve your custom Account and Category order along with Smart Budget, Camera Catalog, Device Messages, and Bill Splits.',
      ],
      ar: [
        'ميزة الدائن والمدين الكاملة: سجّل السلف أو الديون داخل أي معاملة (حتى لو لأكثر من شخص في نفس المعاملة)، وسدّد أكثر من دين بالترتيب والأولوية اللي تحددها، مع صفحة كاملة في القائمة الجانبية بتوريك إجمالي اللي ليك واللي عليك.',
        'تطوير تسعير الكاميرا الذكية وتجميع المكرر: الكاميرا أصبحت تعتمد أسعار التجزئة المصرية الحالية، وتفرق بين القطعة الواحدة والعلبة الكاملة، وتنبه للأصلي عند الحاجة، وكمان بتجمع المنتجات المتكررة في نفس الصورة بعددها بدل تكرارها.',
        'دعم الكمبيوتر والشاشات الكبيرة: الشرائط الأفقية زي التصنيفات والفلاتر تقدر تحركها الآن ببكرة الماوس أو السحب، وبكرة الماوس على الشريط السفلي بتتنقل بين الصفحات، مع تخطيط متناسق للشاشات العريضة وتقليل المسافة الفارغة لما الكيبورد تنزل.',
        'المبلغ المتوقع للفئة وربط الميزانية الذكية: تم تحويل حد الفئة إلى "الإنفاق المتوقع" مع زر ربط مباشر بالميزانية الذكية داخل نافذة الفئة يحدّث الحسبة تلقائياً مع أي تعديل أو إلغاء.',
        'إصلاحات الميزانية الذكية وأداة الإصلاح التلقائي: زر إعادة الضبط بيأكد معاك الأول، وتعديل مخصص الفواتير بيحسب المتبقي صح مع معاينة فورية، وكمان أضفنا زر إصلاح في الإعدادات بيعيد بناء الأرصدة والديون والميزانية بضغطة واحدة.',
        'حفظ كامل للترتيب والمميزات في الباكاب: النسخ الاحتياطي السحابي والمحلي أصبح يحفظ ترتيب الحسابات والفئات وكتالوج الكاميرا ورسائل الجهاز وتقسيم الفواتير وإعدادات الميزانية الذكية.',
      ],
    },
  },
  {
    version: '2.3.2',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'November 29, 2026',
    title: {
      en: 'Beta v2.3.2: Multi-Product Camera Totals & Full Settings in Transaction Edit',
      ar: 'بيتا v2.3.2: حساب عدة منتجات بالكاميرا + كافة الإعدادات في تعديل المعاملة',
    },
    highlights: {
      en: [
        'Multi-Product Camera & Basket Totals: Snap a group of products in one photo or scan barcodes and items one by one in Basket mode — AI detects every item price, lets you review quantities and prices, totals them automatically, writes the itemized list in the description, and saves each product individually.',
        'All Settings Unlocked When Editing Transactions: Editing any transaction now shows every setting available when creating a new one, including Recurring Transaction rules and advanced schedules — turn any existing transaction into a recurring one or choose whether edits affect just this entry or future/past occurrences.',
      ],
      ar: [
        'تصوير أكثر من منتج بالكاميرا وتجميعهم تلقائياً: صوّر مجموعة منتجات في لقطة واحدة أو استخدم وضع السلة لمسح الأصناف تباعاً — يتعرف الذكاء الاصطناعي على سعر كل منتج ويتيح لك مراجعة الكميات والأسعار قبل جمع الإجمالي وكتابة التفصيل في الوصف وحفظ كل منتج بشكل مستقل.',
        'إتاحة كل الإعدادات عند تعديل أي معاملة: عند تعديل أي معاملة أصبحت كافة الخيارات متاحة تماماً مثل الإنشاء، بما فيها إعدادات المعاملات المتكررة وجداولها المتقدمة — يمكنك تحويل أي معاملة عادية إلى متكررة أو تعديل نطاق التكرار بمرونة كاملة.',
      ],
    },
  },
  {
    version: '2.3.1',
    isBeta: true,
    rolledUpInto: '2.4.0',
    releaseDate: 'November 29, 2026',
    title: {
      en: 'Beta v2.3.1: 3-Mode Smart Camera Flash',
      ar: 'بيتا v2.3.1: فلاش الكاميرا الذكية بـ 3 أوضاع',
    },
    highlights: {
      en: [
        '3-Mode Camera Flash Control: Added a sleek floating flash button inside the live camera to switch between Flash Off, Continuous Torch while scanning items or barcodes in low light, and Flash on Capture when taking photos.',
        'Smart Preference & Automatic Shutoff: Remembers your preferred capture flash setting (while safely resetting Continuous Torch back to Off when reopening), turns off automatically right after snapping or closing, and shows a clear notice if the browser or front camera does not support flash control.',
      ],
      ar: [
        'التحكم في فلاش الكاميرا بـ 3 أوضاع: تمت إضافة زر عائم أنيق داخل شاشة الكاميرا للتبديل بين إيقاف الفلاش، وتشغيل الكشاف باستمرار لقراءة الباركود والمنتجات في الإضاءة الضعيفة، وتشغيل الفلاش لحظياً عند التصوير فقط.',
        'حفظ التفضيل وإطفاء تلقائي: يحفظ آخر وضع فلاش اخترته (مع البدء بوضع مغلق تلقائياً لو كان على الكشاف المستمر)، ويُطفئ الفلاش فوراً بعد التقاط الصورة أو إغلاق الكاميرا، مع تنبيه واضح لو المتصفح أو الكاميرا الأمامية لا تدعم الفلاش.',
      ],
    },
  },
  {
    version: '2.3.0',
    isBeta: false,
    releaseDate: 'November 28, 2026',
    title: {
      en: 'Version 2.3.0: AI Update',
      ar: 'إصدار 2.3.0 الرسمي: تحديث الذكاء الاصطناعي — AI Update',
    },
    highlights: {
      en: [
        'Smart Camera & Barcode Product Memory: Snap any product, bus ticket, or device — or point at a barcode or QR code — so AI fills the name, category, and price automatically and remembers it permanently for instant offline reuse.',
        'Device Messages Inbox & Floating Approval Bar: Connect or import your last 30 days of messages, pick which bank or wallet senders to watch, and swipe through AI-detected transaction cards at the top of the screen to accept or reject.',
        'Full Group Bill Splitting & AI Receipt Reader: Split group meals and shared outings with flexible per-item modes, standalone taxes, service, delivery, and discounts, automatic printed-total check, and instant AI receipt photo scanning.',
        'Live Public Bill Links, 16-Digit Member Cards & Offline Copies: Share a live bill link with anyone even without an account, search friends live by their 16-digit number with photo cards, combine multiple people together, and save a permanent read-only offline copy with your transaction.',
        'Animated Plus Quick Menu: Tap the + button to pop out quick actions for Add Transaction, Split Bill, and Smart Camera.',
        'Unified Transfer Fees, Expense InstaPay Tax & Sleek Single-Line Transfers: Keep transfer fees inside the same transfer record (deducted from the sending account only), choose InstaPay directly in Expense taxes, and view compact single-line From → To transfer cards.',
        'Smooth Auto-Sliding Keypad & Clean Number Inputs: Scroll down across Expense, Income, or Transfer tabs to tuck the number pad away smoothly, and type into any numeric field right away with faint default hints and instant value replacement.',
        'Performance improvements and bug fixes.',
      ],
      ar: [
        'الكاميرا الذكية وحفظ المنتجات بالباركود والـ QR: صوّر أي منتج أو تذكرة مواصلات أو جهاز — أو امسح الباركود والـ QR — ليملأ الذكاء الاصطناعي الاسم والتصنيف والسعر تلقائياً ويحفظها بشكل دائم للعمل فوراً حتى بدون إنترنت.',
        'صندوق رسائل الجهاز والشريط العائم للموافقة السريعة: اربط أو استورد رسائل آخر 30 يوم وحدد جهات البنوك والمحافظ المعتمدة ليحللها الذكاء الاصطناعي ويعرض المعاملات المقترحة في شريط عائم أعلى الشاشة للقبول أو الرفض.',
        'صفحة لمّ الحساب وتقسيم الفواتير ومسح الريسيت بالذكاء الاصطناعي: قسّم فواتير المطاعم والخروجات بمرونة كاملة لكل صنف، مع عناصر مستقلة للخدمة والضريبة والتوصيل والخصم، ومطابقة الإجمالي المطبوع، وقراءة صور الفواتير بالذكاء الاصطناعي.',
        'روابط الفواتير الحية وكروت الأعضاء ونسخة أوفلاين ثابتة: شارك رابط الفاتورة اللايف لأي شخص حتى بدون حساب، وابحث عن الأعضاء برقم الـ 16 خانة مع اقتراحات حية بالصورة والاسم، وجمّع حساب أكتر من شخص، واحفظ نسخة أوفلاين ثابتة مع معاملتك.',
        'قائمة الإضافة السريعة المتحركة (+): اضغط على زر + لتفتح قائمة سريعة تضم إضافة معاملة عادية، تقسيم فاتورة، وإضافة معاملة بالكاميرا الذكية.',
        'دمج رسوم التحويل وضريبة إنستا باي في المصاريف وكروت تحويل بسطر واحد: رسوم التحويل أصبحت مدمجة في نفس المعاملة وتُخصم من الحساب المحوّل منه فقط، مع إضافة خيار ضريبة إنستا باي في المصاريف، وتصميم أنيق بسطر واحد لكروت التحويل.',
        'حركة انسيابية لكيبورد الأرقام وخانات أرقام نظيفة: لوحة الأرقام تنزل وتطلع بسلاسة مع السحب في الصرف والدخل والتحويلات، وكل خانات الأرقام أصبحت تعرض القيم الافتراضية كعلامة خفيفة وتستبدل الرقم القديم فوراً مع أول ضغطة.',
        'تحسينات في الأداء وإصلاح الأخطاء (Performance improvements & bug fixes).',
      ],
    },
  },
  {
    version: '2.2.10',
    isBeta: true,
    rolledUpInto: '2.3.0',
    releaseDate: 'November 28, 2026',
    title: {
      en: 'Beta v2.2.10: InstaPay Tax on Expenses, Clean Number Inputs, Frozen Camera Preview & Reliable Back Navigation',
      ar: 'بيتا v2.2.10: ضريبة إنستا باي في المصاريف، خانات أرقام نظيفة، تثبيت صورة الكاميرا، ورجوع مضبوط في كل الصفحات',
    },
    highlights: {
      en: [
        'InstaPay Fee Option on Expenses & Smooth Keypad on Transfers: Pick InstaPay directly in Expense tax options using your saved settings, and enjoy smooth sliding keypad motion across Expense, Income, and Transfer tabs.',
        'Clean Number Inputs Ready to Type Immediately: Default values and zeros now appear as faint hints so you can type right away without deleting zero first, and editing any saved number replaces it cleanly on your first digit.',
        'Instant Frozen Photo on Camera Capture & Full-Screen Fit: Tapping capture stops the live camera right away and shows loading over the photo you took, while Camera and Device Messages fill the full screen cleanly.',
        'Consistent Step-by-Step Back Navigation Everywhere: Using inside buttons or your phone and browser Back button steps cleanly out of popups, subpages, and visited tabs back to Home, asking before closing the app.',
      ],
      ar: [
        'خيار ضريبة إنستا باي في المصاريف وحركة ناعمة للكيبورد في التحويلات: تقدر تختار ضريبة إنستا باي مباشرة في معاملات الصرف بنفس إعداداتك، مع نزول وطلوع لوحة الأرقام بانسيابية في الصرف والدخل والتحويلات.',
        'خانات أرقام نظيفة وجاهزة للكتابة فوراً: الأصفار والقيم الافتراضية تظهر كعلامة خفيفة في الخلفية وتُطبق تلقائياً لو سبت الخانة فاضية، وعند تعديل أي رقم قديم يبدأ كتابة الرقم الجديد فوراً من أول ضغطة.',
        'إيقاف الكاميرا فوراً عند التصوير وطول شاشة كامل: بمجرد الضغط للتصوير تتوقف الكاميرا الحية وتظهر الصورة الملتقطة مع التحميل فوقها، مع ضبط الطول الكامل لشاشات الكاميرا ورسائل الجهاز.',
        'رجوع مرتب وثابت من التطبيق أو زر الموبايل والمتصفح: كل نافذة وصفحة فرعية وتاب بيرجع للخطوة اللي قبله بالترتيب لحد الصفحة الرئيسية، وفي آخر خطوة يسألك للتأكيد قبل الخروج من التطبيق.',
      ],
    },
  },
  {
    version: '2.2.9',
    isBeta: true,
    rolledUpInto: '2.3.0',
    releaseDate: 'November 28, 2026',
    title: {
      en: 'Beta v2.2.9: Rock-Solid Number Pad Scrolling & Guided Device Messages Setup',
      ar: 'بيتا v2.2.9: ثبات تام لكيبورد الأرقام مع السكرول ونافذة إعداد ترحيبية لرسائل الجهاز',
    },
    highlights: {
      en: [
        'Zero-Bounce Number Pad on Scroll + Quick Toggle Pill: Scrolling inside Add Transaction now glides smoothly without rapid bounce, paired with a quick Show/Hide Keypad handle right above Categories.',
        'First-Time Device Messages Setup & One-Tap Clipboard Permission: Opening Device Messages guides you step by step to connect automatic SMS forwarding, import your last 30 days of messages, or paste copied bank messages with browser clipboard permission.',
      ],
      ar: [
        'ثبات تام لكيبورد الأرقام أثناء السكرول مع زر إظهار/إخفاء سريع: اختفاء وظهور لوحة الأرقام أصبح مرتبطاً بحركة السحب الحقيقية بدون أي اهتزاز أو ارتداد، مع زر سهم علوي للتحكم بضغطة واحدة.',
        'نافذة إعداد ترحيبية لرسائل الجهاز ولصق فوري بصلاحية الحافظة: عند فتح رسائل الجهاز لأول مرة تظهر خطوات واضحة لربط الاستقبال التلقائي أو استيراد رسائل آخر 30 يوم أو لصق الرسائل المنسوخة بصلاحية المتصفح.',
      ],
    },
  },
  {
    version: '2.2.8',
    isBeta: true,
    rolledUpInto: '2.3.0',
    releaseDate: 'November 28, 2026',
    title: {
      en: 'Beta v2.2.8: Smart Camera & Barcode Scanner, Device Messages Inbox, Unified Transfer Fees & Smooth Keypad',
      ar: 'بيتا v2.2.8: كاميرا ذكية وباركود، رسائل الجهاز التلقائية، دمج ضريبة التحويل، وكيبورد انسيابي',
    },
    highlights: {
      en: [
        'Unified Transfer Fee in One Transaction: Transfer fees now stay inside the same transfer record and deduct from the sending account only in before/after balances while still counting in expenses and smart budget.',
        'Smooth Auto-Hiding Keypad & Animated Plus Menu: Scrolling down inside Add Transaction tucks the number pad away leaving categories and Save ready, and tapping + opens an animated quick menu for Add Transaction, Split Bill, and Smart Camera.',
        'Smart Camera for Any Item, Ticket, Barcode & QR: Snap any product, bus ticket, or device or point at a barcode/QR to fill your transaction automatically, save items permanently for offline reuse, upgrade temporary codes to real barcodes, and choose whether price changes update saved data.',
        'Device Messages Inbox & Floating Approval Strip: Watch favorite bank or wallet senders over the last 30 days, queue offline messages automatically until internet returns, and swipe through detected transactions in a floating top strip to accept or reject.',
      ],
      ar: [
        'دمج ضريبة التحويل في نفس المعاملة: رسوم التحويل بقت جزء من معاملة التحويل نفسها بدون معاملة منفصلة، وتُخصم من رصيد الحساب المحوّل منه فقط في «قبل وبعد» مع استمرار حسابها في المصاريف والميزانية.',
        'نزول انسيابي لكيبورد الأرقام وقائمة + المتحركة: عند النزول بالسكرول في شاشة المعاملة تنزل أزرار الأرقام ويبقى شريط التصنيفات وزر الحفظ، وزر + يفتح قائمة متحركة تضم إضافة معاملة وتقسيم الفاتورة وإضافة بالكاميرا.',
        'كاميرا ذكية للمنتجات والتذاكر والباركود والـ QR: صوّر أي منتج أو تذكرة أتوبيس أو جهاز أو امسح الباركود ليملأ بيانات المعاملة ويحفظها بشكل دائم للعمل بدون إنترنت، مع استبدال الكود المؤقت بالكود الحقيقي ونافذة اختيار تحديث السعر عند الاختلاف.',
        'صندوق رسائل الجهاز والمنيو العائمة للموافقة السريعة: حدد جهات الرسائل المعتمدة لآخر 30 يوم ليحللها الذكاء الاصطناعي ويعرض المعاملات في شريط عائم أعلى الشاشة للقبول أو الرفض، مع تعليق الرسائل تلقائياً بدون إنترنت لحين عودة الاتصال أو إضافتها يدوياً.',
      ],
    },
  },
  {
    version: '2.2.7',
    isBeta: true,
    rolledUpInto: '2.3.0',
    releaseDate: 'November 28, 2026',
    title: {
      en: 'Beta v2.2.7: Clean First-Time Guest Mode, Live 16-Digit Cards & Interactive Bill Details',
      ar: 'بيتا v2.2.7: وضع زائر نظيف، بحث حي بكروت الأعضاء، وتفاصيل تفاعلية كاملة للفاتورة',
    },
    highlights: {
      en: [
        'True Guest Sign-In & Smart Budget Off by Default: New visitors start cleanly as Guest with a real Sign-In button (never a fake account), and Smart Budget stays turned off until you choose to enable it.',
        'Live 16-Digit Member Search & Photo Cards: Suggestions with member names and photos appear as you type a 16-digit number, and added friends show as rich cards with their photo and permission.',
        'Expandable Items, Standalone Taxes & Multi-Person Calculator: Everyone (even in view-only mode) can open any dish or tax/discount to see who owes what, tap any person to combine multiple people together, and share with full dark/light options.',
        'Guest Rename Anytime & Save Frozen Offline Copy: Visitors see their own name with a quick edit icon, and app users can record their share as a transaction with a permanent read-only offline copy of the bill.',
      ],
      ar: [
        'وضع زائر حقيقي وإيقاف الميزانية الذكية افتراضياً: فتح التطبيق لأول مرة يعرض وضع الزائر وزر تسجيل الدخول الحقيقي فقط بدون أي حساب وهمي، وتظل الميزانية الذكية مغلقة لحين تفعيلها بنفسك.',
        'بحث حي بالاقتراحات وكروت الأعضاء بالصورة والاسم: أثناء كتابة رقم الـ 16 خانة تظهر اقتراحات فورية بكروت تحمل اسم وصورة العضو، كما يظهر الأعضاء المضافون بكروت واضحة.',
        'فتح تفاصيل الأصناف والضرائب وحاسبة تجميع الأشخاص: يقدر أي مشارك (حتى في وضع المشاهدة فقط) يفتح أي صنف أو ضريبة/خصم لمعرفة نصيب كل شخص، ويضغط على أي اسم لتجميع حساب أكتر من شخص مع بعض ومشاركته بالكامل.',
        'تعديل اسم الضيف وحفظ نسخة أوفلاين ثابتة مع المعاملة: كل ضيف يشوف اسمه فوق حسابه مع أيقونة تعديل في أي وقت، ويقدر يسجل حسابه كمعاملة مع حفظ نسخة أوفلاين ثابتة للقراءة فقط لا تتأثر بأي تغيير لاحق.',
      ],
    },
  },
  {
    version: '2.2.6',
    isBeta: true,
    rolledUpInto: '2.3.0',
    releaseDate: 'November 28, 2026',
    title: {
      en: 'Beta v2.2.6: Auto-Public Link When Adding Friends by 16-Digit Number',
      ar: 'بيتا v2.2.6: فتح الرابط العام تلقائياً عند إضافة صديق برقم الـ 16 خانة',
    },
    highlights: {
      en: [
        'Automatic Public Link on 16-Digit Add: Adding someone by their 16-digit solv number (or choosing a saved friend with one) automatically turns on the public link and syncs the bill right away.',
        'Unified Public Permissions for Everyone: Friends added by 16-digit number follow the exact same public link rules, default guest permissions, read-only settlement lock, and link closure as everyone else.',
      ],
      ar: [
        'تفعيل الرابط العام تلقائياً عند الإضافة برقم الـ 16 خانة: بمجرد إضافة شخص برقمه المكون من 16 خانة (أو اختياره من الأصدقاء المحفوظين)، يتحول شير الفاتورة إلى «رابط عام» ويتزامن فوراً.',
        'نفس قوانين وصلاحيات الرابط العام للجميع: الأشخاص المضافون برقم الـ 16 خانة يخضعون لنفس صلاحيات الضيوف الافتراضية، ووضع القراءة فقط بعد التسوية، وإغلاق الرابط مثل باقي المشاركين.',
      ],
    },
  },
  {
    version: '2.2.5',
    isBeta: true,
    rolledUpInto: '2.3.0',
    releaseDate: 'November 28, 2026',
    title: {
      en: 'Beta v2.2.5: Reliable Receipt Scan, Unified Public Link & Smart Join Requests',
      ar: 'بيتا v2.2.5: إصلاح مسح الفواتير، رابط عام موحّد وطلبات انضمام ذكية',
    },
    highlights: {
      en: [
        'Fixed Camera Receipt Reading: Scanning receipt photos now extracts items, quantities, prices, and grand total reliably, with higher clarity for long receipts and one-tap retry on the same photo.',
        'All Sharing & Permissions Inside Add Person: Open Add Person to turn on the single Public Link switch, copy or share the link for anyone even without an account, and set guest permissions in one place.',
        'Mandatory Guest Name & Smart Join Linking: Visitors opening your link enter their name first, view the bill read-only until you accept, and you can either add them as new or link them to someone you already added (with easy renaming anytime).',
        'Delete Bill & Automatic Read-Only After Settle: Delete any bill from its header (staying viewable for 24 hours if members joined, or deleting its linked transaction together), and settled bills switch to read-only automatically until reopened.',
      ],
      ar: [
        'إصلاح قراءة الفواتير بالصورة: مسح صور الفواتير يستخرج الأصناف والكميات والأسعار والإجمالي بدقة وسرعة، مع وضوح أعلى للفواتير الطويلة وإعادة المحاولة على نفس الصورة بضغطة واحدة.',
        'كل إعدادات الرابط والصلاحيات داخل إضافة شخص: افتح «إضافة شخص» لتفعيل زرار «رابط عام» الموحّد أو نسخ ومشاركة الرابط لأي شخص حتى من غير حساب وتحديد الصلاحيات في مكان واحد.',
        'طلب الاسم تلقائياً وربط المنضمين بسهولة: أي ضيف يفتح الرابط يكتب اسمه أولاً ويشوف الفاتورة للقراءة فقط لحين موافقتك، وتقدر تضيفه كشخص جديد أو تربطه بشخص كنت ضايفه مع إمكانية تعديل اسمه في أي وقت.',
        'مسح الفاتورة وقراءة فقط تلقائياً بعد التسوية: امسح الفاتورة مباشرة من الشريط العلوي (مع بقاء الرابط متاحاً للعرض 24 ساعة لو فيها أعضاء، أو مسح المعاملة المربوطة معها)، وعند تسوية الفاتورة تتحول للقراءة فقط تلقائياً لحين إعادة فتحها.',
      ],
    },
  },
  {
    version: '2.2.4',
    isBeta: true,
    rolledUpInto: '2.3.0',
    releaseDate: 'November 27, 2026',
    title: {
      en: 'Beta v2.2.4: Compact Reorderable Items, Live Links & Smart Camera Scan',
      ar: 'بيتا v2.2.4: أصناف مضغوطة قابلة للترتيب، روابط حية، ومسح الفواتير بالكاميرا',
    },
    highlights: {
      en: [
        'Compact Item Rows & Smooth Drag Reordering: Each item now fits on a clean compact line; tap any row to open its full split settings, or long-press and drag to reorder dishes effortlessly.',
        'Exact Split Mode & Direct Quantity Typing: Enter the exact amount each person pays with a live remaining tracker and one-tap Fill Rest, or type exact unit counts directly.',
        'Smart Camera Receipt Scanning: Snap a receipt photo or pick an image to extract dishes, prices, taxes, and grand total automatically, then review before adding.',
        'Live Collaborative Bill Links & Permissions: Share a live link where friends browse view-only by default, pick their own items, or help add dishes—plus safe confirmation before starting a new bill and one-tap Copy Image to clipboard.',
      ],
      ar: [
        'أصناف مضغوطة وترتيب بالسحب السلس: كل صنف يظهر الآن في سطر أنيق مضغوط، وعند الضغط عليه تفتح إعداداته بالكامل، ومع الضغطة الطويلة يمكنك سحبه وإعادة ترتيبه بسلاسة.',
        'وضع المبلغ المحدد وإدخال الكمية مباشرة: اكتب المبلغ الذي يدفعه كل شخص يدوياً مع متابعة المتبقي وزر ملء الباقي بضغطة، أو اكتب عدد الوحدات مباشرة.',
        'مسح الفاتورة بالكاميرا: صوّر الفاتورة أو اخترها من الاستوديو لاستخراج الأصناف والأسعار والضرائب والإجمالي تلقائياً مع مراجعتها قبل الإضافة.',
        'روابط مشاركة حية مع تحكم بالصلاحيات: شارك رابطاً حياً بالوضع الافتراضي للعرض فقط أو السماح باختيار الطلبات أو المساعدة في الإضافة، مع حماية المسودة عند بدء فاتورة جديدة ونسخ صورة الفاتورة مباشرة.',
      ],
    },
  },
  {
    version: '2.2.3',
    isBeta: true,
    rolledUpInto: '2.3.0',
    releaseDate: 'November 27, 2026',
    title: {
      en: 'Beta v2.2.3: Clean Per-Tab Headers & Visible Bill Split Icon',
      ar: 'بيتا v2.2.3: إصلاح تداخل الهيدر وإظهار أيقونة لمّ الحساب',
    },
    highlights: {
      en: [
        'Each Tab Shows Its Own Header: Fixed the top bar sticking on Accounts while browsing Home, Budget, or Insights so every page displays its own title and buttons cleanly.',
        'Always-Visible Bill Split Button: The receipt icon in the Home header now appears right beside the reset button with zero overlap, keeping the solv brand mark clean.',
      ],
      ar: [
        'هيدر مستقل لكل صفحة: تم إصلاح تداخل الشريط العلوي الذي كان يُظهر عنوان «الحسابات» فوق الرئيسية والميزانية والتحليلات، فأصبحت كل صفحة تعرض عنوانها وأزرارها بشكل صحيح.',
        'ظهور أيقونة لمّ الحساب بوضوح: أيقونة الفاتورة في الشريط العلوي للرئيسية أصبحت ظاهرة بوضوح بجانب زر إعادة الضبط مع بقاء شعار solv نظيفاً.',
      ],
    },
  },
  {
    version: '2.2.2',
    isBeta: true,
    rolledUpInto: '2.3.0',
    releaseDate: 'November 26, 2026',
    title: {
      en: 'Beta v2.2.2: Group Bill Splitting & Smart Receipt Sharing',
      ar: 'بيتا v2.2.2: صفحة لمّ الحساب وتقسيم الفواتير بالكامل',
    },
    highlights: {
      en: [
        'Full Bill Split Page: Tap the new receipt button in the Home header to enter ordered dishes, quantities, and people in seconds — works smoothly even without internet.',
        'Smart Taxes, Fees & Exemptions: Add service charges, tax, delivery, tips, or discounts in any order, split proportionally or equally, exempt specific people, or pin a fixed amount for anyone.',
        'Automatic Bill Total Check: Enter the printed receipt total to spot missing fees, rounding cents, or extra items right away with clear explanations and quick fix buttons.',
        'Paste Receipt Text & Saved Groups: Paste restaurant order text in Arabic or English to fill items automatically, reuse saved friends and groups in one tap, and keep unfinished drafts safe.',
        'Share as Dark or Light Image & Link to Your Account: Share clean receipt cards or messages for the whole bill, chosen people, or each friend separately with transfer details, and reopen any bill directly from its saved transaction.',
      ],
      ar: [
        'صفحة لمّ الحساب وتقسيم الفواتير: اضغط على أيقونة الفاتورة الجديدة في الشريط العلوي للرئيسية لإضافة الأصناف والكميات والناس بسرعة فائقة وبدون الحاجة لإنترنت.',
        'ضريبة وخدمة وخصومات بمرونة كاملة: أضف الخدمة والضريبة والتوصيل والبخشيش والخصم بأي ترتيب، مع إمكانية إعفاء أشخاص محددين أو تحديد مبلغ ثابت لأي شخص.',
        'مطابقة ذكية لإجمالي الفاتورة: اكتب الإجمالي المكتوب على الفاتورة والنظام يكتشف لك أي فرق أو نسبة ناقصة أو فكة تقريب ويديك حلول جاهزة بضغطة واحدة.',
        'لصق الفاتورة ومجموعات الصحاب: الصق نص الفاتورة بالعربي أو الإنجليزي لتوزيع الأصناف تلقائياً، واحفظ مجموعات صحابك ومسوداتك وسجل الفواتير السابقة.',
        'مشاركة كصورة داكنة أو فاتحة وربط بحسابك: ابعت الفاتورة كلها أو حساب كل شخص لوحده كصورة أنيقة أو رسالة شاملة بيانات التحويل، وسجل اللي دفعته كمعاملة تقدر ترجع تفتح منها صفحة الحساب في أي وقت.',
      ],
    },
  },
  {
    version: '2.2.1',
    isBeta: true,
    rolledUpInto: '2.3.0',
    releaseDate: 'November 26, 2026',
    title: {
      en: 'Beta v2.2.1: Sleek Single-Line Transfer Cards',
      ar: 'بيتا v2.2.1: بطاقات تحويل مدمجة وأنيقة في سطر واحد',
    },
    highlights: {
      en: [
        'Single-Line Transfer Layout: Transfers between accounts now sit cleanly on a single horizontal row (From ➔ To) without taking excessive vertical space.',
        'Smart Icon Fallback: On mobile screens or when account names are long, the card shows the account icons with From/To tags to prevent multi-line clutter while keeping full names visible on wider screens.',
      ],
      ar: [
        'تصميم مدمج للتحويلات في سطر واحد: معاملات التحويل بين الحسابات أصبحت تظهر بشكل أفقي أنيق ومريح للعين (من ➔ إلى) دون أن تأخذ أسطر متعددة أو تزدحم الشاشة.',
        'اقتصار ذكي على الأيقونات: في الشاشات الصغيرة أو عند طول أسماء الحسابات، يكتفي الكارت بإظهار أيقونات الحسابات مع وسوم (من / إلى) لمنع الزحمة، مع عرض الأسماء كاملة على الشاشات الأكبر.',
      ],
    },
  },
  {
    version: '2.2.0',
    isBeta: false,
    releaseDate: 'November 24, 2026',
    title: {
      en: 'Version 2.2.0: solv Official Major Release',
      ar: 'إصدار 2.2.0 الرسمي: التحديث الشامل لتطبيق solv',
    },
    highlights: {
      en: [
        'Welcome to solv: Fresh app name, sleek green-mint icon, and refined dark theme across every screen.',
        'Always-Ready Offline Access: Opens reliably without internet, keeps your account signed in automatically, installs in one tap, and keeps beta testing cleanly separated.',
        'Smarter Cycle & Live Income Rebalancing: Collapse cycle settings cleanly, automatically rebalance your daily limit when adding income to public accounts, and adjust seamlessly if moved to private.',
        'Manual Budget Adjustments & One-Off Tracker: Fine-tune progress inside each budget pool independently without shifting your daily limit, and track one-off purchases directly.',
        'Deeper Future-Impact & Three-Mode What-If Lab: Preview exact daily and monthly consequences before saving any transaction or testing single, multi-day, and extra-income plans.',
        'Unified Period Picker & Smart Filters: Pick built-in durations or a custom calendar range, filter by active categories, price slider, sorting, and extra flags on both Home and Account pages.',
        'Stable Typing & Ultra-Smooth Scrolling: The screen stays steady when opening the keyboard, and transaction lists glide smoothly even with large histories.',
        'Clean App Name Everywhere: The app always appears simply as "solv" on your home screen, browser tab, and during installation — the Beta badge now appears only beside the version number.',
        'Cleaner Switching Between Official & Beta: Opening either version automatically clears leftovers from the other so you always see the latest screens right away.',
        'One-Off & Outings Protection: Spending on one-off purchases or outings no longer shrinks today\'s Spent Today counter or sends today negative — any excess spreads calmly across your remaining days.',
        'Live Balance Obligation Math: Your daily limit now checks your actual cash across selected accounts, reserves remaining unpaid bills and savings first, and divides what is truly left fairly over the rest of the month.',
        'Always-Ready Account Selector: Pick exactly which accounts count in Smart Budget right under your cycle settings with quick buttons for Public Only, Private Only, and All accounts.',
        'Accurate Pool Percentages: Each budget card percentage now reflects your live updated budget total (including extra income) so all shares always add up to 100%.',
        'Safe Notch Spacing: Top headers, drawers, and alerts now sit comfortably below phone camera notches and curved top bars so every button stays easy to tap.',
        'Revamped Light, Dark & System Themes: Crisp daylight colors across every card, chart, and pop-up window, plus an automatic option that follows your device look.',
        'Dedicated Budget Message Language: Choose under Settings whether smart budget advice speaks in lively Egyptian Arabic, plain English, or follows your main app language.',
        'Clearer Expense Impact Cards: Full impact titles and notes are always readable with zero cut-off text, organized into simple everyday highlights with optional detailed numbers underneath.',
        'Accurate Budget Status Badges: The sidebar now shows a red alert only for a real budget shortfall, a calm yellow heads-up when spending dips near your limit, and stays clean green when everything is balanced — with a clear explanation right inside the budget screen.',
        'Custom In-App Notification Timing: Choose how long on-screen notifications stay visible from 3 to 15 seconds with quick presets, a 5-second default, at least 7 seconds for important action buttons, or keep them open until you close them manually.',
        'Honest 7-Day Pace Forecast: Impact cards now measure your recent daily pace without mixing in outings, show clearly how many days your remaining money will last, and fix number direction in both Arabic and English.',
        'Stretch Extra Days in What-If Lab: Test how your current cash stretches if payday is delayed by extra days, and apply that extension to the current cycle as a one-off exception without affecting next month.',
      ],
      ar: [
        'أهلاً بك في solv: اسم جديد وأيقونة خضراء أنيقة مع لمسات بصرية مريحة للعين في كل الشاشات.',
        'عمل موثوق بدون إنترنت: يفتح التطبيق مباشرة في كل مرة مع بقاء حسابك مسجلاً، وتثبيت مباشر بضغطة واحدة، وفصل كامل لنسخة البيتا التجريبية.',
        'إعادة ترتيب ذكية مع الدخل: إعدادات دورة قابلة للطي، وتعديل تلقائي للمصروف اليومي عند إضافة دخل للحسابات العامة أو نقله لحساب خاص.',
        'تحكم يدوي بكل حوض ومصروف الطوارئ: عدّل تقدم التحويش والفواتير والخروجات ومصروف الطوارئ يدوياً وبشكل منفصل دون تغيير مصروفك اليومي، مع متابعة مباشرة لبند المشتريات غير المتكررة.',
        'تحليل أعمق وتجربة سيناريوهات متعددة: اعرف تأثير أي معاملة على بقية الشهر قبل الحفظ، وجرب خطط مصروف ليوم أو لعدة أيام أو دخل إضافي.',
        'فلتر موحد للمدة وخيارات بحث دقيقة: اختر المدة أو حدد تاريخين من التقويم، مع فلاتر للفئات المستخدمة فقط وسلايدر للأسعار والترتيب في الرئيسية وداخل كل حساب.',
        'ثبات أثناء الكتابة وسلاسة فائقة: ثبات تام للشاشة عند فتح لوحة المفاتيح مع تمرير فائق السرعة وخفيف جداً على الجهاز.',
        'اسم نظيف للتطبيق في كل مكان: بيظهر التطبيق دايماً باسم "solv" بس على الشاشة الرئيسية وعند التثبيت، وكلمة Beta بتظهر بس جنب رقم الإصدار.',
        'تبديل أنظف بين النسخة الرسمية والبيتا: أول ما تفتح أي نسخة بتمسح بقايا النسخة التانية تلقائياً عشان تشوف آخر التحديثات على طول.',
        'حماية مصروفك اليومي: المصاريف الاستثنائية والخروجات لم تعد تتخصم من خانة مصروف النهاردة ولا تخلي يومك بالسالب — ولو في أي زيادة بتتوزع بهدوء على باقي أيام الشهر.',
        'مراجعة حية لفلوس حساباتك: التطبيق بيحسب الفلوس الموجودة فعلاً في الحسابات اللي اخترتها، ويحجز منها الأول التزامات الفواتير والتحويش اللي لسه ما خلصتش، والباقي الصافي بيتقسم على الأيام المتبقية.',
        'اختيار الحسابات واختصارات سريعة دايماً تحت إيدك: تقدر تفتح قائمة الحسابات الداخلة في الميزانية مباشرة تحت الدورة مع أزرار سريعة لاختيار العامة فقط، الخاصة فقط، أو الكل.',
        'نسب مئوية مضبوطة 100%: نسب كل بند بقت بتتحسب صح من إجمالي ميزانيتك الحية شاملة أي دخل إضافي.',
        'مساحة أمان لحواف التليفونات: الهيدر العلوي والقوائم والتنبيهات بقوا يبدأوا تحت النوتش والكاميرا الأمامية بوضوح عشان كل زرار يفضل سهل في الضغطة.',
        'إعادة هيكلة كاملة للوضع الفاتح والداكن والتلقائي: ألوان فاتحة مريحة ومتناسقة في كل الكروت والرسوم البيانية، مع اختيار تلقائي يمشي ورا مظهر موبايلك.',
        'لغة مستقلة لرسائل الميزانية: من الإعدادات تقدر تختار أسلوب ونبرة نصائح الميزانية لوحدها بين المصري الودود أو الإنجليزي البسيط أو لغة التطبيق الأساسية.',
        'رسائل تأثير المصاريف أوضح ومن غير قص: الكلام كامل ظاهر من غير نقط مقصوصة، ومتقسّم لبساطة سريعة في الأول مع زرار اختياري لو حابب تشوف الأرقام التفصيلية.',
        'شارات حالة أدق للميزانية: القائمة الجانبية بتعرض تنبيه أحمر فقط عند وجود عجز فعلي، وتنبيه أصفر هادئ عند الاقتراب من الحد، وتفضل خضراء طالما الميزانية مستقرة — مع توضيح واضح للسبب مباشرة داخل الميزانية.',
        'تحكم كامل في مدة الإشعارات داخل التطبيق: اختار مدة بقاء الإشعارات من 3 لـ 15 ثانية عبر أزرار سريعة أو شريط تمرير بافتراضي 5 ثواني، وضمان 7 ثواني على الأقل للإشعارات المهمة، مع خيار إغلاق يدوي فقط.',
        'تنبؤ صادق بمعدل آخر 7 أيام: كارت تأثير المعاملة بيحسب وتيرة صرفك اليومي فقط بدون خلط الخروجات، ويوضحلك فلوسك تكفي كام يوم قدام بدون أي عجز وهمي مع ضبط اتجاه الأرقام في العربي والإنجليزي.',
        'تمديد أيام إضافية في محاكي ماذا لو: اختبر لو حبيت تقعد أيام زيادة بالفلوس اللي معاك بس، وطبّق التمديد فعلياً على الشهر ده كحالة استثنائية من غير ما يأثر على الشهور الجاية.',
      ],
    },
  },
  {
    version: '2.0.5',
    isBeta: true,
    rolledUpInto: '2.2.0',
    releaseDate: 'November 24, 2026',
    title: {
      en: 'Version 2.0.5 Beta: Accurate Budget Status Badges & Custom Notification Timing',
      ar: 'إصدار 2.0.5 التجريبي: شارات ميزانية أدق وتحكم كامل في مدة الإشعارات',
    },
    highlights: {
      en: [
        'Accurate Budget Status Badges: The sidebar now shows a red alert only for a real budget shortfall, a calm yellow heads-up when spending dips near your limit, and stays clean green when everything is balanced — with a clear explanation right inside the budget screen.',
        'Custom In-App Notification Timing: Choose how long on-screen notifications stay visible from 3 to 15 seconds with quick presets, a 5-second default, at least 7 seconds for important action buttons, or keep them open until you close them manually.',
        'Honest 7-Day Pace Forecast: Impact cards now measure your recent daily pace without mixing in outings, show clearly how many days your remaining money will last, and fix number direction in both Arabic and English.',
        'Stretch Extra Days in What-If Lab: Test how your current cash stretches if payday is delayed by extra days, and apply that extension to the current cycle as a one-off exception without affecting next month.',
      ],
      ar: [
        'شارات حالة أدق للميزانية: القائمة الجانبية بتعرض تنبيه أحمر فقط عند وجود عجز فعلي، وتنبيه أصفر هادئ عند الاقتراب من الحد، وتفضل خضراء طالما الميزانية مستقرة — مع توضيح واضح للسبب مباشرة داخل الميزانية.',
        'تحكم كامل في مدة الإشعارات داخل التطبيق: اختار مدة بقاء الإشعارات من 3 لـ 15 ثانية عبر أزرار سريعة أو شريط تمرير بافتراضي 5 ثواني، وضمان 7 ثواني على الأقل للإشعارات المهمة، مع خيار إغلاق يدوي فقط.',
      ],
    },
  },
  {
    version: '2.0.4',
    isBeta: true,
    rolledUpInto: '2.2.0',
    releaseDate: 'November 24, 2026',
    title: {
      en: 'Version 2.0.4 Beta: Friendly Budget Messages, Full Light Theme & Notch Protection',
      ar: 'إصدار 2.0.4 التجريبي: رسائل ميزانية بالعامية المصرية، مظهر فاتح متكامل وحماية لحواف الشاشة',
    },
    highlights: {
      en: [
        'Safe Notch Spacing: Top headers, drawers, and alerts now sit comfortably below phone camera notches and curved top bars so every button stays easy to tap.',
        'Revamped Light, Dark & System Themes: Crisp daylight colors across every card, chart, and pop-up window, plus an automatic option that follows your device look.',
        'Dedicated Budget Message Language: Choose under Settings whether smart budget advice speaks in lively Egyptian Arabic, plain English, or follows your main app language.',
        'Clearer Expense Impact Cards: Full impact titles and notes are always readable with zero cut-off text, organized into simple everyday highlights with optional detailed numbers underneath.',
      ],
      ar: [
        'مساحة أمان لحواف التليفونات: الهيدر العلوي والقوائم والتنبيهات بقوا يبدأوا تحت النوتش والكاميرا الأمامية بوضوح عشان كل زرار يفضل سهل في الضغطة.',
        'إعادة هيكلة كاملة للوضع الفاتح والداكن والتلقائي: ألوان فاتحة مريحة ومتناسقة في كل الكروت والرسوم البيانية، مع اختيار تلقائي يمشي ورا مظهر موبايلك.',
        'لغة مستقلة لرسائل الميزانية: من الإعدادات تقدر تختار أسلوب ونبرة نصائح الميزانية لوحدها بين المصري الودود أو الإنجليزي البسيط أو لغة التطبيق الأساسية.',
        'رسائل تأثير المصاريف أوضح ومن غير قص: الكلام كامل ظاهر من غير نقط مقصوصة، ومتقسّم لبساطة سريعة في الأول مع زرار اختياري لو حابب تشوف الأرقام التفصيلية.',
      ],
    },
  },
  {
    version: '2.0.3',
    isBeta: true,
    rolledUpInto: '2.2.0',
    releaseDate: 'November 22, 2026',
    title: {
      en: 'Version 2.0.3 Beta: Smarter Daily Allowance, Live Balance Math & Account Shortcuts',
      ar: 'إصدار 2.0.3 التجريبي: حساب أدق للمصروف اليومي وأرصدة الحسابات واختصارات أسرع',
    },
    highlights: {
      en: [
        'One-Off & Outings Protection: Spending on one-off purchases or outings no longer shrinks today\'s Spent Today counter or sends today negative — any excess spreads calmly across your remaining days.',
        'Live Balance Obligation Math: Your daily limit now checks your actual cash across selected accounts, reserves remaining unpaid bills and savings first, and divides what is truly left fairly over the rest of the month.',
        'Always-Ready Account Selector: Pick exactly which accounts count in Smart Budget right under your cycle settings with quick buttons for Public Only, Private Only, and All accounts.',
        'Accurate Pool Percentages: Each budget card percentage now reflects your live updated budget total (including extra income) so all shares always add up to 100%.',
      ],
      ar: [
        'حماية مصروفك اليومي: المصاريف الاستثنائية والخروجات لم تعد تتخصم من خانة مصروف النهاردة ولا تخلي يومك بالسالب — ولو في أي زيادة بتتوزع بهدوء على باقي أيام الشهر.',
        'مراجعة حية لفلوس حساباتك: التطبيق بيحسب الفلوس الموجودة فعلاً في الحسابات اللي اخترتها، ويحجز منها الأول التزامات الفواتير والتحويش اللي لسه ما خلصتش، والباقي الصافي بيتقسم على الأيام المتبقية.',
        'اختيار الحسابات واختصارات سريعة دايماً تحت إيدك: تقدر تفتح قائمة الحسابات الداخلة في الميزانية مباشرة تحت الدورة مع أزرار سريعة لاختيار العامة فقط، الخاصة فقط، أو الكل.',
        'نسب مئوية مضبوطة 100%: نسب كل بند بقت بتتحسب صح من إجمالي ميزانيتك الحية شاملة أي دخل إضافي.',
      ],
    },
  },
  {
    version: '2.0.2',
    isBeta: true,
    rolledUpInto: '2.2.0',
    releaseDate: 'November 21, 2026',
    title: {
      en: 'Version 2.0.2 Beta: Cleaner App Name & Smoother Channel Switching',
      ar: 'إصدار 2.0.2 التجريبي: اسم أنظف للتطبيق وتبديل أسهل بين النسخ',
    },
    highlights: {
      en: [
        'Clean App Name Everywhere: The app always appears simply as "solv" on your home screen, browser tab, and during installation — the Beta badge now appears only beside the version number.',
        'Cleaner Switching Between Official & Beta: Opening either version automatically clears leftovers from the other so you always see the latest screens right away.',
      ],
      ar: [
        'اسم نظيف للتطبيق في كل مكان: بيظهر التطبيق دايماً باسم "solv" بس على الشاشة الرئيسية وعند التثبيت، وكلمة Beta بتظهر بس جنب رقم الإصدار.',
        'تبديل أنظف بين النسخة الرسمية والبيتا: أول ما تفتح أي نسخة بتمسح بقايا النسخة التانية تلقائياً عشان تشوف آخر التحديثات على طول.',
      ],
    },
  },
  {
    version: '2.0.1',
    isBeta: true,
    rolledUpInto: '2.2.0',
    releaseDate: 'November 21, 2026',
    title: {
      en: 'Version 2.0.1 Beta: Welcome to solv, Smarter Budget Control & Effortless Speed',
      ar: 'إصدار 2.0.1 التجريبي: هوية solv الجديدة، تحكم أذكى بالميزانية وسلاسة فائقة',
    },
    highlights: {
      en: [
        'Welcome to solv: Fresh app name, sleek green-mint icon, and refined dark theme across every screen.',
        'Always-Ready Offline Access: Opens reliably without internet, keeps your account signed in automatically, installs in one tap, and keeps beta testing cleanly separated.',
        'Smarter Cycle & Live Income Rebalancing: Collapse cycle settings cleanly, automatically rebalance your daily limit when adding income to public accounts, and adjust seamlessly if moved to private.',
        'Manual Budget Adjustments & One-Off Tracker: Fine-tune progress inside each budget pool independently without shifting your daily limit, and track one-off purchases directly.',
        'Deeper Future-Impact & Three-Mode What-If Lab: Preview exact daily and monthly consequences before saving any transaction or testing single, multi-day, and extra-income plans.',
        'Unified Period Picker & Smart Filters: Pick built-in durations or a custom calendar range, filter by active categories, price slider, sorting, and extra flags on both Home and Account pages.',
        'Stable Typing & Ultra-Smooth Scrolling: The screen stays steady when opening the keyboard, and transaction lists glide smoothly even with large histories.',
      ],
      ar: [
        'أهلاً بك في solv: اسم جديد وأيقونة خضراء أنيقة مع لمسات بصرية مريحة للعين في كل الشاشات.',
        'عمل موثوق بدون إنترنت: يفتح التطبيق مباشرة في كل مرة مع بقاء حسابك مسجلاً، وتثبيت مباشر بضغطة واحدة، وفصل كامل لنسخة البيتا التجريبية.',
        'إعادة ترتيب ذكية مع الدخل: إعدادات دورة قابلة للطي، وتعديل تلقائي للمصروف اليومي عند إضافة دخل للحسابات العامة أو نقله لحساب خاص.',
        'تحكم يدوي بكل حوض ومصروف الطوارئ: عدّل تقدم التحويش والفواتير والخروجات ومصروف الطوارئ يدوياً وبشكل منفصل دون تغيير مصروفك اليومي، مع متابعة مباشرة لبند المشتريات غير المتكررة.',
        'تحليل أعمق وتجربة سيناريوهات متعددة: اعرف تأثير أي معاملة على بقية الشهر قبل الحفظ، وجرب خطط مصروف ليوم أو لعدة أيام أو دخل إضافي.',
        'فلتر موحد للمدة وخيارات بحث دقيقة: اختر المدة أو حدد تاريخين من التقويم، مع فلاتر للفئات المستخدمة فقط وسلايدر للأسعار والترتيب في الرئيسية وداخل كل حساب.',
        'ثبات أثناء الكتابة وسلاسة فائقة: ثبات تام للشاشة عند فتح لوحة المفاتيح مع تمرير فائق السرعة وخفيف جداً على الجهاز.',
      ],
    },
  },
  {
    version: '2.0.0',
    isBeta: false,
    releaseDate: 'November 8, 2026',
    title: {
      en: 'Version 2.0.0 Major Update: Smart Budget Overhaul, 100% Local Math Engine & Offline PWA',
      ar: 'التحديث الشامل للإصدار 2.0.0: إعادة هيكلة الميزانية الذكية، محرك حسابات محلي 100% وموثوقية تامة بدون إنترنت',
    },
    highlights: {
      en: [
        'Unified Smart Budget Hub: A seamless vertical experience merging live daily allowance tracking, customizable cycle start dates, and 4-pool financial allocations',
        'Deterministic Local Math Engine: Eradicated experimental external services in favor of 100% private, instant, and deterministic financial calculations',
        'Absolute Currency Allocations: Set exact fixed amounts for Savings, Bills, and Outings with automatic calculation of your remaining daily allowance',
        'Interactive Budget Pool Cards: Tap any budget pool card to view, inspect, and manage its tagged transactions for the active cycle',
        'Accurate Savings Tracking: Automatic progress bar and live total updates capturing all savings transfers and tagged allocations',
        'Full Offline PWA Reliability: Uninterrupted offline access to all accounts, transactions, and analytics with instant background syncing',
        'Restored Home & Filter Controls: Quick-access date range selectors, comprehensive filter funnels, and active filter badges',
        'Flexible Transaction Fees & Taxes: Easily add taxes, commissions, or percent-based charges with an auto-expanding notes area',
      ],
      ar: [
        'واجهة موحدة للميزانية الذكية: تجربة عمودية متكاملة تجمع متتبع المصروف اليومي الحي، وتواريخ بداية مرنة للدورة، وإدارة أحواض الميزانية الأربعة',
        'محرك حسابات محلي وحتمي 100%: استبعاد كافة الاعتماديات الخارجية لضمان خصوصية مطلقة وحسابات مالية فورية وحتمية دون اتصال بالإنترنت',
        'توزيع نقد دقيق بالمبالغ: تحديد مبالغ ثابتة لأحواض الادخار والفواتير والخروجات مع حساب فوري لمصروفك اليومي المتبقي',
        'أحواض ميزانية تفاعلية: إمكانية النقر على أي حوض ميزانية لعرض كافة المعاملات المرتبطة به خلال الدورة الحالية وتفاصيلها',
        'تتبع دقيق للمدخرات: تحديث تلقائي لشريط التقدم وإجمالي المبالغ المحوشة لكل تحويلات وتخصيصات الادخار',
        'موثوقية كاملة بدون إنترنت: استخدام سلس لجميع الحسابات والمعاملات والأدوات أوفلاين مع مزامنة فورية عند الاتصال',
        'فلاتر رئيسية وتحكم متطور: محدد نطاق زمني شامل وفلتر متقدم مع شارات الفلاتر النشطة وخيار إعادة الضبط السريع',
        'حساب مرن للرسوم والضرائب: إضافة الضرائب ورسوم التحويل كنسبة مئوية أو مبلغ ثابت مع مساحة ملاحظات واسعة',
      ],
    },
  },
  {
    version: '1.2.2',
    isBeta: true,
    rolledUpInto: '2.0.0',
    releaseDate: 'November 8, 2026',
    title: {
      en: 'Home Filters, Budget Cycle Modes, Savings Tracking & Pool Details',
      ar: 'فلاتر الرئيسية ودورات الميزانية وتتبع التحويش وتفاصيل الأحواض',
    },
    highlights: {
      en: [
        'Restored Home filters: Complete date range selector (Today, This Week, Cycle, Calendar Month, Custom, All Time) and advanced filter funnel with active filter badges and quick reset',
        'Flexible budget cycle start: Choose between App Default Month, Calendar Month, Live From Today, or a custom start day and date',
        'Instant Apply action: Sticky button to save and apply your budget configurations with real-time recalculations',
        'Accurate savings tracking: Fixed savings progress bar and totals to automatically capture and reflect all savings transfers and allocations',
        'Interactive budget pool cards: Tap any pool card to inspect all tagged transactions for the current cycle with instant detail view',
      ],
      ar: [
        'استعادة فلاتر الصفحة الرئيسية: محدد نطاق زمني شامل وفلتر متقدم مع شارات الفلاتر النشطة وخيار إعادة الضبط السريع',
        'خيارات مرنة لبداية دورة الميزانية: الاختيار بين شهر التطبيق الافتراضي أو الشهر الميلادي أو المتابعة من اليوم أو تحديد يوم وتاريخ مخصص',
        'تطبيق وحفظ فوري: زر مثبت لتطبيق وحفظ تغييرات الميزانية وإعادة الحساب فورياً',
        'تتبع دقيق للمدخرات: إصلاح شريط تقدم التحويش لحساب كافة تحويلات وتخصيصات الادخار بشكل فوري وصحيح',
        'أحواض ميزانية تفاعلية: إمكانية الضغط على أي حوض ميزانية لعرض كافة المعاملات المرتبطة به خلال الدورة الحالية مع إمكانية تعديلها',
      ],
    },
  },
  {
    version: '1.2.1',
    isBeta: true,
    rolledUpInto: '2.0.0',
    releaseDate: 'November 8, 2026',
    title: {
      en: 'Unified Smart Budget View & 100% Local Math Engine',
      ar: 'واجهة موحدة للميزانية الذكية ومحرك حسابات محلي 100%',
    },
    highlights: {
      en: [
        'Unified vertical Smart Budget: Merged tabbed views into a single seamless vertical layout combining global settings, daily allowance tracker, live pool progress, and rebalance tools',
        'Complete removal of experimental AI features: Eradicated all external AI dependencies to guarantee 100% offline, private, and deterministic financial calculations',
        'Single centralized save: One "Save Budget Plan" button persists your entire budget configuration and rules instantly',
        'Live pool tracking: Real-time spending and remaining balances for Savings, Bills, Outings, and Daily Spending',
      ],
      ar: [
        'واجهة موحدة للميزانية الذكية: دمج التبويبات في واجهة عمودية واحدة تجمع الإعدادات العامة ومتتبع المصروف اليومي وتقدم الأحواض وأدوات إعادة التوازن',
        'إزالة كاملة للذكاء الاصطناعي التجريبي: حذف كافة الاعتماديات الخارجية لضمان خصوصية وحسابات مالية محلية وحتمية 100% بدون إنترنت',
        'زر حفظ موحد: زر "حفظ خطة الميزانية" لحفظ كافة إعدادات وتوزيعات الميزانية بنقرة واحدة',
        'متابعة حية لأحواض الميزانية: عرض فوري ومباشر للمصروف والمتبقي في أحواض التحويش والفواتير والخروجات والمصروف اليومي',
      ],
    },
  },
  {
    version: '1.2.0',
    isBeta: true,
    rolledUpInto: '2.0.0',
    releaseDate: 'November 8, 2026',
    title: {
      en: 'Smart Budget Overhaul & Absolute EGP Allocations',
      ar: 'تحديث شامل للميزانية الذكية وتوزيع دقيق بالمبالغ النقدية',
    },
    highlights: {
      en: [
        'Absolute EGP allocations: Set exact fixed amounts for Savings, Bills, and Outings without floating-point percentage math overriding your inputs',
        'Deterministic daily remainder: The daily spending pool is strictly calculated as the exact remaining balance of your income after allocations',
        'Accurate daily allowance: Strict, precise division in "From Today" mode gives you the exact remaining daily allowance based on remaining days',
        'Account role presets: Quick-filter presets now strictly distinguish between spending accounts and savings/investment accounts based on schema roles',
      ],
      ar: [
        'توزيع دقيق بالمبالغ النقدية: إدخال مبالغ ثابتة ومحددة بدقة لأحواض الادخار والفواتير والخروجات دون أي تغييرات ناتجة عن النسب المئوية',
        'حوض المصروف اليومي كباقي حتمي: حساب حوض المصروف اليومي كالمتبقي الفعلي والصريح من الدخل بعد استقطاع المبالغ المحددة',
        'حساب دقيق للمصروف اليومي المتبقي: معادلة قسمة دقيقة ومباشرة في وضع "من اليوم" لتحديد المصروف المسموح به لكل يوم متبقٍ في الدورة',
        'فلاتر أدوار الحسابات: تمييز فوري وصارم بين حسابات الصرف وحسابات الادخار والاستثمار بناءً على الأدوار المحددة لكل حساب',
      ],
    },
  },
  {
    version: '1.1.70',
    isBeta: true,
    rolledUpInto: '2.0.0',
    releaseDate: 'November 7, 2026',
    title: {
      en: 'Complete Offline Reliability, Live Linked Budgeting and Refined Controls',
      ar: 'موثوقية كاملة بدون إنترنت، ربط الحسابات الحية بالميزانية وتحكم أسهل',
    },
    highlights: {
      en: [
        'Guaranteed offline experience: Access all your accounts, records, and tools seamlessly anytime without an internet connection',
        'Live linked accounts: Your monthly budget now updates automatically from your chosen spending accounts as you add expenses and income',
        'Simulate expenses in real time: Preview how a purchase changes your daily spending limit before you spend a single pound',
        'Flexible taxes and transfer fees: Easily add taxes, transfer charges, or percent-based fees with an auto-expanding notes area',
        'Organized settings and transfer rules: Cleaner navigation menus with dedicated settings and transfer commission panels',
        'Full category donut chart: Color-coded spending charts displaying every active category with exact proportions',
      ],
      ar: [
        'استخدام كامل بدون إنترنت: افتح سجلاتك وحساباتك وتصفح جميع أقسام التطبيق بدون الحاجة للاتصال بالشبكة',
        'ربط الحسابات الحية بالميزانية: يتحدث مصروف الشهر تلقائياً من أرصدة حساباتك المحددة مع كل معاملة جديدة',
        'محاكاة المصروفات فورياً: شاهد تأثير أي مشتروات على مصروفك اليومي وميزانيتك قبل أن تدفع أي قرش',
        'حساب مرن للضرائب ورسوم التحويل: إضافة الضرائب أو رسوم التحويل بسهولة بنسبة مئوية أو مبلغ ثابت مع مربع ملاحظات يتسع تلقائياً',
        'قوائم إعدادات منظمة: تنظيم القائمة الجانبية وإضافة شاشات مستقلة لتفضيلات التطبيق وقواعد رسوم التحويل',
        'رسم بياني دائري متكامل: عرض كافة الفئات النشطة بألوان مميزة ونسب دقيقة ومتناسقة',
      ],
    },
  },
  {
    version: '1.1.61',
    isBeta: false,
    releaseDate: 'October 29, 2026',
    title: {
      en: 'Two-Channel Deployment (Stable & Beta), "Join Beta" Opt-In & Channel Switching Safeguards',
      ar: 'نظام القناتين (المستقرة والتجريبية)، خيار الانضمام للبيتا وضمانات تبديل القنوات',
    },
    highlights: {
      en: [
        'Two-Channel Builds: Independent Stable and Beta deployment channels with isolated service workers and cache scopes so experimental builds never disrupt stable users',
        'Join Beta Toggle: Direct opt-in control in Sidebar with dynamic reachability checks and real-time availability status',
        'High-Severity Caution Modal: Comprehensive safety warning with pre-beta IndexedDB safety snapshots and optional JSON backup export before entering the Beta channel',
        'Safe Channel Switching: Bidirectional switching between Stable and Beta with confirmation prompts and smooth base-path transitions',
      ],
      ar: [
        'نظام الإصدار المزدوج: فصل تام بين القناة المستقرة والقناة التجريبية بنطاقات تخزين مؤقت وعمال خدمة مستقلين لمنع أي تعارض',
        'زر الانضمام للبيتا: مفتاح تبديل في القائمة الجانبية مع فحص تلقائي لتوفر النسخة التجريبية وحالتها المباشرة',
        'تحذير عالي الأهمية ونسخ احتياطي: تنبيه أمان شامل مع حفظ تلقائي لقطة أمان في قاعدة البيانات وتنزيل ملف اختياري قبل التبديل للبيتا',
        'تبديل آمن بين القنوات: إمكانية التبديل والعودة بين المستقرة والتجريبية بكل سلاسة مع نوافذ تأكيد وانتقال آمن بين المسارات',
      ],
    },
  },
];

export const APP_CORE_FEATURES: FeatureItem[] = [
  {
    id: 'cloud-sync',
    icon: '☁️',
    category: 'core',
    title: {
      en: 'Live Cloud Backup & Real-Time Sync',
      ar: 'النسخ الاحتياطي والمزامنة السحابية اللحظية',
    },
    subtitle: {
      en: 'Instant multi-device live synchronization',
      ar: 'مزامنة لحظية وتلقائية عبر جميع أجهزتك',
    },
    description: {
      en: 'Keep your financial records safe and automatically synchronized across all your smartphones, tablets, and computers in real time. Whenever you add an expense, transfer funds, or edit a category, your changes save securely to the Firebase cloud engine instantly so your balances always match.',
      ar: 'احتفظ بسجلاتك المالية آمنة ومحدثة تلقائياً عبر جميع هواتفك وأجهزتك اللوحية وحاسوبك في الوقت الفعلي. بمجرد إضافة أي مصروف أو تحويل أو تعديل فئة، تُحفظ بياناتك بأمان في السحابة فوراً لتبقى أرصدتك متطابقة دائماً في كل مكان.',
    },
    whereToFind: {
      en: 'Side Menu (☰) → Tap "Sign In with Google" at the bottom or check the Live Sync Status indicator dot.',
      ar: 'القائمة الجانبية (☰) ← اضغط على "تسجيل الدخول باستخدام جوجل" أسفل القائمة أو راقب مؤشر المزامنة اللحظي.',
    },
    howToUse: {
      en: [
        'Open the side menu by tapping the menu icon (☰) at the top left of the Home screen.',
        'Tap "Sign In with Google" at the bottom of the drawer to link your account securely.',
        'Observe the subtle connection dot in the sidebar displaying "Synced" with your exact last backup timestamp.',
        'Any transactions you record or edit will now automatically back up to the cloud without manual saving.',
      ],
      ar: [
        'افتح القائمة الجانبية بالضغط على زر القائمة (☰) أعلى الشاشة الرئيسية.',
        'اضغط على "تسجيل الدخول باستخدام جوجل" أسفل القائمة لربط حسابك بأمان وسرعة.',
        'لاحظ نقطة الاتصال الأنيقة أسفل القائمة التي توضح حالة "متزامن" مع توقيت آخر حفظ بالدقيقة.',
        'كافة المعاملات والتعديلات التي تجريها ستُحفظ تلقائياً في السحابة فور إدخالها دون الحاجة لأي حفظ يدوي.',
      ],
    },
    proTip: {
      en: 'You can work completely offline! All additions and edits are saved locally and will automatically flush to the cloud the moment your device reconnects to Wi-Fi or cellular data.',
      ar: 'يمكنك استخدام التطبيق بالكامل بدون إنترنت؛ حيث تُحفظ كافة التعديلات في هاتفك وتُرفع تلقائياً للسحابة بمجرد عودة الاتصال.',
    },
  },
  {
    id: 'shared-spaces',
    icon: '👥',
    category: 'finance',
    title: {
      en: 'Shared Spaces & Collaborative Groups',
      ar: 'المساحات المشتركة والميزانية العائلية',
    },
    subtitle: {
      en: 'Real-time joint budgeting with family & friends',
      ar: 'متابعة المصروفات المشتركة مع العائلة والأصدقاء',
    },
    description: {
      en: 'Create private collaborative spaces for families, roommates, travel groups, or joint projects. Everyone invited to a space can log expenses, track shared balances, and import transactions directly into their personal accounts with full privacy control.',
      ar: 'أنشئ مساحات مالية مشتركة خاصة للعائلة أو الشركاء في السكن أو مجموعات السفر والمشاريع المشتركة. يمكن لجميع الأعضاء تسجيل المصروفات، متابعة الرصيد المشترك، واستيراد المعاملات لحساباتهم الشخصية بخصوصية تامة.',
    },
    whereToFind: {
      en: 'Side Menu (☰) → "Shared Spaces Hub", or tap any Shared Space badge on the Home screen ledger.',
      ar: 'القائمة الجانبية (☰) ← "المساحات المشتركة"، أو اضغط على شارة المشاركة في الشاشة الرئيسية.',
    },
    howToUse: {
      en: [
        'Open the side menu and select "Shared Spaces Hub".',
        'Tap "Create New Space", enter a space name, and choose a custom icon.',
        'Invite family or friends by sharing your invite link or entering their 16-digit ID.',
        'Tap into the space to view its real-time ledger, log shared spending, or batch import transactions.',
      ],
      ar: [
        'افتح القائمة الجانبية واختر "المساحات المشتركة".',
        'اضغط على "إنشاء مساحة جديدة"، اكتب اسماً للمساحة واختر أيقونة مناسبة.',
        'قم بدعوة الشركاء بمشاركة رابط الدعوة أو إدخال معرّفهم المكون من 16 رقماً.',
        'اضغط على المساحة لمشاهدة كشف الحساب اللحظي، تسجيل المصروفات المشتركة، أو استيرادها لحسابك الشخصي.',
      ],
    },
    proTip: {
      en: 'Long-press any transaction inside a shared space to enter multi-select, then tap "Import to Account" to replicate them into your personal account in one step.',
      ar: 'اضغط مطولاً على أي معاملة داخل المساحة المشتركة لتحديد عدة معاملات معاً، ثم اضغط "استيراد إلى حسابي" لنسخها دفعة واحدة.',
    },
  },
  {
    id: 'recurring-transactions',
    icon: '🔁',
    category: 'finance',
    title: {
      en: 'Scheduled Recurring Transactions Engine',
      ar: 'محرك المعاملات الدورية المجدولة',
    },
    subtitle: {
      en: 'Automate repeating bills, rent, and salaries',
      ar: 'أتمتة الفواتير والرواتب والإيجارات الدورية',
    },
    description: {
      en: 'Never forget to record regular monthly expenses or income again. Set up automated schedules for salaries, apartment rent, internet bills, subscriptions, or savings contributions. Even if you open the app days later, all missed schedules catch up with their exact dates and times preserved.',
      ar: 'لا داعي للقلق بشأن نسيان تسجيل فواتيرك الدورية أو راتبك الشهري. اضبط مواعيد متكررة لراتبك، إيجار المنزل، اشتراكات الإنترنت، أو المدخرات. حتى وإن فتحت التطبيق بعد أيام، سيتم توثيق كافة المعاملات المستحقة بتواريخها وساعاتها الدقيقة.',
    },
    whereToFind: {
      en: 'Add Transaction (+) → Toggle "Recurring Transaction", or Side Menu (☰) → "Recurring Transactions".',
      ar: 'شاشة الإضافة (+) ← تفعيل مفتاح "معاملة متكررة"، أو القائمة الجانبية (☰) ← "المعاملات المتكررة".',
    },
    howToUse: {
      en: [
        'Tap the bottom "+" button to open the Add Transaction modal.',
        'Turn on the "Recurring Transaction" toggle switch located above the notes area.',
        'Choose your frequency (daily, weekly, monthly, or yearly) and pick the execution time.',
        'Save the transaction. Manage, pause, or edit your rules anytime from the side menu under "Recurring Transactions".',
      ],
      ar: [
        'اضغط على زر "+" في الشريط السفلي لفتح شاشة إضافة معاملة جديدة.',
        'فعّل مفتاح "معاملة متكررة" الموجود مباشرة أعلى خانة الملاحظات.',
        'اختر وتيرة التكرار (يومياً، أسبوعياً، شهرياً، أو سنوياً) وحدد وقت التنفيذ المفضل.',
        'احفظ المعاملة؛ ويمكنك إدارة القواعد وإيقافها مؤقتاً في أي وقت من القائمة الجانبية عبر "المعاملات المتكررة".',
      ],
    },
    proTip: {
      en: 'In the Recurring Transactions manager, long-press any scheduled rule to immediately process and record it ahead of its scheduled date.',
      ar: 'في قائمة المعاملات المتكررة، اضغط مطولاً على أي قاعدة لتنفيذها وتسجيلها في حسابك فوراً قبل موعدها المحدد.',
    },
  },
  {
    id: 'multi-select',
    icon: '☑️',
    category: 'core',
    title: {
      en: 'Multi-Select & Bulk Batch Operations',
      ar: 'التحديد المتعدد والإجراءات الجماعية',
    },
    subtitle: {
      en: 'Batch delete, move, or export transactions',
      ar: 'حذف ونقل وتصدير دفعات من المعاملات',
    },
    description: {
      en: 'Manage your transactions and records faster with powerful bulk selection tools. Select multiple transactions across days, or pick an entire day or month at once, to delete, transfer, or export them in a single tap without tedious repetitive editing.',
      ar: 'أدر معاملاتك وسجلاتك بسرعة وسلاسة مع ميزة التحديد الجماعي. حدد عدة معاملات عبر أيام مختلفة، أو اختر يوماً أو شهراً كاملاً بضغطة واحدة لحذفها أو نقلها أو تصديرها في لحظة دون تكرار الخطوات.',
    },
    whereToFind: {
      en: 'Home Screen → Long-press any transaction card, or tap the checkmark icon (✓) in the top header.',
      ar: 'الشاشة الرئيسية ← اضغط مطولاً على أي بطاقة معاملة، أو اضغط على أيقونة الصح (✓) في الشريط العلوي.',
    },
    howToUse: {
      en: [
        'Press and hold any transaction card on the Home screen to enter Multi-Select mode.',
        'Tap additional transaction cards to select or deselect them dynamically.',
        'Tap any day group header to immediately select all transactions logged on that date.',
        'Use the floating action bar at the bottom to delete or batch process all selected items.',
      ],
      ar: [
        'اضغط مطولاً على أي معاملة في الشاشة الرئيسية للدخول في وضع التحديد المتعدد.',
        'المس أي معاملات إضافية لتحديدها أو إلغاء تحديدها بسلاسة.',
        'المس عنوان أي يوم لتحديد جميع المعاملات المسجلة في ذلك اليوم بلمسة واحدة.',
        'استخدم شريط الإجراءات العائم بالأسفل لحذف أو معالجة جميع العناصر المحددة دفعة واحدة.',
      ],
    },
    proTip: {
      en: 'Tapping the checkmark icon in the top header instantly selects every transaction in the current month for swift batch management.',
      ar: 'الضغط على أيقونة الصح أعلى القائمة يتيح لك تحديد كافة معاملات الشهر الحالي بلمسة واحدة لإدارتها بسرعة فائقة.',
    },
  },
  {
    id: 'swipe-carousel',
    icon: '👆',
    category: 'core',
    title: {
      en: 'Native 120 FPS Gesture Navigation',
      ar: 'التنقل بالسحب وتتبع حركة الأصبع 120 إطاراً',
    },
    subtitle: {
      en: 'Silky smooth horizontal page gliding',
      ar: 'تنقل سريع وانسيابي بالسحب الأفقي',
    },
    description: {
      en: 'Experience natural, physical gesture navigation engineered with native CSS scroll-snap. The app smoothly tracks your finger horizontally as you glide between bottom tabs, expense/income categories, and shared spaces tabs, snapping into place with zero lag.',
      ar: 'استمتع بتنقل طبيعي وانسيابي يعتمد على الإيماءات الحركية ومحرك CSS scroll-snap الطبيعي. تتتبع الشاشات حركة أصبعك أفقياً بدقة أثناء التبديل بين التبويبات السفلية، فئات المصروفات والإيرادات، وقوائم المشاركة لتستقر بسلاسة فائقة بمعدل 120 إطاراً بالثانية.',
    },
    whereToFind: {
      en: 'Any Main Screen → Swipe horizontally left or right anywhere across the page body.',
      ar: 'أي شاشة رئيسية في التطبيق ← اسحب بإصبعك أفقياً يميناً أو يساراً في أي مكان بالصفحة.',
    },
    howToUse: {
      en: [
        'Place your finger anywhere on the screen and swipe horizontally to switch main tabs smoothly.',
        'In the Categories screen, swipe across the page to glide smoothly between Expense and Income views.',
        'In the Shared Spaces Hub, swipe across to move between "My Shares" and "Shared with Me".',
        'On the Home screen, swipe inward from the side edge to pull the navigation drawer open.',
      ],
      ar: [
        'ضع أصبعك على أي مكان في الشاشة واسحب أفقياً يميناً أو يساراً للتبديل بين التبويبات الرئيسية.',
        'في شاشة الفئات، اسحب جانباً للتنقل الفوري بين فئات المصروفات وفئات الإيرادات.',
        'في شاشة المساحات المشتركة، اسحب للتبديل بسهولة بين "مشاركاتي" و"مشارك معي".',
        'في الشاشة الرئيسية، اسحب من حافة الشاشة لسحب القائمة الجانبية وفتحها بسلاسة.',
      ],
    },
    proTip: {
      en: 'The gesture engine intelligently locks horizontal swipes during vertical scrolling, guaranteeing that reading long lists is never accidentally interrupted.',
      ar: 'يقفل محرك الإيماءات التمرير الأفقي تلقائياً أثناء التمرير الرأسي، مما يضمن تصفح القوائم الطويلة دون أي انقطاع بالخطأ.',
    },
  },
  {
    id: 'built-in-calculator',
    icon: '🧮',
    category: 'finance',
    title: {
      en: 'Integrated Financial Keypad & Math Tab',
      ar: 'حاسبة مالية مدمجة ولوحة أرقام ذكية',
    },
    subtitle: {
      en: 'Calculate expressions directly inside transactions',
      ar: 'حساب المعادلات الحسابية مباشرة داخل المعاملة',
    },
    description: {
      en: 'No need to switch between calculator apps and write down numbers on paper. Perform instant additions, subtractions, multiplications, and divisions directly on the transaction keypad, or use the dedicated full-screen Calculator tab in the bottom bar with calculation history.',
      ar: 'لا حاجة للتبديل بين تطبيقات الآلة الحاسبة وكتابة الأرقام يدوياً. قم بعمليات الجمع والطرح والضرب والقسمة مباشرة من لوحة أرقام المعاملة، أو استخدم تبويب الحاسبة المستقل في الشريط السفلي المزود بسجل حسابات متقدم.',
    },
    whereToFind: {
      en: 'Add Transaction (+) Keypad → Math keys (+, −, ×, ÷), or Bottom Navigation Bar → "Calculator" Tab.',
      ar: 'لوحة أرقام المعاملة (+) ← مفاتيح العمليات (+، −، ×، ÷)، أو الشريط السفلي ← تبويب "الحاسبة".',
    },
    howToUse: {
      en: [
        'When entering a transaction amount, tap any math operator (+, −, ×, ÷) right on the numpad.',
        'Type your numbers and tap the "=" key to calculate the final total amount automatically.',
        'For standalone calculations and conversions, tap the "Calculator" tab in the bottom navigation bar.',
      ],
      ar: [
        'أثناء إدخال مبلغ المعاملة، اضغط على أي علامة حسابية (+، −، ×، ÷) مباشرة على لوحة الأرقام.',
        'اكتب الأرقام واضغط على علامة "=" ليتم احتساب الإجمالي تلقائياً في خانة المبلغ.',
        'لإجراء عمليات حسابية مستقلة ومراجعة السجل، اضغط على تبويب "الحاسبة" الموجود في الشريط السفلي.',
      ],
    },
    proTip: {
      en: 'In the Calculator tab, tap any previous calculation in your history ledger to copy its value directly into your active calculations.',
      ar: 'في تبويب الحاسبة، اضغط على أي عملية سابقة من سجل الحسابات لنسخ نتيجتها واستخدامها فوراً في العملية الحالية.',
    },
  },
  {
    id: 'multi-accounts',
    icon: '💳',
    category: 'finance',
    title: {
      en: 'Multiple Accounts & Real-Time Ledgers',
      ar: 'حسابات متعددة وتتبع دقيق للرصيد',
    },
    subtitle: {
      en: 'Separate cash, bank accounts, and wallets',
      ar: 'فصل الأرصدة النقدية والحسابات البنكية والمحافظ',
    },
    description: {
      en: 'Organize your money exactly how it exists in real life. Track your main bank accounts, credit cards, cash wallets, and emergency savings separately. Every transaction records the running balance before and after, making auditing and reconciliation effortless.',
      ar: 'نظّم أموالك كما هي في الواقع تماماً. قسّم ميزانيتك بين حساباتك البنكية، بطاقات الائتمان، المحافظ النقدية، ومدخرات الطوارئ بشكل مستقل. تسجل كل معاملة الرصيد قبل وبعد بدقة لسهولة مراجعة الحسابات وتدقيقها.',
    },
    whereToFind: {
      en: 'Bottom Navigation Bar → "Accounts" Tab, or tap the active account selector on the Home screen.',
      ar: 'الشريط السفلي ← تبويب "الحسابات"، أو اضغط على اسم الحساب المختار في الشاشة الرئيسية.',
    },
    howToUse: {
      en: [
        'Tap the "Accounts" tab in the bottom bar to view your net worth, assets, and individual account cards.',
        'Tap "+ Add Account" to create a new wallet or bank with custom starting balances and icons.',
        'Tap any account card to open its detailed statement and view running balance progression.',
        'Use the Transfer feature to seamlessly move funds between accounts with dual ledger entries.',
      ],
      ar: [
        'اضغط على تبويب "الحسابات" في الشريط السفلي لعرض صافي الثروة وقائمة الحسابات التفصيلية.',
        'اضغط على "+ إضافة حساب" لإنشاء محفظة أو بنك جديد مع تحديد الرصيد الافتتاحي والأيقونة.',
        'اضغط على أي حساب لفتح كشف حسابه الكامل ومعرفة تفاصيل حركة الرصيد مع كل معاملة.',
        'استخدم ميزة التحويل لنقل الأموال بين حساباتك بسلاسة مع توثيق القيد المزدوج تلقائياً.',
      ],
    },
    proTip: {
      en: 'Mark sensitive personal accounts as "Private" in their settings to exclude them from the public net worth total displayed on the Home screen in public environments.',
      ar: 'يمكنك تعيين الحسابات الشخصية كـ "حساب خاص" من إعدادات الحساب لإخفائها من إجمالي الرصيد الظاهر على الشاشة الرئيسية عند التواجد في مكان عام.',
    },
  },
  {
    id: 'custom-cycles',
    icon: '📅',
    category: 'finance',
    title: {
      en: 'Custom Payday Financial Cycles',
      ar: 'دورات الشهر المالي ومطابقة موعد الراتب',
    },
    subtitle: {
      en: 'Align monthly budgets with actual payday',
      ar: 'مزامنة ميزانيتك الشهرية مع موعد نزول الراتب',
    },
    description: {
      en: 'Match your budget with your actual payday instead of rigid calendar months. If your salary arrives on the 25th or 27th, configure your financial cycle to start on that day so your monthly spending resets right when your income arrives.',
      ar: 'طابق ميزانيتك مع موعد استلام راتبك الحقيقي بدلاً من الالتزام ببداية الشهر الميلادي. إذا كان راتبك ينزل يوم 25 أو 27 من كل شهر، اضبط دورتك المالية لتبدأ في ذلك اليوم ليتجدد حساب مصاريفك مع نزول الراتب.',
    },
    whereToFind: {
      en: 'Home Screen → Tap the active financial period badge, or Accounts Tab → Edit Account → "Month Start Day".',
      ar: 'الشاشة الرئيسية ← اضغط على شريط الفترة المالية بالأعلى، أو تبويب الحسابات ← تعديل الحساب ← "يوم بداية الشهر".',
    },
    howToUse: {
      en: [
        'Tap the period header on the Home screen to view your active financial cycle dates.',
        'Choose "Reset Period" to start a fresh tracking cycle immediately or from a past moment.',
        'In Account Settings, set a custom "Start Day of Month" (e.g. 25) to align that account with your salary.',
      ],
      ar: [
        'اضغط على شريط الفترة المالية أعلى الشاشة الرئيسية لعرض تفاصيل دورتك الحالية وتواريخها.',
        'اختر "تصفير العداد" لبدء دورة مالية جديدة ابتداءً من هذه اللحظة أو من تاريخ محدد.',
        'في إعدادات أي حساب، حدد "يوم بداية الشهر المالي" (مثل 25) لربط مصاريف الحساب بموعد الراتب.',
      ],
    },
    proTip: {
      en: 'Resetting the cycle zeroes out your current period spending counter without deleting any of your past transaction records.',
      ar: 'تصفير العداد يقوم بإعادة ضبط عداد المصروفات للفترة الحالية فقط دون حذف أي معاملة سابقة من سجلاتك.',
    },
  },
  {
    id: 'category-budgets',
    icon: '🎯',
    category: 'finance',
    title: {
      en: 'Visual Category Budgets & Limit Alerts',
      ar: 'ميزانيات الإنفاق وتحديد المصروفات للفئات',
    },
    subtitle: {
      en: 'Monthly spending limits with visual progress',
      ar: 'تحديد أسقف إنفاق شهرية مع أشرطة تقدم ملونة',
    },
    description: {
      en: 'Keep your spending disciplined and prevent budget overruns. Assign monthly spending caps to categories like Groceries, Dining Out, Shopping, and Fuel. Visual progress meters display how much you have spent and how much remains with color-coded warnings.',
      ar: 'تحكّم في مصاريفك وتفادَ تجاوز الميزانية. حدد سقف إنفاق شهري لكل فئة مثل البقالة، المطاعم، التسوق، والوقود. توضح أشرطة التقدم الملونة ما صرفته وما تبقى لك بدقة لتنبيهك قبل نفاد الميزانية مع تغير ألوان الشريط حسب نسبة الاستهلاك.',
    },
    whereToFind: {
      en: 'Bottom Navigation Bar → "Budget" Tab → Tap any category card to configure spending limits.',
      ar: 'الشريط السفلي ← تبويب "الميزانية" ← اضغط على أي فئة لضبط أو تعديل الحد الأقصى للإنفاق.',
    },
    howToUse: {
      en: [
        'Tap the "Budget" tab in the bottom navigation bar.',
        'Tap any category card to set or update its monthly spending limit amount.',
        'As you add transactions, the progress bar updates in real time and changes color as you approach your limit.',
        'Review the category budget summary cards at the top of the Budget tab to see total allocated funds.',
      ],
      ar: [
        'اضغط على تبويب "الميزانية" في الشريط السفلي للتطبيق.',
        'المس أي فئة من فئات المصروفات لتحديد الحد الأقصى للإنفاق الشهري لها.',
        'مع كل معاملة تضيفها، يتحدث شريط التقدم فورياً ويتغير لونه لتنبيهك عند الاقتراب من الحد المحدد.',
        'راجع بطاقات ملخص الميزانية أعلى الشاشة لمعرفة إجمالي المبالغ المخصصة ونسبة الالتزام بها.',
      ],
    },
    proTip: {
      en: 'Tap the gear icon on the Budget screen to drag and reorder categories so your most frequent spending appears right at the top.',
      ar: 'اضغط على أيقونة الترتيب في شاشة الميزانية لإعادة ترتيب الفئات بالسحب والإفلات لتظهر فئاتك المفضلة دائماً في المقدمة.',
    },
  },
  {
    id: 'offline-pwa',
    icon: '📱',
    category: 'pwa',
    title: {
      en: '100% Offline PWA & Home Screen WebAPK',
      ar: 'تثبيت كتطبيق مستقل وعمل كامل بدون إنترنت',
    },
    subtitle: {
      en: 'Install directly without app stores',
      ar: 'تثبيت مباشر على الشاشة الرئيسية بدون متجر',
    },
    description: {
      en: 'Install solv directly on your phone home screen as a standalone application. It launches instantly in full screen with no browser address bar or search header, and functions at lightning speed even in airplane mode with complete local storage.',
      ar: 'قم بتثبيت التطبيق مباشرة على شاشة هاتفك الرئيسية ليعمل كتطبيق مستقل بملء الشاشة دون شريط عناوين المتصفح. يفتح التطبيق بسرعة فائقة ويعمل بكفاءة كاملة حتى في وضع الطيران بدون أي اتصال بالإنترنت بفضل التخزين المحلي الشامل.',
    },
    whereToFind: {
      en: 'Side Menu (☰) → Tap "Install App" button, or browser menu → "Add to Home screen" / "Install".',
      ar: 'القائمة الجانبية (☰) ← اضغط على زر "تثبيت التطبيق"، أو خيارات المتصفح ← "إضافة إلى الشاشة الرئيسية".',
    },
    howToUse: {
      en: [
        'In your mobile browser (Chrome on Android or Safari on iPhone), look for the "Install App" prompt.',
        'Alternatively, open the side menu (☰) and tap "Install App" to launch the native installation dialog.',
        'Confirm the installation prompt to add the application icon directly to your Home Screen.',
        'Launch solv from your phone screen to enjoy an immersive, full-screen standalone experience.',
      ],
      ar: [
        'في متصفح هاتفك (كروم على أندرويد أو سفاري على آيفون)، ستظهر رسالة تثبيت التطبيق.',
        'أو افتح القائمة الجانبية (☰) واضغط على "تثبيت التطبيق" لفتح نافذة التثبيت الرسمية فوراً.',
        'وافق على رسالة التثبيت لتظهر أيقونة التطبيق مباشرة على شاشتك الرئيسية كأي تطبيق هاتف.',
        'افتح التطبيق من شاشة هاتفك ليعمل بملء الشاشة بدون شريط المتصفح وبسرعة فائقة.',
      ],
    },
    proTip: {
      en: 'The app is fully cached locally on your device, meaning it boots instantly with zero loading delay even in areas with weak cellular reception.',
      ar: 'يتم حفظ كافة ملفات التطبيق وبياناتك محلياً في هاتفك؛ مما يجعله يفتح في جزء من الثانية حتى في الأماكن ضعيفة التغطية.',
    },
  },
  {
    id: 'security-lock',
    icon: '🔒',
    category: 'core',
    title: {
      en: 'PIN & Biometric Privacy App Lock',
      ar: 'قفل الحماية برمز PIN والبصمة والوجه',
    },
    subtitle: {
      en: 'Secure your financial privacy with biometrics',
      ar: 'حماية خصوصيتك المالية برمز سري وبصمة الإصبع',
    },
    description: {
      en: 'Ensure your financial transactions and personal balances remain strictly confidential. Protect the application with a 4-digit security PIN and fingerprint or Face Unlock authentication whenever the app is reopened or returned from background.',
      ar: 'حافظ على خصوصية سجلاتك المالية وأرصدتك الشخصية بعيداً عن المتطفلين. يمكنك حماية التطبيق برمز مرور سري من 4 أرقام مع دعم بصمة الإصبع وبصمة الوجه عند كل فتح للتطبيق أو العودة إليه من الخلفية.',
    },
    whereToFind: {
      en: 'Side Menu (☰) → Tap "App Lock" (Lock Icon) to activate security and set your 4-digit PIN.',
      ar: 'القائمة الجانبية (☰) ← اضغط على خيار "قفل التطبيق" (أيقونة القفل) لتفعيل الحماية وتعيين الرمز السري.',
    },
    howToUse: {
      en: [
        'Open the side menu and tap the lock icon next to "App Lock".',
        'Enter a secure 4-digit PIN of your choice and confirm it.',
        'Whenever you switch away from the app or reopen it, the security screen prompts for your PIN or fingerprint.',
        'You can disable or change your PIN anytime from the same menu option.',
      ],
      ar: [
        'افتح القائمة الجانبية واضغط على أيقونة القفل بجانب "قفل التطبيق".',
        'اكتب رمز PIN سرياً مكوناً من 4 أرقام وقم بتأكيده.',
        'عند الخروج من التطبيق أو إعادة فتحه، ستظهر شاشة القفل فوراً لطلب الرمز السري أو البصمة.',
        'يمكنك تغيير الرمز أو إلغاء القفل في أي وقت من نفس الخيار في القائمة الجانبية.',
      ],
    },
    proTip: {
      en: 'Biometric unlock automatically activates on supported Android and iOS devices, letting you unlock in a fraction of a second with your fingerprint.',
      ar: 'تُفعل ميزة الفتح بالبصمة تلقائياً على الأجهزة المدعومة لتتمكن من فتح التطبيق في جزء من الثانية بلمسة إصبع واحدة.',
    },
  },
  {
    id: 'backup-restore',
    icon: '💾',
    category: 'core',
    title: {
      en: 'Data Export, JSON Backups & Easy Restore',
      ar: 'تصدير البيانات واستعادتها بسهولة عبر JSON',
    },
    subtitle: {
      en: '100% data ownership with file backups',
      ar: 'ملكية كاملة لبياناتك مع نسخ احتياطي فوري',
    },
    description: {
      en: 'You maintain 100% complete ownership of your financial records. Export your entire transaction history, categories, accounts, and budgets to a standard JSON backup file at any time, or restore your records onto any new phone in seconds with zero data loss.',
      ar: 'أنت تملك بياناتك المالية بالكامل بنسبة 100%. يمكنك تصدير سجلاتك بالكامل إلى ملف نسخ احتياطي قياسي بصيغة JSON في أي وقت، أو استعادة كافة حساباتك ومعاملاتك على هاتف جديد في ثوانٍ معدودة دون فقدان أي بيانات.',
    },
    whereToFind: {
      en: 'Side Menu (☰) → "Backup & Restore" to access download, restore, and cloud backup options.',
      ar: 'القائمة الجانبية (☰) ← "النسخ الاحتياطي والاستعادة" للوصول لخيارات التنزيل والاسترجاع والحفظ.',
    },
    howToUse: {
      en: [
        'Open the side menu and select "Backup & Restore".',
        'Tap "Download Backup" to save a complete JSON copy of your data to your device storage or files app.',
        'To restore on another device, tap "Restore Backup" and select your previously saved JSON file.',
        'Confirm the restore prompt to instantly hydrate all your accounts, transactions, and settings.',
      ],
      ar: [
        'افتح القائمة الجانبية واختر "النسخ الاحتياطي والاستعادة".',
        'اضغط على "تنزيل نسخة احتياطية" لحفظ ملف JSON يحتوي على كامل بياناتك في ذاكرة هاتفك.',
        'لاستعادة بياناتك على جهاز جديد، اضغط على "استعادة نسخة احتياطية" واختر الملف المحفوظ.',
        'أكد عملية الاستعادة ليتم استرجاع كافة الحسابات والمعاملات والإعدادات في لمح البصر.',
      ],
    },
    proTip: {
      en: 'You can link your Google Drive in your User Profile to enable automated weekly or monthly cloud backups behind the scenes.',
      ar: 'يمكنك ربط حساب Google Drive من شاشة الملف الشخصي لتفعيل النسخ الاحتياطي التلقائي أسبوعياً أو شهرياً بدون أي تدخل يدوي.',
    },
  },
  {
    id: 'insights-analytics',
    icon: '📊',
    category: 'finance',
    title: {
      en: 'Visual Financial Insights & Cash Flow Analytics',
      ar: 'تحليلات الإنفاق والرسوم البيانية وتدفق الأموال',
    },
    subtitle: {
      en: 'Interactive charts and category spending trends',
      ar: 'رسوم تفاعلية ومخططات تحليلية للمصروفات',
    },
    description: {
      en: 'Gain deep understanding of where your money goes. The Insights dashboard features interactive visual category pie charts, income versus expense cash flow balances, daily spending distributions, and month-over-month trend comparisons.',
      ar: 'احصل على رؤية عميقة وواضحة لمسار أموالك ومصادر إنفاقك. توفر لك شاشة التحليلات رسوماً بيانية تفاعلية دائرية لتوزيع الفئات، ومقارنة بين الإيرادات والمصروفات، وتدفق السيولة النقدية ومقارنات شهرية دقيقة.',
    },
    whereToFind: {
      en: 'Bottom Navigation Bar → "Insights" Tab, or tap the Insights summary card on the Home screen.',
      ar: 'الشريط السفلي ← تبويب "التحليلات"، أو اضغط على بطاقة ملخص التحليلات في الشاشة الرئيسية.',
    },
    howToUse: {
      en: [
        'Tap the "Insights" tab in the bottom navigation bar.',
        'Tap on any category slice in the pie chart to view its exact total and percentage of total expenses.',
        'Use the month selector at the top to compare historical spending trends between different months.',
        'Scroll down to analyze the daily spending frequency and highest expense days of the month.',
      ],
      ar: [
        'اضغط على تبويب "التحليلات" في الشريط السفلي للتطبيق.',
        'المس أي جزء من الرسم الدائري لمعرفة إجمالي المبلغ المصروف ونسبته المئوية بدقة.',
        'استخدم منتقي الأشهر بالأعلى للمقارنة بين مصاريف الشهر الحالي والأشهر السابقة.',
        'مرر لأسفل لتحليل معدل الإنفاق اليومي ومعرفة الأيام الأكثر استهلاكاً للميزانية.',
      ],
    },
    proTip: {
      en: 'Private accounts are automatically excluded from the Insights totals, giving you clean analytics focused solely on your primary living expenses.',
      ar: 'الحسابات المعينة كـ "حساب خاص" تُستثنى تلقائياً من إحصائيات التحليلات لضمان دقة الرسوم وتركيزها على مصروفاتك الأساسية.',
    },
  },
  {
    id: 'search-filter',
    icon: '🔍',
    category: 'core',
    title: {
      en: 'Universal Transaction Search & Multi-Filters',
      ar: 'البحث الشامل والتصفية المتقدمة للمعاملات',
    },
    subtitle: {
      en: 'Find any transaction by note, category, or amount',
      ar: 'بحث سريع بالوصف أو الفئة أو المبلغ أو الحساب',
    },
    description: {
      en: 'Instantly locate any transaction from months or years ago. The universal search engine scans transaction descriptions, comments, categories, account names, and amounts simultaneously in both Arabic and English with fuzzy matching.',
      ar: 'اعثر على أي معاملة مسجلة في ثوانٍ حتى وإن كانت منذ سنوات. يبحث المحرك الشامل في أوصاف المعاملات، الملاحظات والتعليقات، أسماء الفئات، أسماء الحسابات والمبالغ في آنٍ واحد باللغتين العربية والإنجليزية.',
    },
    whereToFind: {
      en: 'Home Screen / Account Details / Shared Space → Tap the Search Icon (🔍) or Filter Funnel.',
      ar: 'الشاشة الرئيسية / تفاصيل الحساب / المساحات المشتركة ← اضغط على أيقونة البحث (🔍) أو قمع التصفية.',
    },
    howToUse: {
      en: [
        'Tap the Search Icon (🔍) in the top header of the Home screen or inside any account ledger.',
        'Type any keyword, note description, merchant name, or specific amount.',
        'Tap the Filter icon to narrow down transactions by date range, transaction type, or specific accounts.',
        'Tap any matching search result to view or edit its complete transaction details.',
      ],
      ar: [
        'اضغط على أيقونة البحث (🔍) في الشريط العلوي للشاشة الرئيسية أو داخل أي كشف حساب.',
        'اكتب أي كلمة أو وصف أو اسم متجر أو مبلغ تبحث عنه لتظهر النتائج فوراً.',
        'اضغط على أيقونة التصفية لتحديد نطاق زمني معين، أو نوع المعاملة، أو حساب محدد.',
        'المس أي نتيجة من نتائج البحث لعرض كامل تفاصيل المعاملة أو تعديلها.',
      ],
    },
    proTip: {
      en: 'You can type partial numbers (e.g. "50") to quickly filter all transactions matching that specific amount or note.',
      ar: 'يمكنك كتابة جزء من الرقم (مثل "50") لتصفية كافة المعاملات التي يتطابق مبلغها أو رقمها فورياً.',
    },
  },
  {
    id: 'custom-categories',
    icon: '🏷️',
    category: 'customization',
    title: {
      en: 'Custom Categories & Visual Arrangement',
      ar: 'تخصيص الفئات وترتيبها البصري بالسحب',
    },
    subtitle: {
      en: 'Create custom icons and reorder categories',
      ar: 'إنشاء أيقونات مخصصة وترتيب الفئات حسب الأولوية',
    },
    description: {
      en: 'Personalize your financial tracking to match your unique lifestyle. Add custom expense and income categories with rich emojis, custom budget limits, and drag-and-drop custom ordering that syncs across transaction keypads and directory lists.',
      ar: 'خصّص نظام إدارة أموالك ليتماشى مع أسلوب حياتك الفريد. أضف فئات مصروفات وإيرادات مخصصة مع أيقونات إيموجي معبرة، وحدد ميزانيات مستقلة، ورتّب الفئات بالسحب والإفلات لتنعكس تلقائياً في شريط إضافة المعاملات.',
    },
    whereToFind: {
      en: 'Budget Tab → Tap "Categories & Budgets" directory header, or tap "+ Add Category".',
      ar: 'تبويب الميزانية ← اضغط على عنوان دليل "الفئات والميزانيات"، أو اضغط على "+ إضافة فئة".',
    },
    howToUse: {
      en: [
        'Navigate to the Budget tab and tap "+ Add Category" at the top or bottom of the categories list.',
        'Choose whether the category represents Expense or Income, enter a name, and select an emoji icon.',
        'Tap "Save Category" to make it immediately available across all transaction screens.',
        'To reorder, open the Categories directory and drag items to prioritize your most frequent spending.',
      ],
      ar: [
        'انتقل إلى تبويب الميزانية واضغط على "+ إضافة فئة" أعلى أو أسفل قائمة الفئات.',
        'اختر نوع الفئة (مصروف أو دخل)، واكتب اسماً واضحاً، ثم اختر أيقونة إيموجي مناسبة.',
        'اضغط على "حفظ الفئة" لتصبح متاحة فوراً في كافة شاشات إضافة وتسجيل المعاملات.',
        'لإعادة الترتيب، افتح دليل الفئات واسحب الفئات للأعلى لتضع مصروفاتك الأكثر تكراراً في البداية.',
      ],
    },
    proTip: {
      en: 'Your customized category order is automatically respected in the transaction keypad sticky category bar for rapid single-tap selection.',
      ar: 'ترتيبك المخصص للفئات ينعكس تلقائياً في شريط الفئات الثابت فوق لوحة الأرقام لسرعة الاختيار بلمسة واحدة.',
    },
  },
  {
    id: 'bill-split',
    icon: '🧾',
    category: 'finance',
    title: {
      en: 'Group Bill Split & Receipt Sharing',
      ar: 'لمّ الحساب وتقسيم الفواتير',
    },
    subtitle: {
      en: 'Split group tabs with taxes, checks & image cards',
      ar: 'قسّم فاتورة الشلة بالضريبة والمطابقة وصور جاهزة للمشاركة',
    },
    description: {
      en: 'Manage restaurant meals, group outings, and shared orders effortlessly. Enter items with unit quantities or paste receipt text directly, configure flexible service/tax/delivery/discount rules with per-person exemptions, check your total against the printed bill, mark who paid, share dark or light receipt cards per person, and record your payment as a linked expense transaction.',
      ar: 'نظّم حسابات المطاعم والخروجات والطلبات المشتركة بكل سهولة. أضف الأصناف والكميات أو الصق نص الفاتورة، اضبط الخدمة والضريبة والتوصيل والخصم مع إعفاء أو تثبيت مبلغ لأشخاص محددين، طابق الإجمالي المكتوب، علّم من دفع، شارك صور فاتورة داكنة أو فاتحة لكل شخص، وسجّل ما دفعته كمعاملة مرتبطة يمكنك الرجوع إليها في أي وقت.',
    },
    whereToFind: {
      en: 'Home / Insights → Tap the + Button and choose "Split Bill".',
      ar: 'الرئيسية / التحليلات ← اضغط على زر (+) بالأسفل واختر «تقسيم فاتورة».',
    },
    howToUse: {
      en: [
        'Add people by name, by 16-digit solv number with live photo cards, or from saved friend groups.',
        'Add items quickly, paste receipt text, or snap a receipt photo with AI, then pick how each dish splits.',
        'Add service, tax, delivery, or discounts and enter the written receipt total so solv verifies every cent.',
        'Share a live link or Dark/Light receipt images, and tap Done to record your expense.',
      ],
      ar: [
        'أضف الأشخاص بالاسم أو برقم الـ 16 خانة مع اقتراحات حية بالصورة والاسم أو من المجموعات المحفوظة.',
        'أضف الأصناف بسرعة أو الصق نص الفاتورة أو صوّر الريسيت بالذكاء الاصطناعي، ثم حدد طريقة تقسيم كل صنف.',
        'أضف الخدمة والضريبة والتوصيل والخصم واكتب الإجمالي المطبوع للتأكد من عدم وجود أي فرق.',
        'شارك رابطاً حياً أو صور فاتورة داكنة أو فاتحة، ثم اضغط تم لتسجيل المصروف.',
      ],
    },
    proTip: {
      en: 'You can reopen any saved Bill Split directly from its transaction details or edit screen whenever someone pays later.',
      ar: 'تقدر تفتح صفحة أي حساب مقسّم تاني مباشرة من شاشة تفاصيل أو تعديل المعاملة لو حد دفع لاحقاً أو حبيت تعدل حاجة.',
    },
  },
  {
    id: 'smart-camera-scanner',
    icon: '📷',
    category: 'finance',
    title: {
      en: 'Smart Camera & Barcode Product Memory',
      ar: 'الكاميرا الذكية وحفظ المنتجات بالباركود',
    },
    subtitle: {
      en: 'Snap products, tickets, or barcodes for instant transactions',
      ar: 'صوّر أي منتج أو تذكرة أو امسح الباركود لتسجيل المعاملة فوراً',
    },
    description: {
      en: 'Open Smart Camera from the + menu to photograph any item, bus ticket, or device — or point at a barcode or QR code. AI recognizes the item and suggested price, saves it permanently to your device and catalog, and fills it instantly next time even offline.',
      ar: 'افتح الكاميرا الذكية من قائمة (+) لتصوير أي منتج أو تذكرة أو جهاز — أو توجيه الكاميرا لأي باركود أو QR. يتعرف الذكاء الاصطناعي على الاسم والسعر المقترح ويحفظه بشكل دائم لملء بياناته فوراً في المرات القادمة حتى بدون إنترنت.',
    },
    whereToFind: {
      en: 'Home / Insights → Tap the + Button → Choose "Add by Camera".',
      ar: 'الرئيسية / التحليلات ← اضغط على زر (+) ← اختر «إضافة بالكاميرا».',
    },
    howToUse: {
      en: [
        'Tap the + button on Home and select Add by Camera.',
        'Use the floating Flash pill in low light to switch between Flash Off, Continuous Torch, and On Capture.',
        'Point at a QR or barcode and tap Use Code, or tap the shutter button to photograph one or multiple products together.',
        'Enable Multi-Item Basket mode to scan or snap multiple products one after another, review every price and quantity, then confirm to sum them into the amount and itemized description.',
        'Review the prefilled name, category, and price in the transaction window and tap Save.',
        'If the price changed from last time, choose whether to update the saved price or keep it one-time.',
      ],
      ar: [
        'اضغط على زر (+) في الشاشة الرئيسية واختر «إضافة بالكاميرا».',
        'استخدم زر الفلاش العائم في الإضاءة الضعيفة للتبديل بين مغلق، كشاف مستمر، وعند التصوير.',
        'وجّه الكاميرا نحو باركود أو QR واضغط «استخدام الكود»، أو اضغط زر التصوير لالتقاط صورة منتج واحد أو عدة منتجات معاً.',
        'فعّل وضع «سلة متعددة المنتجات» لمسح أو تصوير أكثر من منتج تباعاً، ثم راجع سعر وكمية كل صنف واضغط اعتماد لجمعهم تلقائياً في المبلغ وكتابة التفصيل في الوصف.',
        'راجع الاسم والتصنيف والسعر الجاهز في شاشة المعاملة ثم اضغط حفظ.',
        'عند اختلاف السعر عن المحفوظ سابقاً، اختر تحديث السعر المحفوظ أو اعتباره سعراً خاصاً لهذه المرة فقط.',
      ],
    },
    proTip: {
      en: 'Even if you are offline when snapping a new item, you can queue the photo to be analyzed automatically once internet returns or enter it manually right away.',
      ar: 'حتى لو كنت بدون إنترنت عند تصوير منتج جديد، يمكنك تعليق الصورة ليحللها الذكاء الاصطناعي تلقائياً فور عودة الاتصال أو إدخالها يدوياً في الحال.',
    },
  },
  {
    id: 'device-messages-inbox',
    icon: '💬',
    category: 'finance',
    title: {
      en: 'Device Messages Inbox & AI Approval Strip',
      ar: 'صندوق رسائل الجهاز وشريط الموافقة الذكي',
    },
    subtitle: {
      en: 'Turn bank & wallet SMS into ready-to-approve transactions',
      ar: 'حوّل رسائل البنوك والمحافظ إلى معاملات جاهزة للموافقة بضغطة',
    },
    description: {
      en: 'Keep track of bank, card, and wallet messages in a dedicated two-tab inbox. Pick which senders or domains solv should watch so new financial messages are analyzed by AI (automatically ignoring verification codes and ads) and shown in a floating top strip to accept or reject.',
      ar: 'تابع رسائل البنوك والبطاقات والمحافظ في صندوق مخصص مقسم لتبويبين. حدد المرسلين أو الدومينات المعتمدة ليقوم الذكاء الاصطناعي بتحليل الرسائل المالية تلقائياً (مع تجاهل أكواد التحقق والإعلانات) وعرضها في شريط عائم أعلى الشاشة للقبول أو الرفض.',
    },
    whereToFind: {
      en: 'Home Screen → Tap the Messages Icon in the top header beside Reset.',
      ar: 'الشاشة الرئيسية ← اضغط على أيقونة الرسائل في الشريط العلوي بجانب زر إعادة الضبط.',
    },
    howToUse: {
      en: [
        'Open Device Messages from the top header and connect automatic forwarding, import recent SMS, or paste copied messages.',
        'In the Device Messages tab, tap Watch Sender on your bank or wallet senders.',
        'When new transactions are detected, swipe through the floating top strip and tap Accept to open the prefilled transaction form.',
      ],
      ar: [
        'افتح صندوق رسائل الجهاز من الهيدر العلوي واربط الاستقبال التلقائي أو استورد رسائل آخر 30 يوم أو الصق الرسائل المنسوخة.',
        'من تبويب «رسائل الجهاز» اضغط «اعتماد المرسل» أمام رسائل بنوكك أو محافظك.',
        'عند رصد معاملات جديدة، اسحب بين الكروت في الشريط العائم بالأعلى واضغط قبول لفتح شاشة المعاملة جاهزة بالبيانات.',
      ],
    },
    proTip: {
      en: 'You can also create a transaction directly from any message in your inbox at any time — even while offline.',
      ar: 'يمكنك أيضاً الضغط على «عمل معاملة مباشرة» أمام أي رسالة داخل الصندوق في أي وقت حتى بدون اتصال بالإنترنت.',
    },
  },
];
