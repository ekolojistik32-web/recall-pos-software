import { AnimatePresence, motion } from "framer-motion";
import { FormEvent, ReactNode, RefObject, memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import JsBarcode from "jsbarcode";

type ProductColor = "amber" | "blue" | "emerald" | "orange" | "violet";
type ProductUnit = "Adet" | "Metre";
type PaymentMethod = "Nakit" | "Banka Karti" | "Kredi Karti" | "EFT/Havale" | "QR Odeme" | "Yemek Karti" | "Veresiye";
type UserRole = "Yonetici" | "Kasiyer";

type PaymentMeta = {
  bankName: string;
  posDevice: string;
  installment: number;
  posSlipNo: string;
  approvalCode: string;
  maskedPan: string;
};

type Product = {
  id: string;
  name: string;
  barcode: string;
  category: string;
  brand: string;
  price: number;
  stock: number;
  minStock: number;
  isMetered: boolean;
  unit: ProductUnit;
  color: ProductColor;
  imageUrl: string;
  hidden?: boolean;
  openPrice?: boolean;
};

type DailyBackup = {
  id: string;
  date: string;
  createdAt: string;
  payload: {
    products: Product[];
    sales: SaleRecord[];
    customers: Customer[];
    collections: CollectionRecord[];
    parkedCarts: ParkedCart[];
    barcodeDb: Record<string, BarcodeDbEntry>;
    shiftHistory: ShiftRecord[];
    voidLogs: VoidLog[];
    barcodeApiSettings: BarcodeApiSettings;
    missingBarcodes: string[];
  };
};

type StockBackupPayload = {
  version: number;
  exportedAt: string;
  products: Product[];
  barcodeDb?: Record<string, BarcodeDbEntry>;
};

type CartItem = {
  productId: string;
  quantity: number;
};

type SaleLine = {
  productId: string;
  name: string;
  barcode: string;
  unitPrice: number;
  quantity: number;
  unit: ProductUnit;
  lineTotal: number;
};

type SaleRecord = {
  id: string;
  receiptNo: string;
  createdAt: string;
  subtotal: number;
  discountRate: number;
  discountAmount: number;
  total: number;
  itemCount: number;
  paymentMethod: PaymentMethod;
  paymentMeta?: PaymentMeta;
  lines: SaleLine[];
  customerId?: string;
  customerName?: string;
  dueDate?: string;
  voidedAt?: string;
  voidReason?: string;
  voidedBy?: string;
};

type PosUser = {
  id: string;
  name: string;
  role: UserRole;
  discountLimit: number;
};

type ShiftState = {
  isOpen: boolean;
  sessionId?: string;
  openedAt?: string;
  openedBy?: string;
  openingCash?: number;
};

type ShiftRecord = {
  id: string;
  openedAt: string;
  openedBy: string;
  openingCash: number;
  closedAt: string;
  closedBy: string;
  closingCash: number;
  expectedCash: number;
  difference: number;
};

type VoidLog = {
  id: string;
  saleId: string;
  receiptNo: string;
  createdAt: string;
  reason: string;
  total: number;
  paymentMethod: PaymentMethod;
  customerName?: string;
  voidedBy: string;
};

type Customer = {
  id: string;
  name: string;
  phone: string;
  riskLimit: number;
  balance: number;
  defaultDueDays: number;
};

type CollectionRecord = {
  id: string;
  customerId: string;
  customerName: string;
  amount: number;
  paymentMethod: Exclude<PaymentMethod, "Veresiye">;
  paymentMeta?: PaymentMeta;
  note: string;
  createdAt: string;
};

type ParkedCart = {
  id: string;
  label: string;
  createdAt: string;
  cart: CartItem[];
  paymentMethod: PaymentMethod;
  paymentMeta?: PaymentMeta;
  selectedCustomerId: string;
  dueDate: string;
  discountRate: number;
};

type BarcodeDbEntry = {
  name: string;
  brand: string;
  category: string;
  imageUrl: string;
};

type BarcodeApiProvider = "auto" | "openfoodfacts" | "upcitemdb" | "barcodelookup" | "goupc";

type BarcodeApiSettings = {
  provider: BarcodeApiProvider;
  upcItemDbApiKey: string;
  barcodeLookupApiKey: string;
  goUpcApiKey: string;
  deepSearch: boolean;
  timeoutMs: number;
};

type BarcodeLookupResult = {
  source: string;
  barcode: string;
  entry: BarcodeDbEntry;
};

type ProductForm = {
  name: string;
  barcode: string;
  category: string;
  brand: string;
  price: string;
  stock: string;
  minStock: string;
  isMetered: boolean;
  unit: ProductUnit;
  color: ProductColor;
  imageUrl: string;
};

type CustomerForm = {
  name: string;
  phone: string;
  riskLimit: string;
  defaultDueDays: string;
};

type PrinterSettings = {
  model: string;
  storeName: string;
  logoUrl: string;
  footerNote: string;
  receiptCopies: number;
  receiptFontSize: number;
  labelFontSize: number;
};

type CartLine = CartItem & { product: Product; total: number };

const PRODUCTS_KEY = "hirdavat.pos.products.v4";
const SALES_KEY = "hirdavat.pos.sales.v4";
const CART_KEY = "hirdavat.pos.cart.v4";
const BARCODE_DB_KEY = "hirdavat.pos.barcode.db.v2";
const CUSTOMERS_KEY = "hirdavat.pos.customers.v1";
const COLLECTIONS_KEY = "hirdavat.pos.collections.v1";
const PRINTER_KEY = "hirdavat.pos.printer.v2";
const PARKED_CARTS_KEY = "hirdavat.pos.parked.v1";
const USERS_KEY = "hirdavat.pos.users.v1";
const ACTIVE_USER_KEY = "hirdavat.pos.active-user.v1";
const SHIFT_STATE_KEY = "hirdavat.pos.shift.state.v1";
const SHIFT_HISTORY_KEY = "hirdavat.pos.shift.history.v1";
const VOID_LOGS_KEY = "hirdavat.pos.void.logs.v1";
const DAILY_BACKUPS_KEY = "hirdavat.pos.backups.v1";
const BARCODE_API_SETTINGS_KEY = "hirdavat.pos.barcode.api.settings.v1";
const MISSING_BARCODES_KEY = "hirdavat.pos.barcode.missing.v1";

const COMPANY_NAME = "-KOKUCULAR HIRDAVAT&NALBURIYE-";
const defaultImage = "https://placehold.co/600x400/111827/e2e8f0?text=Nalburiye";
const csvTemplateBarcodeDb = "barcode,name,brand,category,imageUrl\n8693000000114,Darbeli Matkap 810W,Aksa,Elektrikli El Aletleri,https://images.unsplash.com/photo-1572981779307-38b8cabb2407?auto=format&fit=crop&w=600&q=80\n";

const colorMap: Record<ProductColor, string> = {
  amber: "from-amber-500 to-amber-600",
  blue: "from-blue-500 to-blue-600",
  emerald: "from-emerald-500 to-emerald-600",
  orange: "from-orange-500 to-orange-600",
  violet: "from-violet-500 to-violet-600",
};

const paymentMethodOptions: PaymentMethod[] = ["Nakit", "Banka Karti", "Kredi Karti", "EFT/Havale", "QR Odeme", "Yemek Karti", "Veresiye"];
const collectionMethodOptions: Exclude<PaymentMethod, "Veresiye">[] = ["Nakit", "Banka Karti", "Kredi Karti", "EFT/Havale", "QR Odeme", "Yemek Karti"];
const MIN_BARCODE_LENGTH = 3;
const SCANNER_IDLE_FLUSH_MS = 420;
const INPUT_AUTO_PROCESS_MS = 650;
const INPUT_AUTO_PROCESS_MIN_LENGTH = 8;
const defaultBarcodeApiSettings: BarcodeApiSettings = {
  provider: "auto",
  upcItemDbApiKey: "",
  barcodeLookupApiKey: "",
  goUpcApiKey: "",
  deepSearch: true,
  timeoutMs: 4200,
};
const bankOptions = [
  "Ziraat Bankasi",
  "Halkbank",
  "VakıfBank",
  "Is Bankasi",
  "Garanti BBVA",
  "Akbank",
  "Yapi Kredi",
  "QNB",
  "DenizBank",
  "TEB",
  "ING",
  "Kuveyt Turk",
  "Turkiye Finans",
  "Albaraka",
  "Diger",
];
const posDeviceOptions = ["Ana POS", "Yedek POS", "Sanal POS", "Mobil POS", "Yazarkasa POS"];

const money = (value: number) =>
  new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 2,
  }).format(value);

const nowId = () => `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const receiptNo = () => `FY-${Date.now().toString().slice(-8)}`;
const fmtQty = (value: number, unit: ProductUnit) => `${Number(value.toFixed(3)).toString().replace(".", ",")} ${unit}`;
const todayStamp = () => new Date().toISOString().slice(0, 10);

const normalizeStoreName = (value: string) => {
  const cleaned = String(value ?? "").trim();
  if (!cleaned) return COMPANY_NAME;
  return cleaned.replace(/HIDAVAT/gi, "HIRDAVAT");
};

const ean13CheckDigit = (base12: string) => {
  const digits = base12
    .slice(0, 12)
    .split("")
    .map((char) => Number(char));
  if (digits.length !== 12 || digits.some((digit) => Number.isNaN(digit))) return 0;
  const sum = digits.reduce((acc, digit, index) => acc + digit * (index % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
};

const buildInternalEan13 = () => {
  const nowPart = Date.now().toString().slice(-8);
  const randomPart = Math.floor(Math.random() * 100)
    .toString()
    .padStart(2, "0");
  const base12 = `29${nowPart}${randomPart}`;
  return `${base12}${ean13CheckDigit(base12)}`;
};

const createOpenPriceProduct = (price: number, label?: string): Product => ({
  id: nowId(),
  name: label?.trim() || "Barkodsuz Urun",
  barcode: `MANUAL-${Date.now()}`,
  category: "Acik Satis",
  brand: "Manuel",
  price: Number(price.toFixed(2)),
  stock: 999999,
  minStock: 0,
  isMetered: false,
  unit: "Adet",
  color: "violet",
  imageUrl: defaultImage,
  hidden: true,
  openPrice: true,
});
const normalizeBarcode = (value: string) => {
  const raw = String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim();
  if (!raw) return "";

  // Common scanner symbology prefixes from HID readers (GS1/Code128 etc.).
  const withoutPrefix = raw
    .replace(/^\](C1|E0|e0|Q3|A0|d2)/, "")
    .replace(/^(EAN[-\s]?13|EAN[-\s]?8|UPC[-\s]?A|UPC[-\s]?E|CODE[-\s]?128|CODE[-\s]?39|BARCODE)\s*[:\-]?\s*/i, "")
    .trim();

  // GS1 payloads often include AI 01 (GTIN-14): extract it first when present.
  const ai01Match = withoutPrefix.match(/(?:^|\D)01(\d{14})(?:\D|$)/);
  if (ai01Match?.[1]) return ai01Match[1];

  const digitBlocks = withoutPrefix.match(/\d{8,14}/g);
  if (digitBlocks?.length) {
    return digitBlocks.sort((a, b) => b.length - a.length)[0];
  }

  return withoutPrefix.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
};

const barcodeCandidates = (value: string) => {
  const normalized = normalizeBarcode(value);
  if (!normalized) return [] as string[];
  const set = new Set<string>([normalized]);
  // Common GTIN width conversions between EAN/UPC scanner outputs.
  if (/^\d{14}$/.test(normalized)) {
    set.add(normalized.slice(1));
    if (normalized.startsWith("00")) set.add(normalized.slice(2));
  }
  if (/^\d{12}$/.test(normalized)) set.add(`0${normalized}`);
  if (/^0\d{12}$/.test(normalized)) set.add(normalized.slice(1));
  return Array.from(set);
};
const normalizePaymentMethod = (value: unknown): PaymentMethod => {
  const raw = String(value ?? "").trim().toLocaleLowerCase("tr");
  if (raw === "nakit") return "Nakit";
  if (raw === "kart" || raw === "banka karti" || raw === "banka kartı" || raw === "debit") return "Banka Karti";
  if (raw === "kredi karti" || raw === "kredi kartı" || raw === "credit") return "Kredi Karti";
  if (raw === "eft" || raw === "havale" || raw === "eft/havale") return "EFT/Havale";
  if (raw === "qr" || raw === "qr odeme" || raw === "qr ödeme") return "QR Odeme";
  if (raw === "yemek karti" || raw === "yemek kartı") return "Yemek Karti";
  if (raw === "veresiye") return "Veresiye";
  return "Nakit";
};
const addDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};

const defaultProducts: Product[] = [
  {
    id: nowId(),
    name: "Darbeli Matkap 810W",
    barcode: "8693000000114",
    category: "Elektrikli El Aletleri",
    brand: "Aksa",
    price: 2899,
    stock: 12,
    minStock: 3,
    isMetered: false,
    unit: "Adet",
    color: "blue",
    imageUrl: "https://images.unsplash.com/photo-1572981779307-38b8cabb2407?auto=format&fit=crop&w=600&q=80",
  },
  {
    id: nowId(),
    name: "Kablo NYM 3x2.5",
    barcode: "8693000000213",
    category: "Elektrik",
    brand: "Voltmax",
    price: 44,
    stock: 250,
    minStock: 25,
    isMetered: true,
    unit: "Metre",
    color: "emerald",
    imageUrl: "https://images.unsplash.com/photo-1597423493784-e1523f26f6f8?auto=format&fit=crop&w=600&q=80",
  },
  {
    id: nowId(),
    name: "Cati Vidasi 5.5x50 (100 Adet)",
    barcode: "8693000000138",
    category: "Baglanti Elemanlari",
    brand: "DemirPro",
    price: 249,
    stock: 145,
    minStock: 20,
    isMetered: false,
    unit: "Adet",
    color: "orange",
    imageUrl: "https://images.unsplash.com/photo-1586864387967-d02ef85d93e8?auto=format&fit=crop&w=600&q=80",
  },
];

const defaultCustomers: Customer[] = [
  { id: nowId(), name: "Usta Ahmet Insaat", phone: "05320000001", riskLimit: 30000, balance: 0, defaultDueDays: 30 },
  { id: nowId(), name: "Kaya Tesisat", phone: "05320000002", riskLimit: 15000, balance: 0, defaultDueDays: 21 },
];

const defaultUsers: PosUser[] = [
  { id: nowId(), name: "Yonetici", role: "Yonetici", discountLimit: 50 },
  { id: nowId(), name: "Kasiyer-1", role: "Kasiyer", discountLimit: 10 },
];

const defaultShiftState: ShiftState = {
  isOpen: false,
};

const defaultBarcodeDb: Record<string, BarcodeDbEntry> = {
  "8693000000114": {
    name: "Darbeli Matkap 810W",
    brand: "Aksa",
    category: "Elektrikli El Aletleri",
    imageUrl: "https://images.unsplash.com/photo-1572981779307-38b8cabb2407?auto=format&fit=crop&w=600&q=80",
  },
  "8693000000213": {
    name: "Kablo NYM 3x2.5",
    brand: "Voltmax",
    category: "Elektrik",
    imageUrl: "https://images.unsplash.com/photo-1597423493784-e1523f26f6f8?auto=format&fit=crop&w=600&q=80",
  },
};

const defaultPrinter: PrinterSettings = {
  model: "Possify FY200E",
  storeName: COMPANY_NAME,
  logoUrl: "",
  footerNote: "Tesekkur ederiz",
  receiptCopies: 1,
  receiptFontSize: 14,
  labelFontSize: 16,
};

const normalizePrinter = (raw: Partial<PrinterSettings> | null | undefined): PrinterSettings => ({
  model: String(raw?.model ?? defaultPrinter.model),
  storeName: normalizeStoreName(String(raw?.storeName ?? defaultPrinter.storeName)),
  logoUrl: String(raw?.logoUrl ?? defaultPrinter.logoUrl),
  footerNote: String(raw?.footerNote ?? defaultPrinter.footerNote),
  receiptCopies: Math.max(1, Math.min(3, Number(raw?.receiptCopies) || defaultPrinter.receiptCopies)),
  receiptFontSize: Math.max(12, Math.min(20, Number(raw?.receiptFontSize) || defaultPrinter.receiptFontSize)),
  labelFontSize: Math.max(14, Math.min(24, Number(raw?.labelFontSize) || defaultPrinter.labelFontSize)),
});

const defaultProductForm: ProductForm = {
  name: "",
  barcode: "",
  category: "",
  brand: "",
  price: "",
  stock: "",
  minStock: "10",
  isMetered: false,
  unit: "Adet",
  color: "amber",
  imageUrl: "",
};

const defaultCustomerForm: CustomerForm = { name: "", phone: "", riskLimit: "10000", defaultDueDays: "30" };

const defaultPaymentMeta: PaymentMeta = {
  bankName: "",
  posDevice: "",
  installment: 1,
  posSlipNo: "",
  approvalCode: "",
  maskedPan: "",
};

const paymentMethodNeedsBankMeta = (method: PaymentMethod) =>
  method === "Banka Karti" || method === "Kredi Karti" || method === "EFT/Havale" || method === "QR Odeme" || method === "Yemek Karti";
const paymentMethodNeedsSlip = (method: PaymentMethod) => method === "Banka Karti" || method === "Kredi Karti";

const normalizePaymentMeta = (raw: unknown): PaymentMeta => {
  const item = (raw ?? {}) as Partial<PaymentMeta>;
  return {
    bankName: String(item.bankName ?? "").trim(),
    posDevice: String(item.posDevice ?? "").trim(),
    installment: Math.max(1, Math.min(12, Number(item.installment) || 1)),
    posSlipNo: String(item.posSlipNo ?? "").replace(/\D/g, "").trim(),
    approvalCode: String(item.approvalCode ?? "").trim(),
    maskedPan: String(item.maskedPan ?? "").replace(/\D/g, "").slice(-4),
  };
};

function safeParse<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function normalizeProducts(raw: unknown): Product[] {
  if (!Array.isArray(raw)) return defaultProducts;
  return raw
    .map((item) => item as Partial<Product>)
    .filter((item) => item && item.id && item.name && item.barcode)
    .map((item) => ({
      id: String(item.id),
      name: String(item.name),
      barcode: normalizeBarcode(String(item.barcode)),
      category: String(item.category ?? "Genel Nalburiye"),
      brand: String(item.brand ?? "Genel Marka"),
      price: Number(item.price ?? 0),
      stock: Number(item.stock ?? 0),
      minStock: Number(item.minStock ?? 10),
      isMetered: Boolean(item.isMetered),
      unit: item.unit === "Metre" ? "Metre" : "Adet",
      color: (["amber", "blue", "emerald", "orange", "violet"] as ProductColor[]).includes(item.color as ProductColor)
        ? (item.color as ProductColor)
        : "amber",
      imageUrl: String(item.imageUrl ?? defaultImage),
      hidden: Boolean(item.hidden),
      openPrice: Boolean(item.openPrice),
    }));
}

function normalizeSales(raw: unknown): SaleRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => item as Partial<SaleRecord>)
    .filter((item) => item && item.id && item.receiptNo && Array.isArray(item.lines))
    .map((item) => {
      const subtotal = Number(item.subtotal ?? item.total ?? 0);
      const discountRate = Number(item.discountRate ?? 0);
      const discountAmount = Number(item.discountAmount ?? 0);
      const total = Number(item.total ?? subtotal);
      return {
        id: String(item.id),
        receiptNo: String(item.receiptNo),
        createdAt: String(item.createdAt ?? new Date().toISOString()),
        subtotal,
        discountRate,
        discountAmount,
        total,
        itemCount: Number(item.itemCount ?? 0),
        paymentMethod: normalizePaymentMethod(item.paymentMethod),
        paymentMeta: item.paymentMeta ? normalizePaymentMeta(item.paymentMeta) : undefined,
        lines: (item.lines ?? []).map((line) => ({
          productId: String(line.productId),
          name: String(line.name),
          barcode: String(line.barcode),
          unitPrice: Number(line.unitPrice ?? 0),
          quantity: Number(line.quantity ?? 0),
          unit: line.unit === "Metre" ? "Metre" : "Adet",
          lineTotal: Number(line.lineTotal ?? 0),
        })),
        customerId: item.customerId ? String(item.customerId) : undefined,
        customerName: item.customerName ? String(item.customerName) : undefined,
        dueDate: item.dueDate ? String(item.dueDate) : undefined,
        voidedAt: item.voidedAt ? String(item.voidedAt) : undefined,
        voidReason: item.voidReason ? String(item.voidReason) : undefined,
        voidedBy: item.voidedBy ? String(item.voidedBy) : undefined,
      };
    });
}

function normalizeCollectionRecords(raw: unknown): CollectionRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => item as Partial<CollectionRecord>)
    .filter((item) => item && item.id && item.customerId)
    .map((item) => ({
      id: String(item.id),
      customerId: String(item.customerId),
      customerName: String(item.customerName ?? "Cari"),
      amount: Number(item.amount ?? 0),
      paymentMethod: normalizePaymentMethod(item.paymentMethod) as Exclude<PaymentMethod, "Veresiye">,
      paymentMeta: item.paymentMeta ? normalizePaymentMeta(item.paymentMeta) : undefined,
      note: String(item.note ?? ""),
      createdAt: String(item.createdAt ?? new Date().toISOString()),
    }));
}

function normalizeParkedCarts(raw: unknown): ParkedCart[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => item as Partial<ParkedCart>)
    .filter((item) => item && item.id && Array.isArray(item.cart))
    .map((item) => ({
      id: String(item.id),
      label: String(item.label ?? "Aski Fisi"),
      createdAt: String(item.createdAt ?? new Date().toISOString()),
      cart: (item.cart ?? [])
        .map((line) => ({ productId: String(line.productId), quantity: Number(line.quantity ?? 0) }))
        .filter((line) => line.productId && Number.isFinite(line.quantity) && line.quantity > 0),
      paymentMethod: normalizePaymentMethod(item.paymentMethod),
      paymentMeta: item.paymentMeta ? normalizePaymentMeta(item.paymentMeta) : undefined,
      selectedCustomerId: String(item.selectedCustomerId ?? ""),
      dueDate: String(item.dueDate ?? addDays(30)),
      discountRate: Number(item.discountRate ?? 0),
    }));
}

function normalizeUsers(raw: unknown): PosUser[] {
  if (!Array.isArray(raw)) return defaultUsers;
  const users = raw
    .map((item) => item as Partial<PosUser>)
    .filter((item) => item && item.id && item.name)
    .map((item) => ({
      id: String(item.id),
      name: String(item.name),
      role: (item.role === "Yonetici" ? "Yonetici" : "Kasiyer") as UserRole,
      discountLimit: Math.max(0, Math.min(50, Number(item.discountLimit ?? (item.role === "Yonetici" ? 50 : 10)))),
    }));
  return users.length ? users : defaultUsers;
}

function normalizeShiftState(raw: unknown): ShiftState {
  if (!raw || typeof raw !== "object") return defaultShiftState;
  const item = raw as Partial<ShiftState>;
  return {
    isOpen: Boolean(item.isOpen),
    sessionId: item.sessionId ? String(item.sessionId) : undefined,
    openedAt: item.openedAt ? String(item.openedAt) : undefined,
    openedBy: item.openedBy ? String(item.openedBy) : undefined,
    openingCash: Number.isFinite(Number(item.openingCash)) ? Number(item.openingCash) : undefined,
  };
}

function normalizeShiftHistory(raw: unknown): ShiftRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => item as Partial<ShiftRecord>)
    .filter((item) => item && item.id && item.openedAt && item.closedAt)
    .map((item) => ({
      id: String(item.id),
      openedAt: String(item.openedAt),
      openedBy: String(item.openedBy ?? "Bilinmiyor"),
      openingCash: Number(item.openingCash ?? 0),
      closedAt: String(item.closedAt),
      closedBy: String(item.closedBy ?? "Bilinmiyor"),
      closingCash: Number(item.closingCash ?? 0),
      expectedCash: Number(item.expectedCash ?? 0),
      difference: Number(item.difference ?? 0),
    }));
}

function normalizeVoidLogs(raw: unknown): VoidLog[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => item as Partial<VoidLog>)
    .filter((item) => item && item.id && item.saleId && item.receiptNo)
    .map((item) => ({
      id: String(item.id),
      saleId: String(item.saleId),
      receiptNo: String(item.receiptNo),
      createdAt: String(item.createdAt ?? new Date().toISOString()),
      reason: String(item.reason ?? "Sebep girilmedi"),
      total: Number(item.total ?? 0),
      paymentMethod: normalizePaymentMethod(item.paymentMethod),
      customerName: item.customerName ? String(item.customerName) : undefined,
      voidedBy: String(item.voidedBy ?? "Bilinmiyor"),
    }));
}

function normalizeBarcodeApiSettings(raw: unknown): BarcodeApiSettings {
  if (!raw || typeof raw !== "object") return defaultBarcodeApiSettings;
  const item = raw as Partial<BarcodeApiSettings>;
  const provider = (["auto", "openfoodfacts", "upcitemdb", "barcodelookup", "goupc"] as BarcodeApiProvider[]).includes(item.provider as BarcodeApiProvider)
    ? (item.provider as BarcodeApiProvider)
    : "auto";
  return {
    provider,
    upcItemDbApiKey: String(item.upcItemDbApiKey ?? "").trim(),
    barcodeLookupApiKey: String(item.barcodeLookupApiKey ?? "").trim(),
    goUpcApiKey: String(item.goUpcApiKey ?? "").trim(),
    deepSearch: item.deepSearch === undefined ? true : Boolean(item.deepSearch),
    timeoutMs: Math.max(2000, Math.min(10000, Number(item.timeoutMs) || defaultBarcodeApiSettings.timeoutMs)),
  };
}

function splitCsvLine(line: string) {
  const out: string[] = [];
  let token = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        token += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (char === "," && !quoted) {
      out.push(token.trim());
      token = "";
      continue;
    }
    token += char;
  }
  out.push(token.trim());
  return out;
}

function parseBarcodeDbCsv(text: string) {
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!rows.length) return { entries: {} as Record<string, BarcodeDbEntry>, count: 0 };

  const header = splitCsvLine(rows[0]).map((item) => item.toLocaleLowerCase("tr").replace(/\s+/g, ""));
  const indexOf = (...names: string[]) => names.map((name) => header.indexOf(name)).find((index) => index >= 0) ?? -1;

  const barcodeIndex = indexOf("barcode", "barkod");
  const nameIndex = indexOf("name", "urunadi", "urun", "ürünadi", "ürün");
  const brandIndex = indexOf("brand", "marka");
  const categoryIndex = indexOf("category", "kategori");
  const imageIndex = indexOf("imageurl", "resimurl", "image", "resim");
  if (barcodeIndex < 0 || nameIndex < 0) return { entries: {} as Record<string, BarcodeDbEntry>, count: 0 };

  let count = 0;
  const entries: Record<string, BarcodeDbEntry> = {};
  for (let i = 1; i < rows.length; i += 1) {
    const cols = splitCsvLine(rows[i]);
    const barcode = normalizeBarcode(cols[barcodeIndex] ?? "");
    const name = String(cols[nameIndex] ?? "").trim();
    if (!barcode || !name) continue;
    entries[barcode] = {
      name,
      brand: String(cols[brandIndex] ?? "").trim() || "Bilinmiyor",
      category: String(cols[categoryIndex] ?? "").trim() || "Genel",
      imageUrl: String(cols[imageIndex] ?? "").trim() || defaultImage,
    };
    count += 1;
  }
  return { entries, count };
}

function toDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("file read failed"));
    reader.readAsDataURL(file);
  });
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
}

function renderBarcodeSvg(codeValue: string) {
  const code = normalizeBarcode(codeValue);
  if (!code) return "";
  try {
    const svgNode = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    JsBarcode(svgNode, code, {
      format: "CODE128",
      displayValue: false,
      margin: 0,
      height: 46,
      width: 1.6,
      lineColor: "#000",
      background: "#fff",
    });
    return svgNode.outerHTML;
  } catch {
    return "";
  }
}

function openPrintWindow(title: string, body: string, options?: { widthMm?: number; baseFontPx?: number }) {
  const widthMm = options?.widthMm ?? 80;
  const baseFontPx = options?.baseFontPx ?? 14;
  const popup = window.open("", "_blank", "width=420,height=780,left=120,top=80");
  if (!popup) return false;
  popup.document.open();
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title>
  <style>
  @page{margin:0}
  *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{font-family:Tahoma,Arial,Helvetica,sans-serif;margin:0;padding:0;color:#000;background:#fff;font-size:${baseFontPx}px}
  .sheet{padding:14px 12px;width:${widthMm}mm;margin:0 auto}
  .row{display:flex;justify-content:space-between;gap:10px;font-size:${baseFontPx + 1}px;font-weight:600}
  .line{border-top:1px dashed #000;margin:8px 0}
  .center{text-align:center}
  .muted{color:#111;font-size:${Math.max(11, baseFontPx - 1)}px;font-weight:500}
  table{width:100%;border-collapse:collapse;font-size:${baseFontPx}px}
  td{padding:4px 0;vertical-align:top}
  .right{text-align:right}
  </style></head><body>${body}</body></html>`);
  popup.document.close();
  popup.onload = () => {
    popup.print();
    window.setTimeout(() => popup.close(), 200);
  };
  return true;
}

type SalesWorkspaceProps = {
  products: Product[];
  categories: string[];
  activeCategory: string;
  setActiveCategory: (value: string) => void;
  productSearch: string;
  setProductSearch: (value: string) => void;
  barcodeValue: string;
  onBarcodeValueChange: (value: string) => void;
  onBarcodeSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onBarcodeDigit: (value: string) => void;
  onBarcodeBackspace: () => void;
  onBarcodeClear: () => void;
  onBarcodeAdd: () => void;
  manualAmountValue: string;
  onManualDigit: (value: string) => void;
  onManualBackspace: () => void;
  onManualClear: () => void;
  onAddManualSale: () => void;
  cartLines: CartLine[];
  notice: string;
  paymentMethod: PaymentMethod;
  setPaymentMethod: (value: PaymentMethod) => void;
  paymentMeta: PaymentMeta;
  setPaymentMeta: (value: PaymentMeta) => void;
  totalItems: number;
  onAddToCart: (product: Product, quantity?: number) => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveLine: (productId: string) => void;
  onClearCart: () => void;
  onCheckout: () => void;
  onCheckoutAndPrint: () => void;
  onPrintDraft: () => void;
  subtotalAmount: number;
  discountRate: number;
  setDiscountRate: (value: number) => void;
  discountLimit: number;
  payableTotal: number;
  parkedCarts: ParkedCart[];
  onParkCart: () => void;
  onLoadParkedCart: (id: string) => void;
  onDeleteParkedCart: (id: string) => void;
  barcodeInputRef: RefObject<HTMLInputElement | null>;
  requestBarcodeFocus: () => void;
  customers: Customer[];
  selectedCustomerId: string;
  setSelectedCustomerId: (value: string) => void;
  dueDate: string;
  setDueDate: (value: string) => void;
  shiftOpen: boolean;
  shiftLabel: string;
};

const ProductTile = memo(function ProductTile(props: {
  product: Product;
  onAdd: (product: Product) => void;
}) {
  const { product } = props;
  return (
    <motion.button
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      onClick={() => props.onAdd(product)}
      type="button"
      className={`overflow-hidden rounded-lg bg-gradient-to-br p-1 text-left text-white ${colorMap[product.color]} ${
        product.stock <= 0 ? "pointer-events-none opacity-35" : ""
      }`}
    >
      <img src={product.imageUrl || defaultImage} alt={product.name} className="h-12 w-full rounded object-cover" loading="lazy" decoding="async" />
      <p className="mt-1 line-clamp-2 text-[11px] font-semibold leading-tight">{product.name}</p>
      <div className="mt-1 flex justify-between text-[10px]">
        <span>{money(product.price)}</span>
        <span>{fmtQty(product.stock, product.unit)}</span>
      </div>
    </motion.button>
  );
});

function SalesWorkspace(props: SalesWorkspaceProps) {
  const [meterQty, setMeterQty] = useState("1");
  const [keypadMode, setKeypadMode] = useState<"barcode" | "manual">("barcode");
  const deferredSearch = useDeferredValue(props.productSearch);
  const [visibleLimit, setVisibleLimit] = useState(180);

  const visibleProducts = useMemo(() => {
    const kw = deferredSearch.trim().toLocaleLowerCase("tr");
    return props.products.filter((product) => {
      if (product.hidden) return false;
      const categoryOk = props.activeCategory === "Tum Kategoriler" || product.category === props.activeCategory;
      const searchOk =
        !kw ||
        product.name.toLocaleLowerCase("tr").includes(kw) ||
        product.brand.toLocaleLowerCase("tr").includes(kw) ||
        product.barcode.includes(kw);
      return categoryOk && searchOk;
    });
  }, [deferredSearch, props.activeCategory, props.products]);

  useEffect(() => {
    setVisibleLimit(180);
  }, [deferredSearch, props.activeCategory]);

  const displayedProducts = useMemo(() => visibleProducts.slice(0, visibleLimit), [visibleProducts, visibleLimit]);

  const addByButton = (product: Product) => {
    const qty = product.isMetered ? Number(meterQty.replace(",", ".")) : 1;
    props.onAddToCart(product, Number.isFinite(qty) && qty > 0 ? qty : 1);
    props.requestBarcodeFocus();
  };

  return (
    <section className="h-screen overflow-hidden bg-slate-950 px-4 py-4 text-slate-100 sm:px-6">
      <div className="mx-auto flex h-full max-w-[1720px] flex-col">
        <div className="mb-4 flex items-end justify-between border-b border-slate-800 pb-3">
          <div>
            <p className="text-xs uppercase tracking-[0.26em] text-amber-300">Nalburiye Pro Kasa</p>
            <h2 className="text-2xl font-semibold">Hizli Satis Terminali</h2>
          </div>
          <p className="text-xs text-slate-400">{new Date().toLocaleString("tr-TR")}</p>
        </div>

        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[1.5fr_1fr]">
          <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <form onSubmit={props.onBarcodeSubmit} className="mb-3 flex gap-2">
              <input
                ref={props.barcodeInputRef}
                value={props.barcodeValue}
                onChange={(event) => props.onBarcodeValueChange(event.target.value)}
                autoFocus
                placeholder="Barkod okut"
                className="h-11 flex-1 rounded-lg border border-amber-300/40 bg-slate-950 px-3 text-sm outline-none ring-amber-300 focus:ring-2"
              />
              <button type="submit" className="h-11 rounded-lg bg-amber-400 px-4 text-sm font-semibold text-slate-950 hover:bg-amber-300">
                Barkoddan Ekle
              </button>
            </form>

            <div className="mb-3 grid gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 sm:grid-cols-[1fr_auto]">
              <input
                value={props.productSearch}
                onChange={(event) => props.setProductSearch(event.target.value)}
                placeholder="Urun ara"
                className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm outline-none ring-cyan-400 focus:ring-2"
              />
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Metraj</span>
                <input
                  value={meterQty}
                  onChange={(event) => setMeterQty(event.target.value)}
                  className="h-10 w-24 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm outline-none ring-cyan-400 focus:ring-2"
                />
              </div>
              <div className="sm:col-span-2 flex flex-wrap gap-2">
                {props.categories.map((category) => (
                  <button
                    key={category}
                    type="button"
                    onClick={() => props.setActiveCategory(category)}
                    className={`rounded-md px-3 py-1.5 text-xs ${
                      props.activeCategory === category ? "bg-cyan-400 text-slate-950" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {category}
                  </button>
                ))}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-auto pr-1">
              <div className="grid grid-cols-4 gap-2 lg:grid-cols-6">
                {displayedProducts.map((product) => (
                  <ProductTile
                    key={product.id}
                    product={product}
                    onAdd={addByButton}
                  />
                ))}
              </div>
              {visibleProducts.length > displayedProducts.length ? (
                <div className="mt-3 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 180)}
                    className="h-9 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 text-xs font-semibold text-cyan-200"
                  >
                    Daha Fazla Yukle ({visibleProducts.length - displayedProducts.length})
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 rounded-lg border border-cyan-500/20 bg-cyan-500/10 px-3 py-2 text-sm text-cyan-200">{props.notice}</div>
            {!props.shiftOpen ? <div className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{props.shiftLabel}</div> : null}

            <div className="min-h-0 flex-1 space-y-2 overflow-auto">
              {props.cartLines.map((line) => (
                <div key={line.productId} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <img src={line.product.imageUrl || defaultImage} alt={line.product.name} className="h-10 w-10 rounded object-cover" />
                      <div>
                        <p className="text-sm font-medium">{line.product.name}</p>
                        <p className="text-xs text-slate-400">{fmtQty(line.quantity, line.product.unit)} x {money(line.product.price)}</p>
                      </div>
                    </div>
                    <p className="text-sm font-semibold">{money(line.total)}</p>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button type="button" onClick={() => props.onUpdateQty(line.productId, line.product.isMetered ? -0.1 : -1)} className="h-10 w-10 rounded-lg bg-slate-800 text-lg">-</button>
                    <button type="button" onClick={() => props.onUpdateQty(line.productId, line.product.isMetered ? 0.1 : 1)} className="h-10 w-10 rounded-lg bg-slate-800 text-lg">+</button>
                    <button type="button" onClick={() => props.onRemoveLine(line.productId)} className="ml-auto h-10 rounded-lg bg-rose-500/20 px-3 text-xs text-rose-200">Kaldir</button>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <p className="mb-2 text-xs uppercase tracking-[0.2em] text-slate-400">Dokunmatik Tus Takimi</p>
              <div className="mb-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setKeypadMode("barcode")}
                  className={`h-9 rounded-md text-xs font-semibold ${keypadMode === "barcode" ? "bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-300"}`}
                >
                  Barkod Modu
                </button>
                <button
                  type="button"
                  onClick={() => setKeypadMode("manual")}
                  className={`h-9 rounded-md text-xs font-semibold ${keypadMode === "manual" ? "bg-violet-400 text-slate-950" : "bg-slate-800 text-slate-300"}`}
                >
                  Barkodsuz Satis
                </button>
              </div>

              <div className={`mb-2 rounded-md border px-3 py-2 text-right text-xl font-bold ${keypadMode === "manual" ? "border-violet-500/40 bg-slate-950 text-violet-100" : "border-amber-400/40 bg-slate-950 text-amber-100"}`}>
                {keypadMode === "manual" ? `${props.manualAmountValue || "0"} TL` : props.barcodeValue || "0"}
              </div>

              <div className="mb-2 grid grid-cols-4 gap-2">
                {(keypadMode === "manual"
                  ? ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", ","]
                  : ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", ""]
                ).map((digit, index) =>
                  digit ? (
                    <button
                      key={`${keypadMode}-${digit}-${index}`}
                      type="button"
                      onClick={() => (keypadMode === "manual" ? props.onManualDigit(digit) : props.onBarcodeDigit(digit))}
                      className={`h-12 touch-manipulation rounded-lg border text-lg font-extrabold tracking-wide ${
                        keypadMode === "manual"
                          ? "border-violet-400/60 bg-violet-500/25 text-violet-100"
                          : "border-amber-300/60 bg-amber-500/25 text-amber-100"
                      }`}
                    >
                      {digit}
                    </button>
                  ) : (
                    <div key={`${keypadMode}-empty-${index}`} />
                  )
                )}
              </div>

              <div className="mb-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={keypadMode === "manual" ? props.onManualBackspace : props.onBarcodeBackspace}
                  className="h-11 touch-manipulation rounded-lg border border-slate-600 bg-slate-800 text-base font-semibold text-slate-100"
                >
                  Sil
                </button>
                <button
                  type="button"
                  onClick={keypadMode === "manual" ? props.onManualClear : props.onBarcodeClear}
                  className="h-11 touch-manipulation rounded-lg border border-rose-400/40 bg-rose-500/20 text-base font-semibold text-rose-100"
                >
                  Temizle
                </button>
              </div>

              <button
                type="button"
                onClick={keypadMode === "manual" ? props.onAddManualSale : props.onBarcodeAdd}
                className={`mb-3 h-11 w-full touch-manipulation rounded-lg text-sm font-semibold text-slate-950 ${
                  keypadMode === "manual" ? "bg-violet-400 hover:bg-violet-300" : "bg-amber-400 hover:bg-amber-300"
                }`}
              >
                {keypadMode === "manual" ? "Barkodsuz Urunu Sepete Ekle" : "Barkodu Sepete Ekle"}
              </button>

              <div className="mb-2 grid grid-cols-3 gap-2 text-[11px]">
                {paymentMethodOptions.map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => props.setPaymentMethod(method)}
                    className={`h-9 rounded px-1 leading-tight ${props.paymentMethod === method ? "bg-emerald-400 text-slate-950" : "bg-slate-800 text-slate-300"}`}
                  >
                    {method}
                  </button>
                ))}
              </div>

              {paymentMethodNeedsBankMeta(props.paymentMethod) ? (
                <div className="mb-2 grid gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-2">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={props.paymentMeta.bankName}
                      onChange={(event) => props.setPaymentMeta({ ...props.paymentMeta, bankName: event.target.value })}
                      className="h-9 rounded-md border border-slate-700 bg-slate-900 px-2 text-sm text-slate-100"
                    >
                      <option value="">Banka sec</option>
                      {bankOptions.map((bank) => (
                        <option key={bank} value={bank}>
                          {bank}
                        </option>
                      ))}
                    </select>
                    <select
                      value={props.paymentMeta.posDevice}
                      onChange={(event) => props.setPaymentMeta({ ...props.paymentMeta, posDevice: event.target.value })}
                      className="h-9 rounded-md border border-slate-700 bg-slate-900 px-2 text-sm text-slate-100"
                    >
                      <option value="">POS cihaz sec</option>
                      {posDeviceOptions.map((device) => (
                        <option key={device} value={device}>
                          {device}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={props.paymentMeta.posSlipNo}
                      onChange={(event) => props.setPaymentMeta({ ...props.paymentMeta, posSlipNo: event.target.value.replace(/\D/g, "") })}
                      placeholder="Slip no (sadece rakam)"
                      className="h-9 rounded-md border border-slate-700 bg-slate-900 px-2 text-sm text-slate-100"
                    />
                    <input
                      value={props.paymentMeta.approvalCode}
                      onChange={(event) => props.setPaymentMeta({ ...props.paymentMeta, approvalCode: event.target.value.toUpperCase() })}
                      placeholder="Onay kodu"
                      className="h-9 rounded-md border border-slate-700 bg-slate-900 px-2 text-sm text-slate-100"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={props.paymentMeta.maskedPan}
                      onChange={(event) => props.setPaymentMeta({ ...props.paymentMeta, maskedPan: event.target.value.replace(/\D/g, "").slice(-4) })}
                      placeholder="Kart son 4 (opsiyonel)"
                      className="h-9 rounded-md border border-slate-700 bg-slate-900 px-2 text-sm text-slate-100"
                    />
                    <input
                      value={props.paymentMeta.installment}
                      onChange={(event) => props.setPaymentMeta({ ...props.paymentMeta, installment: Math.max(1, Math.min(12, Number(event.target.value) || 1)) })}
                      type="number"
                      min="1"
                      max="12"
                      disabled={props.paymentMethod !== "Kredi Karti"}
                      placeholder="Taksit"
                      className="h-9 rounded-md border border-slate-700 bg-slate-900 px-2 text-sm text-slate-100 disabled:opacity-40"
                    />
                  </div>
                </div>
              ) : null}

              {props.paymentMethod === "Veresiye" ? (
                <div className="mb-2 grid gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2">
                  <select
                    value={props.selectedCustomerId}
                    onChange={(event) => props.setSelectedCustomerId(event.target.value)}
                    className="h-9 rounded-md border border-slate-700 bg-slate-900 px-2 text-sm"
                  >
                    <option value="">Cari sec</option>
                    {props.customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name}
                      </option>
                    ))}
                  </select>
                  <input value={props.dueDate} onChange={(event) => props.setDueDate(event.target.value)} type="date" className="h-9 rounded-md border border-slate-700 bg-slate-900 px-2 text-sm" />
                </div>
              ) : null}

              <div className="flex items-center justify-between text-sm">
                <span>Toplam urun</span>
                <span>{props.totalItems}</span>
              </div>
              <div className="mt-1 flex items-center justify-between text-sm">
                <span>Ara toplam</span>
                <span>{money(props.subtotalAmount)}</span>
              </div>
              <div className="mt-2 rounded-lg border border-slate-700 bg-slate-900/70 p-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-slate-400">Kasa indirimi (%)</label>
                  <input
                    value={props.discountRate}
                    onChange={(event) => props.setDiscountRate(Number(event.target.value) || 0)}
                    type="number"
                    min="0"
                    max={props.discountLimit}
                    step="1"
                    className="h-8 w-20 rounded-md border border-slate-700 bg-slate-950 px-2 text-right text-sm"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">Yetkili indirim limiti: %{props.discountLimit}</p>
              </div>
              <div className="mt-2 flex items-center justify-between text-lg font-semibold">
                <span>Genel toplam</span>
                <span>{money(props.payableTotal)}</span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" onClick={props.onClearCart} className="h-10 rounded-lg bg-slate-800 text-sm">Sepeti Temizle</button>
                <button type="button" disabled={!props.shiftOpen} onClick={props.onCheckout} className="h-10 rounded-lg bg-emerald-500 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400">Satisi Tamamla</button>
                <button type="button" disabled={!props.shiftOpen} onClick={props.onCheckoutAndPrint} className="h-10 rounded-lg bg-cyan-500 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400">Tamamla + Fis</button>
                <button type="button" onClick={props.onPrintDraft} className="h-10 rounded-lg bg-slate-800 text-sm">Sepet Fisi Bas</button>
              </div>

              <div className="mt-3 rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Askidaki Fisler</p>
                  <button type="button" onClick={props.onParkCart} className="h-8 rounded-md bg-violet-500 px-2 text-xs font-semibold text-slate-950">
                    Sepeti Askıya Al
                  </button>
                </div>
                <div className="max-h-28 space-y-1 overflow-auto">
                  {props.parkedCarts.map((park) => (
                    <div key={park.id} className="flex items-center gap-2 rounded-md bg-slate-950/80 px-2 py-1 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-slate-200">{park.label}</p>
                        <p className="text-slate-500">{new Date(park.createdAt).toLocaleTimeString("tr-TR")}</p>
                      </div>
                      <button type="button" onClick={() => props.onLoadParkedCart(park.id)} className="rounded bg-cyan-500/20 px-2 py-1 text-cyan-200">
                        Cagir
                      </button>
                      <button type="button" onClick={() => props.onDeleteParkedCart(park.id)} className="rounded bg-rose-500/20 px-2 py-1 text-rose-200">
                        Sil
                      </button>
                    </div>
                  ))}
                  {props.parkedCarts.length === 0 ? <p className="text-xs text-slate-500">Askida fis yok.</p> : null}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function CustomerDisplay(props: {
  storeName: string;
  logoUrl: string;
  cartLines: CartLine[];
  totalItems: number;
  totalAmount: number;
  highlightedProductId: string | null;
  pulseKey: number;
}) {
  const highlighted = props.cartLines.find((line) => line.productId === props.highlightedProductId) ?? props.cartLines.at(-1) ?? null;
  const top = props.cartLines.slice(0, 8);
  const [showThanks, setShowThanks] = useState(false);

  useEffect(() => {
    if (!props.pulseKey) return;
    setShowThanks(true);
    const timer = window.setTimeout(() => setShowThanks(false), 1700);
    return () => window.clearTimeout(timer);
  }, [props.pulseKey]);

  return (
    <section className="min-h-screen bg-slate-950 text-slate-100">
      <AnimatePresence>
        {showThanks ? (
          <motion.div initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} className="fixed right-8 top-8 rounded-full bg-emerald-500/25 px-4 py-2 text-sm font-semibold text-emerald-100">
            Tesekkur ederiz. Urun eklendi.
          </motion.div>
        ) : null}
      </AnimatePresence>

      <header className="border-b border-slate-800 bg-slate-900/80 px-8 py-5">
        <p className="text-xs uppercase tracking-[0.28em] text-cyan-300">Musteri Ekrani</p>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div className="flex items-center gap-3">
            {props.logoUrl ? <img src={props.logoUrl} alt="Logo" className="h-12 w-12 rounded-lg object-cover" /> : null}
            <h2 className="text-3xl font-semibold">{props.storeName || COMPANY_NAME}</h2>
          </div>
          <p className="text-sm text-slate-400">{new Date().toLocaleString("tr-TR")}</p>
        </div>
      </header>

      <div className="px-8 py-6">
        {highlighted ? (
          <div className="mb-4 grid gap-4 rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-4 md:grid-cols-[220px_1fr]">
            <img src={highlighted.product.imageUrl || defaultImage} alt={highlighted.product.name} className="h-[220px] w-full rounded-lg object-cover" />
            <div className="flex flex-col justify-center">
              <p className="text-xs uppercase tracking-[0.24em] text-cyan-200">Son eklenen urun</p>
              <h3 className="mt-2 text-3xl font-semibold">{highlighted.product.name}</h3>
              <p className="mt-2 text-lg text-slate-300">{fmtQty(highlighted.quantity, highlighted.product.unit)} x {money(highlighted.product.price)}</p>
              <p className="mt-2 text-2xl font-semibold text-emerald-300">{money(highlighted.total)}</p>
            </div>
          </div>
        ) : null}

        {top.length ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {top.map((line) => (
              <div key={line.productId} className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <img src={line.product.imageUrl || defaultImage} alt={line.product.name} className="h-[72px] w-[72px] rounded-lg object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold">{line.product.name}</p>
                  <p className="mt-1 text-sm text-slate-400">{fmtQty(line.quantity, line.product.unit)} x {money(line.product.price)}</p>
                </div>
                <p className="text-lg font-semibold text-emerald-300">{money(line.total)}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid h-[58vh] place-items-center rounded-xl border border-dashed border-slate-700 bg-slate-900/40">
            <p className="text-xl text-slate-400">Sepete eklenen urunler burada fotograflariyla gorunur.</p>
          </div>
        )}
      </div>

      <footer className="grid gap-3 border-t border-slate-800 bg-slate-900/80 px-8 py-5 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-700 bg-slate-950/70 px-4 py-3">
          <p className="text-sm text-slate-400">Toplam urun</p>
          <p className="text-2xl font-semibold text-cyan-300">{props.totalItems}</p>
        </div>
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-right">
          <p className="text-sm text-emerald-200/80">Odenecek toplam</p>
          <p className="text-3xl font-semibold text-emerald-300">{money(props.totalAmount)}</p>
        </div>
      </footer>
    </section>
  );
}

function PanelModal(props: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [props]);

  return createPortal(
    <div className="fixed inset-0 z-[1200] bg-slate-950/75 p-4 backdrop-blur-sm" onClick={props.onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 12 }}
        onClick={(event) => event.stopPropagation()}
        className="mx-auto mt-8 max-h-[86vh] w-full max-w-4xl overflow-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 [&_input]:text-slate-100 [&_input]:placeholder:text-slate-500 [&_input]:caret-cyan-300 [&_select]:text-slate-100 [&_textarea]:text-slate-100"
      >
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <h3 className="text-xl font-semibold">{props.title}</h3>
          <button type="button" onClick={props.onClose} className="h-9 rounded-lg bg-slate-800 px-3 text-sm">
            Kapat
          </button>
        </div>
        {props.children}
      </motion.div>
    </div>,
    document.body
  );
}

export function App() {
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const stockBackupFileRef = useRef<HTMLInputElement | null>(null);
  const salesWindowRef = useRef<Window | null>(null);
  const customerWindowRef = useRef<Window | null>(null);
  const lastProductLookupRef = useRef("");
  const lastProcessedBarcodeRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const scannerBufferRef = useRef("");
  const scannerTimerRef = useRef<number | null>(null);

  const [products, setProducts] = useState<Product[]>(() => normalizeProducts(safeParse(localStorage.getItem(PRODUCTS_KEY), defaultProducts)));
  const [sales, setSales] = useState<SaleRecord[]>(() => normalizeSales(safeParse(localStorage.getItem(SALES_KEY), [])));
  const [cart, setCart] = useState<CartItem[]>(() => safeParse<CartItem[]>(localStorage.getItem(CART_KEY), []));
  const [customers, setCustomers] = useState<Customer[]>(() => safeParse<Customer[]>(localStorage.getItem(CUSTOMERS_KEY), defaultCustomers));
  const [collections, setCollections] = useState<CollectionRecord[]>(() => normalizeCollectionRecords(safeParse<CollectionRecord[]>(localStorage.getItem(COLLECTIONS_KEY), [])));
  const [parkedCarts, setParkedCarts] = useState<ParkedCart[]>(() => normalizeParkedCarts(safeParse<ParkedCart[]>(localStorage.getItem(PARKED_CARTS_KEY), [])));
  const [barcodeDb, setBarcodeDb] = useState<Record<string, BarcodeDbEntry>>(() => safeParse(localStorage.getItem(BARCODE_DB_KEY), defaultBarcodeDb));
  const [barcodeApiSettings, setBarcodeApiSettings] = useState<BarcodeApiSettings>(() =>
    normalizeBarcodeApiSettings(safeParse(localStorage.getItem(BARCODE_API_SETTINGS_KEY), defaultBarcodeApiSettings))
  );
  const [missingBarcodes, setMissingBarcodes] = useState<string[]>(() => safeParse<string[]>(localStorage.getItem(MISSING_BARCODES_KEY), []));
  const [printer, setPrinter] = useState<PrinterSettings>(() => normalizePrinter(safeParse(localStorage.getItem(PRINTER_KEY), defaultPrinter)));
  const [users, setUsers] = useState<PosUser[]>(() => normalizeUsers(safeParse(localStorage.getItem(USERS_KEY), defaultUsers)));
  const [activeUserId, setActiveUserId] = useState<string>(() => {
    const saved = safeParse<string | null>(localStorage.getItem(ACTIVE_USER_KEY), null);
    return saved ?? defaultUsers[0].id;
  });
  const [shiftState, setShiftState] = useState<ShiftState>(() => normalizeShiftState(safeParse(localStorage.getItem(SHIFT_STATE_KEY), defaultShiftState)));
  const [shiftHistory, setShiftHistory] = useState<ShiftRecord[]>(() => normalizeShiftHistory(safeParse(localStorage.getItem(SHIFT_HISTORY_KEY), [])));
  const [voidLogs, setVoidLogs] = useState<VoidLog[]>(() => normalizeVoidLogs(safeParse(localStorage.getItem(VOID_LOGS_KEY), [])));

  const [productForm, setProductForm] = useState<ProductForm>(defaultProductForm);
  const [customerForm, setCustomerForm] = useState<CustomerForm>(defaultCustomerForm);
  const [collectionCustomerId, setCollectionCustomerId] = useState("");
  const [collectionAmount, setCollectionAmount] = useState("");
  const [collectionMethod, setCollectionMethod] = useState<Exclude<PaymentMethod, "Veresiye">>("Nakit");
  const [collectionNote, setCollectionNote] = useState("");

  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [notice, setNotice] = useState("Sistem hazir");
  const [barcodeValue, setBarcodeValue] = useState("");
  const [activeCategory, setActiveCategory] = useState("Tum Kategoriler");
  const [productSearch, setProductSearch] = useState("");
  const [inventorySearch, setInventorySearch] = useState("");

  const focusBarcodeInput = () => {
    if (!salesContainer || !barcodeInputRef.current) return;
    const hostWindow = barcodeInputRef.current.ownerDocument.defaultView ?? window;
    hostWindow.setTimeout(() => {
      // preventScroll keeps the sales panel stable on touch POS devices.
      barcodeInputRef.current?.focus({ preventScroll: true });
    }, 0);
  };
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Nakit");
  const [paymentMeta, setPaymentMeta] = useState<PaymentMeta>(defaultPaymentMeta);
  const [discountRate, setDiscountRate] = useState(0);
  const [manualAmountValue, setManualAmountValue] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [dueDate, setDueDate] = useState(addDays(30));
  const [collectionPaymentMeta, setCollectionPaymentMeta] = useState<PaymentMeta>(defaultPaymentMeta);

  const [salesContainer, setSalesContainer] = useState<HTMLElement | null>(null);
  const [customerContainer, setCustomerContainer] = useState<HTMLElement | null>(null);
  const [lastAddedProductId, setLastAddedProductId] = useState<string | null>(null);
  const [customerPulseKey, setCustomerPulseKey] = useState(0);
  const [openingCashInput, setOpeningCashInput] = useState("0");
  const [closingCashInput, setClosingCashInput] = useState("");
  const [activeModal, setActiveModal] = useState<null | "user" | "shift" | "product" | "customer" | "printer" | "inventory" | "logs">(null);
  const [barcodeLookupBusy, setBarcodeLookupBusy] = useState(false);

  useEffect(() => localStorage.setItem(PRODUCTS_KEY, JSON.stringify(products)), [products]);
  useEffect(() => localStorage.setItem(SALES_KEY, JSON.stringify(sales)), [sales]);
  useEffect(() => localStorage.setItem(CART_KEY, JSON.stringify(cart)), [cart]);
  useEffect(() => localStorage.setItem(CUSTOMERS_KEY, JSON.stringify(customers)), [customers]);
  useEffect(() => localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(collections)), [collections]);
  useEffect(() => localStorage.setItem(PARKED_CARTS_KEY, JSON.stringify(parkedCarts)), [parkedCarts]);
  useEffect(() => localStorage.setItem(BARCODE_DB_KEY, JSON.stringify(barcodeDb)), [barcodeDb]);
  useEffect(() => localStorage.setItem(BARCODE_API_SETTINGS_KEY, JSON.stringify(barcodeApiSettings)), [barcodeApiSettings]);
  useEffect(() => localStorage.setItem(MISSING_BARCODES_KEY, JSON.stringify(missingBarcodes.slice(0, 400))), [missingBarcodes]);
  useEffect(() => localStorage.setItem(PRINTER_KEY, JSON.stringify(printer)), [printer]);
  useEffect(() => localStorage.setItem(USERS_KEY, JSON.stringify(users)), [users]);
  useEffect(() => localStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(activeUserId)), [activeUserId]);
  useEffect(() => localStorage.setItem(SHIFT_STATE_KEY, JSON.stringify(shiftState)), [shiftState]);
  useEffect(() => localStorage.setItem(SHIFT_HISTORY_KEY, JSON.stringify(shiftHistory)), [shiftHistory]);
  useEffect(() => localStorage.setItem(VOID_LOGS_KEY, JSON.stringify(voidLogs)), [voidLogs]);

  useEffect(() => {
    // Hidden open-price products are kept only while they are in cart.
    const activeIds = new Set(cart.map((line) => line.productId));
    setProducts((prev) => {
      const next = prev.filter((item) => !item.hidden || activeIds.has(item.id));
      return next.length === prev.length ? prev : next;
    });
  }, [cart]);

  useEffect(() => {
    const date = todayStamp();
    const existing = safeParse<DailyBackup[]>(localStorage.getItem(DAILY_BACKUPS_KEY), []);
    if (existing.some((item) => item.date === date)) return;

    const backup: DailyBackup = {
      id: nowId(),
      date,
      createdAt: new Date().toISOString(),
      payload: {
        products,
        sales,
        customers,
        collections,
        parkedCarts,
        barcodeDb,
        shiftHistory,
        voidLogs,
        barcodeApiSettings,
        missingBarcodes,
      },
    };
    const next = [backup, ...existing].slice(0, 14);
    localStorage.setItem(DAILY_BACKUPS_KEY, JSON.stringify(next));
  }, [barcodeApiSettings, barcodeDb, collections, customers, missingBarcodes, parkedCarts, products, sales, shiftHistory, voidLogs]);

  useEffect(() => {
    if (!salesContainer) return;
    setNotice("");
    setBarcodeValue("");
    scannerBufferRef.current = "";
    lastProcessedBarcodeRef.current = { code: "", at: 0 };
    const timer = window.setTimeout(() => barcodeInputRef.current?.focus(), 120);
    return () => window.clearTimeout(timer);
  }, [salesContainer]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (salesWindowRef.current?.closed) {
        salesWindowRef.current = null;
        setSalesContainer(null);
      }
      if (customerWindowRef.current?.closed) {
        customerWindowRef.current = null;
        setCustomerContainer(null);
      }
    }, 700);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!users.length) return;
    if (!users.some((user) => user.id === activeUserId)) {
      setActiveUserId(users[0].id);
    }
  }, [activeUserId, users]);

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const productsByBarcode = useMemo(() => {
    const index = new Map<string, Product>();
    products.forEach((product) => {
      barcodeCandidates(product.barcode).forEach((candidate) => {
        if (!index.has(candidate)) index.set(candidate, product);
      });
    });
    return index;
  }, [products]);
  const categories = useMemo(
    () => ["Tum Kategoriler", ...Array.from(new Set(products.filter((p) => !p.hidden).map((p) => p.category))).sort((a, b) => a.localeCompare(b, "tr"))],
    [products]
  );

  const cartLines = useMemo(
    () =>
      cart
        .map((line) => {
          const product = productsById.get(line.productId);
          if (!product) return null;
          return { ...line, product, total: Number((line.quantity * product.price).toFixed(2)) };
        })
        .filter(Boolean) as CartLine[],
    [cart, productsById]
  );

  const totalAmount = useMemo(() => Number(cartLines.reduce((sum, line) => sum + line.total, 0).toFixed(2)), [cartLines]);
  const effectiveDiscountRate = useMemo(() => Math.max(0, Math.min(50, Number(discountRate) || 0)), [discountRate]);
  const discountAmount = useMemo(() => Number(((totalAmount * effectiveDiscountRate) / 100).toFixed(2)), [effectiveDiscountRate, totalAmount]);
  const payableAmount = useMemo(() => Number(Math.max(0, totalAmount - discountAmount).toFixed(2)), [discountAmount, totalAmount]);
  const totalItems = useMemo(() => cartLines.reduce((sum, line) => sum + line.quantity, 0), [cartLines]);
  const visibleProductCount = useMemo(() => products.filter((item) => !item.hidden).length, [products]);
  const totalRevenue = useMemo(() => sales.filter((sale) => !sale.voidedAt).reduce((sum, sale) => sum + sale.total, 0), [sales]);
  const avgTicket = useMemo(() => (sales.length ? Number((totalRevenue / sales.length).toFixed(2)) : 0), [sales.length, totalRevenue]);
  const totalReceivable = useMemo(() => customers.reduce((sum, customer) => sum + customer.balance, 0), [customers]);
  const todaySalesCount = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return sales.filter((s) => s.createdAt.slice(0, 10) === today && !s.voidedAt).length;
  }, [sales]);

  const stockAlerts = useMemo(() => products.filter((product) => !product.hidden && product.stock <= product.minStock), [products]);
  const filteredInventory = useMemo(() => {
    const kw = inventorySearch.trim().toLocaleLowerCase("tr");
    const visible = products.filter((p) => !p.hidden);
    if (!kw) return visible;
    return visible.filter((p) => p.name.toLocaleLowerCase("tr").includes(kw) || p.brand.toLocaleLowerCase("tr").includes(kw) || p.barcode.includes(kw));
  }, [inventorySearch, products]);

  const selectedCustomer = useMemo(() => customers.find((c) => c.id === selectedCustomerId) ?? null, [customers, selectedCustomerId]);
  const activeUser = useMemo(() => users.find((user) => user.id === activeUserId) ?? users[0], [activeUserId, users]);
  const activeDiscountLimit = activeUser ? activeUser.discountLimit : 0;

  const shiftSales = useMemo(() => {
    const openedAt = shiftState.openedAt;
    if (!shiftState.isOpen || !openedAt) return [] as SaleRecord[];
    return sales.filter((sale) => !sale.voidedAt && sale.createdAt >= openedAt);
  }, [sales, shiftState.isOpen, shiftState.openedAt]);

  const shiftCollections = useMemo(() => {
    const openedAt = shiftState.openedAt;
    if (!shiftState.isOpen || !openedAt) return [] as CollectionRecord[];
    return collections.filter((item) => item.createdAt >= openedAt);
  }, [collections, shiftState.isOpen, shiftState.openedAt]);

  const shiftCashSales = useMemo(() => shiftSales.filter((sale) => sale.paymentMethod === "Nakit").reduce((sum, sale) => sum + sale.total, 0), [shiftSales]);
  const shiftCashCollections = useMemo(
    () => shiftCollections.filter((item) => item.paymentMethod === "Nakit").reduce((sum, item) => sum + item.amount, 0),
    [shiftCollections]
  );
  const expectedCashOnClose = useMemo(() => Number(((shiftState.openingCash ?? 0) + shiftCashSales + shiftCashCollections).toFixed(2)), [shiftCashCollections, shiftCashSales, shiftState.openingCash]);
  const posDeviceReport = useMemo(() => {
    const report = new Map<string, { bankName: string; posDevice: string; salesTotal: number; salesCount: number; collectionTotal: number; collectionCount: number }>();
    const addRow = (bankName: string, posDevice: string, amount: number, type: "sale" | "collection") => {
      const key = `${bankName}|${posDevice}`;
      const row = report.get(key) ?? { bankName, posDevice, salesTotal: 0, salesCount: 0, collectionTotal: 0, collectionCount: 0 };
      if (type === "sale") {
        row.salesTotal += amount;
        row.salesCount += 1;
      } else {
        row.collectionTotal += amount;
        row.collectionCount += 1;
      }
      report.set(key, row);
    };

    sales.forEach((sale) => {
      if (sale.voidedAt || !sale.paymentMeta?.bankName || !sale.paymentMeta?.posDevice) return;
      addRow(sale.paymentMeta.bankName, sale.paymentMeta.posDevice, sale.total, "sale");
    });
    collections.forEach((collection) => {
      if (!collection.paymentMeta?.bankName || !collection.paymentMeta?.posDevice) return;
      addRow(collection.paymentMeta.bankName, collection.paymentMeta.posDevice, collection.amount, "collection");
    });

    return Array.from(report.values()).sort((a, b) => b.salesTotal + b.collectionTotal - (a.salesTotal + a.collectionTotal));
  }, [collections, sales]);

  const handleDiscountRateChange = (value: number) => {
    const safe = Math.max(0, Math.min(50, Number(value) || 0));
    if (safe > activeDiscountLimit) {
      setDiscountRate(activeDiscountLimit);
      setNotice(`Indirim limiti asildi. Bu kullanici en fazla %${activeDiscountLimit} uygulayabilir.`);
      return;
    }
    setDiscountRate(safe);
  };

  const appendManualDigit = (digit: string) => {
    setManualAmountValue((prev) => {
      if (digit === ",") {
        if (prev.includes(",")) return prev;
        return prev ? `${prev},` : "0,";
      }
      const next = `${prev}${digit}`.replace(/^0+(?=\d)/, "0");
      return next.slice(0, 12);
    });
  };

  const addManualPriceSale = () => {
    if (!shiftState.isOpen) {
      setNotice("Once vardiya acilisi yapilmali");
      return;
    }
    const numeric = Number(manualAmountValue.replace(",", "."));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setNotice("Barkodsuz urun icin gecerli fiyat gir");
      return;
    }
    const openItem = createOpenPriceProduct(numeric);
    setProducts((prev) => [openItem, ...prev]);
    addToCart(openItem, 1);
    setManualAmountValue("");
  };

  const addToCart = (product: Product, quantity = 1) => {
    if (!shiftState.isOpen) {
      setNotice("Once vardiya acilisi yapilmali");
      return;
    }
    const safeQty = product.isMetered ? Number(quantity.toFixed(3)) : Math.max(1, Math.round(quantity));
    if (!Number.isFinite(safeQty) || safeQty <= 0) {
      setNotice("Gecerli miktar gir");
      return;
    }

    const current = cart.find((line) => line.productId === product.id)?.quantity ?? 0;
    if (current + safeQty > product.stock) {
      setNotice(`${product.name} icin stok yetersiz`);
      return;
    }

    setCart((prev) => {
      const found = prev.find((line) => line.productId === product.id);
      if (!found) return [...prev, { productId: product.id, quantity: safeQty }];
      return prev.map((line) => (line.productId === product.id ? { ...line, quantity: Number((line.quantity + safeQty).toFixed(3)) } : line));
    });

    setLastAddedProductId(product.id);
    setCustomerPulseKey((v) => v + 1);
    setNotice(`${product.name} sepete eklendi`);
    focusBarcodeInput();
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) => {
      const line = prev.find((i) => i.productId === productId);
      const product = productsById.get(productId);
      if (!line || !product) return prev;
      const next = Number((line.quantity + delta).toFixed(3));
      if (next <= 0) return prev.filter((i) => i.productId !== productId);
      if (next > product.stock) return prev;
      return prev.map((i) => (i.productId === productId ? { ...i, quantity: next } : i));
    });
  };

  const fetchJsonWithTimeout = async (url: string, init?: RequestInit) => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), barcodeApiSettings.timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (!response.ok) return null;
      return (await response.json()) as Record<string, unknown>;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  };

  const lookupOpenFoodFacts = async (barcode: string): Promise<BarcodeLookupResult | null> => {
    const data = await fetchJsonWithTimeout(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=code,product_name,brands,categories,image_url,image_front_url`
    );
    if (!data || Number(data.status ?? 0) !== 1) return null;
    const product = (data.product ?? {}) as Record<string, unknown>;
    const name = String(product.product_name ?? "").trim();
    if (!name) return null;
    return {
      source: "OpenFoodFacts",
      barcode,
      entry: {
        name,
        brand: String(product.brands ?? "").split(",")[0]?.trim() || "Bilinmiyor",
        category: String(product.categories ?? "").split(",")[0]?.trim() || "Genel",
        imageUrl: String(product.image_front_url ?? product.image_url ?? "").trim() || defaultImage,
      },
    };
  };

  const lookupUpcItemDb = async (barcode: string): Promise<BarcodeLookupResult | null> => {
    const hasKey = Boolean(barcodeApiSettings.upcItemDbApiKey);
    const url = hasKey
      ? `https://api.upcitemdb.com/prod/v1/lookup?upc=${encodeURIComponent(barcode)}`
      : `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`;
    const headers = hasKey ? { Authorization: `Bearer ${barcodeApiSettings.upcItemDbApiKey}` } : undefined;
    const data = await fetchJsonWithTimeout(url, headers ? { headers } : undefined);
    if (!data) return null;
    const first = Array.isArray(data.items) ? (data.items[0] as Record<string, unknown> | undefined) : undefined;
    if (!first) return null;
    const name = String(first.title ?? "").trim();
    if (!name) return null;
    const images = Array.isArray(first.images) ? first.images.map((item) => String(item ?? "")) : [];
    return {
      source: "UPCitemdb",
      barcode,
      entry: {
        name,
        brand: String(first.brand ?? "").trim() || "Bilinmiyor",
        category: String(first.category ?? "").trim() || "Genel",
        imageUrl: images[0] || defaultImage,
      },
    };
  };

  const lookupBarcodeLookup = async (barcode: string): Promise<BarcodeLookupResult | null> => {
    if (!barcodeApiSettings.barcodeLookupApiKey) return null;
    const data = await fetchJsonWithTimeout(
      `https://api.barcodelookup.com/v3/products?barcode=${encodeURIComponent(barcode)}&formatted=y&key=${encodeURIComponent(barcodeApiSettings.barcodeLookupApiKey)}`
    );
    if (!data) return null;
    const first = Array.isArray(data.products) ? (data.products[0] as Record<string, unknown> | undefined) : undefined;
    if (!first) return null;
    const name = String(first.title ?? first.product_name ?? "").trim();
    if (!name) return null;
    const images = Array.isArray(first.images) ? first.images.map((item) => String(item ?? "")) : [];
    return {
      source: "BarcodeLookup",
      barcode,
      entry: {
        name,
        brand: String(first.brand ?? "").trim() || "Bilinmiyor",
        category: String(first.category ?? first.category_path ?? "").trim() || "Genel",
        imageUrl: images[0] || defaultImage,
      },
    };
  };

  const lookupGoUpc = async (barcode: string): Promise<BarcodeLookupResult | null> => {
    if (!barcodeApiSettings.goUpcApiKey) return null;
    const data = await fetchJsonWithTimeout(
      `https://go-upc.com/api/v1/code/${encodeURIComponent(barcode)}?key=${encodeURIComponent(barcodeApiSettings.goUpcApiKey)}`
    );
    if (!data) return null;
    const product = (data.product ?? {}) as Record<string, unknown>;
    const name = String(product.name ?? "").trim();
    if (!name) return null;
    const categoryPath = Array.isArray(product.categoryPath) ? product.categoryPath.map((item) => String(item ?? "").trim()).filter(Boolean) : [];
    return {
      source: "Go-UPC",
      barcode,
      entry: {
        name,
        brand: String(product.brand ?? "").trim() || "Bilinmiyor",
        category: String(product.category ?? "").trim() || categoryPath[0] || "Genel",
        imageUrl: String(product.imageUrl ?? "").trim() || defaultImage,
      },
    };
  };

  const lookupBarcodeOnline = async (barcode: string): Promise<BarcodeLookupResult | null> => {
    const autoOrder: BarcodeApiProvider[] = ["barcodelookup", "upcitemdb", "goupc", "openfoodfacts"];
    const order: BarcodeApiProvider[] =
      barcodeApiSettings.provider === "auto"
        ? autoOrder.filter((provider) => {
            if (provider === "barcodelookup") return Boolean(barcodeApiSettings.barcodeLookupApiKey);
            if (provider === "goupc") return Boolean(barcodeApiSettings.goUpcApiKey);
            return true;
          })
        : [barcodeApiSettings.provider];

    for (const provider of order) {
      if (provider === "openfoodfacts") {
        const found = await lookupOpenFoodFacts(barcode);
        if (found) return found;
      }
      if (provider === "upcitemdb") {
        const found = await lookupUpcItemDb(barcode);
        if (found) return found;
      }
      if (provider === "barcodelookup") {
        const found = await lookupBarcodeLookup(barcode);
        if (found) return found;
      }
      if (provider === "goupc") {
        const found = await lookupGoUpc(barcode);
        if (found) return found;
      }
    }
    return null;
  };

  const syncProductFormWithDbEntry = (barcode: string, db: BarcodeDbEntry) => {
    setProductForm((prev) => ({
      ...prev,
      barcode,
      name: prev.name || db.name,
      brand: prev.brand || db.brand,
      category: prev.category || db.category,
      imageUrl: prev.imageUrl || db.imageUrl,
    }));
  };

  const lookupBarcodeAndCache = async (code: string, options?: { silent?: boolean; skipIfMissingMarked?: boolean }) => {
    const candidates = barcodeCandidates(code);
    if (!candidates.length) return null;
    const candidatesToTry = barcodeApiSettings.deepSearch ? candidates : [candidates[0]];
    const lookupQueue = options?.skipIfMissingMarked ? candidatesToTry.filter((item) => !missingBarcodes.includes(item)) : candidatesToTry;
    if (!lookupQueue.length) return null;

    setBarcodeLookupBusy(true);
    let found: BarcodeLookupResult | null = null;
    let matchedBarcode = "";
    for (const barcode of lookupQueue) {
      found = await lookupBarcodeOnline(barcode);
      if (found) {
        matchedBarcode = barcode;
        break;
      }
    }
    setBarcodeLookupBusy(false);

    if (!found) {
      setMissingBarcodes((prev) => {
        const next = [...prev];
        lookupQueue.forEach((codeItem) => {
          if (!next.includes(codeItem)) next.unshift(codeItem);
        });
        return next.slice(0, 400);
      });
      if (!options?.silent) setNotice("Online barkod kaynagi urun bulamadi");
      return null;
    }

    const barcode = matchedBarcode || found.barcode;
    setBarcodeDb((prev) => ({ ...prev, [barcode]: found.entry }));
    setMissingBarcodes((prev) => prev.filter((item) => !lookupQueue.includes(item)));
    syncProductFormWithDbEntry(barcode, found.entry);
    if (!options?.silent) setNotice(`Online bulundu (${found.source}): ${found.entry.name}`);
    return found;
  };

  const fillProductFormFromBarcode = (code: string, options?: { silent?: boolean; tryOnline?: boolean }) => {
    const candidates = barcodeCandidates(code);
    if (!candidates.length) return false;
    const barcode = candidates[0];
    const matchedKey = candidates.find((item) => Boolean(barcodeDb[item]));
    const db = matchedKey ? barcodeDb[matchedKey] : undefined;
    if (!db) {
      if (!options?.silent) setNotice("Barkod yerel veritabaninda yok, online araniyor...");
      if (options?.tryOnline !== false) {
        void lookupBarcodeAndCache(barcode, { silent: Boolean(options?.silent), skipIfMissingMarked: true });
      }
      return false;
    }

    syncProductFormWithDbEntry(matchedKey ?? barcode, db);
    if (!options?.silent) setNotice(`Barkod bulundu: ${db.name}`);
    return true;
  };

  const processBarcode = (code: string) => {
    const candidates = barcodeCandidates(code);
    if (!candidates.length) return;
    const barcode = candidates[0];
    const now = Date.now();
    if (lastProcessedBarcodeRef.current.code === barcode && now - lastProcessedBarcodeRef.current.at < 180) {
      return;
    }
    lastProcessedBarcodeRef.current = { code: barcode, at: now };

    const local = candidates.map((candidate) => productsByBarcode.get(candidate)).find(Boolean);
    if (local) {
      addToCart(local, local.isMetered ? 1 : 1);
      setBarcodeValue("");
      return;
    }

    const foundInDb = fillProductFormFromBarcode(barcode, { silent: true, tryOnline: false });
    if (foundInDb) {
      setNotice("Barkod bulundu. Urunu kaydedip satisa acabilirsin.");
    } else {
      setNotice("Barkod yerelde yok, online veritabaninda araniyor...");
      void lookupBarcodeAndCache(barcode, { silent: false, skipIfMissingMarked: true });
    }
    setBarcodeValue("");
  };

  const processBarcodeFromInput = () => {
    const raw = barcodeInputRef.current?.value ?? barcodeValue;
    const normalized = normalizeBarcode(raw);
    if (normalized.length < MIN_BARCODE_LENGTH) return false;
    processBarcode(normalized);
    return true;
  };

  useEffect(() => {
    if (!salesContainer) return;
    const hostWindow = salesContainer.ownerDocument.defaultView ?? window;

    const flushScannerBuffer = () => {
      const normalized = normalizeBarcode(scannerBufferRef.current);
      scannerBufferRef.current = "";
      if (scannerTimerRef.current) {
        hostWindow.clearTimeout(scannerTimerRef.current);
        scannerTimerRef.current = null;
      }
      if (normalized.length >= MIN_BARCODE_LENGTH) {
        processBarcode(normalized);
        return;
      }
      // Some scanners write directly to the input and only send Enter/Tab as key event.
      processBarcodeFromInput();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      const targetTag = target?.tagName;
      const isEditable = targetTag === "INPUT" || targetTag === "TEXTAREA" || Boolean(target?.isContentEditable);
      if (isEditable && target !== barcodeInputRef.current) return;

      // When barcode input is focused, prefer key code mapping (Digit/Numpad)
      // so scanner output stays stable even if OS keyboard layout differs.
      if (target === barcodeInputRef.current) {
        if (event.key === "Enter" || event.key === "Tab" || event.code === "NumpadEnter") {
          event.preventDefault();
          const normalizedBuffer = normalizeBarcode(scannerBufferRef.current);
          if (normalizedBuffer.length >= MIN_BARCODE_LENGTH) {
            processBarcode(normalizedBuffer);
          } else {
            processBarcodeFromInput();
          }
          scannerBufferRef.current = "";
          if (scannerTimerRef.current) {
            hostWindow.clearTimeout(scannerTimerRef.current);
            scannerTimerRef.current = null;
          }
        }
        const focusedKey = /^Digit[0-9]$/.test(event.code)
          ? event.code.replace("Digit", "")
          : /^Numpad[0-9]$/.test(event.code)
            ? event.code.replace("Numpad", "")
            : /^[0-9A-Za-z]$/.test(event.key)
              ? event.key
              : "";
        if (focusedKey) {
          scannerBufferRef.current += focusedKey;
          if (scannerTimerRef.current) hostWindow.clearTimeout(scannerTimerRef.current);
          scannerTimerRef.current = hostWindow.setTimeout(() => {
            flushScannerBuffer();
          }, SCANNER_IDLE_FLUSH_MS);
        }
        return;
      }

      if (event.key === "Enter" || event.key === "Tab" || event.code === "NumpadEnter") {
        if (!scannerBufferRef.current && target !== barcodeInputRef.current) return;
        event.preventDefault();
        flushScannerBuffer();
        return;
      }
      const keyChar = /^[0-9A-Za-z]$/.test(event.key)
        ? event.key
        : /^Digit[0-9]$/.test(event.code)
          ? event.code.replace("Digit", "")
        : /^Numpad[0-9]$/.test(event.code)
          ? event.code.replace("Numpad", "")
          : "";
      if (!keyChar) return;

      scannerBufferRef.current += keyChar;
      setBarcodeValue(scannerBufferRef.current);
      if (scannerTimerRef.current) hostWindow.clearTimeout(scannerTimerRef.current);
      scannerTimerRef.current = hostWindow.setTimeout(() => {
        flushScannerBuffer();
      }, SCANNER_IDLE_FLUSH_MS);
    };

    hostWindow.addEventListener("keydown", onKeyDown);
    return () => {
      hostWindow.removeEventListener("keydown", onKeyDown);
      if (scannerTimerRef.current) {
        hostWindow.clearTimeout(scannerTimerRef.current);
        scannerTimerRef.current = null;
      }
      scannerBufferRef.current = "";
    };
  }, [processBarcode, salesContainer]);

  useEffect(() => {
    if (!salesContainer) return;
    const normalized = normalizeBarcode(barcodeValue);
    if (normalized.length < INPUT_AUTO_PROCESS_MIN_LENGTH) return;

    const timer = window.setTimeout(() => {
      if (normalizeBarcode(barcodeInputRef.current?.value ?? barcodeValue) !== normalized) return;
      processBarcode(normalized);
    }, INPUT_AUTO_PROCESS_MS);

    return () => window.clearTimeout(timer);
  }, [barcodeValue, processBarcode, salesContainer]);

  useEffect(() => {
    const normalized = normalizeBarcode(productForm.barcode);
    if (normalized.length < MIN_BARCODE_LENGTH) {
      lastProductLookupRef.current = "";
      return;
    }
    if (lastProductLookupRef.current === normalized) return;

    const timer = window.setTimeout(() => {
      if (fillProductFormFromBarcode(normalized, { silent: true, tryOnline: false })) {
        lastProductLookupRef.current = normalized;
      }
    }, 140);

    return () => window.clearTimeout(timer);
  }, [productForm.barcode, barcodeDb]);

  const createUniqueBarcode = () => {
    const existing = new Set<string>([
      ...products.map((item) => normalizeBarcode(item.barcode)),
      ...Object.keys(barcodeDb).map((item) => normalizeBarcode(item)),
    ]);
    for (let i = 0; i < 40; i += 1) {
      const next = buildInternalEan13();
      if (!existing.has(next)) return next;
    }
    return "";
  };

  const generateBarcodeForForm = () => {
    const generated = createUniqueBarcode();
    if (!generated) {
      setNotice("Barkod uretilemedi, tekrar dene");
      return;
    }
    setProductForm((prev) => ({ ...prev, barcode: generated }));
    setNotice(`Yeni barkod olusturuldu: ${generated}`);
  };

  const generateBarcodeForProduct = (product: Product) => {
    const generated = createUniqueBarcode();
    if (!generated) {
      setNotice("Barkod uretilemedi, tekrar dene");
      return;
    }
    const oldBarcode = normalizeBarcode(product.barcode);
    setProducts((prev) => prev.map((item) => (item.id === product.id ? { ...item, barcode: generated } : item)));
    setBarcodeDb((prev) => {
      const next = { ...prev };
      if (oldBarcode && next[oldBarcode]) delete next[oldBarcode];
      next[generated] = {
        name: product.name,
        brand: product.brand,
        category: product.category,
        imageUrl: product.imageUrl,
      };
      return next;
    });
    setNotice(`${product.name} icin barkod olusturuldu: ${generated}`);
  };

  const handleProductSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = productForm.name.trim();
    const barcode = normalizeBarcode(productForm.barcode);
    const price = Number(productForm.price);
    const stock = Number(productForm.stock);
    const minStock = Number(productForm.minStock);
    if (!name || !barcode || !Number.isFinite(price) || price <= 0 || !Number.isFinite(stock) || stock < 0) {
      setNotice("Urun formunu eksiksiz doldur");
      return;
    }
    if (products.some((product) => normalizeBarcode(product.barcode) === barcode && product.id !== editingProductId)) {
      setNotice("Bu barkod zaten kayitli");
      return;
    }

    const next: Product = {
      id: editingProductId ?? nowId(),
      name,
      barcode,
      category: productForm.category.trim() || "Genel Nalburiye",
      brand: productForm.brand.trim() || "Genel Marka",
      price,
      stock,
      minStock: Number.isFinite(minStock) && minStock >= 0 ? minStock : 10,
      isMetered: productForm.isMetered,
      unit: productForm.isMetered ? "Metre" : "Adet",
      color: productForm.color,
      imageUrl: productForm.imageUrl.trim() || defaultImage,
    };

    setProducts((prev) => {
      if (editingProductId) return prev.map((item) => (item.id === editingProductId ? next : item));
      return [next, ...prev];
    });
    setBarcodeDb((prev) => ({ ...prev, [barcode]: { name: next.name, brand: next.brand, category: next.category, imageUrl: next.imageUrl } }));
    setMissingBarcodes((prev) => prev.filter((item) => item !== barcode));
    setProductForm(defaultProductForm);
    setEditingProductId(null);
    setNotice(`${next.name} kaydedildi`);
  };

  const checkoutCore = (withPrint: boolean) => {
    if (!shiftState.isOpen) {
      setNotice("Satis icin once vardiya acilisi yapilmali");
      return;
    }
    if (!cartLines.length) {
      setNotice("Sepet bos");
      return;
    }

    if (effectiveDiscountRate > activeDiscountLimit) {
      setNotice(`Bu kullanicinin indirim limiti %${activeDiscountLimit.toFixed(0)}`);
      return;
    }

    if (paymentMethod === "Veresiye") {
      if (!selectedCustomer) {
        setNotice("Veresiye satis icin cari sec");
        return;
      }
      if (selectedCustomer.balance + payableAmount > selectedCustomer.riskLimit) {
        setNotice(`Risk limiti asiliyor. Limit: ${money(selectedCustomer.riskLimit)} | Bakiye: ${money(selectedCustomer.balance)}`);
        return;
      }
    }

    const normalizedPaymentMeta = normalizePaymentMeta(paymentMeta);
    if (paymentMethodNeedsBankMeta(paymentMethod)) {
      if (!normalizedPaymentMeta.bankName) {
        setNotice("Banka secimi zorunlu");
        return;
      }
      if (!normalizedPaymentMeta.posDevice) {
        setNotice("POS cihazi secimi zorunlu");
        return;
      }
      if (paymentMethodNeedsSlip(paymentMethod) && !normalizedPaymentMeta.posSlipNo) {
        setNotice("Kart islemlerinde slip no zorunlu");
        return;
      }
      if (normalizedPaymentMeta.posSlipNo && !/^\d{4,20}$/.test(normalizedPaymentMeta.posSlipNo)) {
        setNotice("Slip no sadece 4-20 rakam olmali");
        return;
      }
    }

    const lines: SaleLine[] = cartLines.map((line) => ({
      productId: line.productId,
      name: line.product.name,
      barcode: line.product.barcode,
      unitPrice: line.product.price,
      quantity: line.quantity,
      unit: line.product.unit,
      lineTotal: line.total,
    }));

    const record: SaleRecord = {
      id: nowId(),
      receiptNo: receiptNo(),
      createdAt: new Date().toISOString(),
      subtotal: totalAmount,
      discountRate: effectiveDiscountRate,
      discountAmount,
      total: payableAmount,
      itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
      paymentMethod,
      paymentMeta: paymentMethodNeedsBankMeta(paymentMethod) ? normalizedPaymentMeta : undefined,
      lines,
      customerId: paymentMethod === "Veresiye" ? selectedCustomerId : undefined,
      customerName: paymentMethod === "Veresiye" ? selectedCustomer?.name : undefined,
      dueDate: paymentMethod === "Veresiye" ? dueDate : undefined,
    };

    setProducts((prev) => prev.map((product) => {
      const line = cart.find((item) => item.productId === product.id);
      if (!line) return product;
      return { ...product, stock: Number(Math.max(0, product.stock - line.quantity).toFixed(3)) };
    }));
    setSales((prev) => [record, ...prev]);

    if (paymentMethod === "Veresiye") {
      setCustomers((prev) => prev.map((customer) => (customer.id === selectedCustomerId ? { ...customer, balance: Number((customer.balance + payableAmount).toFixed(2)) } : customer)));
    }

    setCart([]);
    setDiscountRate(0);
    setPaymentMeta(defaultPaymentMeta);
    setNotice(`Satis tamamlandi. Fis: ${record.receiptNo}`);
    focusBarcodeInput();
    if (paymentMethod === "Veresiye" && selectedCustomer) {
      setDueDate(addDays(selectedCustomer.defaultDueDays));
    }

    if (withPrint) {
      printReceipt(record, false);
    }
  };

  const openShift = () => {
    if (shiftState.isOpen) {
      setNotice("Vardiya zaten acik");
      return;
    }
    if (!activeUser) return;
    const openingCash = Number(openingCashInput.replace(",", "."));
    if (!Number.isFinite(openingCash) || openingCash < 0) {
      setNotice("Acilis nakdi gecersiz");
      return;
    }
    const now = new Date().toISOString();
    setShiftState({
      isOpen: true,
      sessionId: nowId(),
      openedAt: now,
      openedBy: activeUser.name,
      openingCash: Number(openingCash.toFixed(2)),
    });
    setClosingCashInput("");
    setNotice(`Vardiya acildi: ${activeUser.name}`);
  };

  const closeShift = () => {
    if (!shiftState.isOpen || !shiftState.sessionId || !shiftState.openedAt) {
      setNotice("Acilik vardiya yok");
      return;
    }
    if (!activeUser) return;
    const closingCash = Number(closingCashInput.replace(",", "."));
    if (!Number.isFinite(closingCash) || closingCash < 0) {
      setNotice("Kapanis kasasi gecersiz");
      return;
    }
    const record: ShiftRecord = {
      id: shiftState.sessionId,
      openedAt: shiftState.openedAt,
      openedBy: shiftState.openedBy ?? "Bilinmiyor",
      openingCash: Number((shiftState.openingCash ?? 0).toFixed(2)),
      closedAt: new Date().toISOString(),
      closedBy: activeUser.name,
      closingCash: Number(closingCash.toFixed(2)),
      expectedCash: expectedCashOnClose,
      difference: Number((closingCash - expectedCashOnClose).toFixed(2)),
    };
    setShiftHistory((prev) => [record, ...prev].slice(0, 120));
    setShiftState(defaultShiftState);
    setCart([]);
    setDiscountRate(0);
    setNotice(`Vardiya kapandi. Kasa farki: ${money(record.difference)}`);
  };

  const voidSale = (saleId: string) => {
    const sale = sales.find((item) => item.id === saleId);
    if (!sale || sale.voidedAt) {
      setNotice("Satis kaydi bulunamadi veya zaten iptal edildi");
      return;
    }
    const reason = window.prompt("Satis iptal nedeni", "Musteri iadesi")?.trim();
    if (!reason) {
      setNotice("Iptal icin neden zorunlu");
      return;
    }
    if (!activeUser) return;

    setProducts((prev) =>
      prev.map((product) => {
        const line = sale.lines.find((item) => item.productId === product.id);
        if (!line) return product;
        return { ...product, stock: Number((product.stock + line.quantity).toFixed(3)) };
      })
    );

    if (sale.paymentMethod === "Veresiye" && sale.customerId) {
      setCustomers((prev) =>
        prev.map((customer) =>
          customer.id === sale.customerId
            ? { ...customer, balance: Number(Math.max(0, customer.balance - sale.total).toFixed(2)) }
            : customer
        )
      );
    }

    const voidedAt = new Date().toISOString();
    setSales((prev) =>
      prev.map((item) =>
        item.id === sale.id
          ? {
              ...item,
              voidedAt,
              voidReason: reason,
              voidedBy: activeUser.name,
            }
          : item
      )
    );
    setVoidLogs((prev) => [
      {
        id: nowId(),
        saleId: sale.id,
        receiptNo: sale.receiptNo,
        createdAt: voidedAt,
        reason,
        total: sale.total,
        paymentMethod: sale.paymentMethod,
        customerName: sale.customerName,
        voidedBy: activeUser.name,
      },
      ...prev,
    ]);
    setNotice(`Satis iptal edildi: ${sale.receiptNo}`);
  };

  const printReceipt = (
    sale: Pick<SaleRecord, "receiptNo" | "createdAt" | "paymentMethod" | "paymentMeta" | "lines" | "total" | "itemCount" | "customerName" | "dueDate" | "subtotal" | "discountRate" | "discountAmount">,
    draft: boolean
  ) => {
    if (!sale.lines.length) {
      setNotice("Fis icin urun olmali");
      return;
    }
    const rows = sale.lines
      .map((line) => `<tr><td><div>${escapeHtml(line.name)}</div><div class="muted">${escapeHtml(line.barcode)}</div></td><td class="right">${escapeHtml(fmtQty(line.quantity, line.unit))}</td><td class="right">${money(line.lineTotal)}</td></tr>`)
      .join("");
    const customerRow = sale.customerName ? `<div class="row"><span>Cari</span><span>${escapeHtml(sale.customerName)}</span></div>` : "";
    const dueRow = sale.dueDate ? `<div class="row"><span>Vade</span><span>${escapeHtml(sale.dueDate)}</span></div>` : "";
    const bankRow = sale.paymentMeta?.bankName ? `<div class="row"><span>Banka/POS</span><span>${escapeHtml(sale.paymentMeta.bankName)}</span></div>` : "";
    const posDeviceRow = sale.paymentMeta?.posDevice ? `<div class="row"><span>POS Cihaz</span><span>${escapeHtml(sale.paymentMeta.posDevice)}</span></div>` : "";
    const slipRow = sale.paymentMeta?.posSlipNo ? `<div class="row"><span>Slip No</span><span>${escapeHtml(sale.paymentMeta.posSlipNo)}</span></div>` : "";
    const approvalRow = sale.paymentMeta?.approvalCode ? `<div class="row"><span>Onay</span><span>${escapeHtml(sale.paymentMeta.approvalCode)}</span></div>` : "";
    const installmentRow = sale.paymentMethod === "Kredi Karti" ? `<div class="row"><span>Taksit</span><span>${sale.paymentMeta?.installment ?? 1}</span></div>` : "";
    const cardRow = sale.paymentMeta?.maskedPan ? `<div class="row"><span>Kart</span><span>${escapeHtml(sale.paymentMeta.maskedPan)}</span></div>` : "";
    const logoRow = printer.logoUrl ? `<div class="center" style="margin-bottom:6px;"><img src="${escapeHtml(printer.logoUrl)}" alt="logo" style="max-height:44px;max-width:120px;object-fit:contain" /></div>` : "";
    const body = `<div class="sheet">
      ${logoRow}
      <div class="center" style="font-size:${printer.receiptFontSize + 3}px;font-weight:700;">${escapeHtml(printer.storeName)}</div>
      <div class="center muted">Model: ${escapeHtml(printer.model)}</div>
      <div class="line"></div>
      <div class="row"><span>Fis No</span><span>${escapeHtml(sale.receiptNo)}</span></div>
      <div class="row"><span>Tarih</span><span>${new Date(sale.createdAt).toLocaleString("tr-TR")}</span></div>
      <div class="row"><span>Odeme</span><span>${escapeHtml(sale.paymentMethod)}</span></div>
      ${bankRow}
      ${posDeviceRow}
      ${slipRow}
      ${approvalRow}
      ${installmentRow}
      ${cardRow}
      ${customerRow}
      ${dueRow}
      <div class="row"><span>Durum</span><span>${draft ? "Onizleme" : "Satis"}</span></div>
      <div class="line"></div>
      <table><tbody>${rows}</tbody></table>
      <div class="line"></div>
      <div class="row"><span>Toplam Kalem</span><span>${Number(sale.itemCount.toFixed(3)).toString().replace(".", ",")}</span></div>
      <div class="row"><span>Ara Toplam</span><span>${money(sale.subtotal)}</span></div>
      <div class="row"><span>Indirim (%${sale.discountRate})</span><span>-${money(sale.discountAmount)}</span></div>
      <div class="row" style="font-size:${printer.receiptFontSize + 2}px;font-weight:700"><span>Genel Toplam</span><span>${money(sale.total)}</span></div>
      <div class="line"></div>
      <div class="center muted">${escapeHtml(printer.footerNote)}</div>
    </div>`;
    const copies = Math.max(1, Math.min(3, printer.receiptCopies));
    for (let i = 0; i < copies; i += 1) {
      if (!openPrintWindow(`${printer.storeName} Fis`, body, { widthMm: 80, baseFontPx: printer.receiptFontSize })) {
        setNotice("Popup engeli var. Yazdirma penceresi acilmadi");
        return;
      }
    }
  };

  const printLabel = (product: Product) => {
    const fallbackBarcode = normalizeBarcode(product.barcode) || createUniqueBarcode();
    if (!fallbackBarcode) {
      setNotice("Etiket icin barkod olusturulamadi");
      return;
    }
    const barcodeSvg = renderBarcodeSvg(fallbackBarcode);
    const barcodeBlock = barcodeSvg
      ? `<div class="center" style="margin-top:8px">${barcodeSvg}</div>`
      : "";
    const body = `<div class="sheet"><div class="center" style="font-size:${printer.labelFontSize + 2}px;font-weight:700">${escapeHtml(product.name)}</div>
      <div class="center muted" style="font-size:${Math.max(12, printer.labelFontSize - 1)}px">${escapeHtml(product.brand)} | ${escapeHtml(product.category)}</div>
      <div class="line"></div><div class="center" style="font-size:${printer.labelFontSize + 5}px;font-weight:700">${money(product.price)}</div>
      ${barcodeBlock}
      <div class="center muted" style="font-size:${Math.max(12, printer.labelFontSize - 1)}px;margin-top:4px">Barkod: ${escapeHtml(fallbackBarcode)}</div></div>`;
    openPrintWindow(`Etiket - ${product.name}`, body, { widthMm: 58, baseFontPx: printer.labelFontSize });
  };

  const handleCollection = () => {
    if (!shiftState.isOpen) {
      setNotice("Tahsilat icin once vardiya acilisi yapilmali");
      return;
    }
    const customer = customers.find((c) => c.id === collectionCustomerId);
    const amount = Number(collectionAmount.replace(",", "."));
    if (!customer || !Number.isFinite(amount) || amount <= 0) {
      setNotice("Tahsilat bilgisi gecersiz");
      return;
    }
    const normalizedCollectionMeta = normalizePaymentMeta(collectionPaymentMeta);
    if (paymentMethodNeedsBankMeta(collectionMethod)) {
      if (!normalizedCollectionMeta.bankName) {
        setNotice("Tahsilatta banka secimi zorunlu");
        return;
      }
      if (!normalizedCollectionMeta.posDevice) {
        setNotice("Tahsilatta POS cihazi secimi zorunlu");
        return;
      }
      if (paymentMethodNeedsSlip(collectionMethod) && !normalizedCollectionMeta.posSlipNo) {
        setNotice("Kart tahsilatinda slip no zorunlu");
        return;
      }
      if (normalizedCollectionMeta.posSlipNo && !/^\d{4,20}$/.test(normalizedCollectionMeta.posSlipNo)) {
        setNotice("Tahsilat slip no sadece 4-20 rakam olmali");
        return;
      }
    }
    const collected = Math.min(amount, customer.balance);
    setCustomers((prev) => prev.map((c) => (c.id === customer.id ? { ...c, balance: Number((c.balance - collected).toFixed(2)) } : c)));
    setCollections((prev) => [
      {
        id: nowId(),
        customerId: customer.id,
        customerName: customer.name,
        amount: collected,
        paymentMethod: collectionMethod,
        paymentMeta: paymentMethodNeedsBankMeta(collectionMethod) ? normalizedCollectionMeta : undefined,
        note: collectionNote.trim(),
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);

    setCollectionAmount("");
    setCollectionNote("");
    setCollectionPaymentMeta(defaultPaymentMeta);
    setNotice(`Tahsilat kaydedildi: ${customer.name} - ${money(collected)}`);
  };

  const addCustomer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = customerForm.name.trim();
    const phone = customerForm.phone.trim();
    const riskLimit = Number(customerForm.riskLimit);
    const defaultDueDays = Number(customerForm.defaultDueDays);
    if (!name || !Number.isFinite(riskLimit) || riskLimit <= 0) {
      setNotice("Cari bilgisi eksik");
      return;
    }

    setCustomers((prev) => [
      {
        id: nowId(),
        name,
        phone,
        riskLimit,
        defaultDueDays: Number.isFinite(defaultDueDays) && defaultDueDays > 0 ? defaultDueDays : 30,
        balance: 0,
      },
      ...prev,
    ]);
    setCustomerForm(defaultCustomerForm);
    setNotice(`${name} cari hesabi olusturuldu`);
  };

  const parkCart = () => {
    if (!cart.length) {
      setNotice("Askıya almak icin sepette urun olmali");
      return;
    }
    const entry: ParkedCart = {
      id: nowId(),
      label: `${cartLines[0]?.product.name ?? "Sepet"} +${Math.max(0, cartLines.length - 1)}`,
      createdAt: new Date().toISOString(),
      cart,
      paymentMethod,
      paymentMeta: normalizePaymentMeta(paymentMeta),
      selectedCustomerId,
      dueDate,
      discountRate: effectiveDiscountRate,
    };
    setParkedCarts((prev) => [entry, ...prev].slice(0, 30));
    setCart([]);
    setDiscountRate(0);
    setNotice("Sepet askiya alindi");
    focusBarcodeInput();
  };

  const loadParkedCart = (id: string) => {
    const found = parkedCarts.find((item) => item.id === id);
    if (!found) return;
    setCart(found.cart);
    setPaymentMethod(found.paymentMethod);
    setPaymentMeta(normalizePaymentMeta(found.paymentMeta));
    setSelectedCustomerId(found.selectedCustomerId);
    setDueDate(found.dueDate || addDays(30));
    handleDiscountRateChange(found.discountRate ?? 0);
    setParkedCarts((prev) => prev.filter((item) => item.id !== id));
    setNotice("Askidaki fis geri cagiriladi");
    focusBarcodeInput();
  };

  const deleteParkedCart = (id: string) => {
    setParkedCarts((prev) => prev.filter((item) => item.id !== id));
  };

  useEffect(() => {
    if (!salesContainer) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "F2") {
        event.preventDefault();
        barcodeInputRef.current?.focus();
      }
      if (event.key === "F4") {
        event.preventDefault();
        checkoutCore(false);
      }
      if (event.key === "F6") {
        event.preventDefault();
        checkoutCore(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [salesContainer, cartLines, paymentMethod, selectedCustomerId, dueDate, effectiveDiscountRate, payableAmount]);

  const openSalesWindow = () => {
    if (salesWindowRef.current && !salesWindowRef.current.closed) {
      salesWindowRef.current.focus();
      return;
    }
    const popup = window.open("", "nalburiye-satis-ekrani", "width=1640,height=920,left=60,top=30");
    if (!popup) {
      setNotice("Popup acilamadi");
      return;
    }
    popup.document.title = `${printer.storeName} - Satis Ekrani`;
    popup.document.body.style.margin = "0";
    popup.document.body.className = "bg-slate-950";
    document.querySelectorAll("style, link[rel='stylesheet']").forEach((node) => popup.document.head.appendChild(node.cloneNode(true)));
    const mount = popup.document.createElement("div");
    popup.document.body.appendChild(mount);
    salesWindowRef.current = popup;
    setSalesContainer(mount);
    setBarcodeValue("");
    scannerBufferRef.current = "";
    lastProcessedBarcodeRef.current = { code: "", at: 0 };
    setNotice("");
    popup.focus();
  };

  const openCustomerWindow = () => {
    if (customerWindowRef.current && !customerWindowRef.current.closed) {
      customerWindowRef.current.focus();
      return;
    }
    const popup = window.open("", "nalburiye-musteri-ekrani", "width=1366,height=768,left=90,top=40");
    if (!popup) {
      setNotice("Popup acilamadi");
      return;
    }
    popup.document.title = `${printer.storeName} - Musteri Ekrani`;
    popup.document.body.style.margin = "0";
    popup.document.body.className = "bg-slate-950";
    document.querySelectorAll("style, link[rel='stylesheet']").forEach((node) => popup.document.head.appendChild(node.cloneNode(true)));
    const mount = popup.document.createElement("div");
    popup.document.body.appendChild(mount);
    customerWindowRef.current = popup;
    setCustomerContainer(mount);
    popup.focus();
  };

  const startEdit = (product: Product) => {
    setEditingProductId(product.id);
    setProductForm({
      name: product.name,
      barcode: product.barcode,
      category: product.category,
      brand: product.brand,
      price: String(product.price),
      stock: String(product.stock),
      minStock: String(product.minStock),
      isMetered: product.isMetered,
      unit: product.unit,
      color: product.color,
      imageUrl: product.imageUrl,
    });
  };

  const printDraft = () => {
    printReceipt(
      {
        receiptNo: `ONIZ-${Date.now().toString().slice(-6)}`,
        createdAt: new Date().toISOString(),
        paymentMethod,
        paymentMeta: paymentMethodNeedsBankMeta(paymentMethod) ? normalizePaymentMeta(paymentMeta) : undefined,
        lines: cartLines.map((line) => ({
          productId: line.productId,
          name: line.product.name,
          barcode: line.product.barcode,
          unitPrice: line.product.price,
          quantity: line.quantity,
          unit: line.product.unit,
          lineTotal: line.total,
        })),
        subtotal: totalAmount,
        discountRate: effectiveDiscountRate,
        discountAmount,
        total: payableAmount,
        itemCount: totalItems,
        customerName: paymentMethod === "Veresiye" ? selectedCustomer?.name : undefined,
        dueDate: paymentMethod === "Veresiye" ? dueDate : undefined,
      },
      true
    );
  };

  const downloadLatestBackup = () => {
    const backups = safeParse<DailyBackup[]>(localStorage.getItem(DAILY_BACKUPS_KEY), []);
    const latest = backups[0];
    if (!latest) {
      setNotice("Indirilecek yedek bulunamadi");
      return;
    }
    const blob = new Blob([JSON.stringify(latest.payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `nalburiye-pos-yedek-${latest.date}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice(`Yedek indirildi: ${latest.date}`);
  };

  const restoreLatestBackup = () => {
    const backups = safeParse<DailyBackup[]>(localStorage.getItem(DAILY_BACKUPS_KEY), []);
    const latest = backups[0];
    if (!latest) {
      setNotice("Yedek bulunamadi");
      return;
    }
    if (!window.confirm(`Son yedek yuklensin mi? (${latest.date})`)) return;

    setProducts(normalizeProducts(latest.payload.products));
    setSales(normalizeSales(latest.payload.sales));
    setCustomers(latest.payload.customers ?? []);
    setCollections(normalizeCollectionRecords(latest.payload.collections));
    setParkedCarts(normalizeParkedCarts(latest.payload.parkedCarts));
    setBarcodeDb(latest.payload.barcodeDb ?? {});
    setShiftHistory(normalizeShiftHistory(latest.payload.shiftHistory));
    setVoidLogs(normalizeVoidLogs(latest.payload.voidLogs));
    setBarcodeApiSettings(normalizeBarcodeApiSettings(latest.payload.barcodeApiSettings));
    setMissingBarcodes(Array.isArray(latest.payload.missingBarcodes) ? latest.payload.missingBarcodes.map((item) => normalizeBarcode(String(item))).filter(Boolean) : []);
    setNotice(`Yedek geri yuklendi: ${latest.date}`);
  };

  const downloadStockBackup = () => {
    const visibleProducts = products.filter((product) => !product.hidden);
    const payload: StockBackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      products: visibleProducts,
      barcodeDb,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `urun-stok-yedek-${todayStamp()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice(`Urun-stok yedegi indirildi (${visibleProducts.length} urun)`);
  };

  const restoreStockBackup = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const raw = safeParse<Partial<StockBackupPayload> | null>(text, null);
      if (!raw || !Array.isArray(raw.products)) {
        setNotice("Yedek dosyasi gecersiz");
        return;
      }

      const nextProducts = normalizeProducts(raw.products).filter((item) => !item.hidden);
      if (!nextProducts.length) {
        setNotice("Yedekte gecerli urun bulunamadi");
        return;
      }
      if (!window.confirm(`Urun ve stok verileri geri yuklensin mi? (${nextProducts.length} urun)`)) return;

      setProducts(nextProducts);
      setCart([]);

      const rawDb = raw.barcodeDb;
      if (rawDb && typeof rawDb === "object") {
        const normalizedDb: Record<string, BarcodeDbEntry> = {};
        Object.entries(rawDb).forEach(([key, value]) => {
          const barcode = normalizeBarcode(key);
          if (!barcode || !value || typeof value !== "object") return;
          const entry = value as Partial<BarcodeDbEntry>;
          normalizedDb[barcode] = {
            name: String(entry.name ?? "").trim() || "Urun",
            brand: String(entry.brand ?? "").trim() || "Bilinmiyor",
            category: String(entry.category ?? "").trim() || "Genel",
            imageUrl: String(entry.imageUrl ?? "").trim() || defaultImage,
          };
        });
        setBarcodeDb(normalizedDb);
      }

      setNotice(`Urun-stok yedegi geri yuklendi (${nextProducts.length} urun)`);
    } catch {
      setNotice("Yedek dosyasi okunamadi");
    }
  };

  const mergeBarcodeDbFromProducts = () => {
    const merged: Record<string, BarcodeDbEntry> = {};
    products.forEach((product) => {
      const barcode = normalizeBarcode(product.barcode);
      if (!barcode) return;
      merged[barcode] = {
        name: product.name,
        brand: product.brand,
        category: product.category,
        imageUrl: product.imageUrl || defaultImage,
      };
    });
    setBarcodeDb((prev) => ({ ...prev, ...merged }));
    setNotice(`Urunlerden barkod veritabani guncellendi (${Object.keys(merged).length} kayit)`);
  };

  const downloadBarcodeDbTemplate = () => {
    const blob = new Blob([csvTemplateBarcodeDb], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "barcode-db-sablon.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportBarcodeDbCsv = () => {
    const rows = ["barcode,name,brand,category,imageUrl"];
    Object.entries(barcodeDb).forEach(([barcode, entry]) => {
      const line = [barcode, entry.name, entry.brand, entry.category, entry.imageUrl]
        .map((item) => `"${String(item ?? "").replace(/"/g, '""')}"`)
        .join(",");
      rows.push(line);
    });
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `barcode-db-${todayStamp()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice("Barkod veritabani CSV olarak indirildi");
  };

  const importBarcodeDbCsv = async (file: File | null | undefined) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseBarcodeDbCsv(text);
    if (!parsed.count) {
      setNotice("CSV icinde gecerli barkod kaydi bulunamadi");
      return;
    }
    setBarcodeDb((prev) => ({ ...prev, ...parsed.entries }));
    setMissingBarcodes([]);
    setNotice(`CSV barkod veritabani yüklendi: ${parsed.count} kayit`);
  };

  const lookupFromProductForm = async () => {
    const barcode = normalizeBarcode(productForm.barcode);
    if (barcode.length < MIN_BARCODE_LENGTH) {
      setNotice("Online sorgu icin barkod gir");
      return;
    }
    if (barcodeLookupBusy) {
      setNotice("Online arama zaten devam ediyor...");
      return;
    }
    setNotice(`Online araniyor: ${barcode}`);
    const found = await lookupBarcodeAndCache(barcode, { silent: false });
    if (!found) return;
    setProductForm((prev) => ({
      ...prev,
      barcode,
      name: prev.name || found.entry.name,
      brand: prev.brand || found.entry.brand,
      category: prev.category || found.entry.category,
      imageUrl: prev.imageUrl || found.entry.imageUrl,
    }));
  };

  const refreshMissingBarcodes = async () => {
    if (!missingBarcodes.length) {
      setNotice("Bulunamayan barkod listesi bos");
      return;
    }
    if (barcodeLookupBusy) return;

    const scanBatch = missingBarcodes.slice(0, 60);
    let foundCount = 0;
    for (const barcode of scanBatch) {
      const found = await lookupBarcodeAndCache(barcode, { silent: true, skipIfMissingMarked: false });
      if (found) foundCount += 1;
      await new Promise((resolve) => window.setTimeout(resolve, 140));
    }
    setNotice(`Bulunamayan tarama tamamlandi. Eslesen: ${foundCount}/${scanBatch.length}`);
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-[1520px] px-4 py-6 sm:px-6">
        <header className="mb-6 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            {printer.logoUrl ? <img src={printer.logoUrl} alt="Logo" className="h-12 w-12 rounded-lg object-cover" /> : <div className="grid h-12 w-12 place-items-center rounded-lg bg-amber-400/20 text-lg font-bold text-amber-200">KN</div>}
            <div>
              <p className="text-xs uppercase tracking-[0.28em] text-amber-300">KOKUCULAR POS</p>
              <h1 className="text-3xl font-semibold">{printer.storeName || COMPANY_NAME}</h1>
            </div>
          </div>
          <p className="mt-1 text-sm text-slate-400">Cari hesap, veresiye, tahsilat, metrajli satis, stok alarmi ve FY200E fis/etiket baski.</p>
        </header>

        <section className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3"><p className="text-xs text-slate-400">Kayitli urun</p><p className="text-2xl font-semibold">{visibleProductCount}</p></div>
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3"><p className="text-xs text-slate-400">Bugun satis</p><p className="text-2xl font-semibold">{todaySalesCount}</p></div>
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3"><p className="text-xs text-rose-200">Stok alarmi</p><p className="text-2xl font-semibold text-rose-100">{stockAlerts.length}</p></div>
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3"><p className="text-xs text-amber-200">Toplam alacak</p><p className="text-2xl font-semibold text-amber-100">{money(totalReceivable)}</p></div>
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3"><p className="text-xs text-slate-400">Toplam ciro</p><p className="text-2xl font-semibold">{money(totalRevenue)}</p></div>
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3"><p className="text-xs text-slate-400">Ort. sepet</p><p className="text-2xl font-semibold">{money(avgTicket)}</p></div>
        </section>

        <section className="mb-5 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-medium">Satis ve Musteri Ekrani</h2>
              <p className="text-sm text-slate-400">Satis popup acik kalsin, yonetim ekranini modallerle kullan.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={openSalesWindow} className="h-11 rounded-lg bg-emerald-500 px-5 text-sm font-semibold text-slate-950">Satis Ekranini Ac</button>
              <button type="button" onClick={openCustomerWindow} className="h-11 rounded-lg bg-cyan-500 px-5 text-sm font-semibold text-slate-950">Musteri Ekranini Ac</button>
            </div>
          </div>
          <div className="mt-3 grid gap-2 text-xs text-slate-400 sm:grid-cols-3">
            <p className="rounded-md bg-slate-950/70 px-2 py-1">F2: Barkod odagi</p>
            <p className="rounded-md bg-slate-950/70 px-2 py-1">F4: Satis tamamla</p>
            <p className="rounded-md bg-slate-950/70 px-2 py-1">F6: Tamamla + fis</p>
          </div>
        </section>

        <section className="mb-5 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="mb-3 text-sm text-slate-300">Hizli paneller</p>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <button type="button" onClick={() => setActiveModal("product")} className="h-11 rounded-lg bg-blue-500/20 text-sm text-blue-200">Urun Yonetimi</button>
            <button type="button" onClick={() => setActiveModal("customer")} className="h-11 rounded-lg bg-emerald-500/20 text-sm text-emerald-200">Cari ve Tahsilat</button>
            <button type="button" onClick={() => setActiveModal("inventory")} className="h-11 rounded-lg bg-rose-500/20 text-sm text-rose-200">Stok ve Etiket</button>
            <button type="button" onClick={() => setActiveModal("printer")} className="h-11 rounded-lg bg-amber-500/20 text-sm text-amber-200">Fis Yazici</button>
            <button type="button" onClick={() => setActiveModal("user")} className="h-11 rounded-lg bg-cyan-500/20 text-sm text-cyan-200">Kullanici Yetki</button>
            <button type="button" onClick={() => setActiveModal("shift")} className="h-11 rounded-lg bg-fuchsia-500/20 text-sm text-fuchsia-200">Vardiya</button>
            <button type="button" onClick={() => setActiveModal("logs")} className="h-11 rounded-lg bg-violet-500/20 text-sm text-violet-200 sm:col-span-2 xl:col-span-2">Islem Kayitlari</button>
          </div>
        </section>

        <section className="grid gap-4 xl:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs text-slate-400">Aktif kullanici</p>
            <p className="mt-1 text-lg font-semibold">{activeUser?.name} ({activeUser?.role})</p>
            <p className="mt-1 text-sm text-cyan-200">Indirim limiti: %{activeUser?.discountLimit ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs text-slate-400">Vardiya durumu</p>
            <p className={`mt-1 text-lg font-semibold ${shiftState.isOpen ? "text-emerald-300" : "text-rose-300"}`}>{shiftState.isOpen ? "Acik" : "Kapali"}</p>
            <p className="mt-1 text-sm text-slate-400">Beklenen kasa: {money(expectedCashOnClose)}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs text-slate-400">Son 3 satis</p>
            <div className="mt-2 space-y-1 text-sm">
              {sales.slice(0, 3).map((sale) => (
                <div key={sale.id} className="flex justify-between">
                  <span>{sale.receiptNo}</span>
                  <span className={sale.voidedAt ? "text-rose-300 line-through" : "text-emerald-300"}>{money(sale.total)}</span>
                </div>
              ))}
              {sales.length === 0 ? <p className="text-slate-500">Henuz satis yok.</p> : null}
            </div>
          </div>
        </section>

        <div className="mt-4 rounded-lg border border-cyan-500/20 bg-cyan-500/10 px-3 py-2 text-sm text-cyan-200">{notice}</div>
      </div>

      <AnimatePresence>
        {activeModal === "user" ? (
          <PanelModal title="Kullanici ve Yetki" onClose={() => setActiveModal(null)}>
            <p className="mb-3 text-sm text-slate-400">Indirim limiti kullanici bazli uygulanir. Satis aninda kontrol edilir.</p>
            <div className="grid gap-2 sm:grid-cols-[1fr_160px_130px]">
              <select value={activeUserId} onChange={(event) => setActiveUserId(event.target.value)} className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm">
                {users.map((user) => (
                  <option key={user.id} value={user.id}>{user.name} ({user.role})</option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                max="50"
                value={activeUser?.discountLimit ?? 0}
                onChange={(event) => {
                  const next = Math.max(0, Math.min(50, Number(event.target.value) || 0));
                  setUsers((prev) => prev.map((item) => (item.id === activeUserId ? { ...item, discountLimit: next } : item)));
                  if (discountRate > next) setDiscountRate(next);
                }}
                className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm"
              />
              <div className="grid place-items-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-xs text-cyan-100">Limit %{activeUser?.discountLimit ?? 0}</div>
            </div>
          </PanelModal>
        ) : null}

        {activeModal === "shift" ? (
          <PanelModal title="Vardiya Acilis/Kapanis" onClose={() => setActiveModal(null)}>
            {!shiftState.isOpen ? (
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <input
                  value={openingCashInput}
                  onChange={(event) => setOpeningCashInput(event.target.value)}
                  placeholder="Acilis kasasi"
                  className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm font-medium text-slate-100 placeholder:text-slate-500"
                />
                <button type="button" onClick={openShift} className="h-10 rounded-lg bg-emerald-500 px-4 text-sm font-semibold text-slate-950">Vardiya Ac</button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-sm">
                  <p>Acilis: {shiftState.openedAt ? new Date(shiftState.openedAt).toLocaleString("tr-TR") : "-"}</p>
                  <p>Personel: {shiftState.openedBy}</p>
                  <p>Acilis kasasi: {money(shiftState.openingCash ?? 0)}</p>
                  <p>Nakit satis: {money(shiftCashSales)}</p>
                  <p>Nakit tahsilat: {money(shiftCashCollections)}</p>
                  <p className="font-semibold text-amber-300">Beklenen kasa: {money(expectedCashOnClose)}</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                  <input
                    value={closingCashInput}
                    onChange={(event) => setClosingCashInput(event.target.value)}
                    placeholder="Sayilan kapanis kasasi"
                    className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm font-medium text-slate-100 placeholder:text-slate-500"
                  />
                  <button type="button" onClick={closeShift} className="h-10 rounded-lg bg-rose-500 px-4 text-sm font-semibold text-white">Vardiya Kapat</button>
                </div>
              </div>
            )}
          </PanelModal>
        ) : null}

        {activeModal === "product" ? (
          <PanelModal title="Urun Yonetimi" onClose={() => setActiveModal(null)}>
            <div className="mb-3 rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md bg-slate-950/80 px-2 py-1">Yerel barkod DB: {Object.keys(barcodeDb).length}</span>
                <span className="rounded-md bg-slate-950/80 px-2 py-1">Bulunamayan barkod: {missingBarcodes.length}</span>
                {barcodeLookupBusy ? <span className="rounded-md bg-amber-500/20 px-2 py-1 text-amber-200">Online arama yapiliyor...</span> : null}
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <button type="button" onClick={mergeBarcodeDbFromProducts} className="h-9 rounded-lg bg-slate-800 text-xs text-slate-200">Urunlerden Veritabani Guncelle</button>
                <button type="button" onClick={() => setMissingBarcodes([])} className="h-9 rounded-lg bg-rose-500/20 text-xs text-rose-200">Bulunamayan Listeyi Temizle</button>
                <button type="button" onClick={() => void refreshMissingBarcodes()} className="h-9 rounded-lg bg-amber-500/20 text-xs text-amber-200">Bulunamayanlari Yeniden Tara (60)</button>
                <button type="button" onClick={exportBarcodeDbCsv} className="h-9 rounded-lg bg-emerald-500/20 text-xs text-emerald-200">Barkod DB CSV Disa Aktar</button>
                <button type="button" onClick={downloadBarcodeDbTemplate} className="h-9 rounded-lg bg-cyan-500/20 text-xs text-cyan-200">CSV Sablon Indir</button>
              </div>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  void importBarcodeDbCsv(event.target.files?.[0]);
                  event.currentTarget.value = "";
                }}
                className="mt-2 w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-slate-100"
              />
            </div>

            <div className="mb-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <p className="mb-2 text-xs uppercase tracking-[0.2em] text-slate-400">Online Barkod Kaynaklari</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={barcodeApiSettings.provider}
                  onChange={(event) => setBarcodeApiSettings((prev) => ({ ...prev, provider: event.target.value as BarcodeApiProvider }))}
                  className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm"
                >
                  <option value="auto">Auto (onerilen)</option>
                  <option value="openfoodfacts">OpenFoodFacts (ucretsiz)</option>
                  <option value="upcitemdb">UPCitemdb</option>
                  <option value="barcodelookup">BarcodeLookup</option>
                  <option value="goupc">Go-UPC (genis yelpaze)</option>
                </select>
                <input
                  value={barcodeApiSettings.timeoutMs}
                  onChange={(event) => setBarcodeApiSettings((prev) => ({ ...prev, timeoutMs: Math.max(2000, Math.min(10000, Number(event.target.value) || 4200)) }))}
                  type="number"
                  min="2000"
                  max="10000"
                  step="100"
                  placeholder="Timeout (ms)"
                  className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm"
                />
                <input
                  value={barcodeApiSettings.upcItemDbApiKey}
                  onChange={(event) => setBarcodeApiSettings((prev) => ({ ...prev, upcItemDbApiKey: event.target.value.trim() }))}
                  placeholder="UPCitemdb API Key (opsiyonel)"
                  className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm sm:col-span-2"
                />
                <input
                  value={barcodeApiSettings.barcodeLookupApiKey}
                  onChange={(event) => setBarcodeApiSettings((prev) => ({ ...prev, barcodeLookupApiKey: event.target.value.trim() }))}
                  placeholder="BarcodeLookup API Key (opsiyonel)"
                  className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm sm:col-span-2"
                />
                <input
                  value={barcodeApiSettings.goUpcApiKey}
                  onChange={(event) => setBarcodeApiSettings((prev) => ({ ...prev, goUpcApiKey: event.target.value.trim() }))}
                  placeholder="Go-UPC API Key (opsiyonel)"
                  className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm sm:col-span-2"
                />
                <label className="sm:col-span-2 flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-300">
                  Derin arama (GTIN varyasyonlari + coklu kaynak)
                  <input
                    type="checkbox"
                    checked={barcodeApiSettings.deepSearch}
                    onChange={(event) => setBarcodeApiSettings((prev) => ({ ...prev, deepSearch: event.target.checked }))}
                    className="h-4 w-4 accent-cyan-400"
                  />
                </label>
              </div>
              <p className="mt-2 text-xs text-slate-400">Onerilen: Provider Auto, Derin arama acik. API key girildikce kapsama artar.</p>
            </div>

            <form onSubmit={handleProductSubmit} className="space-y-2">
              <input
                value={productForm.barcode}
                onChange={(e) => setProductForm((p) => ({ ...p, barcode: e.target.value }))}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  const normalized = normalizeBarcode(productForm.barcode);
                  if (normalized.length >= MIN_BARCODE_LENGTH) fillProductFormFromBarcode(normalized);
                }}
                placeholder="Barkod"
                className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm"
              />
              <div className="grid grid-cols-3 gap-2">
                <button type="button" onClick={() => fillProductFormFromBarcode(productForm.barcode, { tryOnline: false })} className="h-9 rounded-lg bg-slate-800 text-xs text-slate-200">
                  Yerel DB'den Doldur
                </button>
                <button type="button" onClick={generateBarcodeForForm} className="h-9 rounded-lg bg-violet-500/30 text-xs font-semibold text-violet-100">
                  Barkod Uret
                </button>
                <button
                  type="button"
                  disabled={barcodeLookupBusy}
                  onClick={() => void lookupFromProductForm()}
                  className="h-9 rounded-lg bg-cyan-500 text-xs font-semibold text-slate-950 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-300"
                >
                  {barcodeLookupBusy ? "Online Araniyor..." : "Online Bilgi Getir"}
                </button>
              </div>
              <input value={productForm.name} onChange={(e) => setProductForm((p) => ({ ...p, name: e.target.value }))} placeholder="Urun adi" className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <input value={productForm.brand} onChange={(e) => setProductForm((p) => ({ ...p, brand: e.target.value }))} placeholder="Marka" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
                <input value={productForm.category} onChange={(e) => setProductForm((p) => ({ ...p, category: e.target.value }))} placeholder="Kategori" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
                <input value={productForm.price} onChange={(e) => setProductForm((p) => ({ ...p, price: e.target.value }))} placeholder="Fiyat" type="number" min="0" step="0.01" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
                <input value={productForm.stock} onChange={(e) => setProductForm((p) => ({ ...p, stock: e.target.value }))} placeholder="Stok" type="number" min="0" step="0.01" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input value={productForm.minStock} onChange={(e) => setProductForm((p) => ({ ...p, minStock: e.target.value }))} placeholder="Alarm min stok" type="number" min="0" step="0.01" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
                <select value={productForm.color} onChange={(e) => setProductForm((p) => ({ ...p, color: e.target.value as ProductColor }))} className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm">
                  <option value="amber">Sari</option><option value="blue">Mavi</option><option value="emerald">Yesil</option><option value="orange">Turuncu</option><option value="violet">Mor</option>
                </select>
              </div>
              <input value={productForm.imageUrl} onChange={(e) => setProductForm((p) => ({ ...p, imageUrl: e.target.value }))} placeholder="Resim URL" className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={productForm.isMetered} onChange={(e) => setProductForm((p) => ({ ...p, isMetered: e.target.checked, unit: e.target.checked ? "Metre" : "Adet" }))} className="h-4 w-4 accent-cyan-400" />Metrajli satis</label>
                <span className="text-slate-400">Birim: {productForm.isMetered ? "Metre" : "Adet"}</span>
              </div>
              <input
                type="file"
                accept="image/*"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  const dataUrl = await toDataUrl(file);
                  setProductForm((prev) => ({ ...prev, imageUrl: dataUrl }));
                }}
                className="w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-slate-100"
              />
              <div className="flex gap-2">
                <button type="submit" className="h-10 flex-1 rounded-lg bg-blue-500 text-sm font-semibold">{editingProductId ? "Urunu Guncelle" : "Urunu Kaydet"}</button>
                {editingProductId ? <button type="button" onClick={() => { setEditingProductId(null); setProductForm(defaultProductForm); }} className="h-10 rounded-lg bg-slate-800 px-4 text-sm">Iptal</button> : null}
              </div>
            </form>
          </PanelModal>
        ) : null}

        {activeModal === "customer" ? (
          <PanelModal title="Cari Hesap ve Tahsilat" onClose={() => setActiveModal(null)}>
            <form onSubmit={addCustomer} className="mb-3 grid gap-2">
              <input value={customerForm.name} onChange={(e) => setCustomerForm((p) => ({ ...p, name: e.target.value }))} placeholder="Cari adi" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              <input value={customerForm.phone} onChange={(e) => setCustomerForm((p) => ({ ...p, phone: e.target.value }))} placeholder="Telefon" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <input value={customerForm.riskLimit} onChange={(e) => setCustomerForm((p) => ({ ...p, riskLimit: e.target.value }))} placeholder="Risk limiti" type="number" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
                <input value={customerForm.defaultDueDays} onChange={(e) => setCustomerForm((p) => ({ ...p, defaultDueDays: e.target.value }))} placeholder="Vade gun" type="number" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              </div>
              <button type="submit" className="h-10 rounded-lg bg-emerald-500 text-sm font-semibold text-slate-950">Cari Ekle</button>
            </form>
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <p className="mb-2 text-sm font-medium">Tahsilat</p>
              <div className="grid gap-2">
                <select value={collectionCustomerId} onChange={(e) => setCollectionCustomerId(e.target.value)} className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm">
                  <option value="">Cari sec</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.name}</option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input value={collectionAmount} onChange={(e) => setCollectionAmount(e.target.value)} placeholder="Tahsilat tutari" className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm" />
                  <select
                    value={collectionMethod}
                    onChange={(e) => {
                      const nextMethod = e.target.value as Exclude<PaymentMethod, "Veresiye">;
                      setCollectionMethod(nextMethod);
                      if (!paymentMethodNeedsBankMeta(nextMethod)) {
                        setCollectionPaymentMeta(defaultPaymentMeta);
                      }
                    }}
                    className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
                  >
                    {collectionMethodOptions.map((method) => (
                      <option key={method} value={method}>{method}</option>
                    ))}
                  </select>
                </div>
                {paymentMethodNeedsBankMeta(collectionMethod) ? (
                  <div className="grid gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-2">
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={collectionPaymentMeta.bankName}
                        onChange={(e) => setCollectionPaymentMeta((prev) => ({ ...prev, bankName: e.target.value }))}
                        className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
                      >
                        <option value="">Banka sec</option>
                        {bankOptions.map((bank) => (
                          <option key={bank} value={bank}>
                            {bank}
                          </option>
                        ))}
                      </select>
                      <select
                        value={collectionPaymentMeta.posDevice}
                        onChange={(e) => setCollectionPaymentMeta((prev) => ({ ...prev, posDevice: e.target.value }))}
                        className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
                      >
                        <option value="">POS cihaz sec</option>
                        {posDeviceOptions.map((device) => (
                          <option key={device} value={device}>
                            {device}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={collectionPaymentMeta.posSlipNo}
                        onChange={(e) => setCollectionPaymentMeta((prev) => ({ ...prev, posSlipNo: e.target.value.replace(/\D/g, "") }))}
                        placeholder="Slip no (sadece rakam)"
                        className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
                      />
                      <input
                        value={collectionPaymentMeta.approvalCode}
                        onChange={(e) => setCollectionPaymentMeta((prev) => ({ ...prev, approvalCode: e.target.value.toUpperCase() }))}
                        placeholder="Onay kodu"
                        className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100"
                      />
                    </div>
                  </div>
                ) : null}
                <input value={collectionNote} onChange={(e) => setCollectionNote(e.target.value)} placeholder="Aciklama" className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm" />
                <button type="button" onClick={handleCollection} className="h-10 rounded-lg bg-amber-500 text-sm font-semibold text-slate-950">Tahsilat Kaydet</button>
              </div>
            </div>
          </PanelModal>
        ) : null}

        {activeModal === "printer" ? (
          <PanelModal title="FY200E Fis Yazici" onClose={() => setActiveModal(null)}>
            <div className="grid gap-2 sm:grid-cols-2">
              <input value={printer.storeName} onChange={(e) => setPrinter((p) => ({ ...p, storeName: e.target.value }))} placeholder="Magaza adi" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              <input value={printer.model} onChange={(e) => setPrinter((p) => ({ ...p, model: e.target.value }))} placeholder="Yazici model" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              <input value={printer.logoUrl} onChange={(e) => setPrinter((p) => ({ ...p, logoUrl: e.target.value }))} placeholder="Logo URL" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm sm:col-span-2" />
              <input value={printer.footerNote} onChange={(e) => setPrinter((p) => ({ ...p, footerNote: e.target.value }))} placeholder="Fis alt not" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              <input value={printer.receiptCopies} onChange={(e) => setPrinter((p) => ({ ...p, receiptCopies: Math.max(1, Math.min(3, Number(e.target.value) || 1)) }))} type="number" min="1" max="3" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              <input value={printer.receiptFontSize} onChange={(e) => setPrinter((p) => ({ ...p, receiptFontSize: Math.max(12, Math.min(20, Number(e.target.value) || 14)) }))} type="number" min="12" max="20" placeholder="Fis font boyutu" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
              <input value={printer.labelFontSize} onChange={(e) => setPrinter((p) => ({ ...p, labelFontSize: Math.max(14, Math.min(24, Number(e.target.value) || 16)) }))} type="number" min="14" max="24" placeholder="Etiket font boyutu" className="h-10 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
            </div>
            <p className="mt-2 text-xs text-slate-400">FY200E onerilen: Fis 14-16, Etiket 16-18. Olcek 100, kenar boslugu yok.</p>
            <input
              type="file"
              accept="image/*"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const dataUrl = await toDataUrl(file);
                setPrinter((prev) => ({ ...prev, logoUrl: dataUrl }));
              }}
              className="mt-2 w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-slate-100"
            />
          </PanelModal>
        ) : null}

        {activeModal === "inventory" ? (
          <PanelModal title="Stok Alarmi ve Urun Listesi" onClose={() => setActiveModal(null)}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <input value={inventorySearch} onChange={(e) => setInventorySearch(e.target.value)} placeholder="Listede ara" className="h-9 w-full max-w-xs rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm" />
            </div>
            <div className="mb-3 grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={downloadStockBackup} className="h-10 rounded-lg bg-cyan-500/20 px-3 text-sm font-semibold text-cyan-200">
                Urun-Stok Yedegi Indir
              </button>
              <button type="button" onClick={() => stockBackupFileRef.current?.click()} className="h-10 rounded-lg bg-amber-500/20 px-3 text-sm font-semibold text-amber-200">
                Urun-Stok Yedegi Yukle
              </button>
              <input
                ref={stockBackupFileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(event) => {
                  void restoreStockBackup(event.target.files?.[0]);
                  event.currentTarget.value = "";
                }}
              />
            </div>
            <div className="mb-3 flex flex-wrap gap-2 text-xs">
              <span className="rounded-md bg-rose-500/20 px-2 py-1 text-rose-200">Alarmdaki urun: {stockAlerts.length}</span>
              <span className="rounded-md bg-slate-800 px-2 py-1 text-slate-300">Veriler localStorage ile kalici</span>
            </div>
            <div className="max-h-[58vh] space-y-2 overflow-auto pr-1">
              {filteredInventory.map((product) => (
                <div key={product.id} className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-950/70 p-2">
                  <img src={product.imageUrl || defaultImage} alt={product.name} className="h-12 w-12 rounded object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{product.name}</p>
                    <p className="text-xs text-slate-400">{product.brand} | {product.category} | {money(product.price)} | {product.unit}</p>
                  </div>
                  <div className="text-right text-xs">
                    <p className={product.stock <= product.minStock ? "text-rose-300" : "text-slate-300"}>Stok: {fmtQty(product.stock, product.unit)}</p>
                    <p className="text-slate-500">Alarm: {fmtQty(product.minStock, product.unit)}</p>
                  </div>
                  <div className="ml-2 flex gap-2">
                    <button type="button" onClick={() => printLabel(product)} className="text-xs text-amber-300">Etiket</button>
                    <button type="button" onClick={() => generateBarcodeForProduct(product)} className="text-xs text-violet-300">Barkod Uret</button>
                    <button type="button" onClick={() => { startEdit(product); setActiveModal("product"); }} className="text-xs text-cyan-300">Duzenle</button>
                    <button type="button" onClick={() => setProducts((prev) => prev.filter((p) => p.id !== product.id))} className="text-xs text-rose-300">Sil</button>
                  </div>
                </div>
              ))}
            </div>
          </PanelModal>
        ) : null}

        {activeModal === "logs" ? (
          <PanelModal title="Cari Durumu ve Islem Kayitlari" onClose={() => setActiveModal(null)}>
            <div className="mb-3 flex flex-wrap gap-2">
              <button type="button" onClick={downloadLatestBackup} className="h-9 rounded-lg bg-cyan-500/20 px-3 text-xs text-cyan-200">
                Son Yedegi Indir
              </button>
              <button type="button" onClick={restoreLatestBackup} className="h-9 rounded-lg bg-amber-500/20 px-3 text-xs text-amber-200">
                Son Yedegi Geri Yukle
              </button>
            </div>
            <div className="mb-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-medium">POS Cihaz Performansi</p>
                <span className="text-xs text-slate-500">Satis + Tahsilat</span>
              </div>
              <div className="max-h-40 space-y-2 overflow-auto">
                {posDeviceReport.slice(0, 12).map((item) => (
                  <div key={`${item.bankName}-${item.posDevice}`} className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span>{item.bankName}</span>
                      <span className="text-cyan-300">{item.posDevice}</span>
                    </div>
                    <p className="text-xs text-slate-400">
                      Satis: {item.salesCount} adet / {money(item.salesTotal)} | Tahsilat: {item.collectionCount} adet / {money(item.collectionTotal)}
                    </p>
                  </div>
                ))}
                {posDeviceReport.length === 0 ? <p className="text-sm text-slate-500">POS cihazi verisi henuz olusmadi.</p> : null}
              </div>
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <p className="mb-2 text-sm font-medium">Cari Durumu</p>
                <div className="max-h-56 space-y-2 overflow-auto">
                  {customers.map((customer) => {
                    const riskPct = customer.riskLimit > 0 ? (customer.balance / customer.riskLimit) * 100 : 0;
                    return (
                      <div key={customer.id} className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-sm">
                        <div className="flex justify-between gap-2">
                          <span className="font-medium">{customer.name}</span>
                          <span className={riskPct >= 85 ? "text-rose-300" : "text-amber-300"}>{money(customer.balance)}</span>
                        </div>
                        <p className="text-xs text-slate-400">Risk: {money(customer.riskLimit)} | Vade: {customer.defaultDueDays} gun</p>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <p className="mb-2 text-sm font-medium">Son Tahsilatlar</p>
                <div className="max-h-56 space-y-2 overflow-auto">
                  {collections.slice(0, 8).map((collection) => (
                    <div key={collection.id} className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span>{collection.customerName}</span>
                        <span>{collection.paymentMethod}</span>
                        <span className="text-emerald-300">{money(collection.amount)}</span>
                      </div>
                      {collection.paymentMeta?.bankName ? (
                        <p className="mt-1 text-xs text-slate-500">
                          {collection.paymentMeta.bankName} | {collection.paymentMeta.posDevice || "POS -"} | Slip: {collection.paymentMeta.posSlipNo || "-"}
                        </p>
                      ) : null}
                    </div>
                  ))}
                  {collections.length === 0 ? <p className="text-sm text-slate-500">Henuz tahsilat yok.</p> : null}
                </div>
              </div>
            </div>
            <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <p className="mb-2 text-sm font-medium">Son Islemler</p>
              <div className="max-h-44 space-y-2 overflow-auto">
                {sales.slice(0, 8).map((sale) => (
                  <div key={sale.id} className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span>{new Date(sale.createdAt).toLocaleString("tr-TR")}</span>
                      <span>{sale.paymentMethod}</span>
                      <span className={sale.voidedAt ? "text-rose-300 line-through" : ""}>{money(sale.total)}</span>
                      <button type="button" onClick={() => printReceipt(sale, false)} className="rounded-md bg-cyan-500/15 px-2 py-1 text-xs text-cyan-200">Fis Yazdir</button>
                      {!sale.voidedAt ? <button type="button" onClick={() => voidSale(sale.id)} className="rounded-md bg-rose-500/20 px-2 py-1 text-xs text-rose-200">Iptal</button> : null}
                    </div>
                    {sale.paymentMeta?.bankName ? (
                      <p className="mt-1 text-xs text-slate-500">
                        {sale.paymentMeta.bankName} | {sale.paymentMeta.posDevice || "POS -"} | Slip: {sale.paymentMeta.posSlipNo || "-"} | Onay: {sale.paymentMeta.approvalCode || "-"}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <p className="mb-2 text-sm font-medium">Void Loglari</p>
              <div className="max-h-40 space-y-2 overflow-auto">
                {voidLogs.slice(0, 8).map((item) => (
                  <div key={item.id} className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span>{item.receiptNo}</span>
                      <span className="text-rose-300">{money(item.total)}</span>
                    </div>
                    <p className="text-xs text-slate-400">{new Date(item.createdAt).toLocaleString("tr-TR")} | {item.voidedBy} | {item.reason}</p>
                  </div>
                ))}
                {voidLogs.length === 0 ? <p className="text-sm text-slate-500">Henuz iptal/void kaydi yok.</p> : null}
              </div>
            </div>
          </PanelModal>
        ) : null}
      </AnimatePresence>

      {salesContainer
        ? createPortal(
            <SalesWorkspace
              products={products}
              categories={categories}
              activeCategory={activeCategory}
              setActiveCategory={setActiveCategory}
              productSearch={productSearch}
              setProductSearch={setProductSearch}
              barcodeValue={barcodeValue}
              onBarcodeValueChange={(value) => setBarcodeValue(value)}
              onBarcodeSubmit={(event) => {
                event.preventDefault();
                processBarcodeFromInput();
              }}
              onBarcodeDigit={(value) => {
                setBarcodeValue((prev) => `${prev}${value}`);
              }}
              onBarcodeBackspace={() => setBarcodeValue((prev) => prev.slice(0, -1))}
              onBarcodeClear={() => setBarcodeValue("")}
              onBarcodeAdd={processBarcodeFromInput}
              manualAmountValue={manualAmountValue}
              onManualDigit={appendManualDigit}
              onManualBackspace={() => setManualAmountValue((prev) => prev.slice(0, -1))}
              onManualClear={() => setManualAmountValue("")}
              onAddManualSale={addManualPriceSale}
              requestBarcodeFocus={focusBarcodeInput}
              cartLines={cartLines}
              notice={notice}
              paymentMethod={paymentMethod}
              paymentMeta={paymentMeta}
              setPaymentMeta={setPaymentMeta}
              setPaymentMethod={(method) => {
                setPaymentMethod(method);
                if (!paymentMethodNeedsBankMeta(method)) {
                  setPaymentMeta(defaultPaymentMeta);
                }
                if (method === "Veresiye" && selectedCustomerId) {
                  const customer = customers.find((item) => item.id === selectedCustomerId);
                  if (customer) setDueDate(addDays(customer.defaultDueDays));
                }
              }}
              totalItems={Number(totalItems.toFixed(3))}
              onAddToCart={addToCart}
              onUpdateQty={updateQty}
              onRemoveLine={(productId) => setCart((prev) => prev.filter((line) => line.productId !== productId))}
              onClearCart={() => {
                setCart([]);
                setDiscountRate(0);
              }}
              onCheckout={() => checkoutCore(false)}
              onCheckoutAndPrint={() => checkoutCore(true)}
              onPrintDraft={printDraft}
              subtotalAmount={totalAmount}
              discountRate={effectiveDiscountRate}
              setDiscountRate={handleDiscountRateChange}
              discountLimit={activeDiscountLimit}
              payableTotal={payableAmount}
              parkedCarts={parkedCarts}
              onParkCart={parkCart}
              onLoadParkedCart={loadParkedCart}
              onDeleteParkedCart={deleteParkedCart}
              barcodeInputRef={barcodeInputRef}
              customers={customers}
              selectedCustomerId={selectedCustomerId}
              setSelectedCustomerId={(value) => {
                setSelectedCustomerId(value);
                const customer = customers.find((item) => item.id === value);
                if (customer) setDueDate(addDays(customer.defaultDueDays));
              }}
              dueDate={dueDate}
              setDueDate={setDueDate}
              shiftOpen={shiftState.isOpen}
              shiftLabel={shiftState.isOpen ? "Vardiya acik" : "Vardiya kapali. Satis icin once vardiya ac."}
            />,
            salesContainer
          )
        : null}

      {customerContainer
        ? createPortal(
            <CustomerDisplay
              storeName={printer.storeName}
              logoUrl={printer.logoUrl}
              cartLines={cartLines}
              totalItems={Number(totalItems.toFixed(3))}
              totalAmount={totalAmount}
              highlightedProductId={lastAddedProductId}
              pulseKey={customerPulseKey}
            />,
            customerContainer
          )
        : null}
    </main>
  );
}
