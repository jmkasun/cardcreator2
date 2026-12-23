import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  X, Plus, Trash2, Edit2, Upload, Download, FileSpreadsheet, FileJson, FileText,
  Database, Search, ArrowRight, ArrowLeft, ArrowLeftRight,
  RefreshCw, Share2, CheckCircle2, Save,
  Wand2, Copy, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, LayoutList, SlidersHorizontal,
  Eye, AlignLeft, AlignCenter, AlignRight, ArrowUp, ArrowDown, ArrowUpDown,
  Image as ImageIcon, Check, ChevronDown, ChevronUp, Sparkles, Printer, Calendar, Globe, Lock, Tags, MoreVertical, Coins
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import {
  TextLayer, Font, prepareLayersForRow, generateCardBlob, loadImage,
  GroupedCardOptions, renderGroupedCardToCanvas, generateGroupedCardBlob, GroupedRenderResult,
  ensurePngBlobForClipboard, ensureCanvasFontsLoaded
} from "../utils/cardRenderer";
import { convertNumberToSinhala } from "../utils/sinhalaConverter";
import { isPriceLayer, parsePriceValue, formatPriceNumber } from "../utils/priceUtils";
import { cn } from "../lib/utils";

export interface ProjectDataItem {
  id: string;
  projectId: string;
  username: string;
  rowName: string;
  rowValues: Record<string, string>;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

interface ImageProject {
  id: string;
  username: string;
  imageUrl: string;
  layers: TextLayer[];
  name: string;
  createdAt: string;
  isLocked?: boolean;
}

interface ProjectDataListModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ImageProject;
  image: string;
  fonts: Font[];
  user: { username: string; role: 'admin' | 'user' } | null;
  onApplyRowToCanvas: (rowValues: Record<string, string>) => void;
  onRecordCreationEvents: (count: number, type?: 'copy' | 'download' | 'share') => Promise<void>;
  onNotification: (notif: { message: string; type: 'success' | 'error' | 'info' }) => void;
  onDefaultImageUpdated?: (projectId: string, newImageUrl: string) => void;
}

/**
 * Normalizes field names for smart auto-matching (lowercase alphanumeric)
 */
function normalizeFieldName(str: string): string {
  return String(str || "")
    .toLowerCase()
    .replace(/[\s_\-\.]+/g, "")
    .trim();
}

function extractTagNames(expr: string): string[] {
  if (!expr) return [];
  const names: string[] = [];
  const re = /<([^>]+)>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(expr)) !== null) {
    const tag = match[1].trim();
    if (tag) names.push(tag);
  }
  return names;
}

function isTagTemplateMapping(expr: string, availableFields?: string[]): boolean {
  if (!expr) return false;
  if (availableFields && availableFields.includes(expr)) return false;
  return /<([^>]+)>/.test(expr);
}

function resolveMappedFieldValue(
  expr: string,
  rec: Record<string, string>,
  availableFieldsSet?: Set<string>
): string {
  if (!expr) return "";
  if (Object.prototype.hasOwnProperty.call(rec, expr)) {
    return rec[expr] !== undefined && rec[expr] !== null ? String(rec[expr]) : "";
  }
  if (availableFieldsSet && availableFieldsSet.has(expr)) {
    return "";
  }
  if (!/<([^>]+)>/.test(expr)) {
    return "";
  }

  const resolved = expr.replace(/<([^>]+)>/g, (fullMatch, rawTag: string) => {
    const trimmed = rawTag.trim();
    if (Object.prototype.hasOwnProperty.call(rec, rawTag)) {
      return rec[rawTag] !== undefined && rec[rawTag] !== null ? String(rec[rawTag]) : "";
    }
    if (trimmed && Object.prototype.hasOwnProperty.call(rec, trimmed)) {
      return rec[trimmed] !== undefined && rec[trimmed] !== null ? String(rec[trimmed]) : "";
    }
    if (availableFieldsSet && (availableFieldsSet.has(rawTag) || (trimmed && availableFieldsSet.has(trimmed)))) {
      return "";
    }
    return fullMatch;
  });

  return resolved.replace(/[ \t]{2,}/g, " ").trim();
}

function applyCurrentYearToDateValue(raw: string, targetYear = new Date().getFullYear()): string {
  const s = String(raw ?? "");
  if (!s.trim()) return raw;
  const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const yearStr = String(targetYear);

  // YYYY-MM-DD or YYYY/MM/DD (with optional time suffix)
  let m = s.match(/^(\s*)(\d{4})([-/.])(\d{1,2})\3(\d{1,2})(.*)$/);
  if (m) {
    const mm = Number(m[4]);
    const dd = Number(m[5]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      const clampedDay = mm === 2 && dd === 29 && !isLeap(targetYear)
        ? (m[5].length === 2 ? "28" : "28")
        : m[5];
      return `${m[1]}${yearStr}${m[3]}${m[4]}${m[3]}${clampedDay}${m[6]}`;
    }
  }

  // DD-MM-YYYY or MM/DD/YYYY (with optional time suffix)
  m = s.match(/^(\s*)(\d{1,2})([-/.])(\d{1,2})\3(\d{4})(.*)$/);
  if (m) {
    const a = Number(m[2]);
    const b = Number(m[4]);
    if (a >= 1 && a <= 31 && b >= 1 && b <= 31) {
      let dayPart = m[2];
      let monthPart = m[4];
      if ((b === 2 && a === 29 || a === 2 && b === 29) && !isLeap(targetYear)) {
        if (b === 2 && a === 29) dayPart = "28";
        else if (a === 2 && b === 29) monthPart = "28";
      }
      return `${m[1]}${dayPart}${m[3]}${monthPart}${m[3]}${yearStr}${m[6]}`;
    }
  }

  // Other parseable date formats containing a 4-digit year (e.g. "Nov 19, 2025")
  const d = new Date(s);
  if (!isNaN(d.getTime()) && /\b(19\d{2}|20\d{2})\b/.test(s)) {
    return s.replace(/\b(19\d{2}|20\d{2})\b/, yearStr);
  }
  return raw;
}

function sortSourceRecords(
  records: Array<Record<string, string>>,
  sortField: string,
  sortDirection: "asc" | "desc",
  options?: { availableFields?: string[]; useCurrentYearForDates?: boolean }
): Array<Record<string, string>> {
  const field = String(sortField || "").trim();
  if (!field || records.length <= 1) return records;

  const availableFields = options?.availableFields;
  const availableSet = availableFields ? new Set(availableFields) : undefined;
  const useCurrentYear = Boolean(options?.useCurrentYearForDates);
  const dir = sortDirection === "desc" ? -1 : 1;
  const validNumericRe = /^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;

  const extractVal = (rec: Record<string, string>): string => {
    let v = resolveMappedFieldValue(field, rec, availableSet).trim();
    if (!v && availableFields) {
      const matchedKey = availableFields.find(f => f.toLowerCase() === field.toLowerCase());
      if (matchedKey) v = resolveMappedFieldValue(matchedKey, rec, availableSet).trim();
    }
    return v;
  };

  const classifyVal = (raw: string) => {
    if (!raw) return { empty: true as const, kind: "empty" as const, str: "" };
    if (validNumericRe.test(raw)) {
      const num = Number(raw.replace(/,/g, ""));
      if (Number.isFinite(num)) {
        return { empty: false as const, kind: "num" as const, num, str: raw };
      }
    }
    if (/[-/]/.test(raw) || /[a-zA-Z]{3}/.test(raw)) {
      const adjusted = useCurrentYear ? applyCurrentYearToDateValue(raw) : raw;
      const dateInfo = parseDateSortInfo(adjusted);
      if (dateInfo) {
        return { empty: false as const, kind: "date" as const, ts: dateInfo.timestamp, str: adjusted };
      }
    }
    return { empty: false as const, kind: "str" as const, str: raw };
  };

  return records
    .map((rec, idx) => ({ rec, idx, val: classifyVal(extractVal(rec)) }))
    .sort((a, b) => {
      if (a.val.empty && b.val.empty) return a.idx - b.idx;
      if (a.val.empty) return 1;
      if (b.val.empty) return -1;

      let cmp = 0;
      if (a.val.kind === "num" && b.val.kind === "num") {
        cmp = a.val.num - b.val.num;
      } else if (a.val.kind === "date" && b.val.kind === "date") {
        cmp = a.val.ts - b.val.ts;
        if (cmp === 0) {
          cmp = a.val.str.localeCompare(b.val.str, undefined, { numeric: true, sensitivity: "base" });
        }
      } else {
        cmp = a.val.str.localeCompare(b.val.str, undefined, { numeric: true, sensitivity: "base" });
      }

      if (cmp !== 0) return cmp * dir;
      return a.idx - b.idx;
    })
    .map(entry => entry.rec);
}

export type DefaultDateFilter = "5days" | "week" | "7days" | "this_month" | "all";
export type DateFilterMode = DefaultDateFilter | string; // "01".."12" for specific month

function normalizeDefaultDateFilter(val: unknown): DefaultDateFilter {
  if (val === "week" || val === "7days" || val === "this_month" || val === "all" || val === "5days") {
    return val;
  }
  return "5days";
}

function getMonthDaysForSpan(
  startDate: Date,
  numDays: number
): { monthDays: string[]; labelRange: string } {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());

  for (let offset = 0; offset < numDays; offset++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const key = `${mm}-${dd}`;
    if (!seen.has(key)) {
      seen.add(key);
      ordered.push(key);
    }
  }

  // If span crosses Feb 28 -> Mar 1 in a non-leap year, include Feb 29 too
  if (seen.has("02-28") && seen.has("03-01") && !seen.has("02-29")) {
    const marIdx = ordered.indexOf("03-01");
    ordered.splice(marIdx, 0, "02-29");
  }

  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + numDays - 1);
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return {
    monthDays: ordered,
    labelRange: `${fmt(start)} – ${fmt(end)}`,
  };
}

/**
 * Computes the 5 calendar month-days (`MM-DD`) starting from today (`today .. today + 4 days`),
 * ignoring year so recurring yearly entries are included.
 */
function getUpcomingFiveMonthDays(baseDate = new Date()) {
  return getMonthDaysForSpan(baseDate, 5);
}

/**
 * Computes the 7 calendar month-days (`MM-DD`) for the current week (Sunday – Saturday).
 */
function getThisWeekMonthDays(baseDate = new Date()) {
  const startOfWeek = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() - baseDate.getDay()
  );
  return getMonthDaysForSpan(startOfWeek, 7);
}

/**
 * Computes the 7 calendar month-days (`MM-DD`) starting from today (`today .. today + 6 days`).
 */
function getUpcomingSevenMonthDays(baseDate = new Date()) {
  return getMonthDaysForSpan(baseDate, 7);
}

function getCurrentMonthInfo(baseDate = new Date()): { value: string; label: string } {
  const value = String(baseDate.getMonth() + 1).padStart(2, "0");
  const label = baseDate.toLocaleDateString("en-US", { month: "long" });
  return { value, label };
}

function parseDateSortInfo(raw: unknown): { monthDay: string; timestamp: number } | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  let m = s.match(/^\s*(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|T|\s)/);
  if (m) {
    const yy = Number(m[1]);
    const mm = Number(m[2]);
    const dd = Number(m[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return {
        monthDay: `${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`,
        timestamp: Date.UTC(yy, mm - 1, dd),
      };
    }
  }
  m = s.match(/^\s*(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s*$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const yy = Number(m[3]);
    if (a > 12 && b >= 1 && b <= 12 && a <= 31) {
      return {
        monthDay: `${String(b).padStart(2, "0")}-${String(a).padStart(2, "0")}`,
        timestamp: Date.UTC(yy, b - 1, a),
      };
    }
    if (a >= 1 && a <= 12 && b >= 1 && b <= 31) {
      return {
        monthDay: `${String(a).padStart(2, "0")}-${String(b).padStart(2, "0")}`,
        timestamp: Date.UTC(yy, a - 1, b),
      };
    }
  }
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return {
      monthDay: `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
      timestamp: d.getTime(),
    };
  }
  return null;
}

function compareDateInfosAscending(
  a: { monthDay: string; timestamp: number } | null,
  b: { monthDay: string; timestamp: number } | null,
  mdRank: Map<string, number> | null
): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  if (mdRank) {
    const rankA = mdRank.get(a.monthDay) ?? 999;
    const rankB = mdRank.get(b.monthDay) ?? 999;
    if (rankA !== rankB) return rankA - rankB;
  }
  return a.timestamp - b.timestamp;
}

const MONTH_OPTIONS = [
  { value: "01", label: "January" },
  { value: "02", label: "February" },
  { value: "03", label: "March" },
  { value: "04", label: "April" },
  { value: "05", label: "May" },
  { value: "06", label: "June" },
  { value: "07", label: "July" },
  { value: "08", label: "August" },
  { value: "09", label: "September" },
  { value: "10", label: "October" },
  { value: "11", label: "November" },
  { value: "12", label: "December" },
];

/**
 * Flattens a nested object into single-level dot-notation keys for JSON import
 */
function flattenObject(obj: Record<string, any>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  if (!obj || typeof obj !== "object") return out;
  for (const key of Object.keys(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    const val = obj[key];
    if (val === null || val === undefined) {
      out[fullKey] = "";
    } else if (typeof val === "object" && !Array.isArray(val) && !(val instanceof Date)) {
      Object.assign(out, flattenObject(val, fullKey));
    } else if (Array.isArray(val)) {
      out[fullKey] = val.map(v => (typeof v === "object" ? JSON.stringify(v) : String(v ?? ""))).join(", ");
    } else {
      out[fullKey] = String(val);
    }
  }
  return out;
}

/**
 * Parses CSV or TSV text cleanly handling UTF-8 BOM, quoted values, escaped quotes, and newlines inside quotes.
 */
function parseCsvContent(rawText: string): { fields: string[]; records: Array<Record<string, string>> } {
  const text = rawText.replace(/^\uFEFF/, "").trim();
  if (!text) return { fields: [], records: [] };

  // Detect delimiter from first line
  const firstLineEnd = text.search(/\r?\n/);
  const firstLine = firstLineEnd >= 0 ? text.slice(0, firstLineEnd) : text;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;

  let delimiter = ",";
  if (tabCount > commaCount && tabCount >= semiCount) delimiter = "\t";
  else if (semiCount > commaCount && semiCount > tabCount) delimiter = ";";

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentVal = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const nextCh = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && nextCh === '"') {
        currentVal += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentVal += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentVal.trim());
        currentVal = "";
      } else if (ch === "\r" && nextCh === "\n") {
        currentRow.push(currentVal.trim());
        if (currentRow.some(cell => cell !== "")) rows.push(currentRow);
        currentRow = [];
        currentVal = "";
        i++;
      } else if (ch === "\n" || ch === "\r") {
        currentRow.push(currentVal.trim());
        if (currentRow.some(cell => cell !== "")) rows.push(currentRow);
        currentRow = [];
        currentVal = "";
      } else {
        currentVal += ch;
      }
    }
  }
  currentRow.push(currentVal.trim());
  if (currentRow.some(cell => cell !== "")) {
    rows.push(currentRow);
  }

  if (rows.length === 0) return { fields: [], records: [] };

  const rawHeaders = rows[0];
  const fields: string[] = [];
  const usedCounts: Record<string, number> = {};
  rawHeaders.forEach((h, idx) => {
    const base = h.trim() || `Column ${idx + 1}`;
    usedCounts[base] = (usedCounts[base] || 0) + 1;
    fields.push(usedCounts[base] > 1 ? `${base} (${usedCounts[base]})` : base);
  });

  const records = rows.slice(1).map(row => {
    const rec: Record<string, string> = {};
    fields.forEach((f, idx) => {
      rec[f] = row[idx] !== undefined ? row[idx] : "";
    });
    return rec;
  });

  return { fields, records };
}

/**
 * Resolves a dot-notation path inside a JSON value (e.g. "data.items").
 */
function resolveJsonPath(root: any, pathStr: string): any {
  const parts = pathStr
    .split(".")
    .map(p => p.trim())
    .filter(Boolean);
  let cur = root;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur) && /^\d+$/.test(part)) {
      cur = cur[Number(part)];
    } else if (typeof cur === "object") {
      cur = cur[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

/**
 * Parses JSON text supporting array of objects, wrapped array properties, optional dot path, or 2D arrays.
 */
function parseJsonContent(
  rawText: string,
  dataPath?: string
): { fields: string[]; records: Array<Record<string, string>> } {
  const parsedRoot = JSON.parse(rawText.replace(/^\uFEFF/, "").trim());
  const parsed =
    dataPath && dataPath.trim() ? resolveJsonPath(parsedRoot, dataPath.trim()) : parsedRoot;

  if (parsed === undefined || parsed === null) {
    return { fields: [], records: [] };
  }

  let arrayData: any[] | null = null;

  if (Array.isArray(parsed)) {
    arrayData = parsed;
  } else if (parsed && typeof parsed === "object") {
    const preferredKeys = ["data", "rows", "items", "records", "list", "entries", "results"];
    for (const k of preferredKeys) {
      if (Array.isArray(parsed[k])) {
        arrayData = parsed[k];
        break;
      }
    }
    if (!arrayData) {
      for (const k of Object.keys(parsed)) {
        if (Array.isArray(parsed[k])) {
          arrayData = parsed[k];
          break;
        }
      }
    }
    // Check one level deeper (e.g. { data: { items: [...] } })
    if (!arrayData) {
      for (const k of [...preferredKeys, ...Object.keys(parsed)]) {
        const sub = parsed[k];
        if (sub && typeof sub === "object" && !Array.isArray(sub)) {
          for (const subKey of preferredKeys) {
            if (Array.isArray(sub[subKey])) {
              arrayData = sub[subKey];
              break;
            }
          }
          if (arrayData) break;
          for (const subKey of Object.keys(sub)) {
            if (Array.isArray(sub[subKey])) {
              arrayData = sub[subKey];
              break;
            }
          }
          if (arrayData) break;
        }
      }
    }
    if (!arrayData) {
      arrayData = [parsed];
    }
  }

  if (!arrayData || arrayData.length === 0) {
    return { fields: [], records: [] };
  }

  // Handle array of arrays (first row headers)
  if (Array.isArray(arrayData[0])) {
    const headers = (arrayData[0] as any[]).map((h, i) => String(h ?? "").trim() || `Column ${i + 1}`);
    const records = arrayData.slice(1).map((row: any[]) => {
      const rec: Record<string, string> = {};
      headers.forEach((h, i) => {
        rec[h] = row[i] !== undefined && row[i] !== null ? String(row[i]) : "";
      });
      return rec;
    });
    return { fields: headers, records };
  }

  // Array of objects
  const fieldSet = new Set<string>();
  const flatRecords: Array<Record<string, string>> = arrayData.map(item => {
    if (item && typeof item === "object") {
      const flat = flattenObject(item);
      Object.keys(flat).forEach(k => fieldSet.add(k));
      return flat;
    }
    fieldSet.add("value");
    return { value: String(item ?? "") };
  });

  return { fields: Array.from(fieldSet), records: flatRecords };
}

export interface ProjectTemplateImage {
  id: string;
  projectId: string;
  name: string;
  url: string;
  createdAt?: string;
}

export interface ImageSelectionRules {
  enabled: boolean;
  nameFieldId: string;
  maleEndings: string;
  femaleEndings: string;
  maleTemplateId: string;
  femaleTemplateId: string;
  multipleTemplateId: string;
  singleFallbackTemplateId: string;
}

export const DEFAULT_IMAGE_RULES: ImageSelectionRules = {
  enabled: true,
  nameFieldId: "",
  maleEndings: "මයා, මහතා, මහත්මයා, හිමි, ස්වාමීන් වහන්සේ, පියතුමා, Mr, Mr.",
  femaleEndings: "මිය, මහත්මිය, මෙනවිය, මෑණියන්, කන්‍යා සොහොයුරිය, Mrs, Mrs., Ms, Ms., Miss",
  maleTemplateId: "",
  femaleTemplateId: "",
  multipleTemplateId: "",
  singleFallbackTemplateId: "",
};

export interface MultiRowPreviewTarget {
  key: string;
  title: string;
  rawValue?: string;
  items: ProjectDataItem[];
  groupByLayerId?: string;
}

type GroupConfigState = {
  layoutStyle: "inline" | "columns";
  includedFieldIds: string[];
  showItemNumbers: boolean;
  fieldSeparator: string;
  startYPercent: number;
  endYPercent?: number;
  inlineXPercent: number;
  textAlign: "left" | "center" | "right";
  fontScale: number;
  lineGapScale: number;
  showGroupTotal: boolean;
  totalLabel: string;
  includeStaticLabels: boolean;
  autoAdjustSpace: boolean;
  autoCenterSpacing: boolean;
  spacePaddingPercent: number;
  breakLongLines: boolean;
  defaultDateFilter?: DefaultDateFilter;
  imageRules?: ImageSelectionRules;
  groupImageOverrides?: Record<string, string>;
};

const DEFAULT_GROUP_CONFIG: GroupConfigState = {
  layoutStyle: "inline",
  includedFieldIds: [],
  showItemNumbers: false,
  fieldSeparator: " - ",
  startYPercent: 38,
  endYPercent: undefined,
  inlineXPercent: 50,
  textAlign: "center",
  fontScale: 1.0,
  lineGapScale: 1.55,
  showGroupTotal: false,
  totalLabel: "Total",
  includeStaticLabels: true,
  autoAdjustSpace: true,
  autoCenterSpacing: true,
  spacePaddingPercent: 2.0,
  breakLongLines: true,
  defaultDateFilter: "5days",
  imageRules: { ...DEFAULT_IMAGE_RULES },
  groupImageOverrides: {},
};

function detectDefaultNameLayerId(layers: TextLayer[], excludeLayerId = ""): string {
  const candidates = layers.filter(
    l =>
      l.id !== excludeLayerId &&
      l.type !== "date" &&
      !isPriceLayer(l) &&
      !l.isNumberLabel &&
      !l.isListLabel
  );
  const byName = candidates.find(l => /නම|name|donor|person|member|title/i.test(l.name || ""));
  if (byName) return byName.id;
  if (candidates[0]) return candidates[0].id;
  const fallback = layers.find(l => l.id !== excludeLayerId);
  return fallback?.id || layers[0]?.id || "";
}

function findEndingMatch(
  rawText: string,
  endingsCsv: string
): { token: string; length: number } | null {
  const cleanText = String(rawText || "")
    .replace(/[\s.,;:!?'"’”)\]\}]+$/g, "")
    .trim();
  if (!cleanText) return null;
  const cleanLower = cleanText.toLowerCase();

  const tokens = String(endingsCsv || "")
    .split(/[,\n]+/)
    .map(t => t.replace(/[\s.,;:!?'"’”)\]\}]+$/g, "").trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  for (const token of tokens) {
    const kwLower = token.toLowerCase();
    if (cleanLower === kwLower) {
      return { token, length: kwLower.length + 100 };
    }
    if (cleanLower.endsWith(kwLower)) {
      const prevIdx = cleanLower.length - kwLower.length - 1;
      const prevChar = cleanLower[prevIdx];
      if (!prevChar || /[\s.,\-()/]/.test(prevChar)) {
        return { token, length: kwLower.length + 50 };
      }
      if (kwLower.length >= 2) {
        return { token, length: kwLower.length };
      }
    }
  }
  return null;
}

export interface ResolvedTemplateSelection {
  templateId: string; // "" = default project image, or tpl.id
  url: string;
  label: string;
  source: "manual" | "rule_male" | "rule_female" | "rule_multi" | "rule_fallback" | "default";
  reason: string;
  isManualOverride: boolean;
  detectedCategory: "multi" | "male" | "female" | "other";
  detectedDetail: string;
}

function resolveGroupOrRowImage(params: {
  items: ProjectDataItem[];
  overrideKey?: string | null;
  groupConfig: GroupConfigState;
  activeLayers: TextLayer[];
  groupByLayerId: string;
  templates: ProjectTemplateImage[];
  defaultImageUrl: string;
}): ResolvedTemplateSelection {
  const {
    items,
    overrideKey,
    groupConfig,
    activeLayers,
    groupByLayerId,
    templates,
    defaultImageUrl,
  } = params;

  const rules: ImageSelectionRules = {
    ...DEFAULT_IMAGE_RULES,
    ...(groupConfig.imageRules || {}),
  };

  const resolveTpl = (tplId?: string) => {
    if (!tplId) return { id: "", url: defaultImageUrl, name: "Default Image" };
    const found = templates.find(t => t.id === tplId);
    if (!found) return { id: "", url: defaultImageUrl, name: "Default Image" };
    return { id: found.id, url: found.url, name: found.name };
  };

  // Smart fallback to discover templates by name if not explicitly selected in rules dropdown
  const getSmartTemplateId = (ruleType: "male" | "female" | "multi" | "fallback"): string => {
    if (ruleType === "male") {
      if (rules.maleTemplateId) return rules.maleTemplateId;
      const match = templates.find(t => /male|පිරිමි|මයා|මහතා/i.test(t.name));
      return match ? match.id : "";
    }
    if (ruleType === "female") {
      if (rules.femaleTemplateId) return rules.femaleTemplateId;
      const match = templates.find(t => /female|කාන්තා|මිය|මහත්මිය/i.test(t.name));
      return match ? match.id : "";
    }
    if (ruleType === "multi") {
      if (rules.multipleTemplateId) return rules.multipleTemplateId;
      const match = templates.find(t => /multi|multiple|rows|group|පේළි|බහු/i.test(t.name));
      return match ? match.id : "";
    }
    if (ruleType === "fallback") {
      if (rules.singleFallbackTemplateId) return rules.singleFallbackTemplateId;
      const match = templates.find(t => /single|fallback|other/i.test(t.name));
      return match ? match.id : "";
    }
    return "";
  };

  // Detect category purely from data
  let detectedCategory: "multi" | "male" | "female" | "other" = "other";
  let detectedDetail = "1 record";

  if (items.length > 1) {
    detectedCategory = "multi";
    detectedDetail = `${items.length} records (Multiple Rows)`;
  } else if (items.length === 1) {
    const item = items[0];
    const targetFieldId =
      rules.nameFieldId && activeLayers.some(l => l.id === rules.nameFieldId)
        ? rules.nameFieldId
        : detectDefaultNameLayerId(activeLayers, groupByLayerId);

    const rawVal = String(item.rowValues?.[targetFieldId] ?? "").trim();
    const rawSuffix = String(item.rowValues?.[`${targetFieldId}__suffix`] ?? "").trim();
    const combined = (rawSuffix ? `${rawVal} ${rawSuffix}` : rawVal).trim() || item.rowName || "";

    let maleMatch = findEndingMatch(combined, rules.maleEndings);
    let femaleMatch = findEndingMatch(combined, rules.femaleEndings);

    // If target field did not match, scan other text fields, suffix dropdowns, and rowName
    if (!maleMatch && !femaleMatch) {
      for (const layer of activeLayers) {
        if (layer.id === targetFieldId) continue;
        if (layer.type === "date" || isPriceLayer(layer) || layer.isNumberLabel || layer.isListLabel) continue;
        const val = String(item.rowValues?.[layer.id] ?? "").trim();
        const suf = String(item.rowValues?.[`${layer.id}__suffix`] ?? "").trim();
        const full = (suf ? `${val} ${suf}` : val).trim();
        if (!full) continue;
        const m = findEndingMatch(full, rules.maleEndings);
        const f = findEndingMatch(full, rules.femaleEndings);
        if (m || f) {
          maleMatch = m;
          femaleMatch = f;
          break;
        }
      }
      if (!maleMatch && !femaleMatch && item.rowName) {
        maleMatch = findEndingMatch(item.rowName, rules.maleEndings);
        femaleMatch = findEndingMatch(item.rowName, rules.femaleEndings);
      }
    }

    if (maleMatch && (!femaleMatch || maleMatch.length >= femaleMatch.length)) {
      detectedCategory = "male";
      detectedDetail = `1 record • Name ends with "${maleMatch.token}" (Male)`;
    } else if (femaleMatch) {
      detectedCategory = "female";
      detectedDetail = `1 record • Name ends with "${femaleMatch.token}" (Female)`;
    } else {
      detectedCategory = "other";
      detectedDetail = "1 record (Other ending / Default)";
    }
  }

  // 1. Check explicit per-group / per-row selection from Preview
  const overrides = groupConfig.groupImageOverrides || {};
  if (overrideKey && Object.prototype.hasOwnProperty.call(overrides, overrideKey)) {
    const manualId = overrides[overrideKey];
    if (manualId === "" || templates.some(t => t.id === manualId)) {
      const chosen = resolveTpl(manualId);
      return {
        templateId: chosen.id,
        url: chosen.url,
        label: chosen.name,
        source: "manual",
        reason: `Selected: ${chosen.name}`,
        isManualOverride: true,
        detectedCategory,
        detectedDetail,
      };
    }
  }

  // 2. Apply automatic rules
  if (rules.enabled) {
    if (detectedCategory === "multi") {
      const multiTplId = getSmartTemplateId("multi");
      if (multiTplId) {
        const chosen = resolveTpl(multiTplId);
        if (chosen.id) {
          return {
            templateId: chosen.id,
            url: chosen.url,
            label: chosen.name,
            source: "rule_multi",
            reason: `Auto (Multiple rows): ${chosen.name}`,
            isManualOverride: false,
            detectedCategory,
            detectedDetail,
          };
        }
      }
    } else if (detectedCategory === "male") {
      const maleTplId = getSmartTemplateId("male");
      if (maleTplId) {
        const chosen = resolveTpl(maleTplId);
        if (chosen.id) {
          return {
            templateId: chosen.id,
            url: chosen.url,
            label: chosen.name,
            source: "rule_male",
            reason: `Auto (මයා/මහතා): ${chosen.name}`,
            isManualOverride: false,
            detectedCategory,
            detectedDetail,
          };
        }
      }
    } else if (detectedCategory === "female") {
      const femaleTplId = getSmartTemplateId("female");
      if (femaleTplId) {
        const chosen = resolveTpl(femaleTplId);
        if (chosen.id) {
          return {
            templateId: chosen.id,
            url: chosen.url,
            label: chosen.name,
            source: "rule_female",
            reason: `Auto (මිය/මහත්මිය): ${chosen.name}`,
            isManualOverride: false,
            detectedCategory,
            detectedDetail,
          };
        }
      }
    } else if (detectedCategory === "other") {
      const fallbackTplId = getSmartTemplateId("fallback");
      if (fallbackTplId) {
        const chosen = resolveTpl(fallbackTplId);
        if (chosen.id) {
          return {
            templateId: chosen.id,
            url: chosen.url,
            label: chosen.name,
            source: "rule_fallback",
            reason: `Auto (Single Other): ${chosen.name}`,
            isManualOverride: false,
            detectedCategory,
            detectedDetail,
          };
        }
      }
    }
  }

  // 3. Fallback to project's default background image
  return {
    templateId: "",
    url: defaultImageUrl,
    label: "Default Image",
    source: "default",
    reason: "Project Default Image",
    isManualOverride: false,
    detectedCategory,
    detectedDetail,
  };
}

export function ProjectDataListModal({
  isOpen,
  onClose,
  project,
  image,
  fonts,
  user,
  onApplyRowToCanvas,
  onRecordCreationEvents,
  onNotification,
  onDefaultImageUpdated,
}: ProjectDataListModalProps) {
  const activeLayers = useMemo(() => {
    return (project.layers || []).filter(l => l.visible !== false);
  }, [project.layers]);

  const dateLayerIds = useMemo(() => {
    return (project.layers || []).filter(l => l.type === "date").map(l => l.id);
  }, [project.layers]);
  const hasDateField = dateLayerIds.length > 0;
  const upcomingFiveWindow = useMemo(() => getUpcomingFiveMonthDays(), [isOpen]);
  const thisWeekWindow = useMemo(() => getThisWeekMonthDays(), [isOpen]);
  const upcomingSevenWindow = useMemo(() => getUpcomingSevenMonthDays(), [isOpen]);
  const currentMonthInfo = useMemo(() => getCurrentMonthInfo(), [isOpen]);

  const [items, setItems] = useState<ProjectDataItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savingAction, setSavingAction] = useState<"save" | "save_copy" | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [dateFilterMode, setDateFilterMode] = useState<DateFilterMode>("5days");
  const hasUserChangedFilterRef = useRef(false);
  const [totalRecordCount, setTotalRecordCount] = useState(0);
  const [matchedRecordCount, setMatchedRecordCount] = useState(0);
  const [matchedGroupCount, setMatchedGroupCount] = useState(0);
  const [serverTotalPages, setServerTotalPages] = useState(1);
  const [serverPriceTotals, setServerPriceTotals] = useState<Record<string, number> | null>(null);
  const [latestRecordId, setLatestRecordId] = useState<string | null>(null);
  const [highlightedRowId, setHighlightedRowId] = useState<string | null>(null);
  const [isDateFiltered, setIsDateFiltered] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(() => {
    try {
      const raw = localStorage.getItem("project_data_list_page_size_v2");
      if (raw !== null && raw.trim() !== "") {
        const saved = Number(raw);
        if ([10, 25, 50, 100].includes(saved)) return saved;
      }
    } catch {
      // ignore localStorage read errors
    }
    return 25;
  });
  const tableScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollRowIdRef = useRef<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const pendingJumpToLatestLiveRef = useRef(false);
  const dbFetchSeqRef = useRef(0);
  const prevSearchQueryRef = useRef("");
  const skipNextSearchFetchRef = useRef(false);

  const priceLayerIds = useMemo(
    () => activeLayers.filter(l => isPriceLayer(l)).map(l => l.id),
    [activeLayers]
  );

  const resolveFilterDescriptor = (mode: DateFilterMode) => {
    if (mode === "all") {
      return {
        kind: "all" as const,
        apiMode: "all" as const,
        monthDays: [] as string[],
        month: "",
        shortLabel: "All",
        fullLabel: "All Records",
        rangeLabel: "",
      };
    }
    if (mode === "week") {
      return {
        kind: "days" as const,
        apiMode: "week" as const,
        monthDays: thisWeekWindow.monthDays,
        month: "",
        shortLabel: "This Week",
        fullLabel: `This Week (${thisWeekWindow.labelRange})`,
        rangeLabel: thisWeekWindow.labelRange,
      };
    }
    if (mode === "7days") {
      return {
        kind: "days" as const,
        apiMode: "7days" as const,
        monthDays: upcomingSevenWindow.monthDays,
        month: "",
        shortLabel: "7-Day",
        fullLabel: `Next 7 Days (${upcomingSevenWindow.labelRange})`,
        rangeLabel: upcomingSevenWindow.labelRange,
      };
    }
    if (mode === "this_month") {
      return {
        kind: "month" as const,
        apiMode: "month" as const,
        monthDays: [] as string[],
        month: currentMonthInfo.value,
        shortLabel: currentMonthInfo.label,
        fullLabel: `This Month (${currentMonthInfo.label})`,
        rangeLabel: currentMonthInfo.label,
      };
    }
    if (/^(0[1-9]|1[0-2])$/.test(mode)) {
      const mLabel = MONTH_OPTIONS.find(m => m.value === mode)?.label || mode;
      return {
        kind: "month" as const,
        apiMode: "month" as const,
        monthDays: [] as string[],
        month: mode,
        shortLabel: mLabel,
        fullLabel: mLabel,
        rangeLabel: mLabel,
      };
    }
    return {
      kind: "days" as const,
      apiMode: "5days" as const,
      monthDays: upcomingFiveWindow.monthDays,
      month: "",
      shortLabel: "5-Day",
      fullLabel: `5-day schedule (${upcomingFiveWindow.labelRange})`,
      rangeLabel: upcomingFiveWindow.labelRange,
    };
  };

  const activeFilterMeta = useMemo(
    () => resolveFilterDescriptor(dateFilterMode),
    [dateFilterMode, upcomingFiveWindow, thisWeekWindow, upcomingSevenWindow, currentMonthInfo]
  );

  // Add / Edit modal state
  const [editingItem, setEditingItem] = useState<{
    mode: "add" | "edit";
    id?: string;
    rowName: string;
    rowValues: Record<string, string>;
  } | null>(null);

  // Inline quick-editing state (tracks unsaved inline edits or directly commits on blur)
  const [editingCell, setEditingCell] = useState<{ itemId: string; layerId: string; value: string } | null>(null);

  // Import & Field Mapping wizard state
  const [showImportWizard, setShowImportWizard] = useState(false);
  const [importFileInfo, setImportFileInfo] = useState<{
    fileName: string;
    format: "csv" | "json" | "api";
    fields: string[];
    records: Array<Record<string, string>>;
  } | null>(null);
  // Maps project field key ('__rowName' or layer.id) -> uploaded/API field name or <tag> template (or '' if skipped)
  const [fieldMapping, setFieldMapping] = useState<Record<string, string>>({});
  const [tagModeRows, setTagModeRows] = useState<Record<string, boolean>>({});
  const tagInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [importMode, setImportMode] = useState<"append" | "replace">("append");
  const [importSortField, setImportSortField] = useState<string>("");
  const [importSortDirection, setImportSortDirection] = useState<"asc" | "desc">("asc");
  const [isImporting, setIsImporting] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  // Load from API modal state (frontend/proxy fetch -> field mapping wizard -> live auto-load without DB storage)
  const [showApiImportModal, setShowApiImportModal] = useState(false);
  const [apiUrl, setApiUrl] = useState("");
  const [apiMethod, setApiMethod] = useState<"GET" | "POST">("GET");
  const [apiDataPath, setApiDataPath] = useState("");
  const [apiHeaders, setApiHeaders] = useState<Array<{ key: string; value: string; isSecret?: boolean; preview?: string }>>([]);
  const [apiBody, setApiBody] = useState("");
  const [isFetchingApi, setIsFetchingApi] = useState(false);
  const [apiFetchError, setApiFetchError] = useState<string | null>(null);
  const [apiFetchCanRetryProxy, setApiFetchCanRetryProxy] = useState(false);
  const [apiLoginEnabled, setApiLoginEnabled] = useState(false);
  const [apiLoginUrl, setApiLoginUrl] = useState("");
  const [apiLoginUsername, setApiLoginUsername] = useState("");
  const [apiLoginPassword, setApiLoginPassword] = useState("");
  const [apiHasSavedPassword, setApiHasSavedPassword] = useState(false);
  const [apiClearPasswordRequested, setApiClearPasswordRequested] = useState(false);
  const [apiUseCurrentYear, setApiUseCurrentYear] = useState(false);
  const [isLoggingInApi, setIsLoggingInApi] = useState(false);
  const [apiLoginStatus, setApiLoginStatus] = useState<string | null>(null);
  const [liveApiSourceItems, setLiveApiSourceItems] = useState<ProjectDataItem[] | null>(null);
  const [liveApiSortField, setLiveApiSortField] = useState<string>("");
  const [liveApiLastSyncedAt, setLiveApiLastSyncedAt] = useState<string | null>(null);
  const [liveApiLoadError, setLiveApiLoadError] = useState<string | null>(null);
  const [liveApiUrlLabel, setLiveApiUrlLabel] = useState<string>("");
  const [isLiveApiLoading, setIsLiveApiLoading] = useState(false);
  const liveFetchIdRef = useRef(0);

  // Prompt modal when API data load fails and user needs to login to obtain a fresh Cookie
  const [showApiReauthPrompt, setShowApiReauthPrompt] = useState(false);
  const [apiReauthSource, setApiReauthSource] = useState<"live" | "setup">("live");
  const [apiReauthReason, setApiReauthReason] = useState("");
  const [apiReauthLoginUrl, setApiReauthLoginUrl] = useState("");
  const [apiReauthUsername, setApiReauthUsername] = useState("");
  const [apiReauthPassword, setApiReauthPassword] = useState("");
  const [apiReauthError, setApiReauthError] = useState<string | null>(null);
  const [isReauthingApi, setIsReauthingApi] = useState(false);

  // Row image generation / share / copy state
  const [processingRowId, setProcessingRowId] = useState<string | null>(null);
  const [processingRowAction, setProcessingRowAction] = useState<"download" | "share" | "copy" | null>(null);
  const [openRowMenu, setOpenRowMenu] = useState<{
    item: ProjectDataItem;
    idx: number;
    top: number;
    left: number;
    openUpward: boolean;
  } | null>(null);
  const [shareTargetCard, setShareTargetCard] = useState<{
    name: string;
    filename: string;
    blob: Blob;
    dataUrl: string;
  } | null>(null);
  const bgImageRef = useRef<HTMLImageElement | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [isConfirmExecuting, setIsConfirmExecuting] = useState(false);

  // Grouping & Grouped Image Generation state (persisted per project)
  const [groupByLayerId, setGroupByLayerIdRaw] = useState<string>("");
  const [processingGroupKey, setProcessingGroupKey] = useState<string | null>(null);
  const [previewGroupKey, setPreviewGroupKey] = useState<string | null>(null);
  const [multiRowPreviewTarget, setMultiRowPreviewTarget] = useState<MultiRowPreviewTarget | null>(null);
  const lastPreviewedGroupKeyRef = useRef<string | null>(null);
  const groupPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isRenderingGroupPreview, setIsRenderingGroupPreview] = useState(false);
  const [groupPreviewInfo, setGroupPreviewInfo] = useState<GroupedRenderResult | null>(null);
  const [groupConfig, setGroupConfigRaw] = useState<GroupConfigState>(() => ({ ...DEFAULT_GROUP_CONFIG }));
  const [isPrefsHydrated, setIsPrefsHydrated] = useState(false);
  const hasUserEditedPrefsRef = useRef(false);
  const pendingSaveRef = useRef<{ projectId: string; groupByLayerId: string; groupConfig: GroupConfigState } | null>(null);

  // Alternative template images & conditional print rules
  const [projectTemplates, setProjectTemplates] = useState<ProjectTemplateImage[]>([]);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);
  const [isUploadingTemplate, setIsUploadingTemplate] = useState(false);
  const [replacingTargetId, setReplacingTargetId] = useState<string | null>(null);
  const [customDefaultImageUrl, setCustomDefaultImageUrl] = useState<string | null>(null);
  const [showTemplateManagerModal, setShowTemplateManagerModal] = useState(false);
  const [showRulesInPreview, setShowRulesInPreview] = useState(false);
  const [showDataToolbarMenu, setShowDataToolbarMenu] = useState(false);
  const dataToolbarMenuRef = useRef<HTMLDivElement | null>(null);
  const [previewSingleItemId, setPreviewSingleItemId] = useState<string | null>(null);
  const singlePreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isRenderingSinglePreview, setIsRenderingSinglePreview] = useState(false);
  const [pdfExportState, setPdfExportState] = useState<{
    active: boolean;
    current: number;
    total: number;
    status: string;
  }>({ active: false, current: 0, total: 0, status: "" });
  const cancelPdfExportRef = useRef(false);
  const templateUploadInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadRoleRef = useRef<"male" | "female" | "multiple" | "fallback" | "manualGroup" | "manualSingle" | "replaceDefault" | "replaceTemplate" | null>(null);
  const pendingReplaceTemplateRef = useRef<ProjectTemplateImage | null>(null);
  const loadedImagesMapRef = useRef<Map<string, HTMLImageElement>>(new Map());

  useEffect(() => {
    if (!isOpen) {
      cancelPdfExportRef.current = true;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!showDataToolbarMenu) return;
    const handleDocMouseDown = (ev: MouseEvent) => {
      if (dataToolbarMenuRef.current && !dataToolbarMenuRef.current.contains(ev.target as Node)) {
        setShowDataToolbarMenu(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setShowDataToolbarMenu(false);
    };
    document.addEventListener("mousedown", handleDocMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleDocMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showDataToolbarMenu]);

  useEffect(() => {
    if (!openRowMenu) return;
    const handleDocMouseDown = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest("[data-row-kebab-menu]") || target?.closest("[data-row-kebab-trigger]")) {
        return;
      }
      setOpenRowMenu(null);
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setOpenRowMenu(null);
    };
    const handleResize = () => setOpenRowMenu(null);
    document.addEventListener("mousedown", handleDocMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);
    return () => {
      document.removeEventListener("mousedown", handleDocMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [openRowMenu]);

  const toggleRowKebabMenu = (e: React.MouseEvent<HTMLButtonElement>, item: ProjectDataItem, idx: number) => {
    e.stopPropagation();
    if (openRowMenu?.item.id === item.id) {
      setOpenRowMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuHeightEstimate = 225;
    const openUpward =
      window.innerHeight - rect.bottom < menuHeightEstimate + 16 && rect.top > menuHeightEstimate;
    const menuWidth = 204;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const top = openUpward ? rect.top - 6 : rect.bottom + 6;
    setOpenRowMenu({ item, idx, top, left, openUpward });
  };

  const effectiveDefaultImageUrl = customDefaultImageUrl || image;

  const setGroupConfig: React.Dispatch<React.SetStateAction<GroupConfigState>> = updater => {
    hasUserEditedPrefsRef.current = true;
    setGroupConfigRaw(updater);
  };

  // Helper to load and cache any template or default background URL
  const getLoadedImageForUrl = async (targetUrl: string): Promise<HTMLImageElement> => {
    const effectiveUrl = targetUrl || effectiveDefaultImageUrl;
    const cached = loadedImagesMapRef.current.get(effectiveUrl);
    if (cached) return cached;
    try {
      const img = await loadImage(effectiveUrl);
      loadedImagesMapRef.current.set(effectiveUrl, img);
      return img;
    } catch (err) {
      if (effectiveUrl !== effectiveDefaultImageUrl && effectiveDefaultImageUrl) {
        const defImg = loadedImagesMapRef.current.get(effectiveDefaultImageUrl) || (await loadImage(effectiveDefaultImageUrl));
        loadedImagesMapRef.current.set(effectiveDefaultImageUrl, defImg);
        return defImg;
      }
      throw err;
    }
  };

  const fetchProjectTemplates = async () => {
    if (!project.id?.trim() || project.id === "temp") {
      setProjectTemplates([]);
      return;
    }
    setIsLoadingTemplates(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/templates`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (res.ok) {
        const text = await res.text();
        if (!text.trimStart().startsWith("<")) {
          const data = JSON.parse(text);
          setProjectTemplates(Array.isArray(data.templates) ? data.templates : []);
        }
      }
    } catch (err) {
      console.error("Failed to fetch project templates:", err);
    } finally {
      setIsLoadingTemplates(false);
    }
  };

  // Mobile keyboard responsive height
  const [mobileViewportHeight, setMobileViewportHeight] = useState<number | null>(() => {
    if (typeof window !== "undefined" && window.visualViewport && window.innerWidth < 1024) {
      return window.visualViewport.height;
    }
    return null;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const updateHeight = () => {
      if (window.visualViewport && window.innerWidth < 1024) {
        setMobileViewportHeight(window.visualViewport.height);
      } else {
        setMobileViewportHeight(null);
      }
    };
    window.visualViewport?.addEventListener("resize", updateHeight);
    window.addEventListener("resize", updateHeight);
    return () => {
      window.visualViewport?.removeEventListener("resize", updateHeight);
      window.removeEventListener("resize", updateHeight);
    };
  }, []);

  // Load default background image for quick reuse
  useEffect(() => {
    if (!isOpen || !effectiveDefaultImageUrl) return;
    let active = true;
    loadImage(effectiveDefaultImageUrl)
      .then(img => {
        if (active) {
          bgImageRef.current = img;
          loadedImagesMapRef.current.set(effectiveDefaultImageUrl, img);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, effectiveDefaultImageUrl]);

  type ApiHeaderEntry = {
    key: string;
    value: string;
    isSecret?: boolean;
    preview?: string;
  };

  type SavedApiConfig = {
    url?: string;
    method?: "GET" | "POST";
    dataPath?: string;
    headers?: ApiHeaderEntry[];
    body?: string;
    loginEnabled?: boolean;
    loginUrl?: string;
    loginUsername?: string;
    hasSavedPassword?: boolean;
    loginPassword?: string;
    clearLoginPassword?: boolean;
    useProxy?: boolean;
    useCurrentYearForDates?: boolean;
    fieldMapping?: Record<string, string>;
    sortField?: string;
    sortDirection?: "asc" | "desc";
    autoLoadOnOpen?: boolean;
    updatedAt?: number;
  };

  const maskSecretPreviewClient = (raw: string): string => {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (s.length <= 6) return "••••••";
    return `${s.slice(0, 4)}••••${s.slice(-4)}`;
  };

  const sanitizeApiConfigForLocalCache = (cfg: SavedApiConfig): SavedApiConfig => {
    const clean: SavedApiConfig = { ...cfg };
    const hadPwd = Boolean(clean.loginPassword) || (Boolean(clean.hasSavedPassword) && !clean.clearLoginPassword);
    delete clean.loginPassword;
    delete clean.clearLoginPassword;
    clean.hasSavedPassword = hadPwd;

    if (Array.isArray(clean.headers) && project.id && project.id !== "temp") {
      clean.headers = clean.headers
        .filter(h => Boolean(h?.key?.trim()))
        .map(h => {
          const val = typeof h.value === "string" ? h.value : "";
          if (val) {
            return {
              key: h.key.trim(),
              value: "",
              isSecret: true,
              preview: maskSecretPreviewClient(val),
            };
          }
          return {
            key: h.key.trim(),
            value: "",
            ...(h.isSecret ? { isSecret: true } : {}),
            ...(h.preview ? { preview: h.preview } : {}),
          };
        });
    }
    return clean;
  };

  const getSavedApiConfig = (): SavedApiConfig | null => {
    try {
      const raw = localStorage.getItem(`datalist_api_config_${project.id}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  };

  const clearLegacyBrowserApiPassword = () => {
    try {
      localStorage.removeItem(`datalist_api_login_pwd_${project.id}`);
    } catch {
      // ignore storage errors
    }
  };

  const persistApiConfigToDb = async (cfg: SavedApiConfig): Promise<SavedApiConfig | null> => {
    if (!project.id || project.id === "temp") return null;
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/data-list/api-config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiConfig: cfg }),
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      const serverCfg =
        data?.apiConfig && typeof data.apiConfig === "object"
          ? (data.apiConfig as SavedApiConfig)
          : null;
      if (serverCfg) {
        try {
          localStorage.setItem(`datalist_api_config_${project.id}`, JSON.stringify(serverCfg));
        } catch {
          // ignore storage errors
        }
        setApiHasSavedPassword(Boolean(serverCfg.hasSavedPassword));
        if (Array.isArray(serverCfg.headers)) {
          setApiHeaders(serverCfg.headers);
        }
      }
      return serverCfg;
    } catch {
      return null;
    }
  };

  const saveProjectApiConfig = async (patch: Partial<SavedApiConfig>): Promise<SavedApiConfig> => {
    const prev = getSavedApiConfig() || {};
    const dbPayload: SavedApiConfig = {
      ...prev,
      ...patch,
      updatedAt: Date.now(),
    };
    const localSanitized = sanitizeApiConfigForLocalCache(dbPayload);

    try {
      localStorage.setItem(`datalist_api_config_${project.id}`, JSON.stringify(localSanitized));
    } catch {
      // ignore storage errors
    }

    const serverCfg = await persistApiConfigToDb(dbPayload);
    return serverCfg || localSanitized;
  };

  const applyHydratedApiConfigToState = (cfg: SavedApiConfig | null) => {
    clearLegacyBrowserApiPassword();
    setApiClearPasswordRequested(false);
    setApiLoginPassword("");
    if (cfg) {
      setApiUrl(typeof cfg.url === "string" ? cfg.url : "");
      setApiMethod(cfg.method === "POST" ? "POST" : "GET");
      setApiDataPath(typeof cfg.dataPath === "string" ? cfg.dataPath : "");
      setApiHeaders(Array.isArray(cfg.headers) ? cfg.headers : []);
      setApiBody(typeof cfg.body === "string" ? cfg.body : "");
      setApiLoginEnabled(Boolean(cfg.loginEnabled));
      setApiLoginUrl(typeof cfg.loginUrl === "string" ? cfg.loginUrl : "");
      setApiLoginUsername(typeof cfg.loginUsername === "string" ? cfg.loginUsername : "");
      setApiHasSavedPassword(Boolean(cfg.hasSavedPassword));
      setApiUseCurrentYear(Boolean(cfg.useCurrentYearForDates));
    } else {
      setApiUrl("");
      setApiMethod("GET");
      setApiDataPath("");
      setApiHeaders([]);
      setApiBody("");
      setApiLoginEnabled(false);
      setApiLoginUrl("");
      setApiLoginUsername("");
      setApiHasSavedPassword(false);
      setApiUseCurrentYear(false);
    }
  };

  const hasValidApiAutoLoadConfig = (cfg: SavedApiConfig | null): boolean => {
    if (!cfg || !cfg.url || !String(cfg.url).trim()) return false;
    if (cfg.autoLoadOnOpen === false) return false;
    if (!cfg.fieldMapping || typeof cfg.fieldMapping !== "object") return false;
    return activeLayers.some(l => Boolean(cfg.fieldMapping?.[l.id]));
  };

  const mapSourceRecordsToProjectRows = (
    records: Array<Record<string, string>>,
    mapping: Record<string, string>,
    availableFields?: string[],
    options?: { useCurrentYearForDates?: boolean }
  ): Array<{ rowName: string; rowValues: Record<string, string> }> => {
    const availableFieldsSet = availableFields ? new Set(availableFields) : undefined;
    const replaceYear = Boolean(options?.useCurrentYearForDates);
    return records.map((rec, idx) => {
      const rowValues: Record<string, string> = {};
      activeLayers.forEach(layer => {
        const mappedSourceExpr = mapping[layer.id];
        let val = mappedSourceExpr
          ? resolveMappedFieldValue(mappedSourceExpr, rec, availableFieldsSet)
          : "";
        if (replaceYear && layer.type === "date" && val) {
          val = applyCurrentYearToDateValue(val);
        }
        rowValues[layer.id] = val;
        if (layer.hasSuffixList && layer.suffixList && layer.suffixList.length > 0) {
          rowValues[`${layer.id}__suffix`] = layer.selectedSuffix || layer.suffixList[0];
        }
      });

      // Auto-populate linked Sinhala number words if the number label itself wasn't mapped
      activeLayers.forEach(layer => {
        if (layer.isNumberLabel && layer.linkedNumberId && !mapping[layer.id]) {
          const parent = activeLayers.find(l => l.id === layer.linkedNumberId);
          if (parent && rowValues[parent.id]) {
            const mode = parent.numberFontMode || layer.numberFontMode || "fm";
            const labelSuffix = parent.numberLabelSuffix ?? layer.numberLabelSuffix ?? "";
            rowValues[layer.id] = convertNumberToSinhala(rowValues[parent.id], mode, labelSuffix) || "";
          }
        }
      });

      const mappedNameExpr = mapping.__rowName;
      const resolvedRowName = mappedNameExpr
        ? resolveMappedFieldValue(mappedNameExpr, rec, availableFieldsSet)
        : "";
      const rowName =
        resolvedRowName || rowValues[activeLayers[0]?.id] || `${project.name} ${idx + 1}`;

      return { rowName, rowValues };
    });
  };

  const toLiveProjectDataItems = (
    rows: Array<{ rowName: string; rowValues: Record<string, string> }>
  ): ProjectDataItem[] => {
    const stamp = Date.now();
    return rows.map((r, idx) => ({
      id: `api_${stamp}_${idx}`,
      projectId: project.id,
      username: user?.username || "api",
      rowName: r.rowName,
      rowValues: r.rowValues,
      sortOrder: idx,
    }));
  };

  const applyLiveApiDateFilter = (
    sourceItems: ProjectDataItem[],
    filterModeInput?: DateFilterMode,
    jumpToLatest = true
  ) => {
    const targetMode = filterModeInput !== undefined ? filterModeInput : dateFilterMode;
    const desc = resolveFilterDescriptor(targetMode);

    setTotalRecordCount(sourceItems.length);
    setServerPriceTotals(null);

    const pickLatestId = (list: ProjectDataItem[]): string | null => {
      if (list.length === 0) return null;
      let latest = list[0];
      for (const it of list) {
        if (Number(it.sortOrder ?? 0) >= Number(latest.sortOrder ?? 0)) {
          latest = it;
        }
      }
      return latest.id;
    };

    if (jumpToLatest) {
      pendingJumpToLatestLiveRef.current = true;
    }

    if (dateLayerIds.length === 0 || desc.kind === "all") {
      setItems(sourceItems);
      setMatchedRecordCount(sourceItems.length);
      setLatestRecordId(pickLatestId(sourceItems));
      setIsDateFiltered(false);
      return;
    }

    if (desc.kind === "month") {
      const filtered = sourceItems.filter(item =>
        dateLayerIds.some(lid => {
          const info = parseDateSortInfo(item.rowValues?.[lid]);
          return info ? info.monthDay.startsWith(`${desc.month}-`) : false;
        })
      );
      setItems(filtered);
      setMatchedRecordCount(filtered.length);
      setLatestRecordId(pickLatestId(filtered));
      setIsDateFiltered(true);
      return;
    }

    const daySet = new Set(desc.monthDays);
    const filtered = sourceItems.filter(item =>
      dateLayerIds.some(lid => {
        const info = parseDateSortInfo(item.rowValues?.[lid]);
        return info ? daySet.has(info.monthDay) : false;
      })
    );
    setItems(filtered);
    setMatchedRecordCount(filtered.length);
    setLatestRecordId(pickLatestId(filtered));
    setIsDateFiltered(true);
  };

  const executeExternalApiRequest = async (
    cfg: {
      url: string;
      method: "GET" | "POST";
      headers: ApiHeaderEntry[];
      body: string;
      loginEnabled?: boolean;
      loginUrl?: string;
      loginUsername?: string;
      loginPassword?: string;
      useSavedPassword?: boolean;
    },
    useServerProxy = false
  ): Promise<{
    rawText: string;
    usedProxy: boolean;
    capturedCookie?: string;
    capturedCookiePreview?: string;
    apiConfig?: SavedApiConfig;
  }> => {
    const trimmedUrl = cfg.url.trim();
    const hdrList = Array.isArray(cfg.headers) ? cfg.headers : [];
    const headersObj: Record<string, string> = {};
    hdrList.forEach(h => {
      const k = h.key.trim();
      if (k && h.value) headersObj[k] = h.value;
    });
    const hasCookieHeader = hdrList.some(h => h.key.trim().toLowerCase() === "cookie");
    const hasSecretHeaders = hdrList.some(h => Boolean(h.isSecret && !h.value));
    const shouldLoginFirst =
      Boolean(cfg.loginEnabled) &&
      Boolean(cfg.loginUrl?.trim()) &&
      Boolean(cfg.loginUsername?.trim() || cfg.loginPassword || cfg.useSavedPassword);

    // Route through /api/proxy-fetch whenever login-cookie capture, encrypted DB headers, or a Cookie header is used.
    const effectiveUseProxy = useServerProxy || shouldLoginFirst || hasCookieHeader || hasSecretHeaders;

    if (effectiveUseProxy) {
      const proxyRes = await fetch("/api/proxy-fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          url: trimmedUrl,
          method: cfg.method,
          headers: hdrList,
          body: cfg.method === "POST" ? (cfg.body || "").trim() : undefined,
          login: shouldLoginFirst
            ? {
                url: cfg.loginUrl!.trim(),
                username: cfg.loginUsername || "",
                password: cfg.loginPassword || "",
                useSavedPassword: Boolean(cfg.useSavedPassword && !cfg.loginPassword),
              }
            : undefined,
        }),
      });
      const proxyPayload = await proxyRes.json().catch(() => null);
      if (!proxyRes.ok) {
        throw new Error(proxyPayload?.error || `Proxy error (${proxyRes.status})`);
      }
      if (!proxyPayload?.ok) {
        const prefix = proxyPayload?.loginFailed ? "Login failed: " : "";
        throw new Error(
          `${prefix}HTTP ${proxyPayload?.status || 500} ${proxyPayload?.statusText || ""}${
            proxyPayload?.body ? `: ${String(proxyPayload.body).slice(0, 180)}` : ""
          }`
        );
      }
      return {
        rawText: String(proxyPayload.body || ""),
        usedProxy: true,
        capturedCookie: proxyPayload.capturedCookie ? String(proxyPayload.capturedCookie) : undefined,
        capturedCookiePreview: proxyPayload.capturedCookiePreview
          ? String(proxyPayload.capturedCookiePreview)
          : undefined,
        apiConfig:
          proxyPayload.apiConfig && typeof proxyPayload.apiConfig === "object"
            ? (proxyPayload.apiConfig as SavedApiConfig)
            : undefined,
      };
    }

    const fetchInit: RequestInit = { method: cfg.method };
    if (Object.keys(headersObj).length > 0) {
      fetchInit.headers = headersObj;
    }
    if (cfg.method === "POST") {
      const trimmedBody = (cfg.body || "").trim();
      if (trimmedBody) {
        fetchInit.body = trimmedBody;
        if (!Object.keys(headersObj).some(k => k.toLowerCase() === "content-type")) {
          headersObj["Content-Type"] = "application/json";
          fetchInit.headers = headersObj;
        }
      }
    }

    const response = await fetch(trimmedUrl, fetchInit);
    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status} ${response.statusText}${rawText ? `: ${rawText.slice(0, 180)}` : ""}`
      );
    }
    return { rawText, usedProxy: false };
  };

  const openApiReauthPrompt = (
    source: "live" | "setup",
    reasonMsg: string,
    cfgOverride?: ReturnType<typeof getSavedApiConfig>
  ) => {
    const saved = cfgOverride || getSavedApiConfig();
    const targetDataUrl = (cfgOverride?.url || apiUrl || saved?.url || "").trim();
    let defaultLoginUrl = (apiLoginUrl || saved?.loginUrl || "").trim();
    if (!defaultLoginUrl && /^https?:\/\//i.test(targetDataUrl)) {
      try {
        defaultLoginUrl = `${new URL(targetDataUrl).origin}/api/auth/login`;
      } catch {
        defaultLoginUrl = "";
      }
    }
    setApiReauthSource(source);
    setApiReauthReason(reasonMsg);
    setApiReauthLoginUrl(defaultLoginUrl);
    setApiReauthUsername((apiLoginUsername || saved?.loginUsername || "").trim());
    setApiReauthPassword(apiLoginPassword || "");
    setApiReauthError(null);
    setShowApiReauthPrompt(true);
  };

  // Load fresh records from configured API into memory (no DB save)
  const loadLiveDataFromApi = async (
    cfgInput?: ReturnType<typeof getSavedApiConfig>,
    dateOpts?: { filterMode?: DateFilterMode; forceProxy?: boolean }
  ) => {
    const cfg = cfgInput || getSavedApiConfig();
    if (!cfg?.url?.trim() || !cfg.fieldMapping) return;

    const reqId = ++liveFetchIdRef.current;
    // Cancel any in-flight DB data-list fetch so it cannot overwrite Live API records later
    dbFetchSeqRef.current++;
    const trimmedUrl = cfg.url.trim();
    const shouldUseProxy = Boolean(dateOpts?.forceProxy ?? cfg.useProxy);
    const directPassword = apiLoginPassword || "";
    const hasSavedPwd = Boolean(cfg.hasSavedPassword ?? (apiHasSavedPassword && !apiClearPasswordRequested));

    setIsLoading(true);
    setIsLiveApiLoading(true);
    setLiveApiLoadError(null);
    setLiveApiUrlLabel(trimmedUrl);

    try {
      const result = await executeExternalApiRequest(
        {
          url: trimmedUrl,
          method: cfg.method === "POST" ? "POST" : "GET",
          headers: Array.isArray(cfg.headers) ? cfg.headers : [],
          body: typeof cfg.body === "string" ? cfg.body : "",
          loginEnabled: Boolean(
            cfg.loginEnabled &&
              (directPassword || hasSavedPwd) &&
              (cfg.loginUsername?.trim() || directPassword || hasSavedPwd)
          ),
          loginUrl: cfg.loginUrl || "",
          loginUsername: cfg.loginUsername || "",
          loginPassword: directPassword,
          useSavedPassword: Boolean(!directPassword && hasSavedPwd),
        },
        shouldUseProxy
      );

      if (reqId !== liveFetchIdRef.current) return;

      if (result.apiConfig) {
        try {
          localStorage.setItem(`datalist_api_config_${project.id}`, JSON.stringify(result.apiConfig));
        } catch {
          // ignore storage errors
        }
        setApiHasSavedPassword(Boolean(result.apiConfig.hasSavedPassword));
        if (Array.isArray(result.apiConfig.headers)) {
          setApiHeaders(result.apiConfig.headers);
        }
      } else if (result.capturedCookie) {
        upsertCookieHeader(result.capturedCookie);
        const nextHdrs = Array.isArray(cfg.headers) ? [...cfg.headers] : [];
        const cIdx = nextHdrs.findIndex(h => h.key.trim().toLowerCase() === "cookie");
        if (cIdx >= 0) nextHdrs[cIdx] = { key: "Cookie", value: result.capturedCookie };
        else nextHdrs.push({ key: "Cookie", value: result.capturedCookie });
        void saveProjectApiConfig({ headers: nextHdrs });
      }

      if (!result.rawText.trim()) {
        throw new Error("API returned an empty response body");
      }

      const parsed = parseJsonContent(result.rawText, cfg.dataPath || "");
      if (parsed.fields.length === 0 || parsed.records.length === 0) {
        throw new Error("No JSON records found in the API response.");
      }

      const effectiveSortField =
        cfg.sortField && parsed.fields.includes(cfg.sortField) ? cfg.sortField : "";
      const effectiveSortDirection: "asc" | "desc" = cfg.sortDirection === "desc" ? "desc" : "asc";
      const sortedRecords = sortSourceRecords(
        parsed.records,
        effectiveSortField,
        effectiveSortDirection,
        {
          availableFields: parsed.fields,
          useCurrentYearForDates: Boolean(cfg.useCurrentYearForDates),
        }
      );

      const mappedRows = mapSourceRecordsToProjectRows(sortedRecords, cfg.fieldMapping, parsed.fields, {
        useCurrentYearForDates: Boolean(cfg.useCurrentYearForDates),
      });
      const liveItems = toLiveProjectDataItems(mappedRows);

      if (shouldUseProxy && !cfg.useProxy) {
        void saveProjectApiConfig({ useProxy: true });
      }

      setLiveApiSortField(effectiveSortField);
      setLiveApiSourceItems(liveItems);
      setLiveApiLastSyncedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
      applyLiveApiDateFilter(liveItems, dateOpts?.filterMode);
    } catch (err) {
      if (reqId !== liveFetchIdRef.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      const isNetworkOrCors =
        !shouldUseProxy &&
        (msg.toLowerCase().includes("failed to fetch") ||
          msg.toLowerCase().includes("networkerror") ||
          msg.toLowerCase().includes("load failed"));
      const friendlyMsg = isNetworkOrCors
        ? "Browser could not reach this API directly (missing CORS headers or auth required). Login to capture cookie or retry via Proxy."
        : msg;
      setLiveApiLoadError(friendlyMsg);
      setItems([]);
      setTotalRecordCount(0);
      setIsDateFiltered(false);
      openApiReauthPrompt("live", friendlyMsg, cfg);
    } finally {
      if (reqId === liveFetchIdRef.current) {
        setIsLoading(false);
        setIsLiveApiLoading(false);
      }
    }
  };

  // Switch back to PostgreSQL saved list and disable auto-load on open
  const handleExitLiveApiMode = () => {
    liveFetchIdRef.current++;
    if (getSavedApiConfig()) {
      saveProjectApiConfig({ autoLoadOnOpen: false });
    }
    setLiveApiSourceItems(null);
    setLiveApiSortField("");
    setLiveApiLastSyncedAt(null);
    setLiveApiLoadError(null);
    setLiveApiUrlLabel("");
    const defaultFilter = normalizeDefaultDateFilter(groupConfig.defaultDateFilter);
    setDateFilterMode(defaultFilter);
    fetchProjectDataList({ filterMode: defaultFilter, page: "latest", bypassLiveCheck: true });
  };

  const buildDataListUrl = (opts: {
    filterMode: DateFilterMode;
    page?: number | "latest";
    limit?: number;
    search?: string;
    focusId?: string;
    groupBy?: string;
  }) => {
    const desc = resolveFilterDescriptor(opts.filterMode);
    const params = new URLSearchParams();
    params.set("mode", desc.kind === "all" ? "all" : desc.apiMode);
    params.set("dateLayerIds", dateLayerIds.join(","));
    if (priceLayerIds.length > 0) {
      params.set("priceLayerIds", priceLayerIds.join(","));
    }
    if (desc.kind === "month" && dateLayerIds.length > 0) {
      params.set("month", desc.month);
    } else if (desc.kind === "days" && dateLayerIds.length > 0) {
      params.set("monthDays", desc.monthDays.join(","));
    }
    const effLimit = opts.limit !== undefined ? opts.limit : pageSize;
    params.set("limit", effLimit > 0 ? String(effLimit) : "all");
    if (effLimit > 0) {
      params.set("page", opts.page !== undefined ? String(opts.page) : "latest");
    }
    const q = (opts.search !== undefined ? opts.search : searchQuery).trim();
    if (q) {
      params.set("q", q);
    }
    if (opts.focusId) {
      params.set("focusId", opts.focusId);
    }
    const effGroup = opts.groupBy !== undefined ? opts.groupBy : groupByLayerId;
    if (effGroup) {
      params.set("groupByLayerId", effGroup);
    }
    return `/api/projects/${encodeURIComponent(project.id)}/data-list?${params.toString()}`;
  };

  // Fetch project data list from DB (paged) OR handle filter / refresh in Live API mode
  const fetchProjectDataList = async (opts?: {
    filterMode?: DateFilterMode;
    bypassLiveCheck?: boolean;
    page?: number | "latest";
    limit?: number;
    search?: string;
    focusId?: string;
    groupBy?: string;
    silentLoading?: boolean;
  }): Promise<{
    items: ProjectDataItem[];
    page: number;
    totalPages: number;
    matchedCount: number;
    totalCount: number;
    latestItemId: string | null;
    focusFound: boolean;
  } | null> => {
    const targetMode = opts?.filterMode !== undefined ? opts.filterMode : dateFilterMode;
    const bypassLiveCheck = Boolean(opts?.bypassLiveCheck);

    // If Live API mode is active: filter in memory when switching dates, or re-fetch API on Sync (opts === undefined)
    if (!bypassLiveCheck && liveApiSourceItems !== null) {
      if (opts === undefined) {
        await loadLiveDataFromApi(undefined, { filterMode: targetMode });
      } else {
        applyLiveApiDateFilter(liveApiSourceItems, targetMode, opts.page === undefined || opts.page === "latest");
      }
      return null;
    }

    if (!bypassLiveCheck && isLiveApiLoading) {
      return null;
    }

    if (!bypassLiveCheck && liveApiLoadError) {
      await loadLiveDataFromApi(undefined, { filterMode: targetMode });
      return null;
    }

    if (!project.id?.trim() || project.id === "temp") return null;

    const seq = ++dbFetchSeqRef.current;
    if (!opts?.silentLoading) {
      setIsLoading(true);
      setIsLiveApiLoading(false);
    }
    try {
      const url = buildDataListUrl({
        filterMode: targetMode,
        page: opts?.page,
        limit: opts?.limit,
        search: opts?.search,
        focusId: opts?.focusId,
        groupBy: opts?.groupBy,
      });

      const fetchJsonWithWarmupRetry = async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          const res = await fetch(url, {
            headers: { Accept: "application/json" },
            cache: "no-store",
          });
          if (seq !== dbFetchSeqRef.current) return { cancelled: true as const };
          if (!res.ok) {
            return { cancelled: false as const, ok: false as const, status: res.status };
          }
          const rawText = await res.text();
          if (seq !== dbFetchSeqRef.current) return { cancelled: true as const };
          const trimmed = rawText.trimStart();
          if (trimmed.startsWith("<")) {
            if (attempt === 0) {
              await new Promise(resolve => window.setTimeout(resolve, 400));
              if (seq !== dbFetchSeqRef.current) return { cancelled: true as const };
              continue;
            }
            return { cancelled: false as const, ok: false as const, nonJson: true as const };
          }
          const parsed = trimmed ? JSON.parse(trimmed) : {};
          return { cancelled: false as const, ok: true as const, data: parsed };
        }
        return { cancelled: false as const, ok: false as const };
      };

      const result = await fetchJsonWithWarmupRetry();
      if (result.cancelled) return null;
      if (result.ok) {
        const data = result.data;
        const loaded: ProjectDataItem[] = Array.isArray(data.items) ? data.items : [];
        const nextPage = typeof data.page === "number" && data.page >= 1 ? data.page : 1;
        const nextTotalPages = typeof data.totalPages === "number" && data.totalPages >= 1 ? data.totalPages : 1;
        const nextMatched = typeof data.matchedCount === "number" ? data.matchedCount : loaded.length;
        const nextMatchedGroups = typeof data.matchedGroupCount === "number" ? data.matchedGroupCount : 0;
        const nextTotal = typeof data.totalCount === "number" ? data.totalCount : nextMatched;
        const nextLatestId = data.latestItemId ? String(data.latestItemId) : null;

        setItems(loaded);
        setCurrentPage(nextPage);
        setServerTotalPages(nextTotalPages);
        setMatchedRecordCount(nextMatched);
        setMatchedGroupCount(nextMatchedGroups);
        setTotalRecordCount(nextTotal);
        setLatestRecordId(nextLatestId);
        setServerPriceTotals(
          data.priceTotals && typeof data.priceTotals === "object" ? data.priceTotals : null
        );
        setIsDateFiltered(Boolean(data.filteredByDate));

        return {
          items: loaded,
          page: nextPage,
          totalPages: nextTotalPages,
          matchedCount: nextMatched,
          totalCount: nextTotal,
          latestItemId: nextLatestId,
          focusFound: Boolean(data.focusFound),
        };
      } else {
        onNotification({ message: "Failed to load project saved data list", type: "error" });
      }
    } catch (err) {
      if (seq === dbFetchSeqRef.current) {
        console.error("Failed to fetch project data list:", err);
        onNotification({ message: "Error loading saved data list", type: "error" });
      }
    } finally {
      if (seq === dbFetchSeqRef.current && !opts?.silentLoading) {
        setIsLoading(false);
      }
    }
    return null;
  };

  const applyDateFilterSelection = (nextMode: DateFilterMode) => {
    hasUserChangedFilterRef.current = true;
    setDateFilterMode(nextMode);
    fetchProjectDataList({ filterMode: nextMode, page: "latest" });
  };

  const savedDefaultDateFilter = normalizeDefaultDateFilter(groupConfig.defaultDateFilter);

  const handleSetDefaultDateFilter = (nextDefault: DefaultDateFilter) => {
    hasUserChangedFilterRef.current = true;
    setGroupConfig(prev => ({ ...prev, defaultDateFilter: nextDefault }));
    setDateFilterMode(nextDefault);
    fetchProjectDataList({ filterMode: nextDefault, page: "latest" });
    const desc = resolveFilterDescriptor(nextDefault);
    onNotification({
      message: `Default filter saved: ${desc.fullLabel}`,
      type: "success",
    });
  };

  const getSmartGroupFieldDefaults = (targetGroupLayerId: string, layers: TextLayer[]) => {
    const candidateFields = layers.filter(l => {
      if (l.id === targetGroupLayerId) return false;
      if (l.isNumberLabel && l.linkedNumberId === targetGroupLayerId) return false;
      if (l.isListLabel && l.linkedListId === targetGroupLayerId) return false;
      if (l.type === "label" && !l.isNumberLabel && !l.isListLabel) return false;
      return true;
    });
    const fallbackFields = candidateFields.length > 0
      ? candidateFields
      : layers.filter(l => l.id !== targetGroupLayerId);

    const minY = fallbackFields.length > 0
      ? Math.max(15, Math.min(72, Math.round(Math.min(...fallbackFields.map(l => l.y || 38)))))
      : 38;
    const firstField = fallbackFields[0];

    return {
      includedFieldIds: fallbackFields.map(l => l.id),
      startYPercent: minY,
      inlineXPercent: firstField ? Math.round(firstField.x) : 50,
      textAlign: (firstField?.textAlign || "center") as "left" | "center" | "right",
    };
  };

  const applyRestoredSettings = (rawSettings: { groupByLayerId?: string; groupConfig?: Partial<GroupConfigState> } | null | undefined) => {
    if (!rawSettings || typeof rawSettings !== "object") {
      return { restored: false, groupByLayerId: "" };
    }
    const layerIds = new Set(activeLayers.map(l => l.id));
    const rawGroupId = typeof rawSettings.groupByLayerId === "string" ? rawSettings.groupByLayerId : "";
    const validGroupBy = rawGroupId && layerIds.has(rawGroupId) ? rawGroupId : "";
    const rawCfg = rawSettings.groupConfig && typeof rawSettings.groupConfig === "object" ? rawSettings.groupConfig : {};

    const merged: GroupConfigState = {
      ...DEFAULT_GROUP_CONFIG,
      ...rawCfg,
      showItemNumbers: typeof rawCfg.showItemNumbers === "boolean" ? rawCfg.showItemNumbers : DEFAULT_GROUP_CONFIG.showItemNumbers,
      showGroupTotal: typeof rawCfg.showGroupTotal === "boolean" ? rawCfg.showGroupTotal : DEFAULT_GROUP_CONFIG.showGroupTotal,
      autoAdjustSpace: typeof rawCfg.autoAdjustSpace === "boolean" ? rawCfg.autoAdjustSpace : DEFAULT_GROUP_CONFIG.autoAdjustSpace,
      autoCenterSpacing: typeof rawCfg.autoCenterSpacing === "boolean" ? rawCfg.autoCenterSpacing : DEFAULT_GROUP_CONFIG.autoCenterSpacing,
      spacePaddingPercent: Math.max(1.2, typeof rawCfg.spacePaddingPercent === "number" ? rawCfg.spacePaddingPercent : DEFAULT_GROUP_CONFIG.spacePaddingPercent),
      lineGapScale: Math.min(2.0, Math.max(1.2, typeof rawCfg.lineGapScale === "number" ? rawCfg.lineGapScale : DEFAULT_GROUP_CONFIG.lineGapScale)),
      includeStaticLabels: typeof rawCfg.includeStaticLabels === "boolean" ? rawCfg.includeStaticLabels : DEFAULT_GROUP_CONFIG.includeStaticLabels,
      breakLongLines: typeof rawCfg.breakLongLines === "boolean" ? rawCfg.breakLongLines : DEFAULT_GROUP_CONFIG.breakLongLines,
      defaultDateFilter: normalizeDefaultDateFilter(rawCfg.defaultDateFilter),
      imageRules: {
        ...DEFAULT_IMAGE_RULES,
        ...(rawCfg.imageRules && typeof rawCfg.imageRules === "object" ? rawCfg.imageRules : {}),
      },
      groupImageOverrides:
        rawCfg.groupImageOverrides && typeof rawCfg.groupImageOverrides === "object"
          ? { ...rawCfg.groupImageOverrides }
          : {},
    };

    if (Array.isArray(rawCfg.includedFieldIds)) {
      const validIncluded = rawCfg.includedFieldIds.filter(id => layerIds.has(id) && id !== validGroupBy);
      if (validIncluded.length > 0) {
        merged.includedFieldIds = validIncluded;
      } else if (rawCfg.includedFieldIds.length === 0) {
        merged.includedFieldIds = [];
      } else if (validGroupBy) {
        merged.includedFieldIds = getSmartGroupFieldDefaults(validGroupBy, activeLayers).includedFieldIds;
      }
    } else if (validGroupBy) {
      merged.includedFieldIds = getSmartGroupFieldDefaults(validGroupBy, activeLayers).includedFieldIds;
    }

    setGroupByLayerIdRaw(validGroupBy);
    setGroupConfigRaw(merged);
    return { restored: true, groupByLayerId: validGroupBy };
  };

  const handleGroupByChange = (nextLayerId: string) => {
    hasUserEditedPrefsRef.current = true;
    setGroupByLayerIdRaw(nextLayerId);
    if (!nextLayerId) {
      setPreviewGroupKey(null);
    } else {
      const smart = getSmartGroupFieldDefaults(nextLayerId, activeLayers);
      setGroupConfigRaw(prev => ({
        ...prev,
        ...smart,
      }));
    }
    if (liveApiSourceItems === null) {
      void fetchProjectDataList({ groupBy: nextLayerId, page: "latest", bypassLiveCheck: true });
    } else {
      pendingJumpToLatestLiveRef.current = true;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      liveFetchIdRef.current++;
      dbFetchSeqRef.current++;
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
      return;
    }
    hasUserChangedFilterRef.current = false;
    prevSearchQueryRef.current = "";
    skipNextSearchFetchRef.current = false;
    pendingScrollRowIdRef.current = null;
    pendingJumpToLatestLiveRef.current = true;
    setIsDateFiltered(false);
    setTotalRecordCount(0);
    setMatchedRecordCount(0);
    setMatchedGroupCount(0);
    setServerTotalPages(1);
    setServerPriceTotals(null);
    setLatestRecordId(null);
    setHighlightedRowId(null);
    setSearchQuery("");
    setCurrentPage(1);
    setLiveApiSourceItems(null);
    setLiveApiLastSyncedAt(null);
    setLiveApiLoadError(null);
    setLiveApiUrlLabel("");
    fetchProjectTemplates();
    setSelectedIds(new Set());
    setShowImportWizard(false);
    setShowApiImportModal(false);
    setShowApiReauthPrompt(false);
    setApiReauthError(null);
    setApiReauthPassword("");
    setApiFetchError(null);
    setApiFetchCanRetryProxy(false);
    setApiLoginStatus(null);
    setEditingItem(null);
    setPreviewGroupKey(null);
    setMultiRowPreviewTarget(null);
    lastPreviewedGroupKeyRef.current = null;
    setPreviewSingleItemId(null);
    setShowTemplateManagerModal(false);
    setShowDataToolbarMenu(false);
    setCustomDefaultImageUrl(null);
    setReplacingTargetId(null);

    let cancelled = false;
    hasUserEditedPrefsRef.current = false;
    setIsPrefsHydrated(false);

    const storageKey = `project_data_list_settings_${project.id}`;
    let restoredFromLocal = false;
    let initialGroupBy = "";
    let initialDefaultFilter: DefaultDateFilter = "5days";
    try {
      const localRaw = localStorage.getItem(storageKey);
      if (localRaw) {
        const parsedLocal = JSON.parse(localRaw);
        const res = applyRestoredSettings(parsedLocal);
        restoredFromLocal = res.restored;
        initialGroupBy = res.groupByLayerId;
        initialDefaultFilter = normalizeDefaultDateFilter(parsedLocal?.groupConfig?.defaultDateFilter);
      }
    } catch {
      // ignore invalid localStorage cache
    }

    if (!restoredFromLocal) {
      setGroupByLayerIdRaw("");
      setGroupConfigRaw({ ...DEFAULT_GROUP_CONFIG });
    }
    setDateFilterMode(initialDefaultFilter);

    clearLegacyBrowserApiPassword();
    const savedApi = getSavedApiConfig();
    applyHydratedApiConfigToState(savedApi);

    const hasLocalAutoLoad = hasValidApiAutoLoadConfig(savedApi);
    if (restoredFromLocal || !project.id || project.id === "temp") {
      if (hasLocalAutoLoad && savedApi) {
        loadLiveDataFromApi(savedApi, { filterMode: initialDefaultFilter });
      } else {
        fetchProjectDataList({
          filterMode: initialDefaultFilter,
          page: "latest",
          search: "",
          groupBy: initialGroupBy,
          bypassLiveCheck: true,
        });
      }
    } else {
      // Wait for DB settings check when opening on a fresh browser (no localStorage settings cache yet)
      setIsLoading(true);
      setIsLiveApiLoading(false);
    }

    if (project.id?.trim() && project.id !== "temp") {
      fetch(`/api/projects/${encodeURIComponent(project.id)}/data-list/settings`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      })
        .then(async res => {
          if (!res.ok) return null;
          const text = await res.text();
          if (text.trimStart().startsWith("<")) return null;
          return JSON.parse(text);
        })
        .then(data => {
          if (cancelled) return;
          let effectiveFilter: DefaultDateFilter = initialDefaultFilter;
          let effectiveGroupBy: string = initialGroupBy;
          if (data?.settings && !hasUserEditedPrefsRef.current) {
            const res = applyRestoredSettings(data.settings);
            effectiveGroupBy = res.groupByLayerId;
            effectiveFilter = normalizeDefaultDateFilter(data.settings.groupConfig?.defaultDateFilter);
            try {
              localStorage.setItem(storageKey, JSON.stringify({
                groupByLayerId: data.settings.groupByLayerId || "",
                groupConfig: { ...DEFAULT_GROUP_CONFIG, ...(data.settings.groupConfig || {}) },
              }));
            } catch {
              // ignore storage quota errors
            }
          }

          const dbApi: SavedApiConfig | null =
            data?.settings?.apiConfig && typeof data.settings.apiConfig === "object"
              ? data.settings.apiConfig
              : null;

          const shouldUseDbApi = Boolean(dbApi && hasValidApiAutoLoadConfig(dbApi));
          const hasUnmaskedLocalHeader = Boolean(
            savedApi?.headers?.some(h => typeof h?.value === "string" && h.value.length > 0)
          );
          if (!savedApi && dbApi) {
            try {
              localStorage.setItem(`datalist_api_config_${project.id}`, JSON.stringify(dbApi));
            } catch {
              // ignore storage errors
            }
            applyHydratedApiConfigToState(dbApi);
          } else if (savedApi && !dbApi) {
            // Backfill DB once with existing local API settings so other browsers receive it
            void persistApiConfigToDb({ ...savedApi, updatedAt: savedApi.updatedAt || Date.now() });
          } else if (
            dbApi &&
            savedApi &&
            (Number(dbApi.updatedAt || 0) >= Number(savedApi.updatedAt || 0) ||
              (dbApi.hasSavedPassword && !savedApi.hasSavedPassword) ||
              hasUnmaskedLocalHeader)
          ) {
            try {
              localStorage.setItem(`datalist_api_config_${project.id}`, JSON.stringify(dbApi));
            } catch {
              // ignore storage errors
            }
            applyHydratedApiConfigToState(dbApi);
          }

          if (!restoredFromLocal) {
            // Fresh browser: apply DB default filter now
            if (!hasUserChangedFilterRef.current) {
              setDateFilterMode(effectiveFilter);
            }
            const targetFilter = hasUserChangedFilterRef.current ? dateFilterMode : effectiveFilter;
            const activeApiCfg = dbApi || savedApi;
            if (activeApiCfg && hasValidApiAutoLoadConfig(activeApiCfg)) {
              loadLiveDataFromApi(activeApiCfg, { filterMode: targetFilter });
            } else {
              fetchProjectDataList({
                filterMode: targetFilter,
                page: "latest",
                search: "",
                groupBy: effectiveGroupBy,
                bypassLiveCheck: true,
              });
            }
          } else if (
            !hasUserChangedFilterRef.current &&
            (effectiveFilter !== initialDefaultFilter || effectiveGroupBy !== initialGroupBy)
          ) {
            // DB had a newer default filter or grouping than local cache
            setDateFilterMode(effectiveFilter);
            if (shouldUseDbApi && dbApi) {
              loadLiveDataFromApi(dbApi, { filterMode: effectiveFilter });
            } else {
              fetchProjectDataList({
                filterMode: effectiveFilter,
                page: "latest",
                search: "",
                groupBy: effectiveGroupBy,
                bypassLiveCheck: !shouldUseDbApi,
              });
            }
          } else if (!savedApi && shouldUseDbApi && dbApi) {
            // DB has an auto-load Live API config that wasn't cached locally yet
            const targetFilter = hasUserChangedFilterRef.current ? dateFilterMode : effectiveFilter;
            setDateFilterMode(targetFilter);
            loadLiveDataFromApi(dbApi, { filterMode: targetFilter });
          } else if (
            dbApi &&
            savedApi &&
            Number(dbApi.updatedAt || 0) > Number(savedApi.updatedAt || 0)
          ) {
            if (hasValidApiAutoLoadConfig(dbApi)) {
              loadLiveDataFromApi(dbApi, { filterMode: effectiveFilter });
            } else if (hasLocalAutoLoad) {
              setLiveApiSourceItems(null);
              fetchProjectDataList({
                filterMode: effectiveFilter,
                page: "latest",
                search: "",
                groupBy: effectiveGroupBy,
                bypassLiveCheck: true,
              });
            }
          }
        })
        .catch(() => {
          if (!cancelled && !restoredFromLocal) {
            fetchProjectDataList({
              filterMode: initialDefaultFilter,
              page: "latest",
              search: "",
              bypassLiveCheck: true,
            });
          }
        })
        .finally(() => {
          if (!cancelled) setIsPrefsHydrated(true);
        });
    } else {
      setIsPrefsHydrated(true);
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, project.id]);

  // Persist Group By and group layout settings automatically to localStorage + DB
  useEffect(() => {
    if (!isOpen || !isPrefsHydrated || !project.id || !hasUserEditedPrefsRef.current) return;

    const storageKey = `project_data_list_settings_${project.id}`;
    const payload = { groupByLayerId, groupConfig };
    try {
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }

    if (project.id === "temp") return;
    pendingSaveRef.current = { projectId: project.id, groupByLayerId, groupConfig };

    const timer = window.setTimeout(() => {
      const pending = pendingSaveRef.current;
      if (!pending) return;
      pendingSaveRef.current = null;
      fetch(`/api/projects/${encodeURIComponent(pending.projectId)}/data-list/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupByLayerId: pending.groupByLayerId,
          groupConfig: pending.groupConfig,
        }),
      }).catch(() => {});
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isOpen, isPrefsHydrated, project.id, groupByLayerId, groupConfig]);

  // Flush any pending DB settings save immediately when closing the modal
  useEffect(() => {
    if (isOpen || !pendingSaveRef.current) return;
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    fetch(`/api/projects/${encodeURIComponent(pending.projectId)}/data-list/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        groupByLayerId: pending.groupByLayerId,
        groupConfig: pending.groupConfig,
      }),
    }).catch(() => {});
  }, [isOpen]);

  const activeMonthDaysRank = useMemo(() => {
    if (!isDateFiltered) return null;
    if (activeFilterMeta.kind === "month") {
      return new Map<string, number>(
        Array.from({ length: 31 }, (_, i) => [`${activeFilterMeta.month}-${String(i + 1).padStart(2, "0")}`, i])
      );
    }
    if (activeFilterMeta.kind === "days") {
      return new Map<string, number>(activeFilterMeta.monthDays.map((md, idx) => [md, idx]));
    }
    return null;
  }, [isDateFiltered, activeFilterMeta]);

  const isServerPaged = liveApiSourceItems === null && pageSize > 0;

  // Filtered & date-ascending sorted items (server already filters & sorts in DB mode)
  const filteredItems = useMemo(() => {
    if (liveApiSourceItems === null) {
      return items;
    }

    const q = searchQuery.trim().toLowerCase();
    const matched = !q
      ? items
      : items.filter(item => {
          if (item.rowName?.toLowerCase().includes(q)) return true;
          return Object.values(item.rowValues || {}).some(v => String(v).toLowerCase().includes(q));
        });

    if (dateLayerIds.length === 0 || matched.length <= 1 || Boolean(liveApiSortField)) return matched;

    const orderedDateLayerIds =
      groupByLayerId && dateLayerIds.includes(groupByLayerId)
        ? [groupByLayerId, ...dateLayerIds.filter(id => id !== groupByLayerId)]
        : dateLayerIds;

    const getDateInfo = (item: ProjectDataItem) => {
      for (const lid of orderedDateLayerIds) {
        const info = parseDateSortInfo(item.rowValues?.[lid]);
        if (info) return info;
      }
      return null;
    };

    return matched
      .map((item, idx) => ({ item, idx, info: getDateInfo(item) }))
      .sort((a, b) => {
        const cmp = compareDateInfosAscending(a.info, b.info, activeMonthDaysRank);
        return cmp !== 0 ? cmp : a.idx - b.idx;
      })
      .map(entry => entry.item);
  }, [liveApiSourceItems, liveApiSortField, items, searchQuery, dateLayerIds, groupByLayerId, activeMonthDaysRank]);

  // Price column totals (uses server-computed totals across all matching rows in DB paged mode)
  const priceTotals = useMemo(() => {
    const map: Record<string, { label: string; total: number }> = {};
    activeLayers.forEach(layer => {
      if (isPriceLayer(layer)) {
        if (liveApiSourceItems === null && serverPriceTotals && typeof serverPriceTotals[layer.id] === "number") {
          map[layer.id] = { label: layer.name || "Price", total: serverPriceTotals[layer.id] };
        } else {
          let sum = 0;
          filteredItems.forEach(item => {
            sum += parsePriceValue(item.rowValues?.[layer.id]);
          });
          map[layer.id] = { label: layer.name || "Price", total: sum };
        }
      }
    });
    return map;
  }, [activeLayers, filteredItems, liveApiSourceItems, serverPriceTotals]);

  const priceTotalEntries = useMemo(
    () =>
      Object.keys(priceTotals).map(layerId => ({
        layerId,
        label: priceTotals[layerId].label,
        total: priceTotals[layerId].total,
      })),
    [priceTotals]
  );

  const selectedPriceTotals = useMemo(() => {
    if (selectedIds.size === 0) return {};
    const map: Record<string, number> = {};
    activeLayers.forEach(layer => {
      if (isPriceLayer(layer)) {
        let sum = 0;
        filteredItems.forEach(item => {
          if (selectedIds.has(item.id)) {
            sum += parsePriceValue(item.rowValues?.[layer.id]);
          }
        });
        map[layer.id] = sum;
      }
    });
    return map;
  }, [activeLayers, filteredItems, selectedIds]);

  // Grouped entries when groupByLayerId is active
  const groupedEntries = useMemo(() => {
    if (!groupByLayerId) return [];
    const groupLayer = activeLayers.find(l => l.id === groupByLayerId);
    const groupsMap = new Map<string, {
      key: string;
      rawValue: string;
      displayValue: string;
      items: ProjectDataItem[];
      priceTotals: Array<{ layerId: string; label: string; total: number }>;
    }>();

    filteredItems.forEach(item => {
      const rawVal = String(item.rowValues?.[groupByLayerId] ?? "").trim();
      const key = rawVal || "__empty__";
      const displayValue = rawVal || "(Empty)";
      let bucket = groupsMap.get(key);
      if (!bucket) {
        bucket = {
          key,
          rawValue: rawVal,
          displayValue,
          items: [],
          priceTotals: [],
        };
        groupsMap.set(key, bucket);
      }
      bucket.items.push(item);
    });

    const priceLayers = activeLayers.filter(l => l.id !== groupByLayerId && isPriceLayer(l));
    const list = Array.from(groupsMap.values()).map(g => {
      g.priceTotals = priceLayers.map(pl => ({
        layerId: pl.id,
        label: pl.name || "Total",
        total: g.items.reduce((sum, it) => sum + parsePriceValue(it.rowValues?.[pl.id]), 0),
      }));
      return g;
    });

    if (groupLayer?.type === "date") {
      list.sort((a, b) => {
        if (a.key === "__empty__" && b.key === "__empty__") return 0;
        if (a.key === "__empty__") return 1;
        if (b.key === "__empty__") return -1;
        const infoA = parseDateSortInfo(a.rawValue);
        const infoB = parseDateSortInfo(b.rawValue);
        const cmp = compareDateInfosAscending(infoA, infoB, activeMonthDaysRank);
        if (cmp !== 0) return cmp;
        return a.displayValue.localeCompare(b.displayValue);
      });
    }

    return list;
  }, [filteredItems, groupByLayerId, activeLayers, activeMonthDaysRank]);

  // Total matching records across all pages (server count in DB mode, in-memory count in Live API mode)
  const displayRecordCount = liveApiSourceItems === null ? matchedRecordCount : filteredItems.length;
  const activeTotalForPaging = groupByLayerId
    ? isServerPaged
      ? matchedGroupCount
      : groupedEntries.length
    : isServerPaged
    ? matchedRecordCount
    : filteredItems.length;
  const effectivePageSize = pageSize === 0 ? Math.max(1, activeTotalForPaging) : pageSize;
  const totalPages = isServerPaged
    ? Math.max(1, serverTotalPages)
    : Math.max(1, Math.ceil(activeTotalForPaging / effectivePageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const pageStartIdx = (safeCurrentPage - 1) * effectivePageSize;
  const pageEndIdx = isServerPaged
    ? Math.min(
        activeTotalForPaging,
        pageStartIdx + (groupByLayerId ? groupedEntries.length : filteredItems.length)
      )
    : Math.min(activeTotalForPaging, pageStartIdx + effectivePageSize);

  const paginatedItems = useMemo(() => {
    if (isServerPaged || pageSize === 0) return filteredItems;
    return filteredItems.slice(pageStartIdx, pageStartIdx + effectivePageSize);
  }, [isServerPaged, filteredItems, pageSize, pageStartIdx, effectivePageSize]);

  const paginatedGroups = useMemo(() => {
    if (isServerPaged || pageSize === 0) return groupedEntries;
    return groupedEntries.slice(pageStartIdx, pageStartIdx + effectivePageSize);
  }, [isServerPaged, groupedEntries, pageSize, pageStartIdx, effectivePageSize]);

  const isLatestRecordOnCurrentPage = useMemo(() => {
    if (!latestRecordId) return true;
    if (groupByLayerId) {
      return paginatedGroups.some(g => g.items.some(it => it.id === latestRecordId));
    }
    return paginatedItems.some(it => it.id === latestRecordId);
  }, [latestRecordId, groupByLayerId, paginatedGroups, paginatedItems]);

  const visiblePageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1) as Array<number | "...">;
    }
    const pages: Array<number | "..."> = [1];
    const start = Math.max(2, safeCurrentPage - 1);
    const end = Math.min(totalPages - 1, safeCurrentPage + 1);
    if (start > 2) pages.push("...");
    for (let p = start; p <= end; p++) pages.push(p);
    if (end < totalPages - 1) pages.push("...");
    pages.push(totalPages);
    return pages;
  }, [totalPages, safeCurrentPage]);

  // Debounced server-side search in DB mode, or jump page in Live API mode
  useEffect(() => {
    if (!isOpen) return;
    if (prevSearchQueryRef.current === searchQuery) return;
    prevSearchQueryRef.current = searchQuery;

    if (skipNextSearchFetchRef.current) {
      skipNextSearchFetchRef.current = false;
      return;
    }

    if (liveApiSourceItems !== null) {
      if (searchQuery.trim() === "") {
        pendingJumpToLatestLiveRef.current = true;
      } else {
        setCurrentPage(1);
      }
      return;
    }

    if (!isPrefsHydrated || isLiveApiLoading || liveApiLoadError) return;
    if (hasValidApiAutoLoadConfig(getSavedApiConfig())) return;

    const timer = window.setTimeout(() => {
      void fetchProjectDataList({
        page: searchQuery.trim() === "" ? "latest" : 1,
        search: searchQuery,
        bypassLiveCheck: true,
      });
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery, isOpen, isPrefsHydrated, liveApiSourceItems, isLiveApiLoading, liveApiLoadError]);

  // In Live API mode (in-memory), jump automatically to the page containing the latest record on initial load/filter change
  useEffect(() => {
    if (!isOpen || isLoading || liveApiSourceItems === null || !pendingJumpToLatestLiveRef.current) return;
    pendingJumpToLatestLiveRef.current = false;

    if (pageSize <= 0) {
      setCurrentPage(1);
      return;
    }

    if (groupByLayerId) {
      const idx = latestRecordId
        ? groupedEntries.findIndex(g => g.items.some(it => it.id === latestRecordId))
        : -1;
      const target = idx >= 0 ? Math.floor(idx / pageSize) + 1 : Math.max(1, Math.ceil(groupedEntries.length / pageSize));
      setCurrentPage(target);
    } else {
      const idx = latestRecordId ? filteredItems.findIndex(it => it.id === latestRecordId) : -1;
      const target = idx >= 0 ? Math.floor(idx / pageSize) + 1 : Math.max(1, Math.ceil(filteredItems.length / pageSize));
      setCurrentPage(target);
    }
  }, [isOpen, isLoading, liveApiSourceItems, pageSize, groupByLayerId, latestRecordId, groupedEntries, filteredItems]);

  // Automatically scroll to and highlight newly added record (works for both table & grouped views)
  useEffect(() => {
    const targetId = pendingScrollRowIdRef.current;
    if (!isOpen || isLoading || !targetId) return;

    // For in-memory / Live API paging, make sure we switch to the page containing targetId first
    if (liveApiSourceItems !== null && pageSize > 0) {
      const isVisible = groupByLayerId
        ? paginatedGroups.some(g => g.items.some(it => it.id === targetId))
        : paginatedItems.some(it => it.id === targetId);
      if (!isVisible) {
        if (groupByLayerId) {
          const gIdx = groupedEntries.findIndex(g => g.items.some(it => it.id === targetId));
          if (gIdx >= 0) {
            setCurrentPage(Math.floor(gIdx / pageSize) + 1);
            return;
          }
        } else {
          const rIdx = filteredItems.findIndex(it => it.id === targetId);
          if (rIdx >= 0) {
            setCurrentPage(Math.floor(rIdx / pageSize) + 1);
            return;
          }
        }
      }
    }

    const container = tableScrollContainerRef.current;
    if (!container) return;

    const rafId = window.requestAnimationFrame(() => {
      const escapedId =
        typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(targetId)
          : targetId.replace(/["\\]/g, "\\$&");
      const rowEl = container.querySelector<HTMLElement>(`[data-row-id="${escapedId}"]`);
      if (rowEl) {
        pendingScrollRowIdRef.current = null;
        rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
        setHighlightedRowId(targetId);
        if (highlightTimerRef.current) {
          window.clearTimeout(highlightTimerRef.current);
        }
        highlightTimerRef.current = window.setTimeout(() => {
          setHighlightedRowId(prev => (prev === targetId ? null : prev));
        }, 2600);
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isOpen, isLoading, liveApiSourceItems, items, paginatedItems, paginatedGroups, groupedEntries, filteredItems, groupByLayerId, pageSize, currentPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const handlePageSizeChange = (nextSize: number) => {
    setPageSize(nextSize);
    try {
      if ([10, 25, 50, 100].includes(nextSize)) {
        localStorage.setItem("project_data_list_page_size_v2", String(nextSize));
      } else {
        localStorage.removeItem("project_data_list_page_size_v2");
      }
    } catch {
      // ignore localStorage write errors
    }
    if (tableScrollContainerRef.current) {
      tableScrollContainerRef.current.scrollTo({ top: 0 });
    }
    if (liveApiSourceItems === null) {
      void fetchProjectDataList({ limit: nextSize, page: "latest", bypassLiveCheck: true });
    } else {
      pendingJumpToLatestLiveRef.current = true;
    }
  };

  const goToPage = (page: number | "latest") => {
    setOpenRowMenu(null);
    if (tableScrollContainerRef.current) {
      tableScrollContainerRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
    if (liveApiSourceItems === null) {
      const target = page === "latest" ? "latest" : Math.min(Math.max(1, page), totalPages);
      void fetchProjectDataList({ page: target, bypassLiveCheck: true });
      return;
    }
    if (page === "latest") {
      pendingJumpToLatestLiveRef.current = true;
      return;
    }
    const clamped = Math.min(Math.max(1, page), totalPages);
    setCurrentPage(clamped);
  };

  const activePreviewGroup = useMemo(() => {
    if (multiRowPreviewTarget) {
      return {
        key: multiRowPreviewTarget.key,
        rawValue: multiRowPreviewTarget.rawValue ?? "",
        displayValue: multiRowPreviewTarget.title,
        items: multiRowPreviewTarget.items,
        groupByLayerId: multiRowPreviewTarget.groupByLayerId ?? groupByLayerId ?? "",
      };
    }
    if (!previewGroupKey) return null;
    const found = groupedEntries.find(g => g.key === previewGroupKey);
    if (!found) return null;
    return {
      key: found.key,
      rawValue: found.rawValue,
      displayValue: found.displayValue,
      items: found.items,
      groupByLayerId,
    };
  }, [groupedEntries, previewGroupKey, multiRowPreviewTarget, groupByLayerId]);

  const otherDisplayLayers = useMemo(() => {
    if (!groupByLayerId) return activeLayers;
    const orderedIds = groupConfig.includedFieldIds.filter(id => id !== groupByLayerId);
    const orderedSet = new Set(orderedIds);
    const remaining = activeLayers.filter(l => l.id !== groupByLayerId && !orderedSet.has(l.id));
    const ordered = orderedIds
      .map(id => activeLayers.find(l => l.id === id))
      .filter((l): l is TextLayer => Boolean(l));
    return [...ordered, ...remaining];
  }, [activeLayers, groupByLayerId, groupConfig.includedFieldIds]);

  const activeSinglePreviewItem = useMemo(() => {
    if (!previewSingleItemId) return null;
    return items.find(i => i.id === previewSingleItemId) || null;
  }, [items, previewSingleItemId]);

  const activePreviewGroupSelection = useMemo(() => {
    if (!activePreviewGroup) return null;
    return resolveGroupOrRowImage({
      items: activePreviewGroup.items,
      overrideKey: activePreviewGroup.key,
      groupConfig,
      activeLayers,
      groupByLayerId: activePreviewGroup.groupByLayerId || groupByLayerId || "",
      templates: projectTemplates,
      defaultImageUrl: effectiveDefaultImageUrl,
    });
  }, [activePreviewGroup, groupConfig, activeLayers, groupByLayerId, projectTemplates, effectiveDefaultImageUrl]);

  const activeSinglePreviewSelection = useMemo(() => {
    if (!activeSinglePreviewItem) return null;
    return resolveGroupOrRowImage({
      items: [activeSinglePreviewItem],
      overrideKey: `row_${activeSinglePreviewItem.id}`,
      groupConfig,
      activeLayers,
      groupByLayerId: "",
      templates: projectTemplates,
      defaultImageUrl: effectiveDefaultImageUrl,
    });
  }, [activeSinglePreviewItem, groupConfig, activeLayers, projectTemplates, effectiveDefaultImageUrl]);

  // Live render canvas for Group Image Preview Modal (using resolved or manually selected image)
  useEffect(() => {
    if (!isOpen || !activePreviewGroup || !activePreviewGroupSelection) return;
    let cancelled = false;

    const renderPreview = async () => {
      const canvas = groupPreviewCanvasRef.current;
      if (!canvas) return;
      setIsRenderingGroupPreview(true);
      try {
        const img = await getLoadedImageForUrl(activePreviewGroupSelection.url);
        if (cancelled) return;

        const effectiveGroupBy = activePreviewGroup.groupByLayerId || groupByLayerId || "";
        const options: GroupedCardOptions = {
          groupByLayerId: effectiveGroupBy,
          groupValue: activePreviewGroup.rawValue,
          items: activePreviewGroup.items.map(it => ({
            id: it.id,
            rowName: it.rowName,
            values: it.rowValues || {},
          })),
          includedFieldIds: groupConfig.includedFieldIds.length > 0
            ? groupConfig.includedFieldIds
            : activeLayers.filter(l => l.id !== effectiveGroupBy).map(l => l.id),
          layoutStyle: groupConfig.layoutStyle,
          showItemNumbers: groupConfig.showItemNumbers,
          fieldSeparator: groupConfig.fieldSeparator,
          startYPercent: groupConfig.startYPercent,
          endYPercent: groupConfig.endYPercent,
          inlineXPercent: groupConfig.inlineXPercent,
          textAlign: groupConfig.textAlign,
          fontScale: groupConfig.fontScale,
          lineGapScale: groupConfig.lineGapScale,
          showGroupTotal: groupConfig.showGroupTotal,
          totalLabel: groupConfig.totalLabel,
          includeStaticLabels: groupConfig.includeStaticLabels,
          autoAdjustSpace: groupConfig.autoAdjustSpace,
          autoCenterInAvailableSpace: groupConfig.autoCenterSpacing,
          spacePaddingPercent: groupConfig.spacePaddingPercent,
          breakLongLines: groupConfig.breakLongLines,
        };
        const result = await renderGroupedCardToCanvas(canvas, img, activeLayers, fonts, options);
        if (!cancelled) {
          setGroupPreviewInfo(result);
        }
      } catch (err) {
        console.error("Failed to render grouped preview:", err);
      } finally {
        if (!cancelled) setIsRenderingGroupPreview(false);
      }
    };

    renderPreview();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activePreviewGroup, activePreviewGroupSelection, groupByLayerId, groupConfig, activeLayers, fonts, effectiveDefaultImageUrl]);

  // Live render canvas for Single-Row Preview Modal
  useEffect(() => {
    if (!isOpen || !activeSinglePreviewItem || !activeSinglePreviewSelection) return;
    let cancelled = false;

    const renderSingle = async () => {
      const canvas = singlePreviewCanvasRef.current;
      if (!canvas) return;
      setIsRenderingSinglePreview(true);
      try {
        const img = await getLoadedImageForUrl(activeSinglePreviewSelection.url);
        if (cancelled) return;
        const rowLayers = prepareLayersForRow(activeLayers, activeSinglePreviewItem.rowValues || {});
        const blob = await generateCardBlob(img, rowLayers, fonts);
        const objUrl = URL.createObjectURL(blob);
        try {
          const rendered = await loadImage(objUrl);
          if (cancelled) return;
          canvas.width = rendered.naturalWidth || rendered.width;
          canvas.height = rendered.naturalHeight || rendered.height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(rendered, 0, 0);
          }
        } finally {
          URL.revokeObjectURL(objUrl);
        }
      } catch (err) {
        console.error("Failed to render single row preview:", err);
      } finally {
        if (!cancelled) setIsRenderingSinglePreview(false);
      }
    };

    renderSingle();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeSinglePreviewItem, activeSinglePreviewSelection, activeLayers, fonts, effectiveDefaultImageUrl]);

  if (!isOpen) return null;

  // Helper to update values cleanly including linked Sinhala number words
  const updateValueWithLinks = (prevValues: Record<string, string>, layerId: string, newVal: string): Record<string, string> => {
    const next = { ...prevValues, [layerId]: newVal };
    const layer = activeLayers.find(l => l.id === layerId);
    if (layer && (layer.type === "number" || isPriceLayer(layer))) {
      activeLayers
        .filter(l => l.isNumberLabel && l.linkedNumberId === layerId)
        .forEach(lbl => {
          const mode = lbl.numberFontMode || layer.numberFontMode || "fm";
          const labelSuffix = layer.numberLabelSuffix ?? lbl.numberLabelSuffix ?? "";
          next[lbl.id] = convertNumberToSinhala(newVal, mode, labelSuffix) || "";
        });
    }
    return next;
  };

  // Open Add Entry dialog
  const openAddDialog = () => {
    const initialValues: Record<string, string> = {};
    activeLayers.forEach(l => {
      initialValues[l.id] = l.type === "date" ? new Date().toISOString().split("T")[0] : "";
      if (l.hasSuffixList && l.suffixList && l.suffixList.length > 0) {
        initialValues[`${l.id}__suffix`] = l.selectedSuffix || l.suffixList[0];
      }
    });
    const nextNum = Math.max(items.length, totalRecordCount) + 1;
    setEditingItem({
      mode: "add",
      rowName: `${project.name} ${nextNum}`,
      rowValues: initialValues,
    });
  };

  // Open Edit Entry dialog
  const openEditDialog = (item: ProjectDataItem) => {
    setEditingItem({
      mode: "edit",
      id: item.id,
      rowName: item.rowName || "",
      rowValues: { ...(item.rowValues || {}) },
    });
  };

  // Ensure newly added record's page is shown and queued for smooth scroll + highlight
  const focusCreatedRecord = async (
    createdItem: ProjectDataItem,
    isLiveMode: boolean,
    opts?: { silentLoading?: boolean }
  ) => {
    pendingScrollRowIdRef.current = createdItem.id;
    setLatestRecordId(createdItem.id);

    if (isLiveMode) {
      let effectiveMode = dateFilterMode;
      const desc = resolveFilterDescriptor(effectiveMode);
      if (dateLayerIds.length > 0 && desc.kind !== "all") {
        const matchesDate =
          desc.kind === "month"
            ? dateLayerIds.some(lid => {
                const info = parseDateSortInfo(createdItem.rowValues?.[lid]);
                return info ? info.monthDay.startsWith(`${desc.month}-`) : false;
              })
            : (() => {
                const daySet = new Set(desc.monthDays);
                return dateLayerIds.some(lid => {
                  const info = parseDateSortInfo(createdItem.rowValues?.[lid]);
                  return info ? daySet.has(info.monthDay) : false;
                });
              })();
        if (!matchesDate) {
          effectiveMode = "all";
          hasUserChangedFilterRef.current = true;
          setDateFilterMode("all");
          setLiveApiSourceItems(prev => {
            const list = prev || [];
            applyLiveApiDateFilter(list, "all", false);
            return list;
          });
        }
      }

      const q = searchQuery.trim().toLowerCase();
      if (q) {
        const matchesSearch =
          Boolean(createdItem.rowName?.toLowerCase().includes(q)) ||
          Object.values(createdItem.rowValues || {}).some(v => String(v).toLowerCase().includes(q));
        if (!matchesSearch) {
          skipNextSearchFetchRef.current = true;
          setSearchQuery("");
        }
      }
      return;
    }

    const res = await fetchProjectDataList({
      bypassLiveCheck: true,
      focusId: createdItem.id,
      silentLoading: opts?.silentLoading,
    });

    // If current date filter or search query hides the newly added record, clear them and focus the record
    if (res && !res.focusFound) {
      const hadSearch = searchQuery.trim() !== "";
      if (hadSearch) {
        skipNextSearchFetchRef.current = true;
        setSearchQuery("");
      }
      if (dateFilterMode !== "all") {
        hasUserChangedFilterRef.current = true;
        setDateFilterMode("all");
      }
      await fetchProjectDataList({
        filterMode: "all",
        search: "",
        focusId: createdItem.id,
        bypassLiveCheck: true,
        silentLoading: opts?.silentLoading,
      });
    }
  };

  // Save Add / Edit entry (in memory for Live API mode, or PostgreSQL DB otherwise)
  // When copyAfterSave is true, also renders and copies the card image to the clipboard
  const handleSaveEntry = async (
    e?: React.FormEvent,
    options?: { copyAfterSave?: boolean }
  ) => {
    if (e) e.preventDefault();
    if (!editingItem || isSaving) return;

    const copyAfterSave = Boolean(options?.copyAfterSave);
    const targetEditing = editingItem;
    const isLiveMode = liveApiSourceItems !== null || Boolean(targetEditing.id?.startsWith("api_"));
    const clientItemId =
      targetEditing.mode === "edit" && targetEditing.id
        ? targetEditing.id
        : isLiveMode
        ? `api_${Date.now()}_add`
        : `pd_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    const maxExistingSortOrder = Math.max(
      totalRecordCount,
      items.reduce((mx, it) => Math.max(mx, Number(it.sortOrder ?? 0) + 1), 0),
      liveApiSourceItems ? liveApiSourceItems.length : 0
    );

    const snapshotItem: ProjectDataItem = {
      id: clientItemId,
      projectId: project.id,
      username: user?.username || (isLiveMode ? "api" : "user"),
      rowName: targetEditing.rowName,
      rowValues: targetEditing.rowValues,
      sortOrder: maxExistingSortOrder,
    };

    const applyOptimisticState = () => {
      if (isLiveMode) {
        if (targetEditing.mode === "add") {
          setLiveApiSourceItems(prev => (prev ? [...prev, snapshotItem] : [snapshotItem]));
          setItems(prev => [...prev, snapshotItem]);
          setTotalRecordCount(c => c + 1);
          setMatchedRecordCount(c => c + 1);
          setLatestRecordId(snapshotItem.id);
        } else if (targetEditing.mode === "edit" && targetEditing.id) {
          setLiveApiSourceItems(prev =>
            prev
              ? prev.map(it =>
                  it.id === targetEditing.id
                    ? { ...it, rowName: targetEditing.rowName, rowValues: targetEditing.rowValues }
                    : it
                )
              : prev
          );
          setItems(prev =>
            prev.map(it =>
              it.id === targetEditing.id
                ? { ...it, rowName: targetEditing.rowName, rowValues: targetEditing.rowValues }
                : it
            )
          );
        }
        return { savedItem: snapshotItem, isLive: true, mode: targetEditing.mode };
      }

      if (targetEditing.mode === "add") {
        setItems(prev => [...prev, snapshotItem]);
        setTotalRecordCount(c => c + 1);
        setMatchedRecordCount(c => c + 1);
        setLatestRecordId(snapshotItem.id);
      } else if (targetEditing.mode === "edit" && targetEditing.id) {
        setItems(prev =>
          prev.map(it =>
            it.id === targetEditing.id
              ? { ...it, rowName: targetEditing.rowName, rowValues: targetEditing.rowValues }
              : it
          )
        );
      }
      return { savedItem: snapshotItem, isLive: false, mode: targetEditing.mode };
    };

    const executeDbSave = async (alreadyOptimistic: boolean): Promise<{
      savedItem: ProjectDataItem;
      isLive: boolean;
      mode: "add" | "edit";
    }> => {
      if (isLiveMode) {
        if (!alreadyOptimistic) {
          return applyOptimisticState();
        }
        return { savedItem: snapshotItem, isLive: true, mode: targetEditing.mode };
      }

      if (targetEditing.mode === "add") {
        const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/data-list`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: user?.username || "user",
            mode: "append",
            item: {
              id: clientItemId,
              rowName: targetEditing.rowName,
              rowValues: targetEditing.rowValues,
            },
          }),
        });
        if (!res.ok) throw new Error("Failed to add entry");
        const data = await res.json();
        const createdItem: ProjectDataItem =
          Array.isArray(data.items) && data.items.length > 0 ? data.items[0] : snapshotItem;
        if (alreadyOptimistic) {
          setItems(prev => prev.map(it => (it.id === clientItemId ? createdItem : it)));
        }
        return { savedItem: createdItem, isLive: false, mode: "add" };
      } else if (targetEditing.mode === "edit" && targetEditing.id) {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(project.id)}/data-list/${encodeURIComponent(targetEditing.id)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              rowName: targetEditing.rowName,
              rowValues: targetEditing.rowValues,
            }),
          }
        );
        if (!res.ok) throw new Error("Failed to update entry");
        const data = await res.json();
        const updatedItem: ProjectDataItem = data.item || { ...snapshotItem, id: targetEditing.id };
        if (data.item) {
          setItems(prev => prev.map(it => (it.id === data.item.id ? data.item : it)));
        }
        return { savedItem: updatedItem, isLive: false, mode: "edit" };
      }
      return { savedItem: snapshotItem, isLive: false, mode: targetEditing.mode };
    };

    if (copyAfterSave) {
      setIsSaving(true);
      setSavingAction("save_copy");

      // Initiate clipboard write synchronously inside the click gesture using local snapshot data (no waiting for DB)
      const canClipboard =
        typeof navigator !== "undefined" &&
        Boolean(navigator.clipboard) &&
        typeof (window as any).ClipboardItem !== "undefined";

      let clipboardPromise: Promise<"copied" | "unsupported" | "failed">;
      if (!canClipboard) {
        clipboardPromise = Promise.resolve("unsupported");
      } else {
        const pngPromise = (async () => {
          const selection = resolveGroupOrRowImage({
            items: [snapshotItem],
            overrideKey: `row_${snapshotItem.id}`,
            groupConfig,
            activeLayers,
            groupByLayerId: "",
            templates: projectTemplates,
            defaultImageUrl: effectiveDefaultImageUrl,
          });
          const img = await getLoadedImageForUrl(selection.url);
          const rowLayers = prepareLayersForRow(activeLayers, snapshotItem.rowValues || {});
          const blob = await generateCardBlob(img, rowLayers, fonts);
          return await ensurePngBlobForClipboard(blob);
        })();

        clipboardPromise = (async () => {
          try {
            await navigator.clipboard.write([
              new (window as any).ClipboardItem({ "image/png": pngPromise }),
            ]);
            return "copied" as const;
          } catch {
            try {
              const pngBlob = await pngPromise;
              await navigator.clipboard.write([
                new (window as any).ClipboardItem({ "image/png": pngBlob }),
              ]);
              return "copied" as const;
            } catch (clipErr) {
              console.error("Save & Copy clipboard failed:", clipErr);
              return "failed" as const;
            }
          }
        })();
      }

      // Apply optimistic local update & send DB save in the background
      const previousItemsSnapshot = items;
      applyOptimisticState();
      if (targetEditing.mode === "add") {
        pendingScrollRowIdRef.current = snapshotItem.id;
      }

      if (!isLiveMode) {
        void executeDbSave(true)
          .then(({ savedItem, mode }) => {
            if (mode === "add") {
              void focusCreatedRecord(savedItem, false, { silentLoading: true });
            } else {
              void fetchProjectDataList({ page: safeCurrentPage, bypassLiveCheck: true, silentLoading: true });
            }
          })
          .catch((err) => {
            console.error("Background save error:", err);
            pendingScrollRowIdRef.current = null;
            if (targetEditing.mode === "add") {
              setItems(prev => prev.filter(it => it.id !== clientItemId));
              setTotalRecordCount(c => Math.max(0, c - 1));
              setMatchedRecordCount(c => Math.max(0, c - 1));
            } else {
              setItems(previousItemsSnapshot);
            }
            onNotification({
              message: "Card copied, but failed to save record to database",
              type: "error",
            });
          });
      } else if (targetEditing.mode === "add") {
        void focusCreatedRecord(snapshotItem, true);
      }

      try {
        const copyStatus = await clipboardPromise;
        if (copyStatus === "copied") {
          void onRecordCreationEvents(1, "copy").catch(() => {});
          onNotification({
            message: isLiveMode
              ? targetEditing.mode === "add"
                ? "Card image copied & record added to live session!"
                : "Card image copied & record updated in live session!"
              : targetEditing.mode === "add"
              ? "Card image copied! Saving record in background..."
              : "Card image copied! Updating record in background...",
            type: "success",
          });
        } else {
          onNotification({
            message:
              copyStatus === "unsupported"
                ? "Clipboard image copy is not supported in this browser (saving record...)"
                : "Could not copy card image to clipboard (saving record...)",
            type: "info",
          });
        }
        setEditingItem(null);
      } finally {
        setIsSaving(false);
        setSavingAction(null);
      }
      return;
    }

    setIsSaving(true);
    setSavingAction("save");

    try {
      const { savedItem, isLive, mode } = await executeDbSave(false);
      setEditingItem(null);
      if (mode === "add") {
        await focusCreatedRecord(savedItem, isLive, { silentLoading: true });
      } else if (!isLive) {
        await fetchProjectDataList({ page: safeCurrentPage, bypassLiveCheck: true, silentLoading: true });
      }
      if (isLive) {
        onNotification({
          message:
            mode === "add"
              ? "Record added to live session (not saved to database)"
              : "Record updated in live session",
          type: "success",
        });
      } else {
        onNotification({
          message:
            mode === "add"
              ? "Record added and saved to database!"
              : "Record updated in database!",
          type: "success",
        });
      }
    } catch (err) {
      console.error("Error saving entry:", err);
      onNotification({ message: "Failed to save record to database", type: "error" });
    } finally {
      setIsSaving(false);
      setSavingAction(null);
    }
  };

  // Commit inline cell edit (in memory for Live API mode, or directly to DB)
  const commitInlineCellEdit = async (item: ProjectDataItem, layerId: string, newValue: string) => {
    setEditingCell(null);
    const oldVal = item.rowValues?.[layerId] ?? "";
    if (oldVal === newValue) return;

    const updatedValues = updateValueWithLinks(item.rowValues || {}, layerId, newValue);
    setItems(prev => prev.map(it => (it.id === item.id ? { ...it, rowValues: updatedValues } : it)));

    if (liveApiSourceItems !== null || item.id.startsWith("api_")) {
      setLiveApiSourceItems(prev =>
        prev ? prev.map(it => (it.id === item.id ? { ...it, rowValues: updatedValues } : it)) : prev
      );
      return;
    }

    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}/data-list/${encodeURIComponent(item.id)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rowValues: updatedValues }),
        }
      );
      if (!res.ok) throw new Error("Save failed");
      void fetchProjectDataList({ page: safeCurrentPage, bypassLiveCheck: true, silentLoading: true });
    } catch (err) {
      console.error("Inline save failed:", err);
      onNotification({ message: "Failed to save inline change to database", type: "error" });
      fetchProjectDataList();
    }
  };

  // Update suffix inline
  const handleInlineSuffixChange = async (item: ProjectDataItem, layerId: string, suffix: string) => {
    const updatedValues = { ...(item.rowValues || {}), [`${layerId}__suffix`]: suffix };
    setItems(prev => prev.map(it => (it.id === item.id ? { ...it, rowValues: updatedValues } : it)));

    if (liveApiSourceItems !== null || item.id.startsWith("api_")) {
      setLiveApiSourceItems(prev =>
        prev ? prev.map(it => (it.id === item.id ? { ...it, rowValues: updatedValues } : it)) : prev
      );
      return;
    }

    try {
      await fetch(
        `/api/projects/${encodeURIComponent(project.id)}/data-list/${encodeURIComponent(item.id)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rowValues: updatedValues }),
        }
      );
    } catch {
      fetchProjectDataList();
    }
  };

  // Execute delete single row
  const executeDeleteItem = async (id: string) => {
    if (liveApiSourceItems !== null || id.startsWith("api_")) {
      setLiveApiSourceItems(prev => (prev ? prev.filter(it => it.id !== id) : prev));
      setItems(prev => prev.filter(it => it.id !== id));
      setTotalRecordCount(c => Math.max(0, c - 1));
      setMatchedRecordCount(c => Math.max(0, c - 1));
      setSelectedIds(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      onNotification({ message: "Record removed from live session", type: "info" });
      return;
    }

    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}/data-list/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Failed to delete");
      setItems(prev => prev.filter(it => it.id !== id));
      setTotalRecordCount(c => Math.max(0, c - 1));
      setMatchedRecordCount(c => Math.max(0, c - 1));
      setSelectedIds(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      onNotification({ message: "Record deleted from database", type: "info" });
      void fetchProjectDataList({ page: safeCurrentPage, bypassLiveCheck: true, silentLoading: true });
    } catch (err) {
      console.error("Delete failed:", err);
      onNotification({ message: "Failed to delete record", type: "error" });
    }
  };

  // Prompt delete single row
  const handleDeleteItem = (id: string) => {
    setConfirmDialog({
      title: "Delete Record",
      message:
        liveApiSourceItems !== null
          ? "Remove this record from the current live API view? (Re-syncing from API will reload all records.)"
          : "Are you sure you want to delete this record from the saved list?",
      confirmLabel: "Delete",
      onConfirm: () => executeDeleteItem(id),
    });
  };

  // Execute bulk delete or clear all
  const executeBulkDelete = async (deleteAll: boolean, idsToDelete: string[]) => {
    if (liveApiSourceItems !== null) {
      if (deleteAll) {
        const deletedTotal = Math.max(idsToDelete.length, totalRecordCount);
        setLiveApiSourceItems([]);
        setItems([]);
        setTotalRecordCount(0);
        setMatchedRecordCount(0);
        setMatchedGroupCount(0);
        setLatestRecordId(null);
        setSelectedIds(new Set());
        setEditingCell(null);
        setPreviewGroupKey(null);
        onNotification({ message: `Cleared all ${deletedTotal} live record(s) from view`, type: "info" });
      } else {
        const removeSet = new Set(idsToDelete);
        setLiveApiSourceItems(prev => (prev ? prev.filter(it => !removeSet.has(it.id)) : prev));
        setItems(prev => prev.filter(it => !removeSet.has(it.id)));
        setTotalRecordCount(c => Math.max(0, c - idsToDelete.length));
        setMatchedRecordCount(c => Math.max(0, c - idsToDelete.length));
        setSelectedIds(new Set());
        onNotification({ message: `Removed ${idsToDelete.length} record(s) from live view`, type: "info" });
      }
      return;
    }

    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/data-list/bulk-delete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(deleteAll ? {} : { ids: idsToDelete }),
      });
      if (!res.ok) throw new Error("Bulk delete failed");

      if (deleteAll) {
        const deletedTotal = Math.max(idsToDelete.length, totalRecordCount);
        setItems([]);
        setTotalRecordCount(0);
        setMatchedRecordCount(0);
        setMatchedGroupCount(0);
        setServerTotalPages(1);
        setServerPriceTotals({});
        setLatestRecordId(null);
        setSelectedIds(new Set());
        setEditingCell(null);
        setPreviewGroupKey(null);
        onNotification({ message: `Cleared all ${deletedTotal} saved record(s)`, type: "info" });
      } else {
        const removeSet = new Set(idsToDelete);
        setItems(prev => prev.filter(it => !removeSet.has(it.id)));
        setTotalRecordCount(c => Math.max(0, c - idsToDelete.length));
        setMatchedRecordCount(c => Math.max(0, c - idsToDelete.length));
        setSelectedIds(new Set());
        onNotification({ message: `Deleted ${idsToDelete.length} record(s)`, type: "info" });
        void fetchProjectDataList({ page: safeCurrentPage, bypassLiveCheck: true, silentLoading: true });
      }
    } catch (err) {
      console.error("Bulk delete error:", err);
      onNotification({ message: "Failed to delete records from database", type: "error" });
    }
  };

  // Delete selected rows or clear all
  const handleBulkDelete = (deleteAll = false) => {
    const idsToDelete = deleteAll ? items.map(i => i.id) : Array.from(selectedIds);
    const effectiveTotal = Math.max(items.length, totalRecordCount);
    if (deleteAll ? effectiveTotal === 0 : idsToDelete.length === 0) return;

    setConfirmDialog({
      title: deleteAll
        ? liveApiSourceItems !== null
          ? "Clear Live View"
          : "Clear All Saved Records"
        : "Delete Selected Records",
      message: deleteAll
        ? liveApiSourceItems !== null
          ? `Clear all ${effectiveTotal} loaded live API records from the current view? (No database data will be changed.)`
          : `Delete ALL ${effectiveTotal} saved records for "${project.name}" from the database? This cannot be undone.`
        : liveApiSourceItems !== null
        ? `Remove ${idsToDelete.length} selected record(s) from the current live view?`
        : `Delete ${idsToDelete.length} selected record(s) from the database?`,
      confirmLabel: deleteAll ? `Clear All (${effectiveTotal})` : `Delete (${idsToDelete.length})`,
      onConfirm: () => executeBulkDelete(deleteAll, idsToDelete),
    });
  };

  // Auto-match uploaded fields with project fields
  const computeAutoMapping = (uploadedFields: string[]): Record<string, string> => {
    const mapping: Record<string, string> = {};
    const normalizedUploaded = uploadedFields.map(f => ({ raw: f, norm: normalizeFieldName(f) }));

    // Match rowName
    const nameMatch = normalizedUploaded.find(u =>
      ["cardname", "rowname", "title", "label", "recordname", "id"].includes(u.norm)
    );
    mapping.__rowName = nameMatch ? nameMatch.raw : "";

    // Match each project layer
    activeLayers.forEach((layer, idx) => {
      const targetNorm = normalizeFieldName(layer.name || "");
      const idNorm = normalizeFieldName(layer.id || "");

      // 1. Exact case-insensitive / separator-insensitive match on layer name or id
      let match = normalizedUploaded.find(
        u => u.norm && (u.norm === targetNorm || u.norm === idNorm)
      );

      // 2. Partial containment match (e.g. uploaded "Donor Name" <-> project "Name")
      if (!match && targetNorm.length >= 2) {
        match = normalizedUploaded.find(
          u => u.norm && (u.norm.includes(targetNorm) || targetNorm.includes(u.norm))
        );
      }

      // 3. Fallback positional if same number of columns & no match yet? Keep empty unless confident
      if (match) {
        mapping[layer.id] = match.raw;
      } else if (uploadedFields[idx] && normalizedUploaded.length === activeLayers.length) {
        // Don't force wrong matches silently; leave empty unless exact/partial, or user can click "Match by Position"
        mapping[layer.id] = "";
      } else {
        mapping[layer.id] = "";
      }
    });

    return mapping;
  };

  // Handle file upload for JSON / CSV import
  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    const isJson = ext === "json" || file.type.includes("json");

    const reader = new FileReader();
    reader.onload = ev => {
      const content = String(ev.target?.result || "");
      if (!content.trim()) {
        onNotification({ message: "Uploaded file is empty", type: "error" });
        return;
      }

      try {
        const parsed = isJson ? parseJsonContent(content) : parseCsvContent(content);
        if (parsed.fields.length === 0 || parsed.records.length === 0) {
          onNotification({ message: "No fields or data rows found in the uploaded file", type: "error" });
          return;
        }

        setImportFileInfo({
          fileName: file.name,
          format: isJson ? "json" : "csv",
          fields: parsed.fields,
          records: parsed.records,
        });
        setFieldMapping(computeAutoMapping(parsed.fields));
        setTagModeRows({});
        setImportSortField("");
        setImportSortDirection("asc");
        setShowImportWizard(true);
      } catch (err) {
        console.error("File parse error:", err);
        onNotification({
          message: `Could not parse ${isJson ? "JSON" : "CSV"} file: ${err instanceof Error ? err.message : "Invalid format"}`,
          type: "error",
        });
      }
    };
    reader.readAsText(file, "UTF-8");
    if (importFileInputRef.current) importFileInputRef.current.value = "";
  };

  const openApiImportModal = () => {
    clearLegacyBrowserApiPassword();
    setApiFetchError(null);
    setApiFetchCanRetryProxy(false);
    setApiLoginStatus(null);
    setApiClearPasswordRequested(false);
    setShowApiImportModal(true);
  };

  // Helper to insert or update a Cookie header row in apiHeaders
  const upsertCookieHeader = (cookieEntry: string | { value: string; isSecret?: boolean; preview?: string }) => {
    const nextCookie: ApiHeaderEntry =
      typeof cookieEntry === "string"
        ? { key: "Cookie", value: cookieEntry }
        : {
            key: "Cookie",
            value: cookieEntry.value,
            ...(cookieEntry.isSecret ? { isSecret: true } : {}),
            ...(cookieEntry.preview ? { preview: cookieEntry.preview } : {}),
          };
    setApiHeaders(prev => {
      const idx = prev.findIndex(h => h.key.trim().toLowerCase() === "cookie");
      if (idx >= 0) {
        return prev.map((h, i) => (i === idx ? nextCookie : h));
      }
      return [...prev, nextCookie];
    });
  };

  // Authenticate against loginUrl, extract Set-Cookie, encrypt & store it in the DB
  const handleApiLoginOnly = async () => {
    const trimmedLoginUrl = apiLoginUrl.trim();
    if (!trimmedLoginUrl) {
      setApiFetchError("Please enter the Login URL");
      return;
    }
    try {
      new URL(trimmedLoginUrl);
    } catch {
      setApiFetchError("Invalid Login URL format. Include https:// or http://");
      return;
    }

    setIsLoggingInApi(true);
    setApiFetchError(null);
    setApiLoginStatus(null);

    const useSavedPwd = Boolean(!apiLoginPassword && apiHasSavedPassword && !apiClearPasswordRequested);

    try {
      const res = await fetch("/api/proxy-fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          loginOnly: true,
          login: {
            url: trimmedLoginUrl,
            username: apiLoginUsername,
            password: apiLoginPassword,
            useSavedPassword: useSavedPwd,
          },
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(payload?.error || `Login proxy error (${res.status})`);
      }
      if (!payload?.ok) {
        throw new Error(
          `Login failed (HTTP ${payload?.status || 401} ${payload?.statusText || ""})${
            payload?.body ? `: ${String(payload.body).slice(0, 180)}` : ""
          }`
        );
      }

      const cookiePreview =
        typeof payload.capturedCookiePreview === "string" ? payload.capturedCookiePreview.trim() : "";
      const rawCookieStr = typeof payload.capturedCookie === "string" ? payload.capturedCookie.trim() : "";
      const serverApiCfg =
        payload.apiConfig && typeof payload.apiConfig === "object"
          ? (payload.apiConfig as SavedApiConfig)
          : null;

      if (!cookiePreview && !rawCookieStr) {
        throw new Error("Login succeeded, but the server did not return a Set-Cookie header.");
      }

      const nextHdrs: ApiHeaderEntry[] = [...apiHeaders];
      const serverCookieEntry = serverApiCfg?.headers?.find(h => h.key.trim().toLowerCase() === "cookie");
      const nextCookieRow: ApiHeaderEntry = serverCookieEntry || {
        key: "Cookie",
        value: rawCookieStr,
        ...(project.id && project.id !== "temp"
          ? { isSecret: true, preview: cookiePreview }
          : {}),
      };
      const cIdxHdr = nextHdrs.findIndex(h => h.key.trim().toLowerCase() === "cookie");
      if (cIdxHdr >= 0) nextHdrs[cIdxHdr] = nextCookieRow;
      else nextHdrs.push(nextCookieRow);

      const savedCfg = await saveProjectApiConfig({
        headers: nextHdrs,
        loginEnabled: true,
        loginUrl: trimmedLoginUrl,
        loginUsername: apiLoginUsername,
        useProxy: true,
        ...(apiLoginPassword ? { loginPassword: apiLoginPassword } : {}),
      });
      if (savedCfg.hasSavedPassword) {
        setApiLoginPassword("");
        setApiClearPasswordRequested(false);
      }
      setApiHeaders(Array.isArray(savedCfg.headers) ? savedCfg.headers : nextHdrs);

      setApiLoginStatus(
        cookiePreview
          ? `Cookie captured (${cookiePreview}), encrypted & saved to DB.`
          : `Cookie captured (${rawCookieStr.split("=")[0]}) and saved.`
      );
      onNotification({ message: "Login successful! Credentials encrypted & saved to DB.", type: "success" });
    } catch (err) {
      setApiFetchError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoggingInApi(false);
    }
  };

  const handleSaveApiConfigOnly = async () => {
    const trimmedUrl = apiUrl.trim();
    if (!trimmedUrl) {
      setApiFetchError("Please enter an API URL");
      return;
    }
    if (!/^https?:\/\//i.test(trimmedUrl) && !trimmedUrl.startsWith("/")) {
      setApiFetchError("API URL must start with https://, http://, or /");
      return;
    }
    setApiFetchError(null);
    const nextSaved = await saveProjectApiConfig({
      url: trimmedUrl,
      method: apiMethod,
      dataPath: apiDataPath.trim(),
      headers: apiHeaders,
      body: apiBody,
      loginEnabled: apiLoginEnabled,
      loginUrl: apiLoginUrl.trim(),
      loginUsername: apiLoginUsername,
      useCurrentYearForDates: apiUseCurrentYear,
      ...(apiLoginPassword ? { loginPassword: apiLoginPassword } : {}),
      ...(apiClearPasswordRequested ? { clearLoginPassword: true } : {}),
    });
    if (nextSaved.hasSavedPassword) {
      setApiLoginPassword("");
    }
    setApiClearPasswordRequested(false);
    if (hasValidApiAutoLoadConfig(nextSaved)) {
      void loadLiveDataFromApi(nextSaved, { filterMode: dateFilterMode });
    }
    onNotification({
      message: "API endpoint, encrypted credentials & headers saved to project database!",
      type: "success",
    });
  };

  // Submit username/password login prompt when API data failed to load, save returned Cookie, and retry loading
  const handleSubmitApiReauth = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmedLoginUrl = apiReauthLoginUrl.trim();
    if (!trimmedLoginUrl) {
      setApiReauthError("Please enter the Login URL");
      return;
    }
    try {
      new URL(trimmedLoginUrl);
    } catch {
      setApiReauthError("Invalid Login URL format. Include https:// or http://");
      return;
    }
    if (!apiReauthUsername.trim()) {
      setApiReauthError("Please enter your username");
      return;
    }
    const useSavedPwd = Boolean(!apiReauthPassword && apiHasSavedPassword && !apiClearPasswordRequested);
    if (!apiReauthPassword && !useSavedPwd) {
      setApiReauthError("Please enter your password");
      return;
    }

    setIsReauthingApi(true);
    setApiReauthError(null);

    try {
      const res = await fetch("/api/proxy-fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          loginOnly: true,
          login: {
            url: trimmedLoginUrl,
            username: apiReauthUsername.trim(),
            password: apiReauthPassword,
            useSavedPassword: useSavedPwd,
          },
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(payload?.error || `Login proxy error (${res.status})`);
      }
      if (!payload?.ok) {
        throw new Error(
          `Login failed (HTTP ${payload?.status || 401} ${payload?.statusText || ""})${
            payload?.body ? `: ${String(payload.body).slice(0, 180)}` : ""
          }`
        );
      }

      const cookiePreview =
        typeof payload.capturedCookiePreview === "string" ? payload.capturedCookiePreview.trim() : "";
      const rawCookieStr = typeof payload.capturedCookie === "string" ? payload.capturedCookie.trim() : "";
      const serverApiCfg =
        payload.apiConfig && typeof payload.apiConfig === "object"
          ? (payload.apiConfig as SavedApiConfig)
          : null;

      if (!cookiePreview && !rawCookieStr) {
        throw new Error("Login succeeded, but no Set-Cookie header was returned.");
      }

      const prevSaved = getSavedApiConfig() || {};
      const baseHeaders: ApiHeaderEntry[] =
        apiHeaders.length > 0
          ? [...apiHeaders]
          : Array.isArray(prevSaved.headers)
          ? [...prevSaved.headers]
          : [];
      const serverCookieEntry = serverApiCfg?.headers?.find(h => h.key.trim().toLowerCase() === "cookie");
      const nextCookieRow: ApiHeaderEntry = serverCookieEntry || {
        key: "Cookie",
        value: rawCookieStr,
        ...(project.id && project.id !== "temp"
          ? { isSecret: true, preview: cookiePreview }
          : {}),
      };
      const cIdx = baseHeaders.findIndex(h => h.key.trim().toLowerCase() === "cookie");
      if (cIdx >= 0) baseHeaders[cIdx] = nextCookieRow;
      else baseHeaders.push(nextCookieRow);

      setApiLoginEnabled(true);
      setApiLoginUrl(trimmedLoginUrl);
      setApiLoginUsername(apiReauthUsername.trim());
      setApiLoginStatus(
        cookiePreview
          ? `Logged in • Cookie (${cookiePreview}) encrypted & saved in DB.`
          : `Logged in • Cookie (${rawCookieStr.split("=")[0]}) applied as Request Header.`
      );

      const nextSaved = await saveProjectApiConfig({
        headers: baseHeaders,
        loginEnabled: true,
        loginUrl: trimmedLoginUrl,
        loginUsername: apiReauthUsername.trim(),
        useProxy: true,
        ...(apiReauthPassword ? { loginPassword: apiReauthPassword } : {}),
      });
      if (nextSaved.hasSavedPassword) {
        setApiLoginPassword("");
        setApiReauthPassword("");
        setApiClearPasswordRequested(false);
      }
      const syncedHeaders = Array.isArray(nextSaved.headers) ? nextSaved.headers : baseHeaders;
      setApiHeaders(syncedHeaders);

      setShowApiReauthPrompt(false);
      setApiReauthError(null);
      onNotification({
        message: "Cookie encrypted & saved to project DB! Reloading API data...",
        type: "success",
      });

      if (apiReauthSource === "live") {
        await loadLiveDataFromApi(nextSaved, {
          filterMode: dateFilterMode,
          forceProxy: true,
        });
      } else {
        await handleFetchApiData(undefined, true, syncedHeaders, true);
      }
    } catch (err) {
      setApiReauthError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsReauthingApi(false);
    }
  };

  // Call external/configured JSON API from the front end (auto-using /api/proxy-fetch when login or encrypted DB secrets are needed)
  const handleFetchApiData = async (
    e?: React.FormEvent,
    useServerProxy = false,
    overrideHeaders?: ApiHeaderEntry[],
    skipLoginStep = false
  ) => {
    if (e) e.preventDefault();
    const trimmedUrl = apiUrl.trim();
    if (!trimmedUrl) {
      setApiFetchError("Please enter an API URL");
      setApiFetchCanRetryProxy(false);
      return;
    }

    if (!/^https?:\/\//i.test(trimmedUrl) && !trimmedUrl.startsWith("/")) {
      setApiFetchError("API URL must start with https://, http://, or /");
      setApiFetchCanRetryProxy(false);
      return;
    }

    if (!trimmedUrl.startsWith("/")) {
      try {
        new URL(trimmedUrl);
      } catch {
        setApiFetchError("Invalid API URL format. Please check the URL and try again.");
        setApiFetchCanRetryProxy(false);
        return;
      }
    }

    const activeHdrs = overrideHeaders ?? apiHeaders;
    const directPassword = apiLoginPassword || "";
    const hasSavedPwd = Boolean(apiHasSavedPassword && !apiClearPasswordRequested);
    const shouldLoginFirst =
      !skipLoginStep &&
      apiLoginEnabled &&
      Boolean(apiLoginUrl.trim()) &&
      Boolean(apiLoginUsername.trim() || directPassword || hasSavedPwd);

    if (shouldLoginFirst) {
      try {
        new URL(apiLoginUrl.trim());
      } catch {
        setApiFetchError("Invalid Login URL format. Include https:// or http://");
        setApiFetchCanRetryProxy(false);
        return;
      }
    }

    const hasCookieHeader = activeHdrs.some(h => h.key.trim().toLowerCase() === "cookie");
    const hasSecretHeaders = activeHdrs.some(h => Boolean(h.isSecret && !h.value));
    const effectiveUseProxy = useServerProxy || shouldLoginFirst || hasCookieHeader || hasSecretHeaders;

    setIsFetchingApi(true);
    setApiFetchError(null);
    setApiFetchCanRetryProxy(false);

    try {
      // Encrypt & persist API settings (password + secret headers) to DB before calling proxy
      const prevSavedForProxy = getSavedApiConfig() || {};
      const savedBeforeFetch = await saveProjectApiConfig({
        url: trimmedUrl,
        method: apiMethod,
        dataPath: apiDataPath.trim(),
        headers: activeHdrs,
        body: apiBody,
        loginEnabled: apiLoginEnabled,
        loginUrl: apiLoginUrl.trim(),
        loginUsername: apiLoginUsername,
        useProxy: useServerProxy ? true : prevSavedForProxy.useProxy,
        ...(directPassword ? { loginPassword: directPassword } : {}),
        ...(apiClearPasswordRequested ? { clearLoginPassword: true } : {}),
      });
      if (savedBeforeFetch.hasSavedPassword) {
        setApiLoginPassword("");
      }
      setApiClearPasswordRequested(false);

      const headersForRequest =
        Array.isArray(savedBeforeFetch.headers) && project.id && project.id !== "temp"
          ? savedBeforeFetch.headers
          : activeHdrs;

      const result = await executeExternalApiRequest(
        {
          url: trimmedUrl,
          method: apiMethod,
          headers: headersForRequest,
          body: apiBody,
          loginEnabled: shouldLoginFirst,
          loginUrl: apiLoginUrl.trim(),
          loginUsername: apiLoginUsername,
          loginPassword: "",
          useSavedPassword: Boolean(savedBeforeFetch.hasSavedPassword || directPassword || hasSavedPwd),
        },
        effectiveUseProxy
      );

      if (result.apiConfig) {
        try {
          localStorage.setItem(`datalist_api_config_${project.id}`, JSON.stringify(result.apiConfig));
        } catch {
          // ignore storage errors
        }
        setApiHasSavedPassword(Boolean(result.apiConfig.hasSavedPassword));
        if (Array.isArray(result.apiConfig.headers)) {
          setApiHeaders(result.apiConfig.headers);
        }
        if (result.capturedCookiePreview) {
          setApiLoginStatus(
            `Logged in • Cookie (${result.capturedCookiePreview}) encrypted & saved in DB.`
          );
        }
      } else if (result.capturedCookie) {
        const captured = result.capturedCookie;
        upsertCookieHeader(captured);
        const mergedHdrs = [...headersForRequest];
        const cIdx = mergedHdrs.findIndex(h => h.key.trim().toLowerCase() === "cookie");
        if (cIdx >= 0) mergedHdrs[cIdx] = { key: "Cookie", value: captured };
        else mergedHdrs.push({ key: "Cookie", value: captured });
        setApiLoginStatus(
          `Logged in • Cookie (${captured.split("=")[0]}) applied as Request Header.`
        );
        void saveProjectApiConfig({ headers: mergedHdrs });
      }

      const rawText = result.rawText;
      if (!rawText.trim()) {
        throw new Error("API returned an empty response body");
      }

      const parsed = parseJsonContent(rawText, apiDataPath);
      if (parsed.fields.length === 0 || parsed.records.length === 0) {
        throw new Error(
          apiDataPath.trim()
            ? `No JSON records found at path "${apiDataPath.trim()}". Check the JSON path or leave it blank for auto-detection.`
            : "No fields or JSON records found in the API response."
        );
      }

      // Compute auto-mapping and overlay any previously saved API field mapping (including <tag> templates)
      const autoMap = computeAutoMapping(parsed.fields);
      const restoredTagRows: Record<string, boolean> = {};
      const saved = getSavedApiConfig();
      if (saved?.fieldMapping && typeof saved.fieldMapping === "object") {
        const availableSet = new Set(parsed.fields);
        Object.entries(saved.fieldMapping).forEach(([projKey, apiField]) => {
          if (!apiField) return;
          if (availableSet.has(apiField)) {
            autoMap[projKey] = apiField;
          } else if (isTagTemplateMapping(apiField, parsed.fields)) {
            const tags = extractTagNames(apiField);
            if (tags.some(t => availableSet.has(t))) {
              autoMap[projKey] = apiField;
              restoredTagRows[projKey] = true;
            }
          }
        });
      }

      const restoredSortField =
        saved?.sortField && parsed.fields.includes(saved.sortField) ? saved.sortField : "";
      const restoredSortDirection: "asc" | "desc" = saved?.sortDirection === "desc" ? "desc" : "asc";

      setImportFileInfo({
        fileName: trimmedUrl,
        format: "api",
        fields: parsed.fields,
        records: parsed.records,
      });
      setFieldMapping(autoMap);
      setTagModeRows(restoredTagRows);
      setImportSortField(restoredSortField);
      setImportSortDirection(restoredSortDirection);
      setShowApiImportModal(false);
      setShowImportWizard(true);
      onNotification({
        message: `Fetched ${parsed.records.length} records (${parsed.fields.length} fields) from API`,
        type: "success",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isNetworkOrCors =
        !effectiveUseProxy &&
        (msg.toLowerCase().includes("failed to fetch") ||
          msg.toLowerCase().includes("networkerror") ||
          msg.toLowerCase().includes("load failed"));
      setApiFetchCanRetryProxy(isNetworkOrCors && /^https?:\/\//i.test(trimmedUrl));
      const friendlyMsg = isNetworkOrCors
        ? "Browser could not reach this API directly (usually due to missing CORS headers on the API server or HTTP vs HTTPS blocking). You can retry via Server Proxy or login to capture an auth cookie."
        : msg;
      setApiFetchError(friendlyMsg);
      if (!isNetworkOrCors) {
        openApiReauthPrompt("setup", msg);
      }
    } finally {
      setIsFetchingApi(false);
    }
  };

  // Apply optional source-field sort BEFORE mapping so unmapped fields can still sort records
  const sortedImportRecords = useMemo(() => {
    if (!importFileInfo) return [];
    return sortSourceRecords(importFileInfo.records, importSortField, importSortDirection, {
      availableFields: importFileInfo.fields,
      useCurrentYearForDates: importFileInfo.format === "api" && apiUseCurrentYear,
    });
  }, [importFileInfo, importSortField, importSortDirection, apiUseCurrentYear]);

  // Build mapped items from sorted source records + current fieldMapping
  const mappedImportPreviewRows = useMemo(() => {
    if (!importFileInfo) return [];
    return mapSourceRecordsToProjectRows(sortedImportRecords, fieldMapping, importFileInfo.fields, {
      useCurrentYearForDates: importFileInfo.format === "api" && apiUseCurrentYear,
    });
  }, [importFileInfo, sortedImportRecords, fieldMapping, activeLayers, project.name, apiUseCurrentYear]);

  // Execute confirmed import (Live API loads into memory without DB save; CSV/JSON saves to DB)
  const handleConfirmImport = async () => {
    if (!importFileInfo || mappedImportPreviewRows.length === 0) return;

    const hasAnyMappedField = activeLayers.some(l => Boolean(fieldMapping[l.id]));
    if (!hasAnyMappedField) {
      onNotification({ message: "Please match at least one source field to a project field", type: "error" });
      return;
    }

    // Live API Mode: keep records in memory & save API config to DB (no data rows in DB)
    if (importFileInfo.format === "api") {
      void saveProjectApiConfig({
        url: apiUrl.trim() || importFileInfo.fileName,
        method: apiMethod,
        dataPath: apiDataPath.trim(),
        headers: apiHeaders,
        body: apiBody,
        loginEnabled: apiLoginEnabled,
        loginUrl: apiLoginUrl.trim(),
        loginUsername: apiLoginUsername,
        useCurrentYearForDates: apiUseCurrentYear,
        fieldMapping,
        sortField: importSortField,
        sortDirection: importSortDirection,
        autoLoadOnOpen: true,
        ...(apiLoginPassword ? { loginPassword: apiLoginPassword } : {}),
        ...(apiClearPasswordRequested ? { clearLoginPassword: true } : {}),
      });
      if (apiLoginPassword) setApiLoginPassword("");
      setApiClearPasswordRequested(false);

      const liveItems = toLiveProjectDataItems(mappedImportPreviewRows);
      setLiveApiSortField(importSortField);
      setLiveApiSourceItems(liveItems);
      setLiveApiLoadError(null);
      setLiveApiUrlLabel(apiUrl.trim() || importFileInfo.fileName);
      setLiveApiLastSyncedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
      applyLiveApiDateFilter(liveItems, dateFilterMode);
      onNotification({
        message: `Loaded ${liveItems.length} live API records (auto-loads fresh on open • not saved to DB)`,
        type: "success",
      });
      setShowImportWizard(false);
      setImportFileInfo(null);
      return;
    }

    setIsImporting(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/data-list`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: user?.username || "user",
          mode: importMode,
          items: mappedImportPreviewRows,
        }),
      });
      if (!res.ok) throw new Error("Failed to save imported records");

      setLiveApiSourceItems(null);
      setLiveApiLoadError(null);
      await fetchProjectDataList({ page: "latest", bypassLiveCheck: true });
      onNotification({
        message: `Imported and saved ${mappedImportPreviewRows.length} records to the database!`,
        type: "success",
      });
      setShowImportWizard(false);
      setImportFileInfo(null);
    } catch (err) {
      console.error("Import save failed:", err);
      onNotification({ message: "Failed to import records to database", type: "error" });
    } finally {
      setIsImporting(false);
    }
  };

  // Load full matching rows on-demand only when exporting or previewing across multiple pages
  const fetchAllMatchingRowsForBulkAction = async (): Promise<ProjectDataItem[]> => {
    if (liveApiSourceItems !== null) {
      return selectedIds.size > 0
        ? filteredItems.filter(i => selectedIds.has(i.id))
        : filteredItems;
    }

    const allInMemory = !isServerPaged || (matchedRecordCount <= items.length && totalPages <= 1);
    const allSelectedInMemory =
      selectedIds.size > 0 && Array.from(selectedIds).every(id => items.some(it => it.id === id));

    if ((allInMemory && selectedIds.size === 0) || allSelectedInMemory) {
      return selectedIds.size > 0 ? items.filter(i => selectedIds.has(i.id)) : items;
    }

    const url = buildDataListUrl({ filterMode: dateFilterMode, limit: 0 });
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error("Failed to load full record list");
    const rawText = await res.text();
    if (rawText.trimStart().startsWith("<")) {
      throw new Error("Server returned an unexpected HTML response instead of JSON");
    }
    const data = rawText.trim() ? JSON.parse(rawText) : {};
    const allMatched: ProjectDataItem[] = Array.isArray(data.items) ? data.items : [];
    return selectedIds.size > 0
      ? allMatched.filter(i => selectedIds.has(i.id))
      : allMatched;
  };

  // Export saved list to CSV or JSON
  const handleExportList = async (format: "csv" | "json") => {
    let targetList: ProjectDataItem[] = [];
    try {
      targetList = await fetchAllMatchingRowsForBulkAction();
    } catch {
      onNotification({ message: "Failed to load records for export", type: "error" });
      return;
    }
    if (targetList.length === 0) {
      onNotification({ message: "No records to export", type: "info" });
      return;
    }

    const safeName = project.name.replace(/[^a-zA-Z0-9_\u0D80-\u0DFF-]/g, "_") || "Project";

    if (format === "json") {
      const payload = targetList.map(item => {
        const obj: Record<string, string> = { "Record Name": item.rowName || "" };
        activeLayers.forEach(l => {
          obj[l.name || l.id] = item.rowValues?.[l.id] || "";
        });
        return obj;
      });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeName}_Data_List.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
    } else {
      const headers = ["Record Name", ...activeLayers.map(l => l.name || l.id)];
      const csvRows = [
        headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(","),
        ...targetList.map(item =>
          [item.rowName || "", ...activeLayers.map(l => item.rowValues?.[l.id] || "")]
            .map(v => `"${String(v).replace(/"/g, '""')}"`)
            .join(",")
        ),
      ];
      const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeName}_Data_List.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
    }

    onNotification({ message: `Exported ${targetList.length} records as ${format.toUpperCase()}`, type: "success" });
  };

  // Export records as a multi-page PDF with 1 card image per record
  const handleExportPdfPerRecord = async () => {
    if (pdfExportState.active) return;

    let targetList: ProjectDataItem[] = [];
    try {
      targetList = await fetchAllMatchingRowsForBulkAction();
    } catch {
      onNotification({ message: "Failed to load records for PDF export", type: "error" });
      return;
    }
    if (targetList.length === 0) {
      onNotification({ message: "No records to export as PDF", type: "info" });
      return;
    }

    cancelPdfExportRef.current = false;
    const total = targetList.length;
    setPdfExportState({
      active: true,
      current: 0,
      total,
      status: "Preparing fonts & templates...",
    });

    try {
      await ensureCanvasFontsLoaded(activeLayers, fonts);
      if (cancelPdfExportRef.current) {
        onNotification({ message: "PDF export cancelled", type: "info" });
        return;
      }

      const pdfDoc = await PDFDocument.create();
      const safeName = project.name.replace(/[^a-zA-Z0-9_\u0D80-\u0DFF-]/g, "_") || "Project";
      pdfDoc.setTitle(`${project.name} - Cards (${total})`);

      for (let i = 0; i < total; i++) {
        if (cancelPdfExportRef.current) {
          onNotification({ message: "PDF export cancelled", type: "info" });
          return;
        }

        const item = targetList[i];
        const cardTitle = item.rowName?.trim() || `Record ${i + 1}`;
        setPdfExportState({
          active: true,
          current: i,
          total,
          status: `Rendering ${i + 1} of ${total}: ${cardTitle}`,
        });

        // Yield before heavy canvas/image work so progress & Cancel button stay responsive
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        if (cancelPdfExportRef.current) {
          onNotification({ message: "PDF export cancelled", type: "info" });
          return;
        }

        const selection = resolveGroupOrRowImage({
          items: [item],
          overrideKey: `row_${item.id}`,
          groupConfig,
          activeLayers,
          groupByLayerId: "",
          templates: projectTemplates,
          defaultImageUrl: effectiveDefaultImageUrl,
        });
        const img = await getLoadedImageForUrl(selection.url);
        const rowLayers = prepareLayersForRow(activeLayers, item.rowValues || {});
        const blob = await generateCardBlob(img, rowLayers, fonts);
        const jpgBytes = new Uint8Array(await blob.arrayBuffer());
        const jpgImage = await pdfDoc.embedJpg(jpgBytes);

        // Respect PDF page dimension limit (14,400 pt) while keeping exact aspect ratio
        const maxDim = Math.max(jpgImage.width, jpgImage.height);
        const scale = maxDim > 14400 ? 14400 / maxDim : 1;
        const pageWidth = jpgImage.width * scale;
        const pageHeight = jpgImage.height * scale;

        const page = pdfDoc.addPage([pageWidth, pageHeight]);
        page.drawImage(jpgImage, {
          x: 0,
          y: 0,
          width: pageWidth,
          height: pageHeight,
        });

        setPdfExportState({
          active: true,
          current: i + 1,
          total,
          status: `Added ${i + 1} of ${total}: ${cardTitle}`,
        });
      }

      if (cancelPdfExportRef.current) {
        onNotification({ message: "PDF export cancelled", type: "info" });
        return;
      }

      setPdfExportState({
        active: true,
        current: total,
        total,
        status: `Packaging ${total} ${total === 1 ? "page" : "pages"} into PDF file...`,
      });
      await new Promise<void>(resolve => setTimeout(resolve, 0));

      const pdfBytes = await pdfDoc.save();
      const pdfBuffer = pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength) as ArrayBuffer;
      const pdfBlob = new Blob([pdfBuffer], { type: "application/pdf" });
      const pdfUrl = URL.createObjectURL(pdfBlob);
      const filename = `${safeName}_Cards_${total}.pdf`;

      const a = document.createElement("a");
      a.href = pdfUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(pdfUrl), 30000);

      onRecordCreationEvents(total, "download").catch(() => {});
      onNotification({
        message: `Downloaded PDF "${filename}" (${total} ${total === 1 ? "record" : "records"}, 1 record per page)`,
        type: "success",
      });
    } catch (err) {
      console.error("PDF export failed:", err);
      onNotification({ message: "Failed to generate PDF file", type: "error" });
    } finally {
      cancelPdfExportRef.current = false;
      setPdfExportState({ active: false, current: 0, total: 0, status: "" });
    }
  };

  // Generate & download, share, or copy a single row image directly
  const handleRowCardAction = async (
    item: ProjectDataItem,
    idx: number,
    action: "download" | "share" | "copy"
  ) => {
    const cardTitle = item.rowName?.trim() || `${project.name}_${idx + 1}`;
    const buildRowCardBlob = async () => {
      const selection = resolveGroupOrRowImage({
        items: [item],
        overrideKey: `row_${item.id}`,
        groupConfig,
        activeLayers,
        groupByLayerId: "",
        templates: projectTemplates,
        defaultImageUrl: effectiveDefaultImageUrl,
      });
      const img = await getLoadedImageForUrl(selection.url);
      const rowLayers = prepareLayersForRow(activeLayers, item.rowValues || {});
      const blob = await generateCardBlob(img, rowLayers, fonts);
      return { blob, selection };
    };

    if (action === "copy") {
      if (!navigator.clipboard || !(window as any).ClipboardItem) {
        onNotification({ message: "Clipboard image copy is not supported in this browser", type: "error" });
        return;
      }
      try {
        setProcessingRowId(item.id);
        setProcessingRowAction("copy");
        const pngPromise = (async () => {
          const { blob } = await buildRowCardBlob();
          return await ensurePngBlobForClipboard(blob);
        })();
        try {
          await navigator.clipboard.write([
            new (window as any).ClipboardItem({ "image/png": pngPromise }),
          ]);
        } catch {
          const pngBlob = await pngPromise;
          await navigator.clipboard.write([
            new (window as any).ClipboardItem({ "image/png": pngBlob }),
          ]);
        }
        onRecordCreationEvents(1, "copy").catch(() => {});
        onNotification({ message: `Copied "${cardTitle}" card image to clipboard!`, type: "success" });
      } catch (err) {
        console.error("Card copy failed:", err);
        onNotification({ message: "Could not copy image to clipboard in this browser", type: "error" });
      } finally {
        setProcessingRowId(null);
        setProcessingRowAction(null);
      }
      return;
    }

    try {
      setProcessingRowId(item.id);
      setProcessingRowAction(action);
      const { blob, selection } = await buildRowCardBlob();
      const safeFilename = `${String(idx + 1).padStart(2, "0")}_${cardTitle.replace(/[^a-zA-Z0-9_\u0D80-\u0DFF-]/g, "_")}.jpg`;
      const dataUrl = URL.createObjectURL(blob);

      if (action === "download") {
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = safeFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(dataUrl), 20000);
        onRecordCreationEvents(1, "download").catch(() => {});
        onNotification({ message: `Downloaded "${safeFilename}" (${selection.label})`, type: "success" });
      } else {
        const file = new File([blob], safeFilename, { type: "image/jpeg" });
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ files: [file] });
            onRecordCreationEvents(1, "share").catch(() => {});
            onNotification({ message: "Card shared successfully!", type: "success" });
            setTimeout(() => URL.revokeObjectURL(dataUrl), 20000);
            return;
          } catch (e) {
            if ((e as Error).name === "AbortError") {
              setTimeout(() => URL.revokeObjectURL(dataUrl), 20000);
              return;
            }
          }
        }
        setShareTargetCard({ name: cardTitle, filename: safeFilename, blob, dataUrl });
      }
    } catch (err) {
      console.error("Card generation failed:", err);
      onNotification({ message: "Failed to generate card image", type: "error" });
    } finally {
      setProcessingRowId(null);
      setProcessingRowAction(null);
    }
  };

  // Print canvas helper using sandboxed iframe
  const handlePrintCard = (canvas: HTMLCanvasElement | null, title: string) => {
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      document.body.appendChild(iframe);
      const doc = iframe.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(`
          <!DOCTYPE html>
          <html>
            <head>
              <title>${title}</title>
              <style>
                @page { size: auto; margin: 0mm; }
                body { margin: 0; display: flex; align-items: center; justify-content: center; height: 100vh; background: #fff; }
                img { max-width: 100%; max-height: 100%; object-fit: contain; }
              </style>
            </head>
            <body>
              <img src="${dataUrl}" onload="window.print();" />
            </body>
          </html>
        `);
        doc.close();
        setTimeout(() => iframe.remove(), 60000);
        onRecordCreationEvents(1, "download").catch(() => {});
        onNotification({ message: `Sent "${title}" to printer`, type: "success" });
      }
    } catch (err) {
      console.error("Print failed:", err);
      onNotification({ message: "Unable to open print preview", type: "error" });
    }
  };

  // Open Preview & Print from toolbar (auto-routes to Single Record Preview or Multi-Row Preview)
  const handleOpenPreviewAndPrint = async () => {
    let targetItems: ProjectDataItem[] = [];
    try {
      targetItems = await fetchAllMatchingRowsForBulkAction();
    } catch {
      onNotification({ message: "Failed to load records for preview", type: "error" });
      return;
    }
    if (targetItems.length === 0) {
      onNotification({ message: "No records to preview and print", type: "info" });
      return;
    }
    if (targetItems.length === 1) {
      if (liveApiSourceItems === null && !items.some(i => i.id === targetItems[0].id)) {
        setItems(prev => [...prev, targetItems[0]]);
      }
      setPreviewSingleItemId(targetItems[0].id);
      return;
    }
    const key = selectedIds.size > 0 ? "__selected_rows__" : "__all_rows__";
    const title = selectedIds.size > 0
      ? `Selected Records (${targetItems.length})`
      : `${project.name} (${targetItems.length} Records)`;
    if (lastPreviewedGroupKeyRef.current !== key) {
      lastPreviewedGroupKeyRef.current = key;
      setGroupConfig(p => (p.autoCenterSpacing ? p : { ...p, autoCenterSpacing: true }));
    }
    setMultiRowPreviewTarget({
      key,
      title,
      rawValue: "",
      items: targetItems,
      groupByLayerId: groupByLayerId || "",
    });
  };

  const openGroupPreview = (key: string) => {
    if (lastPreviewedGroupKeyRef.current !== key) {
      lastPreviewedGroupKeyRef.current = key;
      setGroupConfig(p => (p.autoCenterSpacing ? p : { ...p, autoCenterSpacing: true }));
    }
    setPreviewGroupKey(key);
  };

  // Generate & download or share a combined image for a group or multiple rows
  const handleGroupCardAction = async (
    group: { key: string; rawValue: string; displayValue: string; items: ProjectDataItem[]; groupByLayerId?: string },
    action: "download" | "share"
  ) => {
    try {
      setProcessingGroupKey(group.key);
      const isSwitchingGroup = lastPreviewedGroupKeyRef.current !== group.key;
      const effectiveAutoCenter = isSwitchingGroup ? true : groupConfig.autoCenterSpacing;
      if (isSwitchingGroup) {
        lastPreviewedGroupKeyRef.current = group.key;
        setGroupConfig(p => (p.autoCenterSpacing ? p : { ...p, autoCenterSpacing: true }));
      }
      const effectiveGroupBy = group.groupByLayerId ?? groupByLayerId ?? "";
      const selection = resolveGroupOrRowImage({
        items: group.items,
        overrideKey: group.key,
        groupConfig,
        activeLayers,
        groupByLayerId: effectiveGroupBy,
        templates: projectTemplates,
        defaultImageUrl: effectiveDefaultImageUrl,
      });
      const img = await getLoadedImageForUrl(selection.url);

      const groupLayer = activeLayers.find(l => l.id === effectiveGroupBy);
      const groupTitle = effectiveGroupBy
        ? `${groupLayer?.name || "Group"}_${group.displayValue}`
        : `${project.name}_${group.displayValue}`;
      const safeFilename = `${project.name.replace(/[^a-zA-Z0-9_\u0D80-\u0DFF-]/g, "_")}_${(group.displayValue || "List").replace(/[^a-zA-Z0-9_\u0D80-\u0DFF-]/g, "_")}_Card.jpg`;

      const options: GroupedCardOptions = {
        groupByLayerId: effectiveGroupBy,
        groupValue: group.rawValue,
        items: group.items.map(it => ({
          id: it.id,
          rowName: it.rowName,
          values: it.rowValues || {},
        })),
        includedFieldIds: groupConfig.includedFieldIds.length > 0
          ? groupConfig.includedFieldIds
          : activeLayers.filter(l => l.id !== effectiveGroupBy).map(l => l.id),
        layoutStyle: groupConfig.layoutStyle,
        showItemNumbers: groupConfig.showItemNumbers,
        fieldSeparator: groupConfig.fieldSeparator,
        startYPercent: groupConfig.startYPercent,
        endYPercent: groupConfig.endYPercent,
        inlineXPercent: groupConfig.inlineXPercent,
        textAlign: groupConfig.textAlign,
        fontScale: groupConfig.fontScale,
        lineGapScale: groupConfig.lineGapScale,
        showGroupTotal: groupConfig.showGroupTotal,
        totalLabel: groupConfig.totalLabel,
        includeStaticLabels: groupConfig.includeStaticLabels,
        autoAdjustSpace: groupConfig.autoAdjustSpace,
        autoCenterInAvailableSpace: effectiveAutoCenter,
        spacePaddingPercent: groupConfig.spacePaddingPercent,
        breakLongLines: groupConfig.breakLongLines,
      };

      const blob = await generateGroupedCardBlob(img, activeLayers, fonts, options);
      const dataUrl = URL.createObjectURL(blob);

      if (action === "download") {
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = safeFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(dataUrl), 20000);
        onRecordCreationEvents(1, "download").catch(() => {});
        onNotification({ message: `Downloaded grouped image "${safeFilename}" (${selection.label})`, type: "success" });
      } else {
        const file = new File([blob], safeFilename, { type: "image/jpeg" });
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ files: [file] });
            onRecordCreationEvents(1, "share").catch(() => {});
            onNotification({ message: "Group card image shared successfully!", type: "success" });
            setTimeout(() => URL.revokeObjectURL(dataUrl), 20000);
            return;
          } catch (e) {
            if ((e as Error).name === "AbortError") {
              setTimeout(() => URL.revokeObjectURL(dataUrl), 20000);
              return;
            }
          }
        }
        setShareTargetCard({ name: groupTitle, filename: safeFilename, blob, dataUrl });
      }
    } catch (err) {
      console.error("Group card generation failed:", err);
      onNotification({ message: "Failed to generate group image", type: "error" });
    } finally {
      setProcessingGroupKey(null);
    }
  };

  // Update conditional image rules
  const updateImageRules = (patch: Partial<ImageSelectionRules>) => {
    setGroupConfig(prev => ({
      ...prev,
      imageRules: {
        ...DEFAULT_IMAGE_RULES,
        ...(prev.imageRules || {}),
        ...patch,
      },
    }));
  };

  // Set or clear manual image override for a group or single row (`null` clears override -> back to Auto rule)
  const setOverrideImageForKey = (overrideKey: string, templateId: string | null) => {
    setGroupConfig(prev => {
      const nextOverrides = { ...(prev.groupImageOverrides || {}) };
      if (templateId === null) {
        delete nextOverrides[overrideKey];
      } else {
        nextOverrides[overrideKey] = templateId;
      }
      return {
        ...prev,
        groupImageOverrides: nextOverrides,
      };
    });
  };

  const triggerTemplateUpload = (
    role: "male" | "female" | "multiple" | "fallback" | "manualGroup" | "manualSingle" | "replaceDefault" | "replaceTemplate" | null = null,
    replaceTpl: ProjectTemplateImage | null = null
  ) => {
    if (!project.id || project.id === "temp") {
      onNotification({ message: "Save this project first before modifying template images", type: "info" });
      return;
    }
    pendingUploadRoleRef.current = role;
    pendingReplaceTemplateRef.current = replaceTpl;
    if (templateUploadInputRef.current) {
      templateUploadInputRef.current.value = "";
      templateUploadInputRef.current.click();
    }
  };

  const handleTemplateFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      onNotification({ message: "Please select an image file (PNG, JPG, WEBP)", type: "error" });
      return;
    }

    const role = pendingUploadRoleRef.current;
    const replaceTarget = pendingReplaceTemplateRef.current;
    pendingUploadRoleRef.current = null;
    pendingReplaceTemplateRef.current = null;

    const roleLabelMap: Record<string, string> = {
      male: "Male Template",
      female: "Female Template",
      multiple: "Multiple Rows Template",
      fallback: "Single Fallback Template",
    };
    const baseFileName = file.name.replace(/\.[^.]+$/, "").trim();
    const suggestedName =
      (role && roleLabelMap[role] && (!baseFileName || /^image$/i.test(baseFileName)))
        ? roleLabelMap[role]
        : (baseFileName || (role && roleLabelMap[role]) || `Template ${projectTemplates.length + 1}`);

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl.startsWith("data:image/")) {
        onNotification({ message: "Invalid image data", type: "error" });
        return;
      }
      setIsUploadingTemplate(true);
      if (role === "replaceDefault") {
        setReplacingTargetId("__default__");
      } else if (role === "replaceTemplate" && replaceTarget) {
        setReplacingTargetId(replaceTarget.id);
      }

      try {
        if (role === "replaceDefault") {
          const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/default-image`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ imageData: dataUrl }),
          });
          if (!res.ok) throw new Error("Failed to update default image");
          const data = await res.json();
          const newUrl: string = data.imageUrl;
          if (newUrl) {
            if (effectiveDefaultImageUrl) loadedImagesMapRef.current.delete(effectiveDefaultImageUrl);
            if (image) loadedImagesMapRef.current.delete(image);
            bgImageRef.current = null;
            setCustomDefaultImageUrl(newUrl);
            onDefaultImageUpdated?.(project.id, newUrl);
            loadImage(newUrl)
              .then(loaded => {
                bgImageRef.current = loaded;
                loadedImagesMapRef.current.set(newUrl, loaded);
              })
              .catch(() => {});
            onNotification({ message: "Default project image updated!", type: "success" });
          }
          return;
        }

        if (role === "replaceTemplate" && replaceTarget) {
          const res = await fetch(
            `/api/projects/${encodeURIComponent(project.id)}/templates/${encodeURIComponent(replaceTarget.id)}`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ imageData: dataUrl }),
            }
          );
          if (!res.ok) throw new Error("Failed to update template image");
          const data = await res.json();
          const updated: ProjectTemplateImage | undefined = data.template;
          if (updated) {
            loadedImagesMapRef.current.delete(replaceTarget.url);
            setProjectTemplates(prev => prev.map(t => (t.id === updated.id ? updated : t)));
            loadImage(updated.url)
              .then(loaded => {
                loadedImagesMapRef.current.set(updated.url, loaded);
              })
              .catch(() => {});
            onNotification({ message: `Updated template image "${updated.name}"`, type: "success" });
          }
          return;
        }

        const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/templates`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: suggestedName, imageData: dataUrl }),
        });
        if (!res.ok) throw new Error("Upload failed");
        const data = await res.json();
        const created: ProjectTemplateImage | undefined = data.template;
        if (created) {
          setProjectTemplates(prev => [...prev, created]);
          if (role === "male") {
            updateImageRules({ enabled: true, maleTemplateId: created.id });
          } else if (role === "female") {
            updateImageRules({ enabled: true, femaleTemplateId: created.id });
          } else if (role === "multiple") {
            updateImageRules({ enabled: true, multipleTemplateId: created.id });
          } else if (role === "fallback") {
            updateImageRules({ enabled: true, singleFallbackTemplateId: created.id });
          } else if (role === "manualGroup" && previewGroupKey) {
            setOverrideImageForKey(previewGroupKey, created.id);
          } else if (role === "manualSingle" && previewSingleItemId) {
            setOverrideImageForKey(`row_${previewSingleItemId}`, created.id);
          }
          onNotification({ message: `Saved template image "${created.name}"`, type: "success" });
        }
      } catch (err) {
        console.error("Failed to save project template:", err);
        onNotification({
          message: role === "replaceDefault"
            ? "Failed to update default project image"
            : role === "replaceTemplate"
              ? "Failed to update template image"
              : "Failed to upload template image",
          type: "error",
        });
      } finally {
        setIsUploadingTemplate(false);
        setReplacingTargetId(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRenameTemplate = async (tplId: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setProjectTemplates(prev => prev.map(t => (t.id === tplId ? { ...t, name: trimmed } : t)));
    try {
      await fetch(`/api/projects/${encodeURIComponent(project.id)}/templates/${encodeURIComponent(tplId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
    } catch {
      // ignore rename error
    }
  };

  const handleDeleteTemplate = (tpl: ProjectTemplateImage) => {
    setConfirmDialog({
      title: "Delete Template Image",
      message: `Remove "${tpl.name}" from this project? Any rules using it will fall back to the Default Image.`,
      confirmLabel: "Delete Image",
      onConfirm: async () => {
        try {
          const res = await fetch(
            `/api/projects/${encodeURIComponent(project.id)}/templates/${encodeURIComponent(tpl.id)}`,
            { method: "DELETE" }
          );
          if (!res.ok) throw new Error("Failed");
          setProjectTemplates(prev => prev.filter(t => t.id !== tpl.id));
          setGroupConfig(prev => {
            const rules = { ...DEFAULT_IMAGE_RULES, ...(prev.imageRules || {}) };
            if (rules.maleTemplateId === tpl.id) rules.maleTemplateId = "";
            if (rules.femaleTemplateId === tpl.id) rules.femaleTemplateId = "";
            if (rules.multipleTemplateId === tpl.id) rules.multipleTemplateId = "";
            if (rules.singleFallbackTemplateId === tpl.id) rules.singleFallbackTemplateId = "";
            const nextOverrides: Record<string, string> = {};
            Object.entries(prev.groupImageOverrides || {}).forEach(([k, v]) => {
              if (v !== tpl.id) nextOverrides[k] = String(v);
            });
            return {
              ...prev,
              imageRules: rules,
              groupImageOverrides: nextOverrides,
            };
          });
          onNotification({ message: `Deleted template "${tpl.name}"`, type: "success" });
        } catch {
          onNotification({ message: "Failed to delete template image", type: "error" });
        }
      },
    });
  };

  const toggleIncludedField = (layerId: string) => {
    setGroupConfig(prev => {
      const exists = prev.includedFieldIds.includes(layerId);
      return {
        ...prev,
        includedFieldIds: exists
          ? prev.includedFieldIds.filter(id => id !== layerId)
          : [...prev.includedFieldIds, layerId],
      };
    });
  };

  const moveIncludedField = (layerId: string, dir: -1 | 1) => {
    setGroupConfig(prev => {
      const list = [...prev.includedFieldIds];
      const idx = list.indexOf(layerId);
      if (idx < 0) return prev;
      const target = idx + dir;
      if (target < 0 || target >= list.length) return prev;
      const tmp = list[idx];
      list[idx] = list[target];
      list[target] = tmp;
      return { ...prev, includedFieldIds: list };
    });
  };

  const toggleSelectAll = () => {
    if (paginatedItems.length === 0) return;
    const allPageSelected = paginatedItems.every(i => selectedIds.has(i.id));
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allPageSelected) {
        paginatedItems.forEach(i => next.delete(i.id));
      } else {
        paginatedItems.forEach(i => next.add(i.id));
      }
      return next;
    });
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const matchedCount = activeLayers.filter(l => Boolean(fieldMapping[l.id])).length;
  const activeRules = { ...DEFAULT_IMAGE_RULES, ...(groupConfig.imageRules || {}) };
  const effectiveRuleFieldId =
    activeRules.nameFieldId && activeLayers.some(l => l.id === activeRules.nameFieldId)
      ? activeRules.nameFieldId
      : detectDefaultNameLayerId(activeLayers, groupByLayerId);

  // Shared helper UI for picking the print background image in Preview Modals
  const renderPreviewImageSelector = (
    overrideKey: string,
    selection: ResolvedTemplateSelection,
    uploadRole: "manualGroup" | "manualSingle"
  ) => (
    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ImageIcon size={13} className="text-sky-400" />
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
            Image to Print
          </span>
        </div>
        <span
          className={cn(
            "text-[10px] px-2 py-0.5 rounded-full font-semibold border truncate max-w-[175px]",
            selection.isManualOverride
              ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
              : selection.source === "rule_male"
              ? "bg-sky-500/15 text-sky-300 border-sky-500/30"
              : selection.source === "rule_female"
              ? "bg-pink-500/15 text-pink-300 border-pink-500/30"
              : selection.source === "rule_multi"
              ? "bg-violet-500/15 text-violet-300 border-violet-500/30"
              : "bg-slate-800 text-slate-300 border-slate-700"
          )}
          title={selection.reason}
        >
          {selection.isManualOverride ? `Manual: ${selection.label}` : selection.reason}
        </span>
      </div>

      <div className="text-[10px] text-slate-400 flex items-center justify-between gap-2 bg-slate-900/70 px-2 py-1 rounded-lg border border-slate-800/80">
        <span>Detected: <strong className="text-slate-200">{selection.detectedDetail}</strong></span>
        {selection.isManualOverride && (
          <button
            type="button"
            onClick={() => setOverrideImageForKey(overrideKey, null)}
            className="text-sky-400 hover:text-sky-300 font-semibold shrink-0"
          >
            Reset to Auto
          </button>
        )}
      </div>

      {/* Clickable Thumbnail Strip */}
      <div className="grid grid-cols-3 gap-1.5">
        {/* Default Project Image */}
        <button
          type="button"
          onClick={() => setOverrideImageForKey(overrideKey, "")}
          className={cn(
            "group relative rounded-lg overflow-hidden border text-left transition-all bg-slate-900",
            selection.templateId === ""
              ? "border-emerald-400 ring-1 ring-emerald-400/50"
              : "border-slate-800 hover:border-slate-600"
          )}
          title="Use Project Default Image"
        >
          <div className="aspect-[4/3] w-full bg-slate-950 overflow-hidden">
            <img src={effectiveDefaultImageUrl} alt="Default Image" className="w-full h-full object-cover" />
          </div>
          <div className="px-1.5 py-1 text-[10px] font-medium text-slate-200 truncate">
            Default
          </div>
          {selection.templateId === "" && (
            <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
              <Check size={10} />
            </div>
          )}
        </button>

        {/* Saved Alternative Project Templates */}
        {projectTemplates.map(tpl => {
          const isSelected = selection.templateId === tpl.id;
          const isMaleRule = activeRules.maleTemplateId === tpl.id;
          const isFemaleRule = activeRules.femaleTemplateId === tpl.id;
          const isMultiRule = activeRules.multipleTemplateId === tpl.id;

          return (
            <div
              key={tpl.id}
              className={cn(
                "group relative rounded-lg overflow-hidden border transition-all bg-slate-900 flex flex-col justify-between",
                isSelected
                  ? "border-emerald-400 ring-2 ring-emerald-400/50"
                  : "border-slate-800 hover:border-slate-600"
              )}
            >
              <button
                type="button"
                onClick={() => setOverrideImageForKey(overrideKey, tpl.id)}
                className="w-full text-left block"
                title={`Click to select "${tpl.name}" for this print`}
              >
                <div className="aspect-[4/3] w-full bg-slate-950 overflow-hidden relative">
                  <img src={tpl.url} alt={tpl.name} className="w-full h-full object-cover" />
                  {/* Role badges on thumbnail */}
                  <div className="absolute top-1 left-1 flex flex-col gap-0.5">
                    {isMaleRule && (
                      <span className="px-1 py-0.2 rounded bg-sky-600/90 text-white text-[8px] font-bold shadow">
                        Male (මයා)
                      </span>
                    )}
                    {isFemaleRule && (
                      <span className="px-1 py-0.2 rounded bg-pink-600/90 text-white text-[8px] font-bold shadow">
                        Female (මිය)
                      </span>
                    )}
                    {isMultiRule && (
                      <span className="px-1 py-0.2 rounded bg-violet-600/90 text-white text-[8px] font-bold shadow">
                        Multi-Row
                      </span>
                    )}
                  </div>
                </div>
                <div className="px-1.5 py-1 text-[10px] font-medium text-slate-200 truncate">
                  {tpl.name}
                </div>
              </button>

              {/* Quick Assign Buttons */}
              <div className="px-1 pb-1 pt-0.5 border-t border-slate-800/80 flex items-center justify-between gap-1 bg-slate-950/60">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    updateImageRules({ enabled: true, maleTemplateId: tpl.id });
                    onNotification({ message: `Assigned "${tpl.name}" to Male records rule`, type: "success" });
                  }}
                  className={cn(
                    "px-1 py-0.5 rounded text-[8px] font-bold transition-colors",
                    isMaleRule ? "bg-sky-500/20 text-sky-300" : "text-slate-400 hover:text-sky-300"
                  )}
                  title="Auto-select this image for 1 record ending with male suffix (මයා, මහතා...)"
                >
                  Male
                </button>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    updateImageRules({ enabled: true, femaleTemplateId: tpl.id });
                    onNotification({ message: `Assigned "${tpl.name}" to Female records rule`, type: "success" });
                  }}
                  className={cn(
                    "px-1 py-0.5 rounded text-[8px] font-bold transition-colors",
                    isFemaleRule ? "bg-pink-500/20 text-pink-300" : "text-slate-400 hover:text-pink-300"
                  )}
                  title="Auto-select this image for 1 record ending with female suffix (මිය, මහත්මිය...)"
                >
                  Female
                </button>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    updateImageRules({ enabled: true, multipleTemplateId: tpl.id });
                    onNotification({ message: `Assigned "${tpl.name}" to Multiple rows rule`, type: "success" });
                  }}
                  className={cn(
                    "px-1 py-0.5 rounded text-[8px] font-bold transition-colors",
                    isMultiRule ? "bg-violet-500/20 text-violet-300" : "text-slate-400 hover:text-violet-300"
                  )}
                  title="Auto-select this image when printing multiple rows"
                >
                  Multi
                </button>
              </div>

              {isSelected && (
                <div className="pointer-events-none absolute top-1 right-1 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                  <Check size={10} />
                </div>
              )}
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  handleDeleteTemplate(tpl);
                }}
                className="opacity-0 group-hover:opacity-100 absolute top-1 right-6 p-1 rounded bg-black/75 hover:bg-rose-600 text-slate-300 hover:text-white transition-opacity"
                title={`Delete "${tpl.name}"`}
              >
                <Trash2 size={10} />
              </button>
            </div>
          );
        })}

        {/* Upload New Image Option */}
        <button
          type="button"
          disabled={isUploadingTemplate}
          onClick={() => triggerTemplateUpload(uploadRole)}
          className="flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-700 hover:border-sky-400 bg-slate-900/50 hover:bg-sky-500/10 text-slate-400 hover:text-sky-300 transition-colors min-h-[70px] p-1.5"
          title="Upload another background image for this project"
        >
          {isUploadingTemplate ? (
            <RefreshCw size={14} className="animate-spin text-sky-400" />
          ) : (
            <Plus size={15} />
          )}
          <span className="text-[10px] font-semibold text-center leading-tight">
            {isUploadingTemplate ? "Saving..." : "+ Upload Image"}
          </span>
        </button>
      </div>

      {/* Collapsible Auto-Selection Rules right inside Preview */}
      <div className="pt-1 border-t border-slate-800/80">
        <button
          type="button"
          onClick={() => setShowRulesInPreview(v => !v)}
          className="w-full flex items-center justify-between text-[11px] font-semibold text-sky-300 hover:text-sky-200 py-1"
        >
          <span className="flex items-center gap-1.5">
            <Sparkles size={12} />
            <span>Auto-Select Rules (මයා / මිය / Multiple)</span>
          </span>
          {showRulesInPreview ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>

        {showRulesInPreview && (
          <div className="mt-2 space-y-2.5 pt-2 border-t border-slate-800/60 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-200 font-medium">
                <input
                  type="checkbox"
                  checked={activeRules.enabled}
                  onChange={e => updateImageRules({ enabled: e.target.checked })}
                  className="rounded bg-slate-900 border-slate-700 text-sky-500 focus:ring-0"
                />
                <span>Enable Auto Image Rules</span>
              </label>
              <button
                type="button"
                onClick={() => setShowTemplateManagerModal(true)}
                className="text-[10px] text-slate-400 hover:text-white underline"
              >
                Manage All
              </button>
            </div>

            <div className="space-y-1">
              <span className="text-[10px] text-slate-400">Name Field to Check (for 1 row):</span>
              <select
                value={effectiveRuleFieldId}
                onChange={e => updateImageRules({ nameFieldId: e.target.value })}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white outline-none"
              >
                {activeLayers.map(l => (
                  <option key={l.id} value={l.id}>
                    {l.name || "Untitled Field"}
                  </option>
                ))}
              </select>
            </div>

            {[
              {
                key: "male",
                title: "1 Row • Ending with Male (මයා, මහතා...)",
                tplId: activeRules.maleTemplateId,
                onTplChange: (v: string) => updateImageRules({ maleTemplateId: v }),
                suffixVal: activeRules.maleEndings,
                onSuffixChange: (v: string) => updateImageRules({ maleEndings: v }),
                role: "male" as const,
                badgeColor: "text-sky-300",
              },
              {
                key: "female",
                title: "1 Row • Ending with Female (මිය, මහත්මිය...)",
                tplId: activeRules.femaleTemplateId,
                onTplChange: (v: string) => updateImageRules({ femaleTemplateId: v }),
                suffixVal: activeRules.femaleEndings,
                onSuffixChange: (v: string) => updateImageRules({ femaleEndings: v }),
                role: "female" as const,
                badgeColor: "text-pink-300",
              },
            ].map(rule => (
              <div key={rule.key} className="p-2 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1.5">
                <div className={cn("font-semibold text-[10px]", rule.badgeColor)}>{rule.title}</div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={rule.tplId}
                    onChange={e => rule.onTplChange(e.target.value)}
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white outline-none min-w-0"
                  >
                    <option value="">Default Project Image</option>
                    {projectTemplates.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => triggerTemplateUpload(rule.role)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] shrink-0"
                    title="Upload image for this rule"
                  >
                    + Upload
                  </button>
                </div>
                <input
                  type="text"
                  value={rule.suffixVal}
                  onChange={e => rule.onSuffixChange(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-300 outline-none focus:border-sky-500"
                  placeholder="Comma-separated endings..."
                />
              </div>
            ))}

            {/* Multiple Rows Rule */}
            <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1.5">
              <div className="font-semibold text-[10px] text-violet-300">Multiple Rows (2+ records)</div>
              <div className="flex items-center gap-1.5">
                <select
                  value={activeRules.multipleTemplateId}
                  onChange={e => updateImageRules({ multipleTemplateId: e.target.value })}
                  className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white outline-none min-w-0"
                >
                  <option value="">Default Project Image</option>
                  {projectTemplates.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => triggerTemplateUpload("multiple")}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] shrink-0"
                >
                  + Upload
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[155] flex items-start sm:items-center justify-center bg-black/85 backdrop-blur-md p-0 sm:p-4 overflow-hidden animate-in fade-in duration-200"
      style={{
        height: mobileViewportHeight ? `${mobileViewportHeight}px` : undefined,
        maxHeight: mobileViewportHeight ? `${mobileViewportHeight}px` : undefined,
      }}
    >
      <input
        ref={templateUploadInputRef}
        type="file"
        accept="image/*"
        onChange={handleTemplateFileChange}
        className="hidden"
      />
      <div
        style={{
          height: mobileViewportHeight ? `${mobileViewportHeight}px` : undefined,
          maxHeight: mobileViewportHeight ? `${mobileViewportHeight}px` : undefined,
        }}
        className="bg-slate-900 border-0 sm:border border-slate-800 rounded-none sm:rounded-2xl shadow-2xl flex flex-col w-full sm:max-w-[95vw] h-full sm:h-[90vh] max-h-full sm:max-h-[94vh] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-3 sm:px-6 py-2 sm:py-3.5 border-b border-slate-800 bg-slate-900/95 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div
              className={cn(
                "w-8 h-8 sm:w-10 sm:h-10 rounded-xl border flex items-center justify-center shrink-0",
                liveApiSourceItems !== null || isLiveApiLoading || liveApiLoadError
                  ? "bg-sky-600/20 border-sky-500/30 text-sky-400"
                  : "bg-emerald-600/20 border-emerald-500/30 text-emerald-400"
              )}
            >
              {liveApiSourceItems !== null || isLiveApiLoading || liveApiLoadError ? (
                <Globe size={18} />
              ) : (
                <Database size={18} />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h2 className="text-sm sm:text-lg font-bold text-white truncate">
                  {liveApiSourceItems !== null || isLiveApiLoading || liveApiLoadError
                    ? "Live API Project Data List"
                    : "Saved Project Data List"}
                </h2>
                <span className="text-[11px] sm:text-xs px-2 sm:px-2.5 py-0.5 rounded-full bg-slate-800 text-emerald-300 border border-slate-700 font-medium truncate max-w-[140px] sm:max-w-[180px]">
                  {project.name}
                </span>
                {liveApiSourceItems !== null && (
                  <span className="text-[10px] sm:text-[11px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 font-semibold">
                    Live API • No DB
                  </span>
                )}
                <span className="text-[11px] sm:text-xs text-slate-400 font-mono">
                  ({displayRecordCount} {displayRecordCount === 1 ? "record" : "records"})
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">
                {liveApiSourceItems !== null || isLiveApiLoading || liveApiLoadError
                  ? "Auto-loads fresh data from API whenever opened • Not saved to database"
                  : "Persistent database list for this project • Add, edit, delete, or import JSON/CSV/API with field matching"}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 sm:gap-2 px-3 sm:px-6 py-1.5 sm:py-2.5 bg-slate-950/60 border-b border-slate-800/80 shrink-0 text-xs">
          <div className="flex items-center gap-1.5 sm:gap-2 order-1">
            {/* Add Record */}
            <button
              onClick={openAddDialog}
              className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 h-8 sm:h-auto rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-sm transition-colors"
            >
              <Plus size={14} />
              <span>Add Data</span>
            </button>

            {/* Hidden file input kept mounted for both kebab menu and empty-state import button */}
            <input
              ref={importFileInputRef}
              type="file"
              accept=".json,.csv,.tsv,.txt"
              onChange={handleImportFileChange}
              className="hidden"
            />

            {/* Kebab Menu: Import JSON / CSV, Load from API, Export CSV / JSON, Clear All */}
            <div className="relative" ref={dataToolbarMenuRef}>
              <button
                type="button"
                onClick={() => setShowDataToolbarMenu(prev => !prev)}
                className={cn(
                  "flex items-center justify-center p-1.5 h-8 w-8 sm:h-auto sm:w-auto rounded-lg border transition-colors",
                  showDataToolbarMenu
                    ? "bg-slate-800 border-slate-600 text-white"
                    : "bg-slate-900 hover:bg-slate-800 border-slate-700/80 text-slate-300 hover:text-white"
                )}
                title="Template images, data import, export & clear options"
                aria-expanded={showDataToolbarMenu}
                aria-haspopup="menu"
              >
                <MoreVertical size={15} />
              </button>

              {showDataToolbarMenu && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-1.5 w-56 rounded-xl bg-slate-900 border border-slate-700/90 shadow-2xl py-1.5 z-40"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowDataToolbarMenu(false);
                      setShowTemplateManagerModal(true);
                    }}
                    className="w-full flex items-center justify-between gap-2.5 px-3 py-2 text-left text-xs font-medium text-sky-300 hover:bg-slate-800 transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <ImageIcon size={14} className="text-sky-400 shrink-0" />
                      <span>Template Images</span>
                    </span>
                    <span className="px-1.5 py-0.2 rounded-full bg-sky-500/25 text-sky-200 text-[10px] font-mono">
                      {projectTemplates.length + 1}
                    </span>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowDataToolbarMenu(false);
                      importFileInputRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-emerald-300 hover:bg-slate-800 transition-colors"
                  >
                    <Upload size={14} className="text-emerald-400 shrink-0" />
                    <span>Import JSON / CSV</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowDataToolbarMenu(false);
                      openApiImportModal();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-sky-300 hover:bg-slate-800 transition-colors"
                  >
                    <Globe size={14} className="text-sky-400 shrink-0" />
                    <span>Load from API</span>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    type="button"
                    role="menuitem"
                    disabled={displayRecordCount === 0}
                    onClick={() => {
                      setShowDataToolbarMenu(false);
                      void handleExportList("csv");
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <FileSpreadsheet size={14} className="text-emerald-400 shrink-0" />
                    <span>Export CSV</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={displayRecordCount === 0}
                    onClick={() => {
                      setShowDataToolbarMenu(false);
                      void handleExportList("json");
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <FileJson size={14} className="text-amber-400 shrink-0" />
                    <span>Export JSON</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={displayRecordCount === 0 || pdfExportState.active}
                    onClick={() => {
                      setShowDataToolbarMenu(false);
                      void handleExportPdfPerRecord();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-rose-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <FileText size={14} className="text-rose-400 shrink-0" />
                    <span>Export PDF (1 Record / Img)</span>
                  </button>

                  {hasDateField && (
                    <>
                      <div className="my-1 border-t border-slate-800" />
                      <div className="px-3 py-1.5 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          <Calendar size={11} className="text-amber-400 shrink-0" />
                          <span>Default Date Filter</span>
                        </div>
                        <select
                          value={savedDefaultDateFilter}
                          onChange={e => {
                            const val = e.target.value as DefaultDateFilter;
                            setShowDataToolbarMenu(false);
                            handleSetDefaultDateFilter(val);
                          }}
                          aria-label="Default date filter"
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs font-medium text-amber-200 outline-none focus:border-amber-500 cursor-pointer"
                        >
                          <option value="5days">5 Days ({upcomingFiveWindow.labelRange})</option>
                          <option value="week">This Week ({thisWeekWindow.labelRange})</option>
                          <option value="7days">Next 7 Days ({upcomingSevenWindow.labelRange})</option>
                          <option value="this_month">This Month ({currentMonthInfo.label})</option>
                          <option value="all">All Records</option>
                        </select>
                      </div>
                    </>
                  )}

                  {(displayRecordCount > 0 || totalRecordCount > 0) && (
                    <>
                      <div className="my-1 border-t border-slate-800" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowDataToolbarMenu(false);
                          handleBulkDelete(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-rose-400 hover:bg-rose-500/15 transition-colors"
                      >
                        <Trash2 size={14} className="shrink-0" />
                        <span>
                          {isDateFiltered && totalRecordCount > displayRecordCount
                            ? `Clear All (${totalRecordCount})`
                            : "Clear All"}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Delete Selected (shown when rows are checked) */}
            {selectedIds.size > 0 && (
              <button
                onClick={() => handleBulkDelete(false)}
                className="flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 h-8 sm:h-auto rounded-lg bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 font-medium transition-colors"
              >
                <Trash2 size={13} />
                <span className="sm:hidden">Del ({selectedIds.size})</span>
                <span className="hidden sm:inline">Delete Selected ({selectedIds.size})</span>
              </button>
            )}
          </div>

          {/* Search & Group By (Row 2 on mobile, middle-right on desktop) */}
          <div className="order-3 sm:order-2 flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto sm:ml-auto">
            {/* Search Box */}
            <div className="relative flex-1 min-w-0 sm:flex-initial">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search..."
                className="bg-slate-900 border border-slate-700/80 focus:border-blue-500 rounded-lg pl-7 pr-6 py-1 sm:py-1.5 h-8 sm:h-auto text-xs text-slate-200 placeholder-slate-500 outline-none w-full sm:w-48"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Group By Selector */}
            <div className="flex items-center gap-1 sm:gap-1.5 bg-slate-900 border border-slate-700/80 rounded-lg px-2 sm:px-2.5 py-1 sm:py-1.5 h-8 sm:h-auto shrink-0 max-w-[46%] sm:max-w-none">
              <LayoutList size={12} className="text-violet-400 shrink-0" />
              <span className="text-[10px] sm:text-[11px] text-slate-400 font-medium whitespace-nowrap">
                <span className="sm:hidden">Group:</span>
                <span className="hidden sm:inline">Group By:</span>
              </span>
              <select
                value={groupByLayerId}
                onChange={e => handleGroupByChange(e.target.value)}
                className="bg-transparent text-xs font-semibold text-violet-300 outline-none cursor-pointer max-w-[85px] sm:max-w-[140px] truncate"
                title="Optionally group entries by any field and generate one combined image per group"
              >
                <option value="" className="bg-slate-900 text-slate-300">
                  All Rows
                </option>
                {activeLayers.map(l => (
                  <option key={l.id} value={l.id} className="bg-slate-900 text-white">
                    {l.name || "Untitled Field"}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Download PDF & Preview & Print Buttons */}
          <div className="order-2 sm:order-3 flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleExportPdfPerRecord()}
              disabled={displayRecordCount === 0 || pdfExportState.active}
              className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 h-8 sm:h-auto rounded-lg bg-rose-600/20 hover:bg-rose-600/35 text-rose-200 border border-rose-500/40 font-semibold shadow-sm disabled:opacity-40 transition-all cursor-pointer shrink-0"
              title="Download a PDF file with 1 card image per record"
            >
              {pdfExportState.active ? (
                <RefreshCw size={13} className="text-rose-300 animate-spin shrink-0" />
              ) : (
                <FileText size={13} className="text-rose-300 shrink-0" />
              )}
              <span className="sm:hidden">PDF</span>
              <span className="hidden sm:inline">
                Download PDF ({selectedIds.size > 0 ? `${selectedIds.size} Selected` : displayRecordCount})
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleOpenPreviewAndPrint()}
              disabled={displayRecordCount === 0}
              className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1 sm:py-1.5 h-8 sm:h-auto rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold shadow-md disabled:opacity-40 transition-all cursor-pointer shrink-0"
              title="Preview rendered card and select which image to print on"
            >
              <Eye size={13} className="text-white shrink-0" />
              <span className="sm:hidden">
                Preview ({selectedIds.size > 0 ? selectedIds.size : displayRecordCount})
              </span>
              <span className="hidden sm:inline">
                Preview & Print{" "}
                {selectedIds.size > 0
                  ? `(${selectedIds.size} Selected)`
                  : displayRecordCount === 1
                  ? "(1 Record)"
                  : `(${displayRecordCount} Records)`}
              </span>
            </button>
          </div>
        </div>

        {/* Live API Auto-Load Status / Error Banner */}
        {(liveApiSourceItems !== null || liveApiLoadError) && (
          <div
            className={cn(
              "px-4 sm:px-6 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0",
              liveApiLoadError
                ? "border-rose-500/30 bg-rose-950/35 text-rose-200"
                : "border-sky-500/25 bg-sky-950/30 text-sky-200"
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Globe
                size={14}
                className={liveApiLoadError ? "text-rose-400 shrink-0" : "text-sky-400 shrink-0"}
              />
              {liveApiLoadError ? (
                <span className="truncate sm:whitespace-normal">
                  <strong className="text-rose-300">Auto-load from API failed:</strong>{" "}
                  {liveApiLoadError}
                </span>
              ) : (
                <span className="truncate">
                  <strong className="text-sky-300">Live API Connected</strong>
                  {liveApiUrlLabel ? ` (${liveApiUrlLabel})` : ""}
                  {liveApiLastSyncedAt ? ` • Refreshed at ${liveApiLastSyncedAt}` : ""}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {liveApiLoadError && (
                <>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => openApiReauthPrompt("live", liveApiLoadError)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold transition-colors disabled:opacity-40"
                  >
                    <Lock size={11} />
                    <span>Login &amp; Get Cookie</span>
                  </button>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() =>
                      loadLiveDataFromApi(undefined, {
                        filterMode: dateFilterMode,
                        forceProxy: true,
                      })
                    }
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold transition-colors disabled:opacity-40"
                  >
                    <RefreshCw size={11} className={isLoading ? "animate-spin" : ""} />
                    <span>Retry via Proxy</span>
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={isLoading}
                onClick={() =>
                  loadLiveDataFromApi(undefined, {
                    filterMode: dateFilterMode,
                  })
                }
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-500/30 font-medium transition-colors disabled:opacity-40"
              >
                <RefreshCw size={11} className={isLoading ? "animate-spin" : ""} />
                <span>Refresh API</span>
              </button>
              <button
                type="button"
                onClick={openApiImportModal}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium transition-colors"
              >
                <SlidersHorizontal size={11} />
                <span>API Setup</span>
              </button>
              <button
                type="button"
                onClick={handleExitLiveApiMode}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700 font-medium transition-colors"
                title="Stop auto-loading API on open and view saved database records instead"
              >
                <Database size={11} />
                <span>Use Saved DB</span>
              </button>
            </div>
          </div>
        )}

        {/* Date Window Status, Default Filter & Quick Switch Bar (when project has a Date field) */}
        {hasDateField && (
          <div className="px-3 sm:px-6 py-1.5 sm:py-2 border-b border-slate-800/80 bg-slate-900/95 flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 text-[11px] sm:text-xs shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2 text-slate-300 min-w-0">
              <Calendar size={13} className={isDateFiltered ? "text-amber-400 shrink-0" : "text-emerald-400 shrink-0"} />
              {activeFilterMeta.kind === "all" ? (
                <span className="truncate">
                  <span className="sm:hidden">
                    <strong className="text-emerald-300">All {totalRecordCount || displayRecordCount}</strong> records
                  </span>
                  <span className="hidden sm:inline">
                    Showing <strong className="text-emerald-300">All {totalRecordCount || displayRecordCount}</strong>{" "}
                    {liveApiSourceItems !== null ? "live API records" : "saved records"}
                  </span>
                </span>
              ) : (
                <span className="truncate">
                  <span className="sm:hidden">
                    <strong className="text-amber-300">{activeFilterMeta.shortLabel}</strong>
                    {activeFilterMeta.kind === "days" ? ` (${activeFilterMeta.rangeLabel})` : ""} •{" "}
                    <strong className="text-white">{displayRecordCount}</strong>/{totalRecordCount}
                  </span>
                  <span className="hidden sm:inline">
                    Showing <strong className="text-amber-300">{activeFilterMeta.fullLabel}</strong> (any year)
                    {" • "}
                    <strong className="text-white">{displayRecordCount}</strong> of{" "}
                    <strong className="text-white">{totalRecordCount}</strong> total records
                  </span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
              <select
                value={dateFilterMode}
                disabled={isLoading}
                onChange={e => applyDateFilterSelection(e.target.value as DateFilterMode)}
                aria-label="Filter records by date range"
                className="flex-1 min-w-0 sm:flex-initial bg-slate-800 hover:bg-slate-700/80 text-slate-200 border border-slate-700 rounded-lg px-2 sm:px-2.5 py-0.5 sm:py-1 h-7 sm:h-auto text-[11px] sm:text-xs font-medium outline-none focus:border-amber-500/60 cursor-pointer disabled:opacity-50"
              >
                <option value="5days">
                  5 Days ({upcomingFiveWindow.labelRange}){savedDefaultDateFilter === "5days" ? " ★ Default" : ""}
                </option>
                <option value="week">
                  This Week ({thisWeekWindow.labelRange}){savedDefaultDateFilter === "week" ? " ★ Default" : ""}
                </option>
                <option value="7days">
                  Next 7 Days ({upcomingSevenWindow.labelRange}){savedDefaultDateFilter === "7days" ? " ★ Default" : ""}
                </option>
                <option value="this_month">
                  This Month ({currentMonthInfo.label}){savedDefaultDateFilter === "this_month" ? " ★ Default" : ""}
                </option>
                <option value="all">
                  All Records{savedDefaultDateFilter === "all" ? " ★ Default" : ""}
                </option>
                <optgroup label="Specific Month">
                  {MONTH_OPTIONS.map(m => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </optgroup>
              </select>

              {(dateFilterMode === "5days" ||
                dateFilterMode === "week" ||
                dateFilterMode === "7days" ||
                dateFilterMode === "this_month" ||
                dateFilterMode === "all") &&
                dateFilterMode !== savedDefaultDateFilter && (
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => handleSetDefaultDateFilter(dateFilterMode)}
                    title="Set this filter as the default when opening this project's data list"
                    className="flex items-center gap-1 px-2 sm:px-2.5 py-0.5 sm:py-1 h-7 sm:h-auto rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 font-semibold transition-colors disabled:opacity-50 shrink-0"
                  >
                    <Check size={11} />
                    <span>Set Default</span>
                  </button>
                )}

              {activeFilterMeta.kind !== "all" ? (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => applyDateFilterSelection("all")}
                  className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-0.5 sm:py-1 h-7 sm:h-auto rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium transition-colors disabled:opacity-50 shrink-0"
                  title="Show all records without date filter"
                >
                  <Database size={12} className="text-emerald-400" />
                  <span className="sm:hidden">All ({totalRecordCount})</span>
                  <span className="hidden sm:inline">Load All ({totalRecordCount})</span>
                </button>
              ) : savedDefaultDateFilter !== "all" ? (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => applyDateFilterSelection(savedDefaultDateFilter)}
                  className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-0.5 sm:py-1 h-7 sm:h-auto rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium transition-colors disabled:opacity-50 shrink-0"
                  title="Switch back to saved default filter"
                >
                  <Calendar size={12} className="text-amber-400" />
                  <span>{resolveFilterDescriptor(savedDefaultDateFilter).shortLabel}</span>
                </button>
              ) : null}
            </div>
          </div>
        )}

        {/* Main Table / Grouped Cards Area */}
        <div
          ref={tableScrollContainerRef}
          className="flex-1 overflow-auto bg-slate-900 relative"
          onScroll={() => {
            if (openRowMenu) setOpenRowMenu(null);
          }}
        >
          {isLoading ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-slate-400">
              <RefreshCw
                size={26}
                className={cn(
                  "animate-spin",
                  isLiveApiLoading ? "text-sky-400" : "text-emerald-400"
                )}
              />
              <p className="text-sm font-medium">
                {isLiveApiLoading
                  ? "Loading latest data from API..."
                  : activeFilterMeta.kind !== "all" && hasDateField
                  ? `Loading ${activeFilterMeta.fullLabel}...`
                  : "Loading saved database records..."}
              </p>
            </div>
          ) : displayRecordCount === 0 && searchQuery.trim() !== "" && totalRecordCount > 0 ? (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center max-w-md mx-auto gap-3">
              <div className="w-14 h-14 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-slate-400">
                <Search size={24} />
              </div>
              <h3 className="text-base font-bold text-white">No Matching Records</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isDateFiltered && totalRecordCount > 0
                  ? `No records in ${activeFilterMeta.fullLabel} match "${searchQuery.trim()}".`
                  : `No records match "${searchQuery.trim()}".`}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow"
                >
                  <X size={14} />
                  <span>Clear Search</span>
                </button>
                {isDateFiltered && (
                  <button
                    type="button"
                    onClick={() => applyDateFilterSelection("all")}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-semibold"
                  >
                    <Database size={14} />
                    <span>Load All {totalRecordCount} Records</span>
                  </button>
                )}
              </div>
            </div>
          ) : items.length === 0 && isDateFiltered && totalRecordCount > 0 ? (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center max-w-md mx-auto">
              <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-4">
                <Calendar size={30} />
              </div>
              <h3 className="text-base font-bold text-white mb-1.5">
                No Records for {activeFilterMeta.fullLabel}
              </h3>
              <p className="text-xs text-slate-400 mb-5 leading-relaxed">
                None of the <strong className="text-slate-200">{totalRecordCount}</strong> saved records match{" "}
                <strong className="text-slate-200">{activeFilterMeta.fullLabel}</strong> (ignoring year). Choose another filter or load all records.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => applyDateFilterSelection("all")}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold shadow"
                >
                  <Database size={15} />
                  <span>Load All {totalRecordCount} Records</span>
                </button>
                <button
                  type="button"
                  onClick={openAddDialog}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 text-xs font-semibold"
                >
                  <Plus size={15} />
                  <span>Add Record</span>
                </button>
              </div>
            </div>
          ) : items.length === 0 && totalRecordCount === 0 ? (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center max-w-md mx-auto">
              <div className="w-16 h-16 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-slate-400 mb-4">
                <Database size={30} className="text-emerald-400" />
              </div>
              <h3 className="text-base font-bold text-white mb-1.5">
                No Saved Data Yet
              </h3>
              <p className="text-xs text-slate-400 mb-5 leading-relaxed">
                Keep a reusable list of entries saved in the database for <strong className="text-slate-200">{project.name}</strong>. Add rows manually or import from a JSON / CSV file and match columns to your project fields.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  onClick={openAddDialog}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow"
                >
                  <Plus size={15} />
                  <span>Add First Record</span>
                </button>
                <button
                  onClick={() => importFileInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-xs font-semibold"
                >
                  <Upload size={15} />
                  <span>Import JSON / CSV</span>
                </button>
                <button
                  type="button"
                  onClick={openApiImportModal}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 border border-sky-500/30 text-xs font-semibold"
                >
                  <Globe size={15} />
                  <span>Load from API</span>
                </button>
              </div>
            </div>
          ) : groupByLayerId ? (
            /* GROUPED DATA LIST VIEW */
            <div className="p-4 sm:p-5 space-y-4">
              {/* Group Summary Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-violet-600/10 border border-violet-500/25 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-slate-300">
                  <LayoutList size={15} className="text-violet-400" />
                  <span>
                    Grouped by{" "}
                    <strong className="text-violet-300">
                      {activeLayers.find(l => l.id === groupByLayerId)?.name || "Field"}
                    </strong>
                    {" • "}
                    <strong className="text-white">{isServerPaged ? matchedGroupCount : groupedEntries.length}</strong>{" "}
                    {(isServerPaged ? matchedGroupCount : groupedEntries.length) === 1 ? "group" : "groups"} ({displayRecordCount} total entries)
                  </span>
                  {priceTotalEntries.map(pt => (
                    <span
                      key={pt.layerId}
                      className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono font-bold"
                    >
                      <Coins size={11} className="shrink-0" />
                      <span>
                        Total{priceTotalEntries.length > 1 ? ` (${pt.label})` : ""}: {formatPriceNumber(pt.total)}
                      </span>
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  {groupedEntries[0] && (
                    <button
                      onClick={() => openGroupPreview(groupedEntries[0].key)}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 text-violet-200 border border-violet-500/30 font-medium transition-colors"
                    >
                      <SlidersHorizontal size={12} />
                      <span>Layout Settings</span>
                    </button>
                  )}
                  <button
                    onClick={() => handleGroupByChange("")}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium transition-colors"
                  >
                    Clear Grouping
                  </button>
                </div>
              </div>

              {groupedEntries.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2.5 py-12 text-slate-400 text-xs">
                  <span>
                    {isDateFiltered && totalRecordCount > displayRecordCount
                      ? `No matching records in ${activeFilterMeta.fullLabel}.`
                      : "No records match your search."}
                  </span>
                  {isDateFiltered && totalRecordCount > displayRecordCount && (
                    <button
                      type="button"
                      onClick={() => applyDateFilterSelection("all")}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 font-semibold transition-colors"
                    >
                      <Database size={12} />
                      <span>Load All {totalRecordCount} Records to Search</span>
                    </button>
                  )}
                </div>
              ) : (
                paginatedGroups.map(group => {
                  const groupFieldLayer = activeLayers.find(l => l.id === groupByLayerId);
                  const isGenerating = processingGroupKey === group.key;
                  const visibleNonGroupLayers = otherDisplayLayers.filter(l =>
                    groupConfig.includedFieldIds.includes(l.id)
                  );
                  const displayFields =
                    visibleNonGroupLayers.length > 0
                      ? visibleNonGroupLayers
                      : activeLayers.filter(l => l.id !== groupByLayerId);
                  const groupImgSelection = resolveGroupOrRowImage({
                    items: group.items,
                    overrideKey: group.key,
                    groupConfig,
                    activeLayers,
                    groupByLayerId,
                    templates: projectTemplates,
                    defaultImageUrl: effectiveDefaultImageUrl,
                  });

                  return (
                    <div
                      key={group.key}
                      className="rounded-2xl border border-slate-800 bg-slate-950/60 overflow-hidden shadow-lg"
                    >
                      {/* Group Card Header */}
                      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-950 border-b border-slate-800/90">
                        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                          <span className="text-[11px] uppercase tracking-wider font-bold px-2 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30">
                            {groupFieldLayer?.name || "Group"}
                          </span>
                          <h3 className="text-sm sm:text-base font-bold text-white truncate max-w-[300px]">
                            {group.displayValue}
                          </h3>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
                            {group.items.length} {group.items.length === 1 ? "entry" : "entries"}
                          </span>
                          {(projectTemplates.length > 0 || groupImgSelection.isManualOverride) && (
                            <button
                              type="button"
                              onClick={() => openGroupPreview(group.key)}
                              className={cn(
                                "text-[11px] px-2.5 py-0.5 rounded-full border font-medium flex items-center gap-1 transition-colors",
                                groupImgSelection.isManualOverride
                                  ? "bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25"
                                  : groupImgSelection.source === "rule_male"
                                  ? "bg-sky-500/15 text-sky-300 border-sky-500/30 hover:bg-sky-500/25"
                                  : groupImgSelection.source === "rule_female"
                                  ? "bg-pink-500/15 text-pink-300 border-pink-500/30 hover:bg-pink-500/25"
                                  : groupImgSelection.source === "rule_multi"
                                  ? "bg-violet-500/15 text-violet-300 border-violet-500/30 hover:bg-violet-500/25"
                                  : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
                              )}
                              title={`${groupImgSelection.reason} — Click to preview or switch print image`}
                            >
                              <ImageIcon size={11} />
                              <span className="truncate max-w-[160px]">{groupImgSelection.label}</span>
                            </button>
                          )}
                          {group.priceTotals.map(pt => (
                            <span
                              key={pt.layerId}
                              className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25 font-mono font-semibold"
                            >
                              {pt.label}: {formatPriceNumber(pt.total)}
                            </span>
                          ))}
                        </div>

                        {/* Group Image Actions */}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => openGroupPreview(group.key)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors"
                            title="Preview grouped image and select or customize print image"
                          >
                            <Eye size={13} className="text-violet-400" />
                            <span>Preview & Customize</span>
                          </button>

                          <button
                            onClick={() => handleGroupCardAction(group, "download")}
                            disabled={isGenerating}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-md disabled:opacity-50 transition-all"
                            title="Generate one combined JPG image for all entries in this group"
                          >
                            {isGenerating ? (
                              <RefreshCw size={13} className="animate-spin" />
                            ) : (
                              <ImageIcon size={13} />
                            )}
                            <span>{isGenerating ? "Creating..." : "Create Group Image"}</span>
                          </button>

                          <button
                            onClick={() => handleGroupCardAction(group, "share")}
                            disabled={isGenerating}
                            className="p-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30 transition-colors disabled:opacity-50"
                            title="Share combined group image"
                          >
                            <Share2 size={14} />
                          </button>
                        </div>
                      </div>

                      {/* Group Entries Shown One After One */}
                      <div className="divide-y divide-slate-800/60">
                        {group.items.map((item, rIdx) => (
                          <div
                            key={item.id}
                            data-row-id={item.id}
                            className={cn(
                              "flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-2.5 transition-colors text-xs",
                              highlightedRowId === item.id
                                ? "bg-emerald-500/20 ring-1 ring-inset ring-emerald-400/60"
                                : "hover:bg-slate-800/35"
                            )}
                          >
                            <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                              <span className="w-6 h-6 rounded-md bg-slate-800 border border-slate-700/70 flex items-center justify-center text-[11px] font-mono font-bold text-slate-300 shrink-0">
                                {rIdx + 1}
                              </span>

                              {/* Sequential Other Fields */}
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0 flex-1">
                                {displayFields.map((field, fIdx) => {
                                  const raw = item.rowValues?.[field.id] ?? "";
                                  const suffix =
                                    field.hasSuffixList && item.rowValues?.[`${field.id}__suffix`]
                                      ? ` ${item.rowValues[`${field.id}__suffix`]}`
                                      : "";
                                  const isPrice = isPriceLayer(field);
                                  return (
                                    <React.Fragment key={field.id}>
                                      {fIdx > 0 && (
                                        <span className="text-slate-600 hidden sm:inline">•</span>
                                      )}
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold shrink-0">
                                          {field.name}:
                                        </span>
                                        <span
                                          className={cn(
                                            "truncate max-w-[240px]",
                                            raw ? "text-slate-100 font-medium" : "text-slate-600 italic",
                                            isPrice && "font-mono text-amber-300"
                                          )}
                                        >
                                          {raw ? `${raw}${suffix}` : "empty"}
                                        </span>
                                      </div>
                                    </React.Fragment>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Individual Entry Actions */}
                            <div className="flex items-center gap-1 shrink-0 ml-auto">
                              <button
                                onClick={() => setPreviewSingleItemId(item.id)}
                                className="hidden sm:inline-flex p-1.5 rounded-lg bg-violet-600/15 hover:bg-violet-600/30 text-violet-400 transition-colors"
                                title="Preview & choose image to print for this record"
                              >
                                <Eye size={13} />
                              </button>
                              <button
                                onClick={() => handleRowCardAction(item, rIdx, "copy")}
                                disabled={processingRowId === item.id}
                                className="p-1.5 rounded-lg bg-cyan-600/15 hover:bg-cyan-600/30 text-cyan-400 transition-colors disabled:opacity-40"
                                title="Copy card image to clipboard"
                              >
                                {processingRowId === item.id && processingRowAction === "copy" ? (
                                  <RefreshCw size={13} className="animate-spin" />
                                ) : (
                                  <Copy size={13} />
                                )}
                              </button>
                              <button
                                onClick={() => handleRowCardAction(item, rIdx, "share")}
                                disabled={processingRowId === item.id}
                                className="p-1.5 rounded-lg bg-indigo-600/15 hover:bg-indigo-600/30 text-indigo-400 transition-colors disabled:opacity-40"
                                title="Share card image"
                              >
                                {processingRowId === item.id && processingRowAction === "share" ? (
                                  <RefreshCw size={13} className="animate-spin" />
                                ) : (
                                  <Share2 size={13} />
                                )}
                              </button>
                              <button
                                type="button"
                                data-row-kebab-trigger="true"
                                onClick={e => toggleRowKebabMenu(e, item, rIdx)}
                                className={cn(
                                  "p-1.5 rounded-lg transition-colors",
                                  openRowMenu?.item.id === item.id
                                    ? "bg-slate-700 text-white"
                                    : "bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white"
                                )}
                                title="More actions (Load, Download, Edit, Delete)"
                                aria-expanded={openRowMenu?.item.id === item.id}
                                aria-haspopup="menu"
                              >
                                <MoreVertical size={13} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-20 bg-slate-950/95 backdrop-blur-sm border-b border-slate-800 text-slate-400 select-none shadow-sm">
                <tr>
                  <th className="w-10 px-2.5 py-3 text-center border-r border-slate-800/60">
                    <input
                      type="checkbox"
                      checked={paginatedItems.length > 0 && paginatedItems.every(i => selectedIds.has(i.id))}
                      onChange={toggleSelectAll}
                      className="rounded bg-slate-900 border-slate-700 text-blue-600 focus:ring-0 cursor-pointer"
                      title="Select all rows on this page"
                    />
                  </th>
                  <th className="w-12 px-2 py-3 text-center font-semibold text-slate-500 border-r border-slate-800/60">
                    #
                  </th>
                  {activeLayers.map(layer => {
                    const isPrice = isPriceLayer(layer);
                    const stat = priceTotals[layer.id];
                    return (
                      <th
                        key={layer.id}
                        className={cn(
                          "min-w-[160px] max-w-[260px] px-3 py-2.5 font-semibold border-r border-slate-800/60",
                          isPrice && "bg-amber-500/[0.03]"
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-slate-200 truncate font-bold" title={layer.name}>
                            {layer.name || "Untitled Field"}
                          </span>
                          <span
                            className={cn(
                              "text-[10px] px-1.5 py-0.2 rounded font-mono uppercase font-bold shrink-0",
                              isPrice
                                ? "bg-amber-500/20 text-amber-300"
                                : layer.type === "date"
                                ? "bg-purple-500/20 text-purple-300"
                                : layer.type === "list"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-slate-800 text-slate-400"
                            )}
                          >
                            {isPrice ? "Price" : layer.type || "text"}
                          </span>
                        </div>
                        {stat && (
                          <div className="text-[10px] text-amber-300 font-mono mt-0.5">
                            Total: {formatPriceNumber(stat.total)}
                          </div>
                        )}
                      </th>
                    );
                  })}
                  <th className="w-28 min-w-[106px] sm:w-36 sm:min-w-[140px] px-2 sm:px-3 py-2.5 sm:py-3 text-center font-semibold text-slate-300">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-800/60">
                {paginatedItems.map((item, idx) => {
                  const globalIdx = pageStartIdx + idx;
                  const isSelected = selectedIds.has(item.id);
                  const isProcessing = processingRowId === item.id;
                  return (
                    <tr
                      key={item.id}
                      data-row-id={item.id}
                      className={cn(
                        "transition-colors group",
                        highlightedRowId === item.id
                          ? "bg-emerald-500/20 ring-1 ring-inset ring-emerald-400/60"
                          : isSelected
                          ? "bg-blue-600/10"
                          : "hover:bg-slate-800/40"
                      )}
                    >
                      <td className="px-2.5 py-2 text-center border-r border-slate-800/60">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectRow(item.id)}
                          className="rounded bg-slate-900 border-slate-700 text-blue-600 focus:ring-0 cursor-pointer"
                        />
                      </td>
                      <td className="px-2 py-2 text-center text-slate-500 font-mono text-[11px] border-r border-slate-800/60">
                        {globalIdx + 1}
                      </td>
                      {activeLayers.map(layer => {
                        const val = item.rowValues?.[layer.id] ?? "";
                        const isCurrentlyEditing =
                          editingCell?.itemId === item.id && editingCell?.layerId === layer.id;
                        const isPrice = isPriceLayer(layer);

                        return (
                          <td
                            key={layer.id}
                            className="px-2 py-1.5 border-r border-slate-800/60 align-top"
                          >
                            {isCurrentlyEditing ? (
                              <input
                                type={layer.type === "date" ? "date" : "text"}
                                autoFocus
                                value={editingCell.value}
                                onChange={e =>
                                  setEditingCell({ ...editingCell, value: e.target.value })
                                }
                                onBlur={() =>
                                  commitInlineCellEdit(item, layer.id, editingCell.value)
                                }
                                onKeyDown={e => {
                                  if (e.key === "Enter") {
                                    commitInlineCellEdit(item, layer.id, editingCell.value);
                                  } else if (e.key === "Escape") {
                                    setEditingCell(null);
                                  }
                                }}
                                className="w-full bg-slate-950 border border-blue-500 rounded px-2 py-1 text-xs text-white outline-none"
                              />
                            ) : (
                              <div
                                onClick={() =>
                                  setEditingCell({ itemId: item.id, layerId: layer.id, value: val })
                                }
                                title="Click to quick-edit"
                                className={cn(
                                  "min-h-[26px] px-2 py-1 rounded cursor-text hover:bg-slate-800/80 transition-colors break-words",
                                  val ? "text-slate-200" : "text-slate-600 italic",
                                  isPrice && "font-mono"
                                )}
                              >
                                {val || "empty"}
                              </div>
                            )}

                            {layer.hasSuffixList && layer.suffixList && layer.suffixList.length > 0 && (
                              <div className="mt-1 flex items-center gap-1 text-[10px]">
                                <span className="text-slate-500">Suffix:</span>
                                <select
                                  value={
                                    item.rowValues?.[`${layer.id}__suffix`] ||
                                    layer.selectedSuffix ||
                                    layer.suffixList[0]
                                  }
                                  onChange={e =>
                                    handleInlineSuffixChange(item, layer.id, e.target.value)
                                  }
                                  className="bg-slate-950 border border-slate-800 rounded px-1 py-0.5 text-slate-300 text-[10px] outline-none"
                                >
                                  {layer.suffixList.map((s, si) => (
                                    <option key={si} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </td>
                        );
                      })}

                      {/* Row Actions */}
                      <td className="px-2 py-1.5 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => setPreviewSingleItemId(item.id)}
                            className="hidden sm:inline-flex p-1.5 rounded-lg bg-violet-600/15 hover:bg-violet-600/30 text-violet-400 transition-colors"
                            title="Preview & choose image to print"
                          >
                            <Eye size={14} />
                          </button>

                          <button
                            onClick={() => handleRowCardAction(item, globalIdx, "copy")}
                            disabled={isProcessing}
                            className="p-1.5 rounded-lg bg-cyan-600/15 hover:bg-cyan-600/30 text-cyan-400 transition-colors disabled:opacity-40"
                            title="Copy card image to clipboard"
                          >
                            {isProcessing && processingRowAction === "copy" ? (
                              <RefreshCw size={14} className="animate-spin" />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>

                          <button
                            onClick={() => handleRowCardAction(item, globalIdx, "share")}
                            disabled={isProcessing}
                            className="p-1.5 rounded-lg bg-indigo-600/15 hover:bg-indigo-600/30 text-indigo-400 transition-colors disabled:opacity-40"
                            title="Share card image"
                          >
                            {isProcessing && processingRowAction === "share" ? (
                              <RefreshCw size={14} className="animate-spin" />
                            ) : (
                              <Share2 size={14} />
                            )}
                          </button>

                          <button
                            type="button"
                            data-row-kebab-trigger="true"
                            onClick={e => toggleRowKebabMenu(e, item, globalIdx)}
                            className={cn(
                              "p-1.5 rounded-lg transition-colors",
                              openRowMenu?.item.id === item.id
                                ? "bg-slate-700 text-white"
                                : "bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white"
                            )}
                            title="More actions (Load into Card Editor, Download, Edit, Delete)"
                            aria-expanded={openRowMenu?.item.id === item.id}
                            aria-haspopup="menu"
                          >
                            {isProcessing && processingRowAction === "download" ? (
                              <RefreshCw size={14} className="animate-spin text-blue-400" />
                            ) : (
                              <MoreVertical size={14} />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredItems.length === 0 && (
                  <tr>
                    <td colSpan={activeLayers.length + 3} className="px-4 py-12 text-center text-xs text-slate-400">
                      <div className="flex flex-col items-center justify-center gap-2.5">
                        <span>
                          {isDateFiltered && totalRecordCount > displayRecordCount
                            ? `No matching records in ${activeFilterMeta.fullLabel}.`
                            : "No records match your search."}
                        </span>
                        {isDateFiltered && totalRecordCount > displayRecordCount && (
                          <button
                            type="button"
                            onClick={() => applyDateFilterSelection("all")}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 font-semibold transition-colors"
                          >
                            <Database size={12} />
                            <span>Load All {totalRecordCount} Records to Search</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
              {priceTotalEntries.length > 0 && filteredItems.length > 0 && (
                <tfoot className="sticky bottom-0 z-10 bg-slate-950/95 backdrop-blur-sm border-t-2 border-amber-500/30 text-xs shadow-sm">
                  <tr>
                    <td colSpan={2} className="px-2.5 py-2.5 font-bold text-amber-300 border-r border-slate-800/60 uppercase tracking-wider text-[11px] text-center">
                      Total
                    </td>
                    {activeLayers.map(layer => {
                      const stat = priceTotals[layer.id];
                      const selTotal = selectedPriceTotals[layer.id];
                      return (
                        <td
                          key={layer.id}
                          className={cn(
                            "px-3 py-2.5 border-r border-slate-800/60 font-mono",
                            stat ? "bg-amber-500/[0.06] text-amber-300 font-bold" : "text-slate-600"
                          )}
                        >
                          {stat ? (
                            <div className="flex flex-col">
                              <span>{formatPriceNumber(stat.total)}</span>
                              {selectedIds.size > 0 && selTotal !== undefined && (
                                <span className="text-[10px] text-emerald-300 font-normal">
                                  Selected: {formatPriceNumber(selTotal)}
                                </span>
                              )}
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2.5 text-center text-[11px] text-slate-400">
                      {displayRecordCount} {displayRecordCount === 1 ? "row" : "rows"}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          )}
        </div>

        {/* Pagination Bar */}
        {!isLoading && activeTotalForPaging > 0 && (
          <div className="px-3 sm:px-6 py-2 border-t border-slate-800/90 bg-slate-900/95 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 shrink-0">
            <div className="flex items-center gap-2 sm:gap-3">
              <span className="text-[11px] sm:text-xs text-slate-400 font-mono">
                {groupByLayerId ? "Groups" : "Rows"}{" "}
                <strong className="text-slate-100">
                  {pageStartIdx + 1}–{pageEndIdx}
                </strong>{" "}
                of <strong className="text-slate-100">{activeTotalForPaging}</strong>
              </span>

              <div className="flex items-center gap-1.5">
                <label htmlFor="data-list-page-size" className="text-[11px] text-slate-500 hidden sm:inline">
                  Per page:
                </label>
                <select
                  id="data-list-page-size"
                  value={pageSize}
                  onChange={e => handlePageSizeChange(Number(e.target.value))}
                  aria-label="Rows per page"
                  className="bg-slate-950 border border-slate-700/80 hover:border-slate-600 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-200 outline-none focus:border-blue-500 cursor-pointer"
                >
                  <option value={10}>10 / page</option>
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                  <option value={100}>100 / page</option>
                  <option value={0}>All ({activeTotalForPaging})</option>
                </select>
              </div>

              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-[11px] text-blue-400 hover:text-blue-300 underline"
                >
                  Clear {selectedIds.size} selected
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 ml-auto">
              {!isLatestRecordOnCurrentPage && latestRecordId && totalPages > 1 && (
                <button
                  type="button"
                  onClick={() => goToPage("latest")}
                  disabled={isLoading}
                  title="Jump to the page containing the latest record"
                  className="inline-flex items-center gap-1 px-2 h-7 mr-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/35 text-emerald-300 text-[11px] font-semibold transition-colors disabled:opacity-40"
                >
                  <span>Latest</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => goToPage(1)}
                disabled={safeCurrentPage <= 1 || isLoading}
                title="First page"
                aria-label="First page"
                className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-slate-300 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronsLeft size={14} />
              </button>
              <button
                type="button"
                onClick={() => goToPage(safeCurrentPage - 1)}
                disabled={safeCurrentPage <= 1 || isLoading}
                title="Previous page"
                aria-label="Previous page"
                className="inline-flex items-center justify-center gap-1 px-2 sm:px-2.5 h-7 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-slate-200 text-[11px] font-medium disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft size={14} />
                <span className="hidden sm:inline">Prev</span>
              </button>

              <div className="hidden sm:flex items-center gap-1 px-0.5">
                {visiblePageNumbers.map((p, idx) =>
                  p === "..." ? (
                    <span key={`ellipsis-${idx}`} className="px-1.5 text-slate-500 select-none">
                      …
                    </span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      onClick={() => goToPage(p)}
                      aria-current={p === safeCurrentPage ? "page" : undefined}
                      className={cn(
                        "min-w-[28px] h-7 px-2 rounded-lg text-[11px] font-mono font-semibold border transition-colors",
                        p === safeCurrentPage
                          ? "bg-blue-600 border-blue-500 text-white shadow-sm"
                          : "bg-slate-800/60 hover:bg-slate-700 border-slate-700/70 text-slate-300"
                      )}
                    >
                      {p}
                    </button>
                  )
                )}
              </div>

              <span className="sm:hidden text-[11px] font-mono text-slate-300 px-2">
                {safeCurrentPage} / {totalPages}
              </span>

              <button
                type="button"
                onClick={() => goToPage(safeCurrentPage + 1)}
                disabled={safeCurrentPage >= totalPages || isLoading}
                title="Next page"
                aria-label="Next page"
                className="inline-flex items-center justify-center gap-1 px-2 sm:px-2.5 h-7 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-slate-200 text-[11px] font-medium disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <span className="hidden sm:inline">Next</span>
                <ChevronRight size={14} />
              </button>
              <button
                type="button"
                onClick={() => goToPage(totalPages)}
                disabled={safeCurrentPage >= totalPages || isLoading}
                title="Last page"
                aria-label="Last page"
                className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-slate-300 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronsRight size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Footer Info */}
        <div className="px-4 sm:px-6 py-2.5 border-t border-slate-800 bg-slate-950 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Showing{" "}
              <strong className="text-slate-200">
                {displayRecordCount > 0 ? (isServerPaged ? items.length : paginatedItems.length) : 0}
              </strong>{" "}
              of{" "}
              <strong className="text-slate-200">
                {isDateFiltered && totalRecordCount > displayRecordCount
                  ? `${displayRecordCount} (${activeFilterMeta.shortLabel}) / ${totalRecordCount} total`
                  : displayRecordCount}
              </strong>{" "}
              {liveApiSourceItems !== null ? "live API records" : "database records"}
            </span>
            {priceTotalEntries.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {priceTotalEntries.map(pt => {
                  const selTotal = selectedPriceTotals[pt.layerId];
                  return (
                    <span
                      key={pt.layerId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono font-bold text-[11px]"
                    >
                      <Coins size={11} className="shrink-0" />
                      <span>
                        Total{priceTotalEntries.length > 1 ? ` (${pt.label})` : ""}: {formatPriceNumber(pt.total)}
                        {selectedIds.size > 0 && selTotal !== undefined
                          ? ` • Selected: ${formatPriceNumber(selTotal)}`
                          : ""}
                      </span>
                    </span>
                  );
                })}
              </div>
            )}
            <span className="hidden md:inline text-slate-600">•</span>
            <span className="hidden md:inline text-slate-500">
              Tip: Click any cell to quick-edit, or click the green check icon to load a row directly onto the canvas.
            </span>
          </div>
          <button
            onClick={() => fetchProjectDataList()}
            className="flex items-center gap-1 text-slate-400 hover:text-white transition-colors"
            title={liveApiSourceItems !== null ? "Fetch fresh data from API" : "Refresh from database"}
          >
            <RefreshCw size={12} className={isLoading ? "animate-spin" : ""} />
            <span>{liveApiSourceItems !== null ? "Refresh API" : "Sync"}</span>
          </button>
        </div>

        {/* SUB-MODAL 1: ADD / EDIT RECORD MODAL */}
        {editingItem && (
          <div className="fixed inset-0 z-[170] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4">
            <form
              onSubmit={handleSaveEntry}
              className="bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl max-w-xl w-full max-h-[88vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/60">
                <div className="flex items-center gap-2 text-white font-bold text-sm sm:text-base">
                  {editingItem.mode === "add" ? (
                    <Plus size={18} className="text-blue-400" />
                  ) : (
                    <Edit2 size={16} className="text-amber-400" />
                  )}
                  <span>{editingItem.mode === "add" ? "Add New Record" : "Edit Record"}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="p-1 text-slate-400 hover:text-white rounded"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                <div className="space-y-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Project Fields
                  </p>
                  {activeLayers.map(layer => {
                    const val = editingItem.rowValues[layer.id] ?? "";
                    const isPrice = isPriceLayer(layer);
                    const isAutoNumberLabel = layer.isNumberLabel && layer.linkedNumberId;
                    return (
                      <div key={layer.id} className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-medium text-slate-300">
                            {layer.name || "Untitled Field"}
                          </label>
                          <span className="text-[10px] font-mono text-slate-500 uppercase">
                            {isPrice ? "Price / Number" : isAutoNumberLabel ? "Auto Words" : layer.type || "text"}
                          </span>
                        </div>

                        {layer.type === "date" ? (
                          <input
                            type="date"
                            value={val}
                            onChange={e =>
                              setEditingItem({
                                ...editingItem,
                                rowValues: updateValueWithLinks(editingItem.rowValues, layer.id, e.target.value),
                              })
                            }
                            className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3 py-2 text-xs text-white font-mono outline-none"
                          />
                        ) : layer.type === "list" && layer.options && layer.options.length > 0 ? (
                          <select
                            value={val}
                            onChange={e =>
                              setEditingItem({
                                ...editingItem,
                                rowValues: updateValueWithLinks(editingItem.rowValues, layer.id, e.target.value),
                              })
                            }
                            className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3 py-2 text-xs text-white outline-none"
                          >
                            <option value="">(Select Option)</option>
                            {layer.options.map((opt, oi) => (
                              <option key={oi} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            inputMode={isPrice ? "decimal" : undefined}
                            value={val}
                            onChange={e =>
                              setEditingItem({
                                ...editingItem,
                                rowValues: updateValueWithLinks(editingItem.rowValues, layer.id, e.target.value),
                              })
                            }
                            placeholder={
                              isAutoNumberLabel
                                ? "Auto-calculated when number changes (or type override)"
                                : `Enter ${layer.name}...`
                            }
                            className={cn(
                              "w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl px-3 py-2 text-xs sm:text-sm text-white outline-none",
                              isPrice && "font-mono"
                            )}
                          />
                        )}

                        {layer.hasSuffixList && layer.suffixList && layer.suffixList.length > 0 && (
                          <div className="flex items-center gap-2 pt-0.5">
                            <span className="text-[11px] text-slate-500">Suffix:</span>
                            <select
                              value={
                                editingItem.rowValues[`${layer.id}__suffix`] ||
                                layer.selectedSuffix ||
                                layer.suffixList[0]
                              }
                              onChange={e =>
                                setEditingItem({
                                  ...editingItem,
                                  rowValues: {
                                    ...editingItem.rowValues,
                                    [`${layer.id}__suffix`]: e.target.value,
                                  },
                                })
                              }
                              className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-300 outline-none"
                            >
                              {layer.suffixList.map((s, si) => (
                                <option key={si} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 px-4 sm:px-5 py-3.5 border-t border-slate-800 bg-slate-950">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  disabled={isSaving}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveEntry(undefined, { copyAfterSave: true })}
                  disabled={isSaving}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold shadow disabled:opacity-50 transition-colors"
                >
                  {savingAction === "save_copy" ? (
                    <RefreshCw size={14} className="animate-spin" />
                  ) : (
                    <Copy size={14} />
                  )}
                  <span>{editingItem.mode === "add" ? "Save & Copy" : "Update & Copy"}</span>
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow disabled:opacity-50 transition-colors"
                >
                  {savingAction === "save" ? (
                    <RefreshCw size={14} className="animate-spin" />
                  ) : (
                    <Save size={14} />
                  )}
                  <span>{editingItem.mode === "add" ? "Save Record" : "Update Record"}</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* SUB-MODAL 2A: LOAD JSON DATA FROM API (FRONTEND FETCH) */}
        {showApiImportModal && (
          <div className="fixed inset-0 z-[175] flex items-center justify-center bg-black/85 backdrop-blur-md p-2 sm:p-4">
            <form
              onSubmit={handleFetchApiData}
              className="bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/70">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-sky-600/20 border border-sky-500/30 flex items-center justify-center text-sky-400">
                    <Globe size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white">
                      Load Data from API (JSON)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Calls the API directly from your browser, then lets you map JSON fields to project fields
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowApiImportModal(false)}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
                {/* Method & URL */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    API Endpoint URL <span className="text-rose-400">*</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={apiMethod}
                      onChange={e => setApiMethod(e.target.value as "GET" | "POST")}
                      className="bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl px-3 py-2.5 text-xs font-bold text-sky-300 outline-none shrink-0"
                    >
                      <option value="GET">GET</option>
                      <option value="POST">POST</option>
                    </select>
                    <input
                      type="text"
                      value={apiUrl}
                      onChange={e => setApiUrl(e.target.value)}
                      placeholder="https://api.example.com/donations"
                      className="flex-1 bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 outline-none font-mono"
                      autoFocus
                    />
                  </div>
                </div>

                {/* Optional Login First to Obtain Auth Cookie */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-3">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <div className="flex items-center gap-2">
                      <Lock size={14} className="text-amber-400 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-slate-200">
                          Login First &amp; Use Returned Cookie
                        </div>
                        <div className="text-[10px] text-slate-400">
                          POSTs credentials to login URL, captures Set-Cookie (e.g. pothmedura_token), and sends it as Cookie header
                        </div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={apiLoginEnabled}
                      onChange={e => setApiLoginEnabled(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-0"
                    />
                  </label>

                  {apiLoginEnabled && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Login Endpoint URL (POST)
                        </label>
                        <input
                          type="text"
                          value={apiLoginUrl}
                          onChange={e => setApiLoginUrl(e.target.value)}
                          placeholder="https://galnewa.pothmadura.top/api/auth/login"
                          className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 outline-none font-mono"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Username
                          </label>
                          <input
                            type="text"
                            name="api-login-username"
                            autoComplete="username"
                            value={apiLoginUsername}
                            onChange={e => setApiLoginUsername(e.target.value)}
                            placeholder="Username"
                            className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Password
                            </label>
                            {apiLoginPassword ? (
                              <span className="text-[10px] text-sky-400/90 font-medium">
                                Will encrypt &amp; save to DB
                              </span>
                            ) : apiHasSavedPassword && !apiClearPasswordRequested ? (
                              <span className="inline-flex items-center gap-1.5 text-[10px] text-emerald-400/90 font-medium">
                                <span>Encrypted in DB</span>
                                <button
                                  type="button"
                                  onClick={() => setApiClearPasswordRequested(true)}
                                  className="text-slate-400 hover:text-rose-400 underline"
                                >
                                  Clear
                                </button>
                              </span>
                            ) : apiClearPasswordRequested ? (
                              <span className="inline-flex items-center gap-1.5 text-[10px] text-amber-400 font-medium">
                                <span>Will remove saved password</span>
                                <button
                                  type="button"
                                  onClick={() => setApiClearPasswordRequested(false)}
                                  className="text-sky-400 hover:text-sky-300 underline"
                                >
                                  Undo
                                </button>
                              </span>
                            ) : null}
                          </div>
                          <input
                            type="password"
                            name="api-login-password"
                            autoComplete="current-password"
                            value={apiLoginPassword}
                            onChange={e => {
                              const nextPwd = e.target.value;
                              setApiLoginPassword(nextPwd);
                              if (nextPwd) setApiClearPasswordRequested(false);
                            }}
                            placeholder={
                              apiHasSavedPassword && !apiClearPasswordRequested
                                ? "•••••••• (Encrypted in DB)"
                                : "Password"
                            }
                            className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 outline-none"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={handleApiLoginOnly}
                          disabled={isLoggingInApi || !apiLoginUrl.trim()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 text-[11px] font-semibold transition-colors disabled:opacity-40"
                        >
                          {isLoggingInApi ? (
                            <RefreshCw size={12} className="animate-spin" />
                          ) : (
                            <Lock size={12} />
                          )}
                          <span>{isLoggingInApi ? "Logging in..." : "Login & Capture Cookie"}</span>
                        </button>
                        {apiLoginStatus && (
                          <span className="text-[11px] text-emerald-400 font-medium">
                            {apiLoginStatus}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Optional JSON Array Path */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      JSON Array Path (Optional)
                    </label>
                    <span className="text-[10px] text-slate-500">
                      Leave blank for auto-detect (root array, data, items, rows, results)
                    </span>
                  </div>
                  <input
                    type="text"
                    value={apiDataPath}
                    onChange={e => setApiDataPath(e.target.value)}
                    placeholder="e.g. data.items or results"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none font-mono"
                  />
                </div>

                {/* Optional Request Headers */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Request Headers (Optional)
                    </label>
                    <button
                      type="button"
                      onClick={() => setApiHeaders(prev => [...prev, { key: "", value: "" }])}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 text-[11px] font-medium transition-colors"
                    >
                      <Plus size={12} />
                      <span>Add Header</span>
                    </button>
                  </div>
                  {apiHeaders.length > 0 && (
                    <div className="space-y-2 bg-slate-950/60 border border-slate-800 rounded-xl p-2.5">
                      {apiHeaders.map((hdr, idx) => {
                        const isEncryptedStored = Boolean(hdr.isSecret && !hdr.value);
                        return (
                          <div key={idx} className="flex items-center gap-2">
                            <input
                              type="text"
                              value={hdr.key}
                              onChange={e =>
                                setApiHeaders(prev =>
                                  prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item))
                                )
                              }
                              placeholder="Header name (e.g. Authorization)"
                              className="w-2/5 bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-mono outline-none"
                            />
                            <div className="relative flex-1 flex items-center">
                              {isEncryptedStored && (
                                <Lock
                                  size={11}
                                  className="absolute left-2.5 text-emerald-400 pointer-events-none"
                                  title="Encrypted in DB"
                                />
                              )}
                              <input
                                type="text"
                                value={hdr.value}
                                onChange={e =>
                                  setApiHeaders(prev =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, value: e.target.value, isSecret: false, preview: undefined }
                                        : item
                                    )
                                  )
                                }
                                placeholder={
                                  isEncryptedStored
                                    ? `Encrypted in DB (${hdr.preview || "saved"})`
                                    : "Header value (e.g. Bearer token)"
                                }
                                className={cn(
                                  "w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-lg py-1.5 text-xs text-slate-200 font-mono outline-none pr-2.5",
                                  isEncryptedStored ? "pl-7 placeholder-emerald-400/75 border-emerald-500/30" : "pl-2.5"
                                )}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => setApiHeaders(prev => prev.filter((_, i) => i !== idx))}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                              title="Remove header"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Optional POST JSON Body */}
                {apiMethod === "POST" && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      POST Request JSON Body (Optional)
                    </label>
                    <textarea
                      rows={3}
                      value={apiBody}
                      onChange={e => setApiBody(e.target.value)}
                      placeholder='{"month": "11"}'
                      className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl px-3.5 py-2 text-xs text-slate-200 placeholder-slate-500 outline-none font-mono"
                    />
                  </div>
                )}

                {/* Date Year Option */}
                <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-950/70 border border-slate-800 cursor-pointer hover:border-slate-700 transition-colors">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Calendar size={14} className="text-purple-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-200">
                        Use current year for date fields
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Replaces the API date year with {new Date().getFullYear()} while keeping the month and day
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={apiUseCurrentYear}
                    onChange={e => setApiUseCurrentYear(e.target.checked)}
                    className="rounded bg-slate-900 border-slate-700 text-purple-500 focus:ring-0 w-4 h-4 shrink-0"
                  />
                </label>

                {apiFetchError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs leading-relaxed space-y-2.5">
                    <div>{apiFetchError}</div>
                    <div className="flex flex-wrap items-center gap-2">
                      {apiFetchCanRetryProxy && (
                        <button
                          type="button"
                          disabled={isFetchingApi}
                          onClick={() => handleFetchApiData(undefined, true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold shadow transition-colors disabled:opacity-50"
                        >
                          <RefreshCw size={12} className={isFetchingApi ? "animate-spin" : ""} />
                          <span>Retry via Server Proxy (Bypass CORS)</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isFetchingApi}
                        onClick={() => openApiReauthPrompt("setup", apiFetchError)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold shadow transition-colors disabled:opacity-50"
                      >
                        <Lock size={12} />
                        <span>Login &amp; Get Cookie</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-800 bg-slate-950">
                <button
                  type="button"
                  onClick={() => setShowApiImportModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  Cancel
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isFetchingApi || !apiUrl.trim()}
                    onClick={handleSaveApiConfigOnly}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold disabled:opacity-40 transition-colors"
                    title="Save API endpoint, login details & headers to project database so any browser can use them"
                  >
                    <Save size={13} />
                    <span>Save Settings</span>
                  </button>
                  <button
                    type="submit"
                    disabled={isFetchingApi || !apiUrl.trim()}
                    className="flex items-center gap-2 px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow-lg disabled:opacity-40 transition-all"
                  >
                    {isFetchingApi ? (
                      <>
                        <RefreshCw size={14} className="animate-spin" />
                        <span>Calling API...</span>
                      </>
                    ) : (
                      <>
                        <Globe size={14} />
                        <span>Fetch Data &amp; Map Fields</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* SUB-MODAL 2B: PROMPT USERNAME & PASSWORD TO GET AUTH COOKIE ON API FAILURE */}
        {showApiReauthPrompt && (
          <div className="fixed inset-0 z-[185] flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-4">
            <form
              onSubmit={handleSubmitApiReauth}
              className="bg-slate-900 border border-amber-500/40 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-150"
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/80">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                    <Lock size={17} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      API Login Required
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Sign in to capture a fresh cookie and reload API data
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowApiReauthPrompt(false)}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                >
                  <X size={17} />
                </button>
              </div>

              <div className="p-4 sm:p-5 space-y-3.5 text-xs">
                {apiReauthReason && (
                  <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 text-[11px] leading-relaxed break-words">
                    <strong className="text-rose-300">Failed to load API data:</strong>{" "}
                    {apiReauthReason}
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Login URL (POST) <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={apiReauthLoginUrl}
                    onChange={e => setApiReauthLoginUrl(e.target.value)}
                    placeholder="https://galnewa.pothmadura.top/api/auth/login"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Username <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    name="api-reauth-username"
                    autoComplete="username"
                    value={apiReauthUsername}
                    onChange={e => setApiReauthUsername(e.target.value)}
                    placeholder="Enter username"
                    autoFocus={!apiReauthUsername}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Password{" "}
                      {!(apiHasSavedPassword && !apiClearPasswordRequested) && (
                        <span className="text-rose-400">*</span>
                      )}
                    </label>
                    {apiHasSavedPassword && !apiClearPasswordRequested && !apiReauthPassword && (
                      <span className="text-[10px] text-emerald-400/90 font-medium">
                        Encrypted in DB
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    name="api-reauth-password"
                    autoComplete="current-password"
                    value={apiReauthPassword}
                    onChange={e => setApiReauthPassword(e.target.value)}
                    placeholder={
                      apiHasSavedPassword && !apiClearPasswordRequested
                        ? "Leave blank to use encrypted DB password, or enter new"
                        : "Enter password"
                    }
                    autoFocus={Boolean(apiReauthUsername)}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none"
                  />
                </div>

                {apiReauthError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] leading-relaxed">
                    {apiReauthError}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-800 bg-slate-950">
                <button
                  type="button"
                  onClick={() => setShowApiReauthPrompt(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isReauthingApi ||
                    !apiReauthLoginUrl.trim() ||
                    !apiReauthUsername.trim() ||
                    (!apiReauthPassword && !(apiHasSavedPassword && !apiClearPasswordRequested))
                  }
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-lg disabled:opacity-40 transition-all"
                >
                  {isReauthingApi ? (
                    <>
                      <RefreshCw size={13} className="animate-spin" />
                      <span>Logging in...</span>
                    </>
                  ) : (
                    <>
                      <Lock size={13} />
                      <span>Login, Get Cookie &amp; Retry</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* SUB-MODAL 2: IMPORT JSON / CSV / API WITH FIELD MATCHING WIZARD */}
        {showImportWizard && importFileInfo && (
          <div className="fixed inset-0 z-[175] flex items-center justify-center bg-black/85 backdrop-blur-md p-2 sm:p-4">
            <div className="bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
              {/* Wizard Header */}
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/70">
                <div className="flex items-center gap-3 min-w-0">
                  <div className={cn(
                    "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0",
                    importFileInfo.format === "api"
                      ? "bg-sky-600/20 border-sky-500/30 text-sky-400"
                      : "bg-emerald-600/20 border-emerald-500/30 text-emerald-400"
                  )}>
                    {importFileInfo.format === "api" ? <Globe size={18} /> : <ArrowLeftRight size={18} />}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm sm:text-base font-bold text-white">
                        {importFileInfo.format === "api"
                          ? "Map API JSON Fields with Project Fields"
                          : "Match Uploaded Fields with Project Fields"}
                      </h3>
                      <span className={cn(
                        "text-[10px] font-mono uppercase px-2 py-0.5 rounded border",
                        importFileInfo.format === "api"
                          ? "bg-sky-500/20 text-sky-300 border-sky-500/30"
                          : "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                      )}>
                        {importFileInfo.format === "api" ? "API JSON" : importFileInfo.format}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 truncate">
                      {importFileInfo.format === "api" ? "API:" : "File:"}{" "}
                      <span className="text-slate-200">{importFileInfo.fileName}</span> •{" "}
                      <strong className="text-emerald-300">{importFileInfo.records.length}</strong> records •{" "}
                      <strong className="text-blue-300">{importFileInfo.fields.length}</strong>{" "}
                      {importFileInfo.format === "api" ? "API fields found" : "uploaded fields found"}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setShowImportWizard(false);
                    setImportFileInfo(null);
                  }}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Wizard Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
                {/* Controls bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/60 border border-slate-800 rounded-xl p-3 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-300 font-medium">
                      Matched Fields:{" "}
                      <strong className="text-emerald-400">
                        {matchedCount} / {activeLayers.length}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setFieldMapping(computeAutoMapping(importFileInfo.fields));
                        setTagModeRows({});
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 font-medium transition-colors"
                    >
                      <Wand2 size={12} />
                      <span>Auto-Match</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const posMap: Record<string, string> = {};
                        activeLayers.forEach((l, i) => {
                          posMap[l.id] = importFileInfo.fields[i] || "";
                        });
                        setFieldMapping(posMap);
                        setTagModeRows({});
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 font-medium transition-colors"
                    >
                      Match by Order
                    </button>
                  </div>

                  {/* Import Mode (Files save to DB; API stays live & auto-loads on open) */}
                  {importFileInfo.format === "api" ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-500/10 border border-purple-500/30 text-purple-200 text-[11px] font-medium cursor-pointer hover:bg-purple-500/15 transition-colors">
                        <input
                          type="checkbox"
                          checked={apiUseCurrentYear}
                          onChange={e => setApiUseCurrentYear(e.target.checked)}
                          className="rounded bg-slate-900 border-slate-700 text-purple-500 focus:ring-0 w-3.5 h-3.5"
                        />
                        <span>Use current year for dates ({new Date().getFullYear()})</span>
                      </label>
                      <div className="flex items-center gap-1.5 text-sky-300 font-medium">
                        <Globe size={13} className="text-sky-400 shrink-0" />
                        <span>Live Mode: Auto-loads from API on open (no DB save)</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <span className="text-slate-400 font-medium">Save Mode:</span>
                      <label className="flex items-center gap-1.5 cursor-pointer text-slate-200">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === "append"}
                          onChange={() => setImportMode("append")}
                          className="text-blue-600 focus:ring-0"
                        />
                        <span>Append to List</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer text-amber-300">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === "replace"}
                          onChange={() => setImportMode("replace")}
                          className="text-amber-500 focus:ring-0"
                        />
                        <span>Replace Existing List</span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Tag mapping helper tip */}
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-500/10 border border-sky-500/20 text-[11px] text-sky-200/90">
                  <div className="flex items-center gap-2 min-w-0">
                    <Tags size={13} className="text-sky-400 shrink-0" />
                    <span>
                      Need multiple fields in one Project Field? Click{" "}
                      <strong className="text-white">Multi-Tag</strong> on any row and combine fields with{" "}
                      <code className="px-1 py-0.5 rounded bg-slate-950 text-amber-300 font-mono">
                        &lt;field1&gt; text &lt;field2&gt;
                      </code>{" "}
                      (e.g.{" "}
                      <code className="px-1 py-0.5 rounded bg-slate-950 text-emerald-300 font-mono">
                        &lt;town&gt; පදිංචි &lt;name&gt;
                      </code>
                      ).
                    </span>
                  </div>
                </div>

                {/* Field Mapping Table */}
                {(() => {
                  const availableFieldsSet = new Set<string>(importFileInfo.fields);
                  const insertTagForRow = (rowKey: string, fieldName: string) => {
                    const tagText = `<${fieldName}>`;
                    const inputEl = tagInputRefs.current[rowKey];
                    const currentVal = fieldMapping[rowKey] || "";
                    if (inputEl && typeof inputEl.selectionStart === "number") {
                      const start = inputEl.selectionStart;
                      const end = inputEl.selectionEnd ?? start;
                      const before = currentVal.slice(0, start);
                      const after = currentVal.slice(end);
                      const nextVal = `${before}${tagText}${after}`;
                      setFieldMapping(prev => ({ ...prev, [rowKey]: nextVal }));
                      requestAnimationFrame(() => {
                        inputEl.focus();
                        const nextPos = start + tagText.length;
                        inputEl.setSelectionRange(nextPos, nextPos);
                      });
                    } else {
                      const sep = currentVal && !/\s$/.test(currentVal) ? " " : "";
                      setFieldMapping(prev => ({ ...prev, [rowKey]: `${currentVal}${sep}${tagText}` }));
                    }
                  };

                  const enableTagModeForRow = (rowKey: string) => {
                    const currentVal = fieldMapping[rowKey] || "";
                    if (currentVal && availableFieldsSet.has(currentVal)) {
                      setFieldMapping(prev => ({ ...prev, [rowKey]: `<${currentVal}> ` }));
                    }
                    setTagModeRows(prev => ({ ...prev, [rowKey]: true }));
                    requestAnimationFrame(() => {
                      tagInputRefs.current[rowKey]?.focus();
                    });
                  };

                  const disableTagModeForRow = (rowKey: string) => {
                    const currentVal = fieldMapping[rowKey] || "";
                    const tags = extractTagNames(currentVal);
                    const unwrapped =
                      tags.length === 1 && availableFieldsSet.has(tags[0]) && currentVal.trim() === `<${tags[0]}>`
                        ? tags[0]
                        : availableFieldsSet.has(currentVal)
                        ? currentVal
                        : "";
                    setFieldMapping(prev => ({ ...prev, [rowKey]: unwrapped }));
                    setTagModeRows(prev => ({ ...prev, [rowKey]: false }));
                  };

                  const renderRowMappingControl = (rowKey: string, isRowName = false) => {
                    const currentVal = fieldMapping[rowKey] || "";
                    const isTagMode =
                      Boolean(tagModeRows[rowKey]) || isTagTemplateMapping(currentVal, importFileInfo.fields);

                    if (!isTagMode) {
                      return (
                        <div className="flex items-center gap-1.5">
                          {!isRowName && <ArrowRight size={13} className="text-slate-600 shrink-0" />}
                          <select
                            value={currentVal}
                            onChange={e =>
                              setFieldMapping(prev => ({ ...prev, [rowKey]: e.target.value }))
                            }
                            className={cn(
                              "flex-1 min-w-0 bg-slate-950 border rounded-lg px-2.5 py-1.5 text-xs outline-none transition-colors",
                              currentVal
                                ? isRowName
                                  ? "border-blue-500/60 text-slate-100"
                                  : "border-emerald-500/60 text-emerald-200"
                                : "border-slate-700 text-slate-400 focus:border-blue-500"
                            )}
                          >
                            <option value="">
                              {isRowName ? "-- Auto-generate from first field --" : "-- Skip / Do Not Import --"}
                            </option>
                            {importFileInfo.fields.map(f => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => enableTagModeForRow(rowKey)}
                            title="Combine multiple fields using <tag> template (e.g. <town> පදිංචි <name>)"
                            className="shrink-0 flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-sky-500/20 text-slate-300 hover:text-sky-300 border border-slate-700 hover:border-sky-500/40 text-[10px] font-semibold transition-colors"
                          >
                            <Tags size={11} />
                            <span>Multi-Tag</span>
                          </button>
                        </div>
                      );
                    }

                    const usedTagsSet = new Set(extractTagNames(currentVal));
                    const sampleExample =
                      importFileInfo.fields.length >= 2
                        ? `<${importFileInfo.fields[0]}> පදිංචි <${importFileInfo.fields[1]}>`
                        : `<${importFileInfo.fields[0] || "town"}> පදිංචි <name>`;

                    return (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          {!isRowName && <ArrowRight size={13} className="text-sky-400 shrink-0" />}
                          <input
                            ref={el => {
                              tagInputRefs.current[rowKey] = el;
                            }}
                            type="text"
                            value={currentVal}
                            onChange={e =>
                              setFieldMapping(prev => ({ ...prev, [rowKey]: e.target.value }))
                            }
                            placeholder={sampleExample}
                            className="flex-1 min-w-0 bg-slate-950 border border-sky-500/60 focus:border-sky-400 rounded-lg px-2.5 py-1.5 text-xs text-sky-100 placeholder:text-slate-600 outline-none font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => disableTagModeForRow(rowKey)}
                            title="Switch back to single field dropdown"
                            className="shrink-0 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[10px] font-semibold transition-colors"
                          >
                            Single
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1 max-h-20 overflow-y-auto pl-0.5">
                          <span className="text-[10px] text-slate-500 mr-0.5">Insert:</span>
                          {importFileInfo.fields.map(f => {
                            const isUsed = usedTagsSet.has(f);
                            return (
                              <button
                                key={f}
                                type="button"
                                onClick={() => insertTagForRow(rowKey, f)}
                                className={cn(
                                  "px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors",
                                  isUsed
                                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                                    : "bg-slate-900 hover:bg-sky-500/20 text-slate-300 hover:text-sky-200 border-slate-700 hover:border-sky-500/40"
                                )}
                              >
                                &lt;{f}&gt;
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  };

                  return (
                    <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-950/40">
                      <div className="grid grid-cols-12 gap-2 px-4 py-2.5 bg-slate-950 border-b border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <div className="col-span-3">Project Field</div>
                        <div className="col-span-5">
                          {importFileInfo.format === "api" ? "API Return Field (JSON / Tags)" : "Uploaded File Field / Tags"}
                        </div>
                        <div className="col-span-4">
                          {importFileInfo.format === "api" ? "Sample API Values" : "Sample Uploaded Values"}
                        </div>
                      </div>

                      <div className="divide-y divide-slate-800/70">
                        {/* Optional Record Name Mapping */}
                        <div className="grid grid-cols-12 gap-2 items-start px-4 py-2.5 bg-slate-900/40">
                          <div className="col-span-3 flex items-center gap-2 min-w-0 pt-1.5">
                            <span className="text-xs font-semibold text-slate-300 truncate">
                              Record Name (Optional)
                            </span>
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 font-mono shrink-0">
                              label
                            </span>
                          </div>
                          <div className="col-span-5">{renderRowMappingControl("__rowName", true)}</div>
                          <div className="col-span-4 text-[11px] text-slate-400 truncate font-mono pt-1.5">
                            {fieldMapping.__rowName
                              ? importFileInfo.records
                                  .slice(0, 2)
                                  .map(r => resolveMappedFieldValue(fieldMapping.__rowName, r, availableFieldsSet))
                                  .filter(Boolean)
                                  .join(" | ") || "(empty)"
                              : "(Auto)"}
                          </div>
                        </div>

                        {/* Project Layer Fields */}
                        {activeLayers.map(layer => {
                          const selectedUploaded = fieldMapping[layer.id] || "";
                          const isPrice = isPriceLayer(layer);
                          const sampleValues = selectedUploaded
                            ? importFileInfo.records
                                .slice(0, 2)
                                .map(r => {
                                  const rawVal = resolveMappedFieldValue(selectedUploaded, r, availableFieldsSet);
                                  return importFileInfo.format === "api" && apiUseCurrentYear && layer.type === "date" && rawVal
                                    ? applyCurrentYearToDateValue(rawVal)
                                    : rawVal;
                                })
                                .filter(v => v !== undefined && v !== "")
                                .join(" | ")
                            : "";

                          return (
                            <div
                              key={layer.id}
                              className={cn(
                                "grid grid-cols-12 gap-2 items-start px-4 py-2.5 transition-colors",
                                selectedUploaded ? "bg-emerald-500/[0.03]" : ""
                              )}
                            >
                              <div className="col-span-3 flex items-center justify-between gap-2 min-w-0 pr-2 pt-1.5">
                                <span className="text-xs font-bold text-white truncate" title={layer.name}>
                                  {layer.name || "Untitled Field"}
                                </span>
                                <span
                                  className={cn(
                                    "text-[10px] px-1.5 py-0.2 rounded font-mono uppercase shrink-0",
                                    isPrice
                                      ? "bg-amber-500/20 text-amber-300"
                                      : layer.type === "date"
                                      ? "bg-purple-500/20 text-purple-300"
                                      : "bg-slate-800 text-slate-400"
                                  )}
                                >
                                  {isPrice ? "number" : layer.type || "text"}
                                </span>
                              </div>

                              <div className="col-span-5">{renderRowMappingControl(layer.id, false)}</div>

                              <div className="col-span-4 text-[11px] text-slate-300 truncate font-mono pt-1.5" title={sampleValues}>
                                {selectedUploaded ? (
                                  sampleValues || <span className="text-slate-600 italic">(empty values)</span>
                                ) : layer.isNumberLabel ? (
                                  <span className="text-sky-400/80 italic">Auto-converted from number</span>
                                ) : (
                                  <span className="text-slate-600 italic">Not mapped</span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Sort Records By (Any Source Field, Asc/Desc) */}
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-4 py-3 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 flex items-center justify-center shrink-0 mt-0.5">
                        <ArrowUpDown size={14} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-100">
                            Sort Records By
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/80">
                            Optional • Any {importFileInfo.format === "api" ? "API" : "CSV / JSON"} field
                          </span>
                          {importSortField && !Object.values(fieldMapping).includes(importSortField) && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                              Unmapped field
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Choose any source column (even if not mapped to a layer) and sort order before importing.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={importSortField}
                        onChange={e => setImportSortField(e.target.value)}
                        aria-label="Sort records by source field"
                        className={cn(
                          "bg-slate-900 border rounded-lg px-2.5 py-1.5 text-xs outline-none transition-colors min-w-[190px] max-w-[240px]",
                          importSortField
                            ? "border-indigo-500/60 text-indigo-200 font-medium"
                            : "border-slate-700 text-slate-400 focus:border-indigo-500"
                        )}
                      >
                        <option value="">-- Original Order (No Sort) --</option>
                        {importFileInfo.fields.map(f => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>

                      <div className="inline-flex items-center rounded-lg bg-slate-900 border border-slate-700 p-0.5">
                        <button
                          type="button"
                          onClick={() => setImportSortDirection("asc")}
                          className={cn(
                            "flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors",
                            importSortDirection === "asc"
                              ? "bg-indigo-600 text-white shadow-sm"
                              : "text-slate-400 hover:text-slate-200"
                          )}
                          title="Sort ascending (A → Z, 0 → 9, oldest → newest)"
                        >
                          <ArrowUp size={12} />
                          <span>Ascending</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setImportSortDirection("desc")}
                          className={cn(
                            "flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors",
                            importSortDirection === "desc"
                              ? "bg-indigo-600 text-white shadow-sm"
                              : "text-slate-400 hover:text-slate-200"
                          )}
                          title="Sort descending (Z → A, 9 → 0, newest → oldest)"
                        >
                          <ArrowDown size={12} />
                          <span>Descending</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {importSortField && (
                    <div className="flex items-center gap-2 pt-1.5 border-t border-slate-800/80 text-[11px] text-slate-400">
                      <span className="text-indigo-300 font-medium shrink-0">
                        First sorted "{importSortField}" values:
                      </span>
                      <span className="font-mono text-slate-300 truncate">
                        {sortedImportRecords
                          .slice(0, 5)
                          .map(r => r[importSortField] || "(empty)")
                          .join("  →  ")}
                      </span>
                    </div>
                  )}
                </div>

                {/* Live Preview of Mapped Records */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Mapped Data Preview (First {Math.min(5, mappedImportPreviewRows.length)} of{" "}
                      {mappedImportPreviewRows.length} rows)
                    </h4>
                    {importSortField && (
                      <span className="text-[11px] text-indigo-300 font-medium">
                        Sorted by <span className="font-mono">{importSortField}</span> (
                        {importSortDirection === "asc" ? "Ascending" : "Descending"})
                      </span>
                    )}
                  </div>
                  <div className="border border-slate-800 rounded-xl overflow-x-auto bg-slate-950/60">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="px-3 py-2 border-r border-slate-800/60">#</th>
                          <th className="px-3 py-2 border-r border-slate-800/60">Record Name</th>
                          {activeLayers.map(l => (
                            <th key={l.id} className="px-3 py-2 border-r border-slate-800/60 whitespace-nowrap">
                              {l.name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {mappedImportPreviewRows.slice(0, 5).map((row, idx) => (
                          <tr key={idx} className="hover:bg-slate-800/30">
                            <td className="px-3 py-1.5 text-slate-500 font-mono border-r border-slate-800/60">
                              {idx + 1}
                            </td>
                            <td className="px-3 py-1.5 text-slate-200 font-medium border-r border-slate-800/60 truncate max-w-[140px]">
                              {row.rowName}
                            </td>
                            {activeLayers.map(l => (
                              <td
                                key={l.id}
                                className="px-3 py-1.5 text-slate-300 border-r border-slate-800/60 truncate max-w-[180px]"
                              >
                                {row.rowValues[l.id] || <span className="text-slate-600">—</span>}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Wizard Footer */}
              <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-800 bg-slate-950">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowImportWizard(false);
                      setImportFileInfo(null);
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  {importFileInfo.format === "api" && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowImportWizard(false);
                        setShowApiImportModal(true);
                      }}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-sky-300 bg-sky-600/15 hover:bg-sky-600/25 border border-sky-500/30"
                    >
                      <ArrowLeft size={13} />
                      <span>Back to API Setup</span>
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={isImporting || matchedCount === 0}
                  className={cn(
                    "flex items-center gap-2 px-5 py-2 rounded-xl text-white text-xs font-bold shadow-lg disabled:opacity-40 transition-all",
                    importFileInfo.format === "api"
                      ? "bg-sky-600 hover:bg-sky-500"
                      : "bg-emerald-600 hover:bg-emerald-500"
                  )}
                >
                  {isImporting ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" />
                      <span>
                        {importFileInfo.format === "api"
                          ? `Loading ${mappedImportPreviewRows.length} Live Records...`
                          : `Saving ${mappedImportPreviewRows.length} Records...`}
                      </span>
                    </>
                  ) : importFileInfo.format === "api" ? (
                    <>
                      <Globe size={14} />
                      <span>Load {mappedImportPreviewRows.length} Live Records (No DB Save)</span>
                    </>
                  ) : (
                    <>
                      <Database size={14} />
                      <span>
                        Import & Save {mappedImportPreviewRows.length} Records
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SUB-MODAL 3: FALLBACK SHARE DIALOG */}
        {shareTargetCard && (
          <div className="fixed inset-0 z-[180] flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl max-w-md w-full p-5 flex flex-col gap-4 animate-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2 text-white font-bold text-base">
                  <Share2 className="text-indigo-400" size={18} />
                  <span>Share Card</span>
                </div>
                <button
                  onClick={() => setShareTargetCard(null)}
                  className="p-1 text-slate-400 hover:text-white rounded"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex items-center gap-3 bg-slate-950 p-3 rounded-xl border border-slate-800">
                <img
                  src={shareTargetCard.dataUrl}
                  alt={shareTargetCard.name}
                  className="w-16 h-16 object-cover rounded-lg border border-slate-800"
                />
                <div className="min-w-0 flex-1">
                  <h4 className="text-xs font-bold text-white truncate">{shareTargetCard.name}</h4>
                  <p className="text-[10px] text-slate-400 font-mono truncate">{shareTargetCard.filename}</p>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  onClick={async () => {
                    try {
                      if (navigator.clipboard && (window as any).ClipboardItem) {
                        const pngBlob = await ensurePngBlobForClipboard(shareTargetCard.blob);
                        await navigator.clipboard.write([
                          new (window as any).ClipboardItem({ "image/png": pngBlob }),
                        ]);
                        onNotification({ message: "Card image copied to clipboard!", type: "success" });
                      } else {
                        throw new Error("Unsupported");
                      }
                    } catch {
                      onNotification({ message: "Clipboard copy unsupported in this browser", type: "error" });
                    }
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 text-white text-xs font-medium border border-slate-700/80"
                >
                  <div className="flex items-center gap-2.5">
                    <Copy size={16} className="text-blue-400" />
                    <span>Copy Image to Clipboard</span>
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono">PNG</span>
                </button>

                <button
                  onClick={() => {
                    const a = document.createElement("a");
                    a.href = shareTargetCard.dataUrl;
                    a.download = shareTargetCard.filename;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    onRecordCreationEvents(1, "download").catch(() => {});
                    setShareTargetCard(null);
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-xs font-medium border border-blue-500/30"
                >
                  <div className="flex items-center gap-2.5">
                    <Download size={16} className="text-blue-400" />
                    <span>Download Image JPG</span>
                  </div>
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </div>
        )}
        {/* SUB-MODAL 4: MULTI-ROW / GROUP IMAGE PREVIEW & CUSTOMIZE MODAL */}
        {activePreviewGroup && (
          <div className="fixed inset-0 z-[178] flex items-center justify-center bg-black/85 backdrop-blur-md p-2 sm:p-4">
            <div className="bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl max-w-6xl w-full max-h-[94vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/70 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-violet-600/20 border border-violet-500/30 flex items-center justify-center text-violet-400 shrink-0">
                    <SlidersHorizontal size={18} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm sm:text-base font-bold text-white truncate">
                        Preview & Print: {activePreviewGroup.displayValue}
                      </h3>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300 border border-violet-500/30 font-mono">
                        {activePreviewGroup.items.length} {activePreviewGroup.items.length === 1 ? "entry" : "entries"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 hidden sm:block">
                      Review multi-row card, choose template image to print on, or adjust layout spacing
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setPreviewGroupKey(null);
                    setMultiRowPreviewTarget(null);
                  }}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Body: Canvas Preview Left + Controls Right */}
              <div className="flex-1 overflow-hidden flex flex-col lg:flex-row">
                {/* Live Canvas Preview */}
                <div className="flex-1 bg-slate-950 p-4 flex items-center justify-center overflow-auto relative min-h-[260px]">
                  <canvas
                    ref={groupPreviewCanvasRef}
                    className="max-w-full max-h-[65vh] lg:max-h-[74vh] object-contain rounded-lg shadow-2xl border border-slate-800 bg-black"
                  />
                  {isRenderingGroupPreview && (
                    <div className="absolute top-4 right-4 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-700 text-[11px] text-slate-300">
                      <RefreshCw size={12} className="animate-spin text-violet-400" />
                      <span>Rendering...</span>
                    </div>
                  )}
                </div>

                {/* Controls Panel */}
                <div className="w-full lg:w-[375px] border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-900/95 overflow-y-auto p-4 space-y-4 text-xs shrink-0">
                  {/* Print Image Picker & Auto-Rules */}
                  {activePreviewGroupSelection &&
                    renderPreviewImageSelector(
                      activePreviewGroup.key,
                      activePreviewGroupSelection,
                      "manualGroup"
                    )}

                  {/* Layout Mode */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Entry Layout Mode
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setGroupConfig(p => ({ ...p, layoutStyle: "inline" }))}
                        className={cn(
                          "px-3 py-2 rounded-xl border text-left transition-all",
                          groupConfig.layoutStyle === "inline"
                            ? "bg-violet-600/20 border-violet-500 text-white"
                            : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                        )}
                      >
                        <div className="font-bold text-xs">One After One</div>
                        <div className="text-[10px] opacity-75">Sequential inline lines</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupConfig(p => ({ ...p, layoutStyle: "columns" }))}
                        className={cn(
                          "px-3 py-2 rounded-xl border text-left transition-all",
                          groupConfig.layoutStyle === "columns"
                            ? "bg-violet-600/20 border-violet-500 text-white"
                            : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                        )}
                      >
                        <div className="font-bold text-xs">Aligned Columns</div>
                        <div className="text-[10px] opacity-75">Keep template X positions</div>
                      </button>
                    </div>
                  </div>

                  {/* Fields to Include & Order */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Included Fields & Order
                    </label>
                    <div className="bg-slate-950 border border-slate-800 rounded-xl divide-y divide-slate-800/70 max-h-48 overflow-y-auto">
                      {otherDisplayLayers.map(layer => {
                        const isChecked = groupConfig.includedFieldIds.includes(layer.id);
                        const orderIdx = groupConfig.includedFieldIds.indexOf(layer.id);
                        return (
                          <div
                            key={layer.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-900/60"
                          >
                            <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleIncludedField(layer.id)}
                                className="rounded bg-slate-900 border-slate-700 text-violet-500 focus:ring-0"
                              />
                              <span className="truncate text-slate-200 font-medium">
                                {layer.name || "Untitled"}
                              </span>
                            </label>
                            {isChecked && (
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={orderIdx <= 0}
                                  onClick={() => moveIncludedField(layer.id, -1)}
                                  className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                                  title="Move earlier"
                                >
                                  <ArrowUp size={12} />
                                </button>
                                <button
                                  type="button"
                                  disabled={orderIdx >= groupConfig.includedFieldIds.length - 1}
                                  onClick={() => moveIncludedField(layer.id, 1)}
                                  className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                                  title="Move later"
                                >
                                  <ArrowDown size={12} />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Numbering & Totals Toggles */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={groupConfig.showItemNumbers}
                        onChange={e => setGroupConfig(p => ({ ...p, showItemNumbers: e.target.checked }))}
                        className="rounded bg-slate-900 border-slate-700 text-violet-500 focus:ring-0"
                      />
                      <span className="text-slate-200 font-medium">Numbers (1. 2.)</span>
                    </label>
                    <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={groupConfig.showGroupTotal}
                        onChange={e => setGroupConfig(p => ({ ...p, showGroupTotal: e.target.checked }))}
                        className="rounded bg-slate-900 border-slate-700 text-amber-500 focus:ring-0"
                      />
                      <span className="text-slate-200 font-medium">Group Total</span>
                    </label>
                  </div>

                  {groupConfig.showGroupTotal && (
                    <div className="flex items-center gap-2">
                      <span className="text-slate-400 shrink-0">Total Label:</span>
                      <input
                        type="text"
                        value={groupConfig.totalLabel}
                        onChange={e => setGroupConfig(p => ({ ...p, totalLabel: e.target.value }))}
                        className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-violet-500"
                        placeholder="Total"
                      />
                    </div>
                  )}

                  {/* Inline-only controls */}
                  {groupConfig.layoutStyle === "inline" && (
                    <div className="space-y-3 pt-1 border-t border-slate-800">
                      {/* Smart Line Break for Long Text */}
                      <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                        <div>
                          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                            <Sparkles size={13} className="text-sky-400" />
                            <span>Break Long Lines (සහ, හා, comma)</span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Wraps long donor names at natural conjunctions instead of shrinking font
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={groupConfig.breakLongLines}
                          onChange={e =>
                            setGroupConfig(p => ({ ...p, breakLongLines: e.target.checked }))
                          }
                          className="rounded bg-slate-900 border-slate-700 text-sky-500 focus:ring-0 w-4 h-4 shrink-0"
                        />
                      </label>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-400">Field Separator:</span>
                        <select
                          value={groupConfig.fieldSeparator}
                          onChange={e => setGroupConfig(p => ({ ...p, fieldSeparator: e.target.value }))}
                          className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                        >
                          <option value=" - ">Dash ( - )</option>
                          <option value=" | ">Pipe ( | )</option>
                          <option value=" • ">Bullet ( • )</option>
                          <option value=", ">Comma (, )</option>
                          <option value=" : ">Colon ( : )</option>
                          <option value="   ">Space</option>
                        </select>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-400">Alignment:</span>
                        <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                          {([
                            { id: "left", icon: AlignLeft, defX: 10 },
                            { id: "center", icon: AlignCenter, defX: 50 },
                            { id: "right", icon: AlignRight, defX: 90 },
                          ] as const).map(al => {
                            const Icon = al.icon;
                            return (
                              <button
                                key={al.id}
                                type="button"
                                onClick={() =>
                                  setGroupConfig(p => ({
                                    ...p,
                                    textAlign: al.id,
                                    inlineXPercent: al.defX,
                                  }))
                                }
                                className={cn(
                                  "p-1.5 rounded-md transition-colors",
                                  groupConfig.textAlign === al.id
                                    ? "bg-violet-600 text-white"
                                    : "text-slate-400 hover:text-white"
                                )}
                                title={`Align ${al.id}`}
                              >
                                <Icon size={14} />
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-400">Horizontal Position X</span>
                          <span className="font-mono text-violet-300">{groupConfig.inlineXPercent}%</span>
                        </div>
                        <input
                          type="range"
                          min={5}
                          max={95}
                          step={1}
                          value={groupConfig.inlineXPercent}
                          onChange={e =>
                            setGroupConfig(p => ({ ...p, inlineXPercent: Number(e.target.value) }))
                          }
                          className="w-full accent-violet-500"
                        />
                      </div>
                    </div>
                  )}

                  {/* Auto-Adjust Background Space & Position Controls */}
                  <div className="space-y-3 pt-2 border-t border-slate-800">
                    <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <div>
                          <div className="text-xs font-semibold text-white">
                            Auto-Adjust Space for Rows
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Expands/contracts blank template gap to fit {activePreviewGroup.items.length}{" "}
                            {activePreviewGroup.items.length === 1 ? "row" : "rows"}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={groupConfig.autoAdjustSpace}
                          onChange={e =>
                            setGroupConfig(p => ({ ...p, autoAdjustSpace: e.target.checked }))
                          }
                          className="rounded bg-slate-900 border-slate-700 text-emerald-500 focus:ring-0 w-4 h-4 shrink-0"
                        />
                      </label>
                      {groupConfig.autoAdjustSpace && (
                        <label className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800/80 cursor-pointer">
                          <div>
                            <div className="text-[11px] font-medium text-sky-200">
                              Auto-Center Padding &amp; Line Spacing
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Balances top/bottom space &amp; row gaps automatically when space allows
                            </div>
                          </div>
                          <input
                            type="checkbox"
                            checked={groupConfig.autoCenterSpacing}
                            onChange={e =>
                              setGroupConfig(p => ({ ...p, autoCenterSpacing: e.target.checked }))
                            }
                            className="rounded bg-slate-900 border-slate-700 text-sky-500 focus:ring-0 w-4 h-4 shrink-0"
                          />
                        </label>
                      )}
                      {groupPreviewInfo && (
                        <div className="text-[10px] font-mono px-2 py-1 rounded bg-slate-900 border border-slate-800/80 text-slate-300 flex items-center justify-between">
                          {groupPreviewInfo.spaceAdjusted ? (
                            <>
                              <span className="text-emerald-400 font-semibold">
                                {groupPreviewInfo.heightPreserved
                                  ? groupPreviewInfo.reclaimedSpacePx
                                    ? `Line Spacing +${groupPreviewInfo.reclaimedSpacePx}px`
                                    : groupPreviewInfo.autoCentered
                                      ? "Auto-Centered Fit"
                                      : "Line Spacing Fit"
                                  : `Space ${groupPreviewInfo.deltaHeight >= 0 ? `+${groupPreviewInfo.deltaHeight}` : groupPreviewInfo.deltaHeight}px`}
                              </span>
                              <span className="text-slate-400">
                                {groupPreviewInfo.width} × {groupPreviewInfo.height}px
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="text-amber-300">
                                {groupConfig.autoAdjustSpace ? "No blank band detected (auto-fit)" : "Fixed template height"}
                              </span>
                              <span className="text-slate-400">
                                {groupPreviewInfo.width} × {groupPreviewInfo.height}px
                              </span>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {groupConfig.autoAdjustSpace && groupPreviewInfo?.spaceAdjusted ? (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-400">Top / Bottom Space Padding</span>
                          <span className="font-mono text-emerald-300">
                            {groupPreviewInfo.autoCentered && groupPreviewInfo.appliedPaddingPercent !== undefined
                              ? `Auto ${Math.max(1.2, groupPreviewInfo.appliedPaddingPercent).toFixed(1)}%`
                              : `${Math.max(1.2, groupConfig.spacePaddingPercent).toFixed(1)}%`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1.2}
                          max={15.0}
                          step={0.1}
                          value={Math.min(
                            15.0,
                            Math.max(
                              1.2,
                              groupPreviewInfo.autoCentered && groupPreviewInfo.appliedPaddingPercent !== undefined
                                ? groupPreviewInfo.appliedPaddingPercent
                                : groupConfig.spacePaddingPercent
                            )
                          )}
                          onChange={e =>
                            setGroupConfig(p => ({
                              ...p,
                              autoCenterSpacing: false,
                              spacePaddingPercent: Math.max(1.2, Number(e.target.value)),
                            }))
                          }
                          className="w-full accent-emerald-500"
                        />
                      </div>
                    ) : null}

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">
                          {groupPreviewInfo?.spaceAdjusted ? "Target Gap Anchor Y" : "List Start Y Position"}
                        </span>
                        <span className="font-mono text-violet-300">{groupConfig.startYPercent}%</span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={85}
                        step={1}
                        value={groupConfig.startYPercent}
                        onChange={e =>
                          setGroupConfig(p => ({ ...p, startYPercent: Number(e.target.value) }))
                        }
                        className="w-full accent-violet-500"
                      />
                    </div>

                    {(!groupConfig.autoAdjustSpace || !groupPreviewInfo?.spaceAdjusted) && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-400">Bottom Limit Y (Auto-Fit)</span>
                          <span className="font-mono text-violet-300">
                            {groupConfig.endYPercent ?? "Auto"}
                            {groupConfig.endYPercent !== undefined ? "%" : ""}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={Math.min(92, groupConfig.startYPercent + 6)}
                          max={96}
                          step={1}
                          value={
                            groupConfig.endYPercent ??
                            (groupPreviewInfo?.detectedGap
                              ? Math.round((groupPreviewInfo.detectedGap.bottomY / groupPreviewInfo.originalHeight) * 100)
                              : 90)
                          }
                          onChange={e =>
                            setGroupConfig(p => ({ ...p, endYPercent: Number(e.target.value) }))
                          }
                          className="w-full accent-violet-500"
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">Font Size Scale</span>
                        <span className="font-mono text-violet-300">
                          {Math.round(groupConfig.fontScale * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.4}
                        max={1.6}
                        step={0.05}
                        value={groupConfig.fontScale}
                        onChange={e =>
                          setGroupConfig(p => ({ ...p, fontScale: Number(e.target.value) }))
                        }
                        className="w-full accent-violet-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">Line Spacing</span>
                        <span className="font-mono text-violet-300">
                          {groupPreviewInfo?.autoCentered && groupPreviewInfo.appliedLineGapScale !== undefined
                            ? `Auto ${Math.min(2.0, Math.max(1.2, groupPreviewInfo.appliedLineGapScale)).toFixed(2)}x`
                            : `${Math.min(2.0, Math.max(1.2, groupConfig.lineGapScale)).toFixed(2)}x`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1.2}
                        max={2.0}
                        step={0.05}
                        value={Math.min(
                          2.0,
                          Math.max(
                            1.2,
                            groupPreviewInfo?.autoCentered && groupPreviewInfo.appliedLineGapScale !== undefined
                              ? groupPreviewInfo.appliedLineGapScale
                              : groupConfig.lineGapScale
                          )
                        )}
                        onChange={e =>
                          setGroupConfig(p => ({
                            ...p,
                            autoCenterSpacing: false,
                            lineGapScale: Math.min(2.0, Math.max(1.2, Number(e.target.value))),
                          }))
                        }
                        className="w-full accent-violet-500"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-800 bg-slate-950 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewGroupKey(null);
                    setMultiRowPreviewTarget(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  Close Preview
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handlePrintCard(groupPreviewCanvasRef.current, activePreviewGroup.displayValue)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors"
                    title="Print card directly to printer"
                  >
                    <Printer size={14} className="text-sky-400" />
                    <span>Print Card</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGroupCardAction(activePreviewGroup, "share")}
                    disabled={processingGroupKey === activePreviewGroup.key}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30 text-xs font-semibold disabled:opacity-50"
                  >
                    <Share2 size={14} />
                    <span>Share Group Image</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGroupCardAction(activePreviewGroup, "download")}
                    disabled={processingGroupKey === activePreviewGroup.key}
                    className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-lg disabled:opacity-50"
                  >
                    {processingGroupKey === activePreviewGroup.key ? (
                      <RefreshCw size={14} className="animate-spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    <span>Download Group JPG</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SUB-MODAL 6: SINGLE-ROW PREVIEW & IMAGE SELECTOR MODAL */}
        {activeSinglePreviewItem && activeSinglePreviewSelection && (
          <div className="fixed inset-0 z-[178] flex items-center justify-center bg-black/85 backdrop-blur-md p-2 sm:p-4">
            <div className="bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl max-w-5xl w-full max-h-[94vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/70 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-sky-600/20 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                    <Eye size={18} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm sm:text-base font-bold text-white truncate">
                        Preview & Select Image:{" "}
                        {activeSinglePreviewItem.rowName ||
                          activeSinglePreviewItem.rowValues?.[effectiveRuleFieldId] ||
                          "Record"}
                      </h3>
                    </div>
                    <p className="text-xs text-slate-400 hidden sm:block">
                      Review the rendered card and choose which template image to print on
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setPreviewSingleItemId(null)}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-hidden flex flex-col lg:flex-row">
                <div className="flex-1 bg-slate-950 p-4 flex items-center justify-center overflow-auto relative min-h-[260px]">
                  <canvas
                    ref={singlePreviewCanvasRef}
                    className="max-w-full max-h-[65vh] lg:max-h-[72vh] object-contain rounded-lg shadow-2xl border border-slate-800 bg-black"
                  />
                  {isRenderingSinglePreview && (
                    <div className="absolute top-4 right-4 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-700 text-[11px] text-slate-300">
                      <RefreshCw size={12} className="animate-spin text-sky-400" />
                      <span>Rendering...</span>
                    </div>
                  )}
                </div>

                <div className="w-full lg:w-[375px] border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-900/95 overflow-y-auto p-4 space-y-4 text-xs shrink-0">
                  {renderPreviewImageSelector(
                    `row_${activeSinglePreviewItem.id}`,
                    activeSinglePreviewSelection,
                    "manualSingle"
                  )}

                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Record Data
                    </div>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto">
                      {activeLayers.map(layer => {
                        const val = activeSinglePreviewItem.rowValues?.[layer.id] || "";
                        const suf =
                          layer.hasSuffixList && activeSinglePreviewItem.rowValues?.[`${layer.id}__suffix`]
                            ? ` ${activeSinglePreviewItem.rowValues[`${layer.id}__suffix`]}`
                            : "";
                        return (
                          <div key={layer.id} className="text-xs flex items-start justify-between gap-2 border-b border-slate-900 pb-1 last:border-b-0">
                            <span className="text-slate-400 shrink-0">{layer.name}:</span>
                            <span className="text-slate-200 font-medium text-right break-words">
                              {val ? `${val}${suf}` : "—"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-800 bg-slate-950 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewSingleItemId(null)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  Close Preview
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handlePrintCard(singlePreviewCanvasRef.current, activeSinglePreviewItem.rowName || "Card")}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors"
                    title="Print card directly to printer"
                  >
                    <Printer size={14} className="text-sky-400" />
                    <span>Print Card</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = Math.max(
                        0,
                        items.findIndex(i => i.id === activeSinglePreviewItem.id)
                      );
                      handleRowCardAction(activeSinglePreviewItem, idx, "share");
                    }}
                    disabled={processingRowId === activeSinglePreviewItem.id}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30 text-xs font-semibold disabled:opacity-50"
                  >
                    <Share2 size={14} />
                    <span>Share Image</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = Math.max(
                        0,
                        items.findIndex(i => i.id === activeSinglePreviewItem.id)
                      );
                      handleRowCardAction(activeSinglePreviewItem, idx, "download");
                    }}
                    disabled={processingRowId === activeSinglePreviewItem.id}
                    className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-lg disabled:opacity-50"
                  >
                    {processingRowId === activeSinglePreviewItem.id ? (
                      <RefreshCw size={14} className="animate-spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    <span>Download JPG</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SUB-MODAL 7: TEMPLATE IMAGES & AUTO-RULES MANAGER */}
        {showTemplateManagerModal && (
          <div className="fixed inset-0 z-[182] flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-4">
            <div className="bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/70 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-sky-600/20 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                    <ImageIcon size={18} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-white truncate">
                      Project Template Images & Auto-Selection Rules
                    </h3>
                    <p className="text-xs text-slate-400">
                      Upload multiple background images within this project and auto-pick based on row count & name ending
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setShowTemplateManagerModal(false)}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
                {/* Gallery of Project Images */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Saved Background Images ({projectTemplates.length + 1})
                    </h4>
                    <button
                      type="button"
                      disabled={isUploadingTemplate}
                      onClick={() => triggerTemplateUpload(null)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold shadow-sm disabled:opacity-50"
                    >
                      {isUploadingTemplate ? (
                        <RefreshCw size={13} className="animate-spin" />
                      ) : (
                        <Plus size={13} />
                      )}
                      <span>Upload New Image</span>
                    </button>
                  </div>

                  {isLoadingTemplates ? (
                    <div className="flex items-center gap-2 text-slate-400 py-4">
                      <RefreshCw size={14} className="animate-spin text-sky-400" />
                      <span>Loading template images...</span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {/* Default Image */}
                      <div className="rounded-xl border border-slate-700 bg-slate-950 overflow-hidden flex flex-col justify-between">
                        <div>
                          <div className="aspect-[4/3] w-full bg-black overflow-hidden relative">
                            <img src={effectiveDefaultImageUrl} alt="Default Image" className="w-full h-full object-cover" />
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-emerald-600/90 text-white text-[9px] font-bold shadow">
                              Default Canvas
                            </span>
                            {replacingTargetId === "__default__" && (
                              <div className="absolute inset-0 bg-black/70 flex items-center justify-center gap-1.5 text-sky-300 text-[11px] font-semibold">
                                <RefreshCw size={14} className="animate-spin" />
                                <span>Updating...</span>
                              </div>
                            )}
                          </div>
                          <div className="p-2">
                            <div className="font-semibold text-white truncate text-xs">Default Image</div>
                            <div className="text-[10px] text-slate-400">Primary project canvas</div>
                          </div>
                        </div>
                        <div className="px-2 pb-2 space-y-1.5">
                          <button
                            type="button"
                            disabled={isUploadingTemplate}
                            onClick={() => triggerTemplateUpload("replaceDefault")}
                            className="w-full py-1 text-[10px] font-semibold rounded bg-sky-600/20 hover:bg-sky-600/35 text-sky-300 border border-sky-500/35 flex items-center justify-center gap-1 disabled:opacity-50"
                            title="Replace the primary project default background image"
                          >
                            {replacingTargetId === "__default__" ? (
                              <RefreshCw size={11} className="animate-spin" />
                            ) : (
                              <Upload size={11} />
                            )}
                            <span>Replace Image</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              updateImageRules({ singleFallbackTemplateId: "" });
                              onNotification({ message: "Default Image set as fallback", type: "success" });
                            }}
                            className="w-full py-1 text-[10px] font-semibold rounded bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800"
                          >
                            Use as Fallback
                          </button>
                        </div>
                      </div>

                      {/* Additional Template Images */}
                      {projectTemplates.map(tpl => {
                        const isMale = activeRules.maleTemplateId === tpl.id;
                        const isFemale = activeRules.femaleTemplateId === tpl.id;
                        const isMulti = activeRules.multipleTemplateId === tpl.id;
                        const isReplacingThis = replacingTargetId === tpl.id;

                        return (
                          <div
                            key={tpl.id}
                            className="rounded-xl border border-slate-700 bg-slate-950 overflow-hidden flex flex-col justify-between"
                          >
                            <div>
                              <div className="aspect-[4/3] w-full bg-black overflow-hidden relative">
                                <img src={tpl.url} alt={tpl.name} className="w-full h-full object-cover" />
                                <div className="absolute top-1.5 left-1.5 flex flex-col gap-1">
                                  {isMale && (
                                    <span className="px-1.5 py-0.5 rounded bg-sky-600/95 text-white text-[9px] font-bold shadow">
                                      Male (මයා/මහතා)
                                    </span>
                                  )}
                                  {isFemale && (
                                    <span className="px-1.5 py-0.5 rounded bg-pink-600/95 text-white text-[9px] font-bold shadow">
                                      Female (මිය/මහත්මිය)
                                    </span>
                                  )}
                                  {isMulti && (
                                    <span className="px-1.5 py-0.5 rounded bg-violet-600/95 text-white text-[9px] font-bold shadow">
                                      Multi-Row (2+)
                                    </span>
                                  )}
                                </div>
                                {isReplacingThis && (
                                  <div className="absolute inset-0 bg-black/70 flex items-center justify-center gap-1.5 text-sky-300 text-[11px] font-semibold">
                                    <RefreshCw size={14} className="animate-spin" />
                                    <span>Updating...</span>
                                  </div>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTemplate(tpl)}
                                  className="absolute top-1.5 right-1.5 p-1 rounded-lg bg-black/75 hover:bg-rose-600 text-slate-300 hover:text-white transition-colors"
                                  title="Delete template"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                              <div className="p-2">
                                <input
                                  type="text"
                                  defaultValue={tpl.name}
                                  onBlur={e => {
                                    if (e.target.value.trim() && e.target.value.trim() !== tpl.name) {
                                      handleRenameTemplate(tpl.id, e.target.value);
                                    }
                                  }}
                                  onKeyDown={e => {
                                    if (e.key === "Enter") {
                                      (e.target as HTMLInputElement).blur();
                                    }
                                  }}
                                  className="w-full bg-slate-900 border border-slate-800 focus:border-sky-500 rounded px-1.5 py-0.5 text-[11px] font-semibold text-white outline-none"
                                  title="Click to rename image"
                                />
                              </div>
                            </div>
                            <div className="px-2 pb-2 space-y-1.5">
                              <button
                                type="button"
                                disabled={isUploadingTemplate}
                                onClick={() => triggerTemplateUpload("replaceTemplate", tpl)}
                                className="w-full py-1 text-[10px] font-semibold rounded bg-sky-600/20 hover:bg-sky-600/35 text-sky-300 border border-sky-500/35 flex items-center justify-center gap-1 disabled:opacity-50"
                                title={`Replace "${tpl.name}" image while keeping all auto-selection rules`}
                              >
                                {isReplacingThis ? (
                                  <RefreshCw size={11} className="animate-spin" />
                                ) : (
                                  <Upload size={11} />
                                )}
                                <span>Replace Image</span>
                              </button>
                              <div className="grid grid-cols-3 gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateImageRules({ enabled: true, maleTemplateId: tpl.id });
                                    onNotification({ message: `Set "${tpl.name}" as Male template`, type: "success" });
                                  }}
                                  className={cn(
                                    "py-0.5 text-[9px] font-bold rounded border transition-colors text-center",
                                    isMale ? "bg-sky-500/25 text-sky-200 border-sky-500/50" : "bg-slate-900 text-slate-400 border-slate-800 hover:text-sky-300"
                                  )}
                                  title="Auto-use for 1 record ending with male suffix (මයා, මහතා...)"
                                >
                                  Male
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateImageRules({ enabled: true, femaleTemplateId: tpl.id });
                                    onNotification({ message: `Set "${tpl.name}" as Female template`, type: "success" });
                                  }}
                                  className={cn(
                                    "py-0.5 text-[9px] font-bold rounded border transition-colors text-center",
                                    isFemale ? "bg-pink-500/25 text-pink-200 border-pink-500/50" : "bg-slate-900 text-slate-400 border-slate-800 hover:text-pink-300"
                                  )}
                                  title="Auto-use for 1 record ending with female suffix (මිය, මහත්මිය...)"
                                >
                                  Female
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateImageRules({ enabled: true, multipleTemplateId: tpl.id });
                                    onNotification({ message: `Set "${tpl.name}" as Multi-Row template`, type: "success" });
                                  }}
                                  className={cn(
                                    "py-0.5 text-[9px] font-bold rounded border transition-colors text-center",
                                    isMulti ? "bg-violet-500/25 text-violet-200 border-violet-500/50" : "bg-slate-900 text-slate-400 border-slate-800 hover:text-violet-300"
                                  )}
                                  title="Auto-use when printing multiple records together"
                                >
                                  Multi
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Rules Configuration */}
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                        <Sparkles size={14} />
                        <span>Conditional Print Image Rules</span>
                      </h4>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Automatically pick the matching background image (you can still override inside Preview).
                      </p>
                    </div>
                    <label className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activeRules.enabled}
                        onChange={e => updateImageRules({ enabled: e.target.checked })}
                        className="rounded bg-slate-950 border-slate-700 text-sky-500 focus:ring-0"
                      />
                      <span className="font-semibold text-white">Enable Rules</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[11px] font-semibold text-slate-300">
                        Field to Check Name Ending (when group or selection has 1 record)
                      </label>
                      <select
                        value={effectiveRuleFieldId}
                        onChange={e => updateImageRules({ nameFieldId: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-sky-500"
                      >
                        {activeLayers.map(l => (
                          <option key={l.id} value={l.id}>
                            {l.name || "Untitled Field"}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Male Rule */}
                    <div className="p-3 rounded-xl bg-slate-900/70 border border-sky-500/20 space-y-2">
                      <div className="font-bold text-sky-300">
                        1 Record • Name Ends With Male
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={activeRules.maleTemplateId}
                          onChange={e => updateImageRules({ maleTemplateId: e.target.value })}
                          className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none min-w-0"
                        >
                          <option value="">Default Project Image</option>
                          {projectTemplates.map(t => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => triggerTemplateUpload("male")}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 border border-sky-500/30 font-semibold shrink-0"
                        >
                          + Upload
                        </button>
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400">Endings (comma separated):</label>
                        <input
                          type="text"
                          value={activeRules.maleEndings}
                          onChange={e => updateImageRules({ maleEndings: e.target.value })}
                          className="mt-0.5 w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-sky-500"
                        />
                      </div>
                    </div>

                    {/* Female Rule */}
                    <div className="p-3 rounded-xl bg-slate-900/70 border border-pink-500/20 space-y-2">
                      <div className="font-bold text-pink-300">
                        1 Record • Name Ends With Female
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={activeRules.femaleTemplateId}
                          onChange={e => updateImageRules({ femaleTemplateId: e.target.value })}
                          className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none min-w-0"
                        >
                          <option value="">Default Project Image</option>
                          {projectTemplates.map(t => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => triggerTemplateUpload("female")}
                          className="px-2.5 py-1.5 rounded-lg bg-pink-600/20 hover:bg-pink-600/30 text-pink-300 border border-pink-500/30 font-semibold shrink-0"
                        >
                          + Upload
                        </button>
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400">Endings (comma separated):</label>
                        <input
                          type="text"
                          value={activeRules.femaleEndings}
                          onChange={e => updateImageRules({ femaleEndings: e.target.value })}
                          className="mt-0.5 w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-pink-500"
                        />
                      </div>
                    </div>

                    {/* Multiple Rows Rule */}
                    <div className="p-3 rounded-xl bg-slate-900/70 border border-violet-500/20 space-y-2">
                      <div className="font-bold text-violet-300">
                        Multiple Records (2 or more rows in group)
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={activeRules.multipleTemplateId}
                          onChange={e => updateImageRules({ multipleTemplateId: e.target.value })}
                          className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none min-w-0"
                        >
                          <option value="">Default Project Image</option>
                          {projectTemplates.map(t => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => triggerTemplateUpload("multiple")}
                          className="px-2.5 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 text-violet-300 border border-violet-500/30 font-semibold shrink-0"
                        >
                          + Upload
                        </button>
                      </div>
                    </div>

                    {/* Single Fallback Rule */}
                    <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-700 space-y-2">
                      <div className="font-bold text-slate-300">
                        1 Record • Other Ending (Fallback)
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={activeRules.singleFallbackTemplateId}
                          onChange={e => updateImageRules({ singleFallbackTemplateId: e.target.value })}
                          className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none min-w-0"
                        >
                          <option value="">Default Project Image</option>
                          {projectTemplates.map(t => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => triggerTemplateUpload("fallback")}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 font-semibold shrink-0"
                        >
                          + Upload
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-800 bg-slate-950 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowTemplateManagerModal(false)}
                  className="px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SUB-MODAL 5: IN-APP CONFIRMATION DIALOG */}
        {confirmDialog && (
          <div className="fixed inset-0 z-[190] flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
            <div className="bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl max-w-md w-full p-5 flex flex-col gap-4 animate-in zoom-in-95 duration-150">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                  <Trash2 size={18} />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-white">
                    {confirmDialog.title}
                  </h3>
                  <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                    {confirmDialog.message}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  disabled={isConfirmExecuting}
                  onClick={() => setConfirmDialog(null)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isConfirmExecuting}
                  onClick={async () => {
                    setIsConfirmExecuting(true);
                    try {
                      await confirmDialog.onConfirm();
                    } finally {
                      setIsConfirmExecuting(false);
                      setConfirmDialog(null);
                    }
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-lg disabled:opacity-50 transition-colors"
                >
                  {isConfirmExecuting ? (
                    <RefreshCw size={13} className="animate-spin" />
                  ) : (
                    <Trash2 size={13} />
                  )}
                  <span>{confirmDialog.confirmLabel}</span>
                </button>
              </div>
            </div>
          </div>
        )}
        {/* ROW KEBAB ACTION MENU */}
        {openRowMenu && (
          <div
            data-row-kebab-menu="true"
            role="menu"
            style={{
              position: "fixed",
              top: `${openRowMenu.top}px`,
              left: `${openRowMenu.left}px`,
              transform: openRowMenu.openUpward ? "translateY(-100%)" : undefined,
            }}
            className="z-[170] w-52 rounded-xl bg-slate-900 border border-slate-700/90 shadow-2xl py-1.5 animate-in fade-in zoom-in-95 duration-100"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const targetId = openRowMenu.item.id;
                setOpenRowMenu(null);
                setPreviewSingleItemId(targetId);
              }}
              className="sm:hidden w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-violet-300 hover:bg-slate-800 transition-colors"
            >
              <Eye size={14} className="text-violet-400 shrink-0" />
              <span>Preview &amp; Print</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = openRowMenu.item;
                setOpenRowMenu(null);
                onApplyRowToCanvas(target.rowValues || {});
                onClose();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-emerald-300 hover:bg-slate-800 transition-colors"
            >
              <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
              <span>Load into Card Editor</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={processingRowId === openRowMenu.item.id}
              onClick={() => {
                const { item: target, idx: targetIdx } = openRowMenu;
                setOpenRowMenu(null);
                handleRowCardAction(target, targetIdx, "download");
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-blue-300 hover:bg-slate-800 disabled:opacity-40 transition-colors"
            >
              <Download size={14} className="text-blue-400 shrink-0" />
              <span>Download JPG</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = openRowMenu.item;
                setOpenRowMenu(null);
                openEditDialog(target);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
            >
              <Edit2 size={14} className="text-slate-300 shrink-0" />
              <span>Edit Record</span>
            </button>

            <div className="my-1 border-t border-slate-800" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const targetId = openRowMenu.item.id;
                setOpenRowMenu(null);
                handleDeleteItem(targetId);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-rose-400 hover:bg-rose-500/15 transition-colors"
            >
              <Trash2 size={14} className="shrink-0" />
              <span>Delete Record</span>
            </button>
          </div>
        )}

        {/* PDF EXPORT PROGRESS MODAL */}
        {pdfExportState.active && (
          <div className="fixed inset-0 z-[195] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-300 shrink-0">
                    <FileText size={18} />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">Generating PDF (1 Record / Image)</h4>
                    <p className="text-[11px] text-slate-400 font-mono">
                      {pdfExportState.current} / {pdfExportState.total} cards
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono font-bold text-rose-300">
                  {pdfExportState.total > 0
                    ? Math.round((pdfExportState.current / pdfExportState.total) * 100)
                    : 0}%
                </span>
              </div>

              <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-rose-500 to-amber-500 transition-all duration-150"
                  style={{
                    width: `${
                      pdfExportState.total > 0
                        ? Math.min(100, Math.round((pdfExportState.current / pdfExportState.total) * 100))
                        : 0
                    }%`,
                  }}
                />
              </div>

              <p className="text-xs text-slate-300 truncate">{pdfExportState.status}</p>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    cancelPdfExportRef.current = true;
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
