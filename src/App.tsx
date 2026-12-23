import React, { useState, useRef, useEffect } from "react";
import { useDropzone } from "react-dropzone";
import { Upload, Type, Download, LogOut, Plus, Minus, Trash2, Settings, Image as ImageIcon, Type as FontIcon, Save, AlignLeft, AlignCenter, AlignRight, Bold, Italic, Underline, Calendar, UserCircle, Shield, Key, Users, ChevronDown, ChevronUp, RefreshCw, UserPlus, UserMinus, Edit2, Share2, MessageCircle, Menu, X, Check, Lock, Unlock, FileUp, FileDown, Copy, Undo2, List, Eye, EyeOff, Tag, Move, Hash, ListOrdered, Coins, Loader2, Sparkles, BarChart3, MoreVertical, Database, Search, ArrowRightLeft, Magnet, AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal, AlignHorizontalSpaceBetween, AlignVerticalSpaceBetween, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Crosshair, BookOpen } from "lucide-react";
import { cn } from "@/src/lib/utils";
import { motion, AnimatePresence } from "motion/react";
import { convertNumberToSinhala, numberToSinhalaWords, formatNumberForCanvas, isUnicodeFont } from "./utils/sinhalaConverter";
import { isPriceLayer } from "./utils/priceUtils";
import { resolveDateDisplay, getSinhalaDateParts, computeLayerTextLayout, resolveCustomCenterAnchorX } from "./utils/cardRenderer";
import { ProjectDataListModal } from "./components/ProjectDataListModal";
import { SinhalaUserGuideModal } from "./components/SinhalaUserGuideModal";

interface User {
  username: string;
  role: 'admin' | 'user';
  selectedFonts?: string[];
  defaultFont?: string;
  defaultFontSize?: number;
  defaultFontColor?: string;
}

interface Font {
  name: string;
  url: string;
  rawName?: string;
}

function formatFontDisplayName(name: string): string {
  return name.replace(/^\d+-/, "") || name;
}

function normalizeFontLookup(name: string): string {
  return String(name || "")
    .replace(/\.(woff2?|ttf|otf)$/i, "")
    .replace(/^\d+-/, "")
    .replace(/__\d+_?$/i, "")
    .replace(/\s*\(\d+\)$/i, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

const GENERIC_FONT_FAMILIES = new Set(["sans-serif", "serif", "monospace", "cursive", "fantasy", "system-ui"]);

function isGenericCssFont(family?: string): boolean {
  return !family || GENERIC_FONT_FAMILIES.has(family.trim().toLowerCase());
}

function escapeCssFontFamily(family: string): string {
  return family.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function generateFontAliases(familyName: string): string[] {
  if (!familyName) return [];
  const set = new Set<string>();
  const raw = familyName.trim();
  set.add(raw);

  const clean = formatFontDisplayName(raw);
  set.add(clean);

  // Hyphens, underscores, spaces interchange
  set.add(clean.replace(/-/g, "_"));
  set.add(clean.replace(/_/g, "-"));
  set.add(clean.replace(/\s+/g, "_"));
  set.add(clean.replace(/\s+/g, "-"));

  // Dotless
  set.add(clean.replace(/\./g, ""));
  set.add(clean.replace(/\./g, "_"));
  set.add(clean.replace(/\./g, "-"));
  set.add(clean.replace(/[._\s-]+/g, "_"));
  set.add(clean.replace(/[._\s-]+/g, "-"));

  // Clean alphanumeric
  const alnum = clean.replace(/[^a-zA-Z0-9]/g, "");
  if (alnum) set.add(alnum);

  // UN- fonts special aliases:
  // e.g. "UN-Davasa" -> "Davasa", "UN_Davasa", "undavasa", "un-davasa", "un_davasa"
  if (/^UN[-_\s]/i.test(clean)) {
    const withoutPrefix = clean.replace(/^UN[-_\s]+/i, "");
    set.add(withoutPrefix);
    set.add(`UN-${withoutPrefix}`);
    set.add(`UN_${withoutPrefix}`);
    set.add(`UN${withoutPrefix}`);
    set.add(`un-${withoutPrefix.toLowerCase()}`);
    set.add(`un_${withoutPrefix.toLowerCase()}`);
    set.add(withoutPrefix.toLowerCase());
  }

  // FM fonts special aliases:
  // e.g. "FM Basuru" -> "Basuru", "FM-Basuru", "FM_Basuru", "FMBasuru", "fm_basuru"
  if (/^FM[-_\s]/i.test(clean)) {
    const withoutPrefix = clean.replace(/^FM[-_\s]+/i, "");
    set.add(withoutPrefix);
    set.add(`FM ${withoutPrefix}`);
    set.add(`FM-${withoutPrefix}`);
    set.add(`FM_${withoutPrefix}`);
    set.add(`fm_${withoutPrefix.toLowerCase()}`);
    set.add(withoutPrefix.toLowerCase());
  }

  // Apex fonts special aliases:
  // e.g. "apex-a.pura-021" -> "apex_a.pura_021", "apex-apura-021", "apex_apura_021", "apex021", "apex_021", "apex-021"
  // "apex-apura-044" -> "apex_apura_044", "apex044", "apex_044", "apex-044"
  if (/^apex/i.test(clean)) {
    const numMatch = clean.match(/\d+/);
    if (numMatch) {
      const num = numMatch[0];
      set.add(`apex${num}`);
      set.add(`apex_${num}`);
      set.add(`apex-${num}`);
      set.add(`apex_apura_${num}`);
      set.add(`apex-apura-${num}`);
      set.add(`apex_a.pura_${num}`);
      set.add(`apex-a.pura-${num}`);
    }
  }

  return Array.from(set).filter(Boolean);
}

function buildCanvasFontSpec(
  fontSize: number,
  fontFamily?: string,
  isBold?: boolean,
  isItalic?: boolean,
  includeFallback = true,
  fallbackAlias?: string
): string {
  const style = isItalic ? "italic " : "";
  const weight = isBold ? "bold " : "";
  const fam = (fontFamily || "sans-serif").trim();
  if (isGenericCssFont(fam)) {
    return `${style}${weight}${fontSize}px ${fam || "sans-serif"}`;
  }
  const quoted = `"${escapeCssFontFamily(fam)}"`;
  const extraAlias = (fallbackAlias && fallbackAlias !== fam && !isGenericCssFont(fallbackAlias))
    ? `, "${escapeCssFontFamily(fallbackAlias)}"`
    : "";
  return includeFallback ? `${style}${weight}${fontSize}px ${quoted}${extraAlias}, sans-serif` : `${style}${weight}${fontSize}px ${quoted}`;
}

function detectFontMimeAndFormat(buffer: ArrayBuffer): { mime: string; format: string } {
  if (buffer.byteLength >= 4) {
    const bytes = new Uint8Array(buffer, 0, 4);
    const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (sig === "wOF2") return { mime: "font/woff2", format: "woff2" };
    if (sig === "wOFF") return { mime: "font/woff", format: "woff" };
    if (sig === "OTTO") return { mime: "font/otf", format: "opentype" };
  }
  return { mime: "font/ttf", format: "truetype" };
}

const injectedCssFontFamilies = new Set<string>();

function injectStyleSheetFontFace(familyName: string, fontSourceUrl: string, format = "woff2"): void {
  if (typeof document === "undefined" || !familyName || !fontSourceUrl) return;
  const key = `${familyName}::${fontSourceUrl}`;
  if (injectedCssFontFamilies.has(key)) return;
  injectedCssFontFamilies.add(key);

  let styleEl = document.getElementById("custom-webfonts-sheet") as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "custom-webfonts-sheet";
    document.head.appendChild(styleEl);
  }
  const escaped = escapeCssFontFamily(familyName);
  styleEl.appendChild(
    document.createTextNode(
      `@font-face { font-family: "${escaped}"; src: url("${fontSourceUrl}") format("${format}"); font-weight: normal; font-style: normal; font-display: swap; }\n`
    )
  );
}

interface TextLayer {
  id: string;
  name: string;
  text: string;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  fontFamily: string;
  strokeColor: string;
  strokeWidth: number;
  shadowBlur: number;
  shadowColor: string;
  textAlign: 'left' | 'center' | 'right';
  type?: 'text' | 'date' | 'label' | 'list' | 'number';
  options?: string[];
  optionLabels?: string[];
  hasOptionLabel?: boolean;
  isListLabel?: boolean;
  linkedListId?: string;
  hasNumberLabel?: boolean;
  isNumberLabel?: boolean;
  linkedNumberId?: string;
  numberFontMode?: 'fm' | 'unicode';
  numberLabelSuffix?: string;
  numberSuffix?: '$-' | '/-' | '$=' | '/=' | 'auto';
  sinhalaMonthFontSize?: number;
  useSinhalaMonth?: boolean;
  sinhalaMonths?: string[];
  dateSuffix?: string;
  showDateYear?: boolean;
  showDateMonth?: boolean;
  showDateDay?: boolean;
  isBold?: boolean;
  isItalic?: boolean;
  isUnderline?: boolean;
  hasSuffixList?: boolean;
  suffixList?: string[];
  selectedSuffix?: string;
  suffixGap?: number;
  suffixFontSize?: number;
  suffixFontFamily?: string;
  suffixColor?: string;
  showSuffixLine?: boolean;
  suffixLineWidth?: number;
  suffixLineColor?: string;
  suffixLines?: Record<string, SuffixLineConfig>;
  visible?: boolean;
  resetAfterCopy?: boolean;
  maxWidthPercent?: number;
  overflowMode?: 'shrink' | 'wrap';
  wrapLineHeight?: number;
  wrapLine2OffsetX?: number;
  wrapLine2MaxWidthPercent?: number;
  centerAlignPos?: number; // 0..100 inside maxWidth box when textAlign === 'center' (default 50)
}

export interface SuffixLineConfig {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
}

export function getSuffixLineConfig(layer: TextLayer, suffix?: string, index?: number): SuffixLineConfig {
  const sufKey = suffix || layer.selectedSuffix || (layer.suffixList?.[0] ?? "");
  if (layer.suffixLines && layer.suffixLines[sufKey]) {
    return layer.suffixLines[sufKey];
  }
  const idx = index !== undefined && index >= 0 ? index : (layer.suffixList?.indexOf(sufKey) ?? 0);
  if (layer.suffixLines && layer.suffixLines[`index_${idx}`]) {
    return layer.suffixLines[`index_${idx}`];
  }
  const yOffset = idx >= 0 ? (idx * 3.5) : 0;
  return {
    x1: Math.round(Math.max(2, Math.min(85, layer.x))),
    y1: Math.round(Math.max(2, Math.min(95, layer.y + 4 + yOffset))),
    x2: Math.round(Math.max(5, Math.min(98, layer.x + 20))),
    y2: Math.round(Math.max(2, Math.min(95, layer.y + 4 + yOffset))),
  };
}

interface ImageProject {
  id: string;
  username: string;
  imageUrl: string;
  layers: TextLayer[];
  name: string;
  createdAt: string;
  isLocked?: boolean;
  copiesCount?: number;
  downloadsCount?: number;
  sharesCount?: number;
  creationsCount?: number;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState("");
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [projects, setProjects] = useState<ImageProject[]>([]);
  const [isProjectsLoading, setIsProjectsLoading] = useState(false);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [selectedStatsProject, setSelectedStatsProject] = useState<ImageProject | null>(null);
  const [openKebabProjectId, setOpenKebabProjectId] = useState<string | null>(null);
  const [kebabMenuPos, setKebabMenuPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const [openLayerKebabId, setOpenLayerKebabId] = useState<string | null>(null);
  const [layerKebabPos, setLayerKebabPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const [showDataListModal, setShowDataListModal] = useState(false);
  const [showUserGuideModal, setShowUserGuideModal] = useState(false);
  const [metricsDateRange, setMetricsDateRange] = useState<'alltime' | 'today' | 'yesterday' | 'week' | 'month' | 'custom'>('alltime');
  const [metricsCustomStartDate, setMetricsCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().split('T')[0];
  });
  const [metricsCustomEndDate, setMetricsCustomEndDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [metricsData, setMetricsData] = useState<{ copiesCount: number; downloadsCount: number; sharesCount: number; creationsCount: number } | null>(null);
  const [isMetricsLoading, setIsMetricsLoading] = useState(false);
  const [canvasContextMenu, setCanvasContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [projectSortMode, setProjectSortMode] = useState<'recent' | 'creations'>('recent');
  const [image, setImage] = useState<string | null>(null);
  const [layers, setLayers] = useState<TextLayer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>([]);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const isMultiSelectChangeRef = useRef(false);
  const lastSavedLayersRef = useRef<string>("");
  const [fonts, setFonts] = useState<Font[]>([]);
  const [isFontLoading, setIsFontLoading] = useState(false);
  const [fontDropdownSearch, setFontDropdownSearch] = useState("");
  const [fontDropdownTab, setFontDropdownTab] = useState<'all' | 'selected'>('all');
  const [zoom, setZoom] = useState(1);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [isSaving, setIsSaving] = useState(false);
  const [newAccountUsername, setNewAccountUsername] = useState("");
  const [newAccountPassword, setNewAccountPassword] = useState("");
  const [isCreatingAccount, setIsCreatingAccount] = useState(false);
  const [projectToDeleteId, setProjectToDeleteId] = useState<string | null>(null);
  const [projectToRename, setProjectToRename] = useState<{ id: string; name: string } | null>(null);
  const [renameInputVal, setRenameInputVal] = useState("");
  const [isUpdatingProjectImage, setIsUpdatingProjectImage] = useState(false);
  const [imageUpdateTargetProjectId, setImageUpdateTargetProjectId] = useState<string | null>(null);
  const changeProjectImageInputRef = useRef<HTMLInputElement | null>(null);
  const pendingChangeImageProjectIdRef = useRef<string | null>(null);
  const [copyProjectTarget, setCopyProjectTarget] = useState<{ id: string; name: string; username: string; imageUrl: string; isLocked?: boolean } | null>(null);
  const [copyProjectSelectedUsers, setCopyProjectSelectedUsers] = useState<string[]>([]);
  const [copyProjectNewName, setCopyProjectNewName] = useState("");
  const [copyProjectIncludeDataList, setCopyProjectIncludeDataList] = useState(true);
  const [copyProjectIncludeSettings, setCopyProjectIncludeSettings] = useState(true);
  const [copyProjectPreserveLock, setCopyProjectPreserveLock] = useState(false);
  const [copyProjectUserSearch, setCopyProjectUserSearch] = useState("");
  const [isCopyingProject, setIsCopyingProject] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [showUserManagementModal, setShowUserManagementModal] = useState(false);
  const [userManagementTab, setUserManagementTab] = useState<'users' | 'metrics'>('users');
  const [adminMetricsRange, setAdminMetricsRange] = useState<'alltime' | 'today' | 'yesterday' | 'week' | 'month' | 'custom'>('alltime');
  const [adminMetricsStartDate, setAdminMetricsStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().split('T')[0];
  });
  const [adminMetricsEndDate, setAdminMetricsEndDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [adminMetricsUserFilter, setAdminMetricsUserFilter] = useState('');
  const [adminMetricsData, setAdminMetricsData] = useState<{
    range: string;
    startDate?: string;
    endDate?: string;
    summary: {
      totalCreations: number;
      totalCopies: number;
      totalDownloads: number;
      totalShares: number;
      totalProjects: number;
      totalUsers: number;
    };
    users: Array<{
      username: string;
      role: string;
      totalCreations: number;
      totalCopies: number;
      totalDownloads: number;
      totalShares: number;
      projectCount: number;
      projects: Array<{
        id: string;
        name: string;
        imageUrl: string;
        isLocked: boolean;
        createdAt: string;
        copiesCount: number;
        downloadsCount: number;
        sharesCount: number;
        creationsCount: number;
      }>;
    }>;
  } | null>(null);
  const [isAdminMetricsLoading, setIsAdminMetricsLoading] = useState(false);
  const [expandedUsers, setExpandedUsers] = useState<Record<string, boolean>>({});
  const [showFontManagementModal, setShowFontManagementModal] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editingFont, setEditingFont] = useState<Font | null>(null);
  const [fontToDelete, setFontToDelete] = useState<Font | null>(null);
  const [userToDelete, setUserToDelete] = useState<string | null>(null);
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [newFontName, setNewFontName] = useState("");
  const [userManagementPassword, setUserManagementPassword] = useState("");
  const [showSidebar, setShowSidebar] = useState(false);
  const [mobileViewportHeight, setMobileViewportHeight] = useState<number | null>(null);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem("sidebar_width");
    // Ensure initial width doesn't exceed 50% of screen
    const defaultWidth = Math.min(600, window.innerWidth * 0.4);
    return saved ? parseInt(saved) : defaultWidth;
  });
  const [isResizing, setIsResizing] = useState(false);

  const sidebarRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const mainContainerRef = useRef<HTMLElement>(null);
  const canvasScrollRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const dragStartPos = useRef({ x: 0, y: 0 });
  const dragTargetRef = useRef<'layer' | 'marquee' | 'line-p1' | 'line-p2' | 'line-move' | null>(null);
  const lineDragStartRef = useRef<{ x1: number; y1: number; x2: number; y2: number; mouseX: number; mouseY: number }>({ x1: 0, y1: 0, x2: 0, y2: 0, mouseX: 0, mouseY: 0 });
  const multiDragStartRef = useRef<{
    mouseX: number;
    mouseY: number;
    anchorLayerId: string;
    anchorInitial: { x: number; y: number; left: number; centerX: number; right: number; top: number; bottom: number };
    initialPositions: Record<string, { x: number; y: number }>;
  } | null>(null);
  const dragSnapTargetsRef = useRef<{
    x: Array<{ pct: number; kind: 'canvas' | 'anchor' | 'edge'; label?: string }>;
    y: Array<{ pct: number; kind: 'canvas' | 'anchor' | 'edge'; label?: string }>;
  }>({ x: [], y: [] });
  const activeGuidesRef = useRef<{
    vertical: Array<{ pct: number; kind: 'canvas' | 'anchor' | 'edge'; label?: string }>;
    horizontal: Array<{ pct: number; kind: 'canvas' | 'anchor' | 'edge'; label?: string }>;
  }>({ vertical: [], horizontal: [] });
  const marqueeRef = useRef<{ startX: number; startY: number; endX: number; endY: number } | null>(null);
  const isExportingRef = useRef(false);

  // Keep selectedLayerIds synchronized with single-selection calls and valid layer IDs
  useEffect(() => {
    if (isMultiSelectChangeRef.current) {
      isMultiSelectChangeRef.current = false;
      return;
    }
    if (!selectedLayerId) {
      setSelectedLayerIds(prev => (prev.length === 0 ? prev : []));
    } else {
      setSelectedLayerIds([selectedLayerId]);
    }
  }, [selectedLayerId]);

  useEffect(() => {
    const validIds = new Set(layers.map(l => l.id));
    setSelectedLayerIds(prev => {
      const next = prev.filter(id => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [layers]);

  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => setNotification(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [notification]);


  useEffect(() => {
    localStorage.setItem("sidebar_width", sidebarWidth.toString());
  }, [sidebarWidth]);

  useEffect(() => {
    const savedUser = localStorage.getItem("app_user");
    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser);
        setUser(parsed);
      } catch (e) {
        console.error("Failed to parse saved user", e);
        localStorage.removeItem("app_user");
      }
    }
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined" && document.fonts) {
      const handleLoadingDone = () => setFontsLoadedTick(t => t + 1);
      document.fonts.addEventListener("loadingdone", handleLoadingDone);
      return () => document.fonts.removeEventListener("loadingdone", handleLoadingDone);
    }
  }, []);

  useEffect(() => {
    if (user) {
      localStorage.setItem("app_user", JSON.stringify(user));
    } else {
      localStorage.removeItem("app_user");
    }
  }, [user]);

  useEffect(() => {
    setShowUserMenu(false);
    if (!user?.username) return;
    let cancelled = false;
    (async () => {
      await fetchProjects();
      if (!cancelled) {
        await fetchFonts();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.username]);

  useEffect(() => {
    if (!showUserMenu) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowUserMenu(false);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown, true);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown, true);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [showUserMenu]);

  useEffect(() => {
    if (!openLayerKebabId) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenLayerKebabId(null);
        setLayerKebabPos(null);
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("keydown", handleEscape);
    };
  }, [openLayerKebabId]);

  // Track mobile visual viewport (keyboard height changes)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const updateViewportHeight = () => {
      if (window.innerWidth < 768 && window.visualViewport) {
        setMobileViewportHeight(window.visualViewport.height);
      } else {
        setMobileViewportHeight(null);
      }
    };

    updateViewportHeight();

    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", updateViewportHeight);
    }
    window.addEventListener("resize", updateViewportHeight);

    return () => {
      if (window.visualViewport) {
        window.visualViewport.removeEventListener("resize", updateViewportHeight);
      }
      window.removeEventListener("resize", updateViewportHeight);
    };
  }, []);

  // Mobile focus alignment & Enter/Return key navigation to next editable input
  useEffect(() => {
    if (typeof window === "undefined") return;

    let scrollTimeout: any = null;
    let scrollTimeout2: any = null;
    let resizeRaf: any = null;
    let inputRaf: any = null;

    // Strictly vertical scroll helper: NEVER shifts horizontally, zero wobble, sticky-header aware
    const scrollInputStrictlyVertical = (target: HTMLElement, smooth = true) => {
      if (!target || !target.isConnected) return;

      // Lock window horizontal scroll immediately
      if (window.scrollX !== 0) {
        window.scrollTo({ left: 0, top: window.scrollY });
      }

      // Find the scrollable ancestor container (overflow auto/scroll)
      let scrollContainer: HTMLElement | null = null;
      let curr: HTMLElement | null = target.parentElement;
      while (curr && curr !== document.body && curr !== document.documentElement) {
        const style = window.getComputedStyle(curr);
        const hasScroll = style.overflowY === "auto" || style.overflowY === "scroll" || style.overflow === "auto" || style.overflow === "scroll";
        if (hasScroll) {
          scrollContainer = curr;
          break;
        }
        curr = curr.parentElement;
      }

      if (scrollContainer) {
        // Guarantee container never scrolls horizontally
        scrollContainer.scrollLeft = 0;

        const containerRect = scrollContainer.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();

        // Check if there is a sticky thead in the container so we never hide under column headers
        const thead = scrollContainer.querySelector('thead');
        const theadHeight = thead ? thead.getBoundingClientRect().height : 0;
        const safeTop = Math.max(theadHeight + 10, 50);

        // Visible bottom of the scroll container, capped by the software keyboard (visualViewport)
        const vpBottom = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        const visibleContainerBottom = Math.min(containerRect.bottom, vpBottom);
        const visibleContainerHeight = Math.max(60, visibleContainerBottom - containerRect.top);

        // Position target comfortably below the sticky header and well above the virtual keyboard
        const targetOffsetFromTop = targetRect.top - containerRect.top;
        const desiredOffset = Math.max(safeTop, Math.min(safeTop + 30, visibleContainerHeight * 0.35));
        const diff = targetOffsetFromTop - desiredOffset;

        if (Math.abs(diff) > 8) {
          scrollContainer.scrollTo({
            top: Math.max(0, scrollContainer.scrollTop + diff),
            left: 0,
            behavior: smooth ? "smooth" : "auto"
          });
        }
      } else {
        // Fallback: scroll document/window ONLY vertically
        const targetRect = target.getBoundingClientRect();
        const vpBottom = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        const idealTop = Math.max(70, vpBottom * 0.28);
        const diff = targetRect.top - idealTop;
        if (Math.abs(diff) > 10) {
          window.scrollTo({
            top: Math.max(0, window.scrollY + diff),
            left: 0,
            behavior: smooth ? "smooth" : "auto"
          });
        }
      }

      if (window.scrollX !== 0) {
        window.scrollTo({ left: 0, top: window.scrollY });
      }
    };

    // Query visible, editable input elements in DOM order
    const getEditableInputs = (container: Element | Document): HTMLElement[] => {
      const selector = [
        'input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="color"]):not([disabled]):not([readonly]):not([tabindex="-1"])',
        'textarea:not([disabled]):not([readonly]):not([tabindex="-1"])'
      ].join(', ');

      const list = Array.from(container.querySelectorAll<HTMLElement>(selector));
      return list.filter(el => {
        if (el.offsetParent === null && window.getComputedStyle(el).position !== 'fixed') {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && window.getComputedStyle(el).visibility !== 'hidden';
      });
    };

    // Enter / Return key navigation: focus next editable input
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.isComposing) return;

      const active = document.activeElement as HTMLElement | null;
      if (!active) return;

      const tag = active.tagName.toUpperCase();
      if (tag === 'INPUT') {
        const inputType = ((active as HTMLInputElement).type || 'text').toLowerCase();
        if (['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'image', 'hidden'].includes(inputType)) {
          return;
        }

        // If inside a form
        const form = active.closest('form');
        if (form) {
          const formInputs = getEditableInputs(form);
          const formIdx = formInputs.indexOf(active);
          // If not the last input in the form, move to next input instead of early submitting
          if (formIdx !== -1 && formIdx < formInputs.length - 1) {
            e.preventDefault();
            const next = formInputs[formIdx + 1];
            next.focus();
            if (next instanceof HTMLInputElement && (next.type === 'text' || next.type === 'password' || next.type === 'number')) {
              try { next.select(); } catch {}
            }
            scrollInputStrictlyVertical(next, true);
            return;
          }
          // If it is the last input in the form, allow natural form submit
          return;
        }

        // Outside a form (e.g. card layer inputs list or modal dialog)
        const scope = active.closest('[role="dialog"], aside, .modal-container') || document.body;
        let inputs = getEditableInputs(scope);
        let currIndex = inputs.indexOf(active);

        if (currIndex === -1) {
          inputs = getEditableInputs(document.body);
          currIndex = inputs.indexOf(active);
        }

        if (currIndex !== -1 && currIndex < inputs.length - 1) {
          e.preventDefault();
          const next = inputs[currIndex + 1];
          next.focus();
          if (next instanceof HTMLInputElement && (next.type === 'text' || next.type === 'number')) {
            try { next.select(); } catch {}
          }
          scrollInputStrictlyVertical(next, true);
        } else if (currIndex === inputs.length - 1) {
          // Last input in sequence: blur so mobile keyboard closes smoothly
          e.preventDefault();
          active.blur();
        }
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (window.innerWidth >= 1024) return;
      const target = e.target as HTMLElement;
      if (!target) return;

      const tag = target.tagName;
      if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") return;

      if (tag === "INPUT") {
        const type = ((target as HTMLInputElement).type || "").toLowerCase();
        if (["checkbox", "radio", "file", "hidden", "button", "submit", "image"].includes(type)) {
          return;
        }
      }

      // Smooth vertical alignment aligned with keyboard emergence (quick check + keyboard settle check)
      clearTimeout(scrollTimeout);
      clearTimeout(scrollTimeout2);
      scrollTimeout = setTimeout(() => {
        scrollInputStrictlyVertical(target, true);
      }, 80);
      scrollTimeout2 = setTimeout(() => {
        scrollInputStrictlyVertical(target, true);
      }, 320);
    };

    // When typing, ensure active input stays visible above keyboard without wobble
    const handleInput = () => {
      if (window.innerWidth >= 1024) return;
      if (inputRaf) cancelAnimationFrame(inputRaf);
      inputRaf = requestAnimationFrame(() => {
        const active = document.activeElement as HTMLElement | null;
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
          const rect = active.getBoundingClientRect();
          const vpHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;
          // If the typing input is currently pushed under the keyboard or scrolled off top:
          if (rect.bottom > vpHeight - 20 || rect.top < 45) {
            scrollInputStrictlyVertical(active, false);
          }
        }
      });
    };

    const handleViewportChange = () => {
      if (window.innerWidth >= 1024) return;
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        const active = document.activeElement as HTMLElement | null;
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
          const rect = active.getBoundingClientRect();
          const vpHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;
          if (rect.bottom > vpHeight - 25 || rect.top < 50) {
            scrollInputStrictlyVertical(active, true);
          }
        }
      });
    };

    // Always reset any horizontal scroll if detected
    const handleScroll = () => {
      if (window.scrollX !== 0) {
        window.scrollTo({ left: 0, top: window.scrollY });
      }
    };

    document.addEventListener("focusin", handleFocusIn, { passive: true });
    document.addEventListener("input", handleInput, { passive: true });
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("keydown", handleKeyDown, true);

    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", handleViewportChange);
    }

    return () => {
      clearTimeout(scrollTimeout);
      clearTimeout(scrollTimeout2);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      if (inputRaf) cancelAnimationFrame(inputRaf);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("input", handleInput);
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("keydown", handleKeyDown, true);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener("resize", handleViewportChange);
      }
    };
  }, []);

  const imageCacheRef = useRef<HTMLImageElement | null>(null);

  const fitImageToScreen = (targetImg?: HTMLImageElement | null) => {
    const img = targetImg || imageCacheRef.current;
    if (!img || !img.width || !img.height || typeof window === "undefined") return;
    const mainElement = mainContainerRef.current || document.querySelector("main");
    const isMobile = window.innerWidth < 768;
    const containerWidth = mainElement && mainElement.clientWidth > 0 ? mainElement.clientWidth : window.innerWidth;
    const containerHeight = mainElement && mainElement.clientHeight > 0 ? mainElement.clientHeight : Math.max(240, window.innerHeight - 64);
    const padX = isMobile ? 24 : 64;
    const padY = isMobile ? (isPreviewMode ? 24 : 116) : (isPreviewMode ? 24 : 64);
    const maxWidth = Math.max(120, containerWidth - padX);
    const maxHeight = Math.max(120, containerHeight - padY);
    const scaleX = maxWidth / img.width;
    const scaleY = maxHeight / img.height;
    const newZoom = Math.max(0.05, Math.min(scaleX, scaleY, 1));
    setZoom(newZoom);
  };

  useEffect(() => {
    if (image) {
      let cancelled = false;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = image;
      img.onload = () => {
        if (cancelled) return;
        imageCacheRef.current = img;
        if (canvasRef.current && (canvasRef.current.width !== img.width || canvasRef.current.height !== img.height)) {
          canvasRef.current.width = img.width;
          canvasRef.current.height = img.height;
        }
        setCanvasSize({ width: img.width, height: img.height });
        drawCanvas();
        fitImageToScreen(img);
        requestAnimationFrame(() => {
          if (!cancelled) fitImageToScreen(img);
        });
      };
      return () => {
        cancelled = true;
      };
    } else {
      imageCacheRef.current = null;
    }
  }, [image]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleMobileFitResize = () => {
      if (window.innerWidth < 768 && imageCacheRef.current) {
        fitImageToScreen(imageCacheRef.current);
      }
    };
    const rafId = requestAnimationFrame(handleMobileFitResize);
    window.addEventListener("resize", handleMobileFitResize);
    window.addEventListener("orientationchange", handleMobileFitResize);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleMobileFitResize);
      window.removeEventListener("orientationchange", handleMobileFitResize);
    };
  }, [isPreviewMode, projects.length]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      
      const newWidth = e.clientX;
      const maxWidth = window.innerWidth * 0.5;
      if (newWidth > 200 && newWidth < maxWidth) {
        setSidebarWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  const [fontsLoadedTick, setFontsLoadedTick] = useState(0);
  const fontsCatalogLoadedRef = useRef(false);
  const fontsFetchPromiseRef = useRef<Promise<Font[]> | null>(null);
  const inFlightFontLoadsRef = useRef<Map<string, Promise<void>>>(new Map());

  const isFamilyLoadedInDoc = (familyName: string): boolean => {
    if (typeof document === "undefined" || !document.fonts) return false;
    const targetClean = familyName.replace(/^["']|["']$/g, "").trim().toLowerCase();
    const targetNorm = normalizeFontLookup(familyName);
    return Array.from(document.fonts.values()).some(face => {
      if (face.status !== "loaded") return false;
      const faceClean = face.family.replace(/^["']|["']$/g, "").trim().toLowerCase();
      return faceClean === targetClean || normalizeFontLookup(faceClean) === targetNorm;
    });
  };

  const registerFamilyBuffer = async (
    familyName: string,
    buffer: ArrayBuffer,
    getBlobInfo: () => { blobUrl: string; format: string }
  ) => {
    if (!familyName || isFamilyLoadedInDoc(familyName)) return;

    try {
      const fontFace = new FontFace(familyName, buffer.slice(0));
      const loadedFace = await fontFace.load();
      document.fonts.add(loadedFace);
      const { blobUrl, format } = getBlobInfo();
      injectStyleSheetFontFace(familyName, blobUrl, format);
      return;
    } catch {
      const { blobUrl, format } = getBlobInfo();
      injectStyleSheetFontFace(familyName, blobUrl, format);
      try {
        await document.fonts.load(`16px "${escapeCssFontFamily(familyName)}"`);
      } catch (_) {}
    }
  };

  const loadSingleFont = async (font: Font): Promise<void> => {
    const fontFamily = font.name;
    if (!fontFamily) return;

    const existing = inFlightFontLoadsRef.current.get(fontFamily.toLowerCase());
    if (existing) return existing;

    const task = (async () => {
      const candidateFamilies = generateFontAliases(fontFamily);
      if (candidateFamilies.every(isFamilyLoadedInDoc)) return;

      const baseUrl = font.url.startsWith("/") ? font.url : `/fonts/${encodeURIComponent(font.url)}`;
      const primaryUrl = baseUrl.includes("?") ? baseUrl : `${baseUrl}?v=3`;

      const fetchFontBuffer = async (targetUrl: string, forceReload = false): Promise<ArrayBuffer> => {
        const response = await fetch(targetUrl, forceReload ? { cache: "reload" } : undefined);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} (${response.statusText})`);
        }
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength < 64) {
          throw new Error(`Invalid font payload (${buffer.byteLength} bytes)`);
        }
        return buffer;
      };

      try {
        let buffer: ArrayBuffer;
        try {
          buffer = await fetchFontBuffer(primaryUrl, false);
        } catch {
          const retryUrl = `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}bust=${Date.now()}`;
          buffer = await fetchFontBuffer(retryUrl, true);
        }

        let cachedBlobInfo: { blobUrl: string; format: string } | null = null;
        const getBlobInfo = () => {
          if (!cachedBlobInfo) {
            const { mime, format } = detectFontMimeAndFormat(buffer);
            cachedBlobInfo = {
              blobUrl: URL.createObjectURL(new Blob([buffer], { type: mime })),
              format,
            };
          }
          return cachedBlobInfo;
        };

        for (const fam of candidateFamilies) {
          try {
            await registerFamilyBuffer(fam, buffer, getBlobInfo);
          } catch {
            // Ignore secondary alias registration error if primary succeeded
          }
        }
        setFontsLoadedTick(t => t + 1);
      } catch (e) {
        console.error(`Failed to load font: "${fontFamily}" from ${font.url}`, e);
      } finally {
        inFlightFontLoadsRef.current.delete(fontFamily.toLowerCase());
      }
    })();

    inFlightFontLoadsRef.current.set(fontFamily.toLowerCase(), task);
    return task;
  };

  const ensureFontsLoadedForFamilies = async (targetNames: string[], fontCatalog = fonts) => {
    if (!fontCatalog.length || !targetNames.length) return;
    const needed = new Map<string, Font>();
    for (const rawName of targetNames) {
      if (!rawName || isGenericCssFont(rawName)) continue;
      const norm = normalizeFontLookup(rawName);
      const match = fontCatalog.find(
        f => f.name === rawName || normalizeFontLookup(f.name) === norm
      );
      if (match && !needed.has(match.name.toLowerCase())) {
        needed.set(match.name.toLowerCase(), match);
      }
    }
    if (needed.size === 0) return;
    const queue = Array.from(needed.values());
    const concurrency = Math.min(2, queue.length);
    let cursor = 0;
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (cursor < queue.length) {
          const item = queue[cursor++];
          if (item) await loadSingleFont(item);
        }
      })
    );
  };

  const fetchFonts = async (force = false): Promise<Font[]> => {
    if (!force && fontsCatalogLoadedRef.current && fonts.length > 0) {
      return fonts;
    }
    if (!force && fontsFetchPromiseRef.current) {
      return fontsFetchPromiseRef.current;
    }

    const reqPromise = (async (): Promise<Font[]> => {
      try {
        const res = await fetch("/api/fonts", force ? { cache: "no-store" } : undefined);
        if (!res.ok) {
          console.error(`Failed to fetch fonts: ${res.status} ${res.statusText}`);
          return fonts;
        }
        const data = await res.json();

        if (!Array.isArray(data)) {
          console.error("Received non-array data for fonts:", data);
          setFonts([]);
          return [];
        }

        const extRank = (raw: string) => {
          const lower = raw.toLowerCase();
          if (lower.endsWith(".woff2")) return 0;
          if (lower.endsWith(".woff")) return 1;
          if (lower.endsWith(".ttf")) return 2;
          if (lower.endsWith(".otf")) return 3;
          return 4;
        };
        const dedupedByFamily = new Map<string, Font>();
        for (const font of data) {
          const rawName = String(font.name || "");
          const fontFamily = rawName.replace(/\.(woff2?|ttf|otf)$/i, "") || rawName;
          if (!fontFamily) continue;
          const key = fontFamily.toLowerCase();
          const prev = dedupedByFamily.get(key);
          if (!prev || extRank(rawName) < extRank(prev.rawName || prev.url)) {
            dedupedByFamily.set(key, { name: fontFamily, rawName, url: font.url });
          }
        }
        const apiFonts = Array.from(dedupedByFamily.values());
        fontsCatalogLoadedRef.current = true;
        setFonts(apiFonts);

        // Register lightweight CSS @font-face rules immediately (zero network cost until rendered)
        for (const font of apiFonts) {
          const rawUrl = font.url.startsWith("/") ? font.url : `/fonts/${encodeURIComponent(font.url)}`;
          const primaryUrl = rawUrl.includes("?") ? rawUrl : `${rawUrl}?v=3`;
          const ext = font.url.toLowerCase();
          const fmt = ext.includes(".woff2") ? "woff2" : ext.includes(".woff") ? "woff" : ext.includes(".otf") ? "opentype" : "truetype";
          const aliases = generateFontAliases(font.name);
          for (const alias of aliases) {
            injectStyleSheetFontFace(alias, primaryUrl, fmt);
          }
        }

        return apiFonts;
      } catch (err) {
        console.error("Failed to fetch fonts", err);
        return fonts;
      } finally {
        fontsFetchPromiseRef.current = null;
      }
    })();

    fontsFetchPromiseRef.current = reqPromise;
    return reqPromise;
  };

  // Load ONLY fonts used by active layers and user's default font on-demand
  useEffect(() => {
    if (fonts.length === 0) return;
    const neededFamilies: string[] = [];
    if (user?.defaultFont) neededFamilies.push(user.defaultFont);
    for (const layer of layers) {
      if (layer.visible === false) continue;
      if (layer.fontFamily) neededFamilies.push(layer.fontFamily);
      if (layer.hasSuffixList && layer.suffixFontFamily) neededFamilies.push(layer.suffixFontFamily);
    }
    if (neededFamilies.length > 0) {
      ensureFontsLoadedForFamilies(neededFamilies, fonts);
    }
  }, [fonts, layers, user?.defaultFont]);

  const fetchProjects = async () => {
    if (!user) return;
    setIsProjectsLoading(true);
    try {
      const res = await fetch(`/api/images?username=${user.username}`);
      const data = await res.json();
      if (Array.isArray(data)) {
        setProjects(data);
        
        // Auto-select the last edited project
        if (data.length > 0 && !currentProjectId) {
          const lastProject = [...data].sort((a, b) => {
            const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return timeB - timeA;
          })[0];
          if (lastProject) loadProject(lastProject);
        }
      } else {
        console.error("Received non-array data for projects:", data);
        setProjects([]);
      }
    } catch (err) {
      console.error("Failed to fetch projects", err);
    } finally {
      setIsProjectsLoading(false);
    }
  };

  const recordCreationEvent = async (projectId: string | null, type: 'copy' | 'download' | 'share', count = 1) => {
    if (!projectId) return;

    // 1. Optimistic update
    setProjects(prev => prev.map(p => {
      if (p.id !== projectId) return p;
      const copies = (p.copiesCount || 0) + (type === 'copy' ? count : 0);
      const downloads = (p.downloadsCount || 0) + (type === 'download' ? count : 0);
      const shares = (p.sharesCount || 0) + (type === 'share' ? count : 0);
      return {
        ...p,
        copiesCount: copies,
        downloadsCount: downloads,
        sharesCount: shares,
        creationsCount: copies + downloads + shares
      };
    }));

    // 2. Persist to API
    try {
      const res = await fetch(`/api/images/${projectId}/creation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, username: user?.username, count })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.creationsCount !== undefined) {
          setProjects(prev => prev.map(p => p.id === projectId ? {
            ...p,
            copiesCount: data.copiesCount,
            downloadsCount: data.downloadsCount,
            sharesCount: data.sharesCount,
            creationsCount: data.creationsCount
          } : p));
        }
      }
    } catch (err) {
      console.error("Failed to record creation metric:", err);
    }
  };

  // Fetch detailed metrics for the selectedStatsProject when range/dates change
  useEffect(() => {
    if (!selectedStatsProject) {
      setMetricsData(null);
      return;
    }

    let isMounted = true;
    const fetchImageMetrics = async () => {
      setIsMetricsLoading(true);
      try {
        let url = `/api/images/${selectedStatsProject.id}/metrics?range=${metricsDateRange}`;
        if (metricsDateRange === 'custom') {
          if (metricsCustomStartDate && metricsCustomEndDate) {
            url += `&startDate=${encodeURIComponent(metricsCustomStartDate + 'T00:00:00.000')}&endDate=${encodeURIComponent(metricsCustomEndDate + 'T23:59:59.999')}`;
          }
        }
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          if (isMounted) {
            setMetricsData({
              copiesCount: Number(data.copiesCount || 0),
              downloadsCount: Number(data.downloadsCount || 0),
              sharesCount: Number(data.sharesCount || 0),
              creationsCount: Number(data.creationsCount || 0),
            });
          }
        }
      } catch (err) {
        console.error("Error fetching metrics:", err);
      } finally {
        if (isMounted) setIsMetricsLoading(false);
      }
    };

    fetchImageMetrics();

    return () => {
      isMounted = false;
    };
  }, [selectedStatsProject?.id, metricsDateRange, metricsCustomStartDate, metricsCustomEndDate]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setError("Please enter both username and password");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: cleanUsername, password }),
        signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(25000)
          : undefined,
      });
      const data = await res.json().catch(() => ({ success: false, message: "Unable to sign in right now. Please try again." }));
      if (res.ok && data.success) {
        setUser({ 
          username: data.username, 
          role: data.role, 
          selectedFonts: data.selectedFonts,
          defaultFont: data.defaultFont,
          defaultFontSize: data.defaultFontSize,
          defaultFontColor: data.defaultFontColor
        });
      } else {
        setError(data.message || "Invalid username or password");
      }
    } catch (err: any) {
      if (err?.name === "TimeoutError" || err?.name === "AbortError") {
        setError("Login timed out while waiting for database. Please try again in a moment.");
      } else {
        setError("Unable to reach server. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (!trimmedUser) {
      setError("Please enter a username");
      return;
    }
    if (trimmedUser.length < 2) {
      setError("Username must be at least 2 characters long");
      return;
    }
    if (!password) {
      setError("Please enter a password");
      return;
    }
    if (password.length < 4) {
      setError("Password must be at least 4 characters long");
      return;
    }
    if (password !== registerConfirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: trimmedUser, password }),
      });
      const data = await res.json();
      if (data.success) {
        setUser({ 
          username: data.username, 
          role: data.role, 
          selectedFonts: data.selectedFonts || [],
          defaultFont: data.defaultFont,
          defaultFontSize: data.defaultFontSize,
          defaultFontColor: data.defaultFontColor
        });
        setNotification({ message: "Account created successfully! Welcome to FontOverlay Pro.", type: 'success' });
      } else {
        setError(data.message || "Registration failed");
      }
    } catch (err) {
      setError("Failed to create account. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setNotification({ message: "Passwords do not match", type: 'error' });
      return;
    }
    try {
      const res = await fetch("/api/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          username: user?.username, 
          oldPassword, 
          newPassword 
        }),
      });
      const data = await res.json();
      if (data.success) {
        setNotification({ message: "Password changed successfully", type: 'success' });
        setShowChangePasswordModal(false);
        setOldPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } else {
        setNotification({ message: data.message || "Failed to change password", type: 'error' });
      }
    } catch (err) {
      console.error("Failed to change password", err);
      setNotification({ message: "Failed to change password", type: 'error' });
    }
  };

  const adminUsersFetchPromiseRef = useRef<Promise<void> | null>(null);
  const adminMetricsFetchPromiseRef = useRef<Promise<void> | null>(null);

  const fetchAllUsers = async () => {
    if (!user || user.role !== 'admin') return;
    if (adminUsersFetchPromiseRef.current) {
      return adminUsersFetchPromiseRef.current;
    }

    const task = (async () => {
      try {
        const res = await fetch(`/api/v1/update`, {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            'x-sync-auth': btoa(user.username) 
          },
          body: JSON.stringify({ a: 'l' })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          const msg = data?.message || (res.status === 503
            ? "Database is temporarily busy. Please try again in a moment."
            : `Failed to load users (${res.status})`);
          console.warn(`Fetch users unavailable (${res.status}):`, msg);
          setNotification({ message: msg, type: 'error' });
          return;
        }
        if (data?.success) {
          setAllUsers(data.users);
        } else {
          console.warn("Fetch users failed:", data?.message);
        }
      } catch (err) {
        console.warn("Failed to fetch users", err);
      } finally {
        adminUsersFetchPromiseRef.current = null;
      }
    })();

    adminUsersFetchPromiseRef.current = task;
    return task;
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || user.role !== 'admin' || !editingUser) return;
    try {
      const res = await fetch(`/api/v1/update`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-sync-auth": btoa(user.username)
        },
        body: JSON.stringify({ 
          a: 'u',
          id: editingUser.username,
          c: userManagementPassword,
          t: editingUser.role
        }),
      });
      const data = await res.json();
      if (data.success) {
        setNotification({ message: "User updated successfully", type: 'success' });
        setEditingUser(null);
        setUserManagementPassword("");
        fetchAllUsers();
      } else {
        setNotification({ message: data.message || "Failed to update user", type: 'error' });
      }
    } catch (err) {
      console.error("Failed to update user", err);
      setNotification({ message: "Failed to update user", type: 'error' });
    }
  };

  const handleDeleteUser = async (usernameToDelete: string) => {
    if (!user || user.role !== 'admin') return;
    try {
      const res = await fetch(`/api/v1/update`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-sync-auth": btoa(user.username)
        },
        body: JSON.stringify({ 
          a: 'd',
          id: usernameToDelete
        }),
      });
      const data = await res.json();
      if (data.success) {
        fetchAllUsers();
        setNotification({ message: "User deleted successfully", type: 'success' });
      } else {
        setNotification({ message: data.message || "Failed to delete user", type: 'error' });
      }
    } catch (err) {
      console.error("Failed to delete user", err);
      setNotification({ message: "Failed to delete user", type: 'error' });
    }
  };

  const openCopyProjectModal = (proj: { id: string; name: string; username: string; imageUrl: string; isLocked?: boolean }) => {
    if (!user || user.role !== 'admin') return;
    setCopyProjectTarget(proj);
    setCopyProjectSelectedUsers([]);
    setCopyProjectNewName(proj.name);
    setCopyProjectIncludeDataList(true);
    setCopyProjectIncludeSettings(true);
    setCopyProjectPreserveLock(false);
    setCopyProjectUserSearch("");
    if (allUsers.length === 0) {
      fetchAllUsers();
    }
  };

  const toggleCopyTargetUser = (targetUsername: string) => {
    setCopyProjectSelectedUsers(prev =>
      prev.includes(targetUsername)
        ? prev.filter(u => u !== targetUsername)
        : [...prev, targetUsername]
    );
  };

  const handleCopyProjectToAccounts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || user.role !== 'admin' || !copyProjectTarget) return;
    if (copyProjectSelectedUsers.length === 0) {
      setNotification({ message: "Please select at least one target account", type: 'error' });
      return;
    }

    setIsCopyingProject(true);
    try {
      const res = await fetch(`/api/admin/projects/${encodeURIComponent(copyProjectTarget.id)}/copy`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-sync-auth": btoa(user.username),
        },
        body: JSON.stringify({
          targetUsernames: copyProjectSelectedUsers,
          newName: copyProjectNewName.trim() || copyProjectTarget.name,
          includeDataList: copyProjectIncludeDataList,
          includeDataSettings: copyProjectIncludeSettings,
          preserveLock: copyProjectPreserveLock,
        }),
      });
      const data = await res.json().catch(() => ({ success: false, message: "Server error" }));
      if (!res.ok || !data.success) {
        setNotification({ message: data.message || "Failed to copy project", type: 'error' });
        return;
      }

      const copiedProjects: ImageProject[] = Array.isArray(data.copiedProjects) ? data.copiedProjects : [];
      const copiedForCurrentUser = copiedProjects.filter(p => p.username === user.username);
      if (copiedForCurrentUser.length > 0) {
        setProjects(prev => [...copiedForCurrentUser, ...prev]);
      }

      if (showUserManagementModal && adminMetricsData) {
        fetchAdminCreationMetrics(adminMetricsRange, adminMetricsStartDate, adminMetricsEndDate, adminMetricsUserFilter);
      }

      const targetSummary =
        copyProjectSelectedUsers.length === 1
          ? copyProjectSelectedUsers[0]
          : `${copyProjectSelectedUsers.length} accounts`;
      const dataNote =
        data.copiedDataRows > 0 && copyProjectIncludeDataList
          ? ` (with ${data.copiedDataRows} saved data ${data.copiedDataRows === 1 ? "row" : "rows"})`
          : "";
      setNotification({
        message: `Project "${copyProjectNewName.trim() || copyProjectTarget.name}" copied to ${targetSummary}${dataNote}`,
        type: 'success',
      });
      setCopyProjectTarget(null);
    } catch (err) {
      console.error("Failed to copy project:", err);
      setNotification({ message: "Failed to copy project to selected account(s)", type: 'error' });
    } finally {
      setIsCopyingProject(false);
    }
  };

  const fetchAdminCreationMetrics = async (
    range = adminMetricsRange,
    start = adminMetricsStartDate,
    end = adminMetricsEndDate,
    userFilter = adminMetricsUserFilter
  ) => {
    if (!user || user.role !== 'admin') return;
    if (adminMetricsFetchPromiseRef.current) {
      return adminMetricsFetchPromiseRef.current;
    }

    const task = (async () => {
      setIsAdminMetricsLoading(true);
      try {
        let url = `/api/admin/creation-metrics?range=${range}`;
        if (range === 'custom') {
          if (start) url += `&startDate=${encodeURIComponent(start + 'T00:00:00.000')}`;
          if (end) url += `&endDate=${encodeURIComponent(end + 'T23:59:59.999')}`;
        }
        if (userFilter) {
          url += `&username=${encodeURIComponent(userFilter)}`;
        }
        const res = await fetch(url);
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          const msg = data?.message || (res.status === 503
            ? "Database is temporarily busy. Please try again in a moment."
            : `Failed to load metrics (${res.status})`);
          console.warn(`Fetch admin metrics unavailable (${res.status}):`, msg);
          setNotification({ message: msg, type: 'error' });
          return;
        }
        if (data?.success) {
          setAdminMetricsData(data);
        }
      } catch (err) {
        console.warn("Failed to fetch admin creation metrics", err);
      } finally {
        setIsAdminMetricsLoading(false);
        adminMetricsFetchPromiseRef.current = null;
      }
    })();

    adminMetricsFetchPromiseRef.current = task;
    return task;
  };

  useEffect(() => {
    if (!showUserManagementModal || user?.role !== 'admin') return;
    let cancelled = false;
    (async () => {
      await fetchAllUsers();
      if (!cancelled && adminMetricsRange !== 'custom') {
        await fetchAdminCreationMetrics(adminMetricsRange, '', '', adminMetricsUserFilter);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showUserManagementModal, adminMetricsRange, adminMetricsUserFilter]);

  const saveProject = async () => {
    if (!user || !image) return;
    setIsSaving(true);
    const projectId = currentProjectId || Math.random().toString(36).substr(2, 9);
    
    // Find existing project in the state or current projects
    const existingProject = projects.find(p => p.id === projectId);
    
    const projectName = existingProject ? existingProject.name : (currentProjectId ? `Project ${new Date().toLocaleDateString()}` : `New Project`);
    const isLocked = existingProject?.isLocked || false;

    const layersToPersist = isLocked && existingProject
      ? existingProject.layers.map((orig) => {
          const current = layers.find((l) => l.id === orig.id);
          if (!current) return orig;
          return {
            ...orig,
            text: current.text,
            selectedSuffix: current.selectedSuffix,
            resetAfterCopy: current.resetAfterCopy,
            visible: current.visible,
          };
        })
      : layers;

    // Only send the image blob if it is a brand new data: URL not yet persisted
    const isDataUrl = typeof image === 'string' && image.startsWith('data:');

    const project: ImageProject = {
      id: projectId,
      username: user.username,
      imageUrl: isDataUrl ? image : (existingProject?.imageUrl || `/api/images/${projectId}/image`),
      layers: layersToPersist,
      name: projectName,
      createdAt: existingProject?.createdAt || new Date().toISOString(),
      isLocked: isLocked,
    };

    try {
      // Lightweight payload: only send imageUrl if it's a new data URL
      const payload: any = {
        id: projectId,
        username: user.username,
        layers: layersToPersist,
        name: projectName,
        isLocked,
      };
      if (isDataUrl) {
        payload.imageUrl = image;
      }

      const res = await fetch("/api/images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const resData = await res.json().catch(() => ({}));
        setCurrentProjectId(projectId);
        lastSavedLayersRef.current = JSON.stringify(layers);

        // If newly saved from data URL, transition local image to endpoint URL
        if (resData.imageUrl) {
          project.imageUrl = resData.imageUrl;
          if (isDataUrl) {
            setImage(resData.imageUrl);
          }
        }

        setProjects(prev => {
          const exists = prev.some(p => p.id === project.id);
          if (exists) {
            return prev.map(p => p.id === project.id ? { ...project, imageUrl: p.imageUrl || project.imageUrl } : p);
          }
          return [project, ...prev];
        });
      } else {
        console.error("Failed to save project:", await res.text());
      }
    } catch (err) {
      console.error("Failed to save project", err);
    } finally {
      setIsSaving(false);
    }
  };

  const deleteProject = (id: string) => {
    setProjectToDeleteId(id);
  };

  const confirmDeleteProject = async () => {
    if (!projectToDeleteId) return;
    
    // Save current list for potential rollback
    const previousProjects = [...projects];
    const isCurrentProject = currentProjectId === projectToDeleteId;
    
    // Optimistic update
    setProjects(prev => prev.filter(p => p.id !== projectToDeleteId));
    if (isCurrentProject) {
      setCurrentProjectId(null);
      setImage(null);
      setLayers([]);
    }
    
    try {
      const res = await fetch(`/api/images/${projectToDeleteId}`, { method: "DELETE" });
      if (!res.ok) {
        throw new Error("Failed to delete project from server");
      }
    } catch (err) {
      console.error("Failed to delete project", err);
      // Rollback on error
      setProjects(previousProjects);
      if (isCurrentProject) {
        const deletedProject = previousProjects.find(p => p.id === projectToDeleteId);
        if (deletedProject) loadProject(deletedProject);
      }
      setNotification({ message: "Failed to delete project. Please try again.", type: 'error' });
    } finally {
      setProjectToDeleteId(null);
    }
  };

  const toggleProjectLock = async (idOrEvent?: string | React.MouseEvent) => {
    const targetId = typeof idOrEvent === 'string' ? idOrEvent : currentProjectId;
    if (!targetId) return;
    const project = projects.find(p => p.id === targetId);
    if (!project) return;

    const newLockedStatus = !project.isLocked;
    const effectiveLayers = targetId === currentProjectId ? layers : project.layers;
    
    // When locking, immediately hide properties by clearing active layer selection
    if (newLockedStatus && targetId === currentProjectId) {
      setSelectedLayerId(null);
    }

    // Update local state first for immediate feedback
    setProjects(prev => prev.map(p => p.id === targetId ? { ...p, isLocked: newLockedStatus, layers: effectiveLayers } : p));
    
    try {
      const res = await fetch("/api/images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: project.id,
          username: user?.username || project.username,
          layers: effectiveLayers,
          name: project.name,
          isLocked: newLockedStatus,
        }),
      });
      if (res.ok) {
        if (targetId === currentProjectId) {
          lastSavedLayersRef.current = JSON.stringify(effectiveLayers);
        }
        setNotification({ message: `Project ${newLockedStatus ? 'locked' : 'unlocked'}`, type: 'success' });
      }
    } catch (err) {
      console.error("Failed to toggle project lock", err);
    }
  };

  const exportLayers = (idOrEvent?: string | React.MouseEvent, projectLayers?: TextLayer[]) => {
    const targetId = typeof idOrEvent === 'string' ? idOrEvent : currentProjectId;
    const targetLayers = projectLayers || layers;
    
    if (targetLayers.length === 0) {
      setNotification({ message: "No layers to export", type: 'error' });
      return;
    }

    const project = projects.find(p => p.id === targetId);
    const dateStr = new Date().toISOString().split('T')[0];
    const baseName = project?.name || 'layers';
    const fileName = `${baseName}_layers_${dateStr}.json`;
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(targetLayers));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href",     dataStr);
    downloadAnchorNode.setAttribute("download", fileName);
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
    setNotification({ message: "Layers exported successfully", type: 'success' });
  };

  const importLayers = (e: React.ChangeEvent<HTMLInputElement>, projectId?: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const targetId = projectId || currentProjectId;
    const targetProject = projects.find(p => p.id === targetId);
    
    if (targetProject?.isLocked) {
      setNotification({ message: "Cannot import layers to a locked project", type: 'error' });
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const importedLayers = JSON.parse(event.target?.result as string);
        if (Array.isArray(importedLayers)) {
          const validLayers = importedLayers.map(l => ({
            ...l,
            id: l.id || Math.random().toString(36).substr(2, 9)
          }));
          
          if (targetId === currentProjectId) {
            setLayers(validLayers);
          } else if (targetProject) {
            // Import to another project, we need to save it back
            const updatedProject = { ...targetProject, layers: validLayers };
            try {
              await fetch("/api/images", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(updatedProject),
              });
              setProjects(prev => prev.map(p => p.id === targetId ? updatedProject : p));
            } catch (err) {
              console.error("Failed to save imported layers to project", err);
            }
          }
          
          setNotification({ message: "Layers imported successfully", type: 'success' });
        } else {
          throw new Error("Invalid format");
        }
      } catch (err) {
        console.error("Import error:", err);
        setNotification({ message: "Failed to import layers. Invalid JSON file.", type: 'error' });
      }
    };
    reader.readAsText(file);
    e.target.value = ''; // Reset input
  };

  const loadProject = (project: ImageProject) => {
    // Persist any unsaved layer text/settings on the current project before switching
    if (
      currentProjectId &&
      currentProjectId !== project.id &&
      JSON.stringify(layers) !== lastSavedLayersRef.current
    ) {
      void saveProject();
    }
    setCurrentProjectId(project.id);
    setImage(project.imageUrl);
    const preparedLayers = project.layers.map(l => ({
      ...l,
      text: l.text ?? "",
      name: l.name || l.text || "Text Layer",
    }));
    setLayers(preparedLayers);
    lastSavedLayersRef.current = JSON.stringify(preparedLayers);
    setSelectedLayerId(null);
  };

  const onDrop = async (acceptedFiles: File[]) => {
    console.log("onDrop triggered with files:", acceptedFiles.map(f => f.name));
    if (!acceptedFiles.length) {
      console.warn("onDrop: No files accepted by dropzone");
      return;
    }
    
    if (!user) {
      console.error("onDrop: User is not logged in, cannot upload");
      setNotification({ message: "Please sign in to upload images.", type: 'error' });
      return;
    }

    setLoading(true); // Show loading state during upload
    try {
      for (const file of acceptedFiles) {
        console.log(`Processing image: ${file.name} (${file.size} bytes)`);
        
        // Convert to base64
        const reader = new FileReader();
        const base64Promise = new Promise<string>((resolve, reject) => {
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = (e) => reject(e);
          reader.readAsDataURL(file);
        });
        
        const base64 = await base64Promise;
        const projectId = Math.random().toString(36).substr(2, 9);
        const fileName = file.name.split('.').slice(0, -1).join('.') || file.name;
        
        const project: ImageProject = {
          id: projectId,
          username: user.username,
          imageUrl: base64,
          layers: [],
          name: fileName,
          createdAt: new Date().toISOString(),
        };

        console.log(`Saving project with base64 image for ${file.name}...`);
        const saveRes = await fetch("/api/images", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(project),
        });
        
        if (!saveRes.ok) {
          console.error(`Failed to save project for ${file.name}`);
          throw new Error(`Failed to save project for ${file.name}`);
        } else {
          console.log(`Project saved successfully for ${file.name}`);
        }

        const resData = await saveRes.json().catch(() => ({}));
        const serverImageUrl = resData.imageUrl || `/api/images/${projectId}/image`;
        project.imageUrl = serverImageUrl;
        
        // If it's the last one, load it
        if (file === acceptedFiles[acceptedFiles.length - 1]) {
          console.log(`Loading last uploaded image: ${file.name}`);
          setImage(serverImageUrl);
          setLayers([]);
          lastSavedLayersRef.current = JSON.stringify([]);
          setCurrentProjectId(projectId);
          setSelectedLayerId(null);
          setProjects(prev => [project, ...prev]);
        }
      }
    } catch (err) {
      console.error("Critical upload error:", err);
      setNotification({ message: err instanceof Error ? err.message : "An error occurred during processing.", type: 'error' });
    } finally {
      setLoading(false);
    }
    await fetchProjects();
  };

  const { getRootProps: getSidebarRootProps, getInputProps: getSidebarInputProps, isDragActive: isSidebarDragActive } = useDropzone({
    onDrop,
    onDropRejected: (fileRejections) => {
      console.error("Sidebar files rejected:", fileRejections);
      setNotification({ message: "Some files were rejected. Please upload only images.", type: 'error' });
    },
    accept: { "image/*": [] },
    multiple: true,
  } as any);

  const { getRootProps: getMainRootProps, getInputProps: getMainInputProps, isDragActive: isMainDragActive } = useDropzone({
    onDrop,
    onDropRejected: (fileRejections) => {
      console.error("Main area files rejected:", fileRejections);
      setNotification({ message: "Some files were rejected. Please upload only images.", type: 'error' });
    },
    accept: { "image/*": [] },
    multiple: true,
  } as any);

  const handleFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList: File[] = e.target.files ? Array.from<File>(e.target.files) : [];
    if (fileList.length === 0) return;

    const allowedExts = new Set(["woff", "woff2", "ttf", "otf"]);
    const validFiles = fileList.filter(f => {
      const ext = f.name.split(".").pop()?.toLowerCase() || "";
      return allowedExts.has(ext);
    });

    if (validFiles.length === 0) {
      setNotification({ message: "Supported font formats: .woff2, .woff, .ttf, .otf", type: "error" });
      e.target.value = "";
      return;
    }

    setIsFontLoading(true);
    let uploadedCount = 0;
    let lastError = "";

    try {
      for (const file of validFiles) {
        const formData = new FormData();
        formData.append("font", file);
        const res = await fetch("/api/upload-font", {
          method: "POST",
          body: formData,
        });
        const data = await res.json().catch(() => ({ success: false, message: `HTTP ${res.status}` }));
        if (res.ok && data.success) {
          uploadedCount++;
        } else {
          lastError = data.message || `Upload failed (${res.status})`;
        }
      }
      if (uploadedCount > 0) {
        await fetchFonts(true);
        setNotification({
          message: uploadedCount === 1 ? "Font uploaded and activated!" : `${uploadedCount} fonts uploaded and activated!`,
          type: "success",
        });
      } else {
        setNotification({ message: lastError || "Font upload failed.", type: "error" });
      }
    } catch (err) {
      console.error("Font upload failed:", err);
      setNotification({ message: "Failed to upload font. Please try again.", type: "error" });
    } finally {
      setIsFontLoading(false);
      e.target.value = "";
    }
  };

  const deleteFont = async (fontName: string) => {
    try {
      const res = await fetch(`/api/fonts/${encodeURIComponent(fontName)}`, { method: "DELETE" });
      if (res.ok) {
        await fetchFonts(true);
      }
    } catch (err) {
      console.error("Failed to delete font", err);
    }
  };

  const renameProject = async (id: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const project = projects.find(p => p.id === id);
    if (!project || project.name === trimmed) return;
    
    // Optimistic local update
    setProjects(prev => prev.map(p => p.id === id ? { ...p, name: trimmed } : p));

    try {
      const res = await fetch("/api/images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: project.id,
          username: user?.username || project.username,
          layers: project.layers,
          name: trimmed,
          isLocked: project.isLocked,
        }),
      });
      if (res.ok) {
        setNotification({ message: `Project renamed to "${trimmed}"`, type: 'success' });
      } else {
        setNotification({ message: "Failed to update project name on server.", type: 'error' });
      }
    } catch (err) {
      console.error("Failed to rename project", err);
      setNotification({ message: "Failed to rename project.", type: 'error' });
    }
  };

  const triggerChangeProjectImage = (targetProjectId?: string) => {
    const pid = targetProjectId || currentProjectId;
    if (!pid) {
      setNotification({ message: "Please select a project first.", type: "error" });
      return;
    }
    pendingChangeImageProjectIdRef.current = pid;
    if (changeProjectImageInputRef.current) {
      changeProjectImageInputRef.current.value = "";
      changeProjectImageInputRef.current.click();
    }
  };

  const handleChangeProjectImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const targetId = pendingChangeImageProjectIdRef.current || currentProjectId;
    if (!file || !targetId) {
      pendingChangeImageProjectIdRef.current = null;
      return;
    }

    if (file.type && !file.type.startsWith("image/")) {
      setNotification({ message: "Please select a valid image file.", type: "error" });
      pendingChangeImageProjectIdRef.current = null;
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl.startsWith("data:image/")) {
        setNotification({ message: "Invalid image data.", type: "error" });
        pendingChangeImageProjectIdRef.current = null;
        return;
      }

      setIsUpdatingProjectImage(true);
      setImageUpdateTargetProjectId(targetId);

      try {
        const res = await fetch(`/api/projects/${encodeURIComponent(targetId)}/default-image`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageData: dataUrl }),
        });

        const rawText = await res.text();
        let resData: any = {};
        try {
          resData = rawText ? JSON.parse(rawText) : {};
        } catch {
          resData = {};
        }

        if (!res.ok || !resData?.imageUrl) {
          throw new Error(resData?.message || `Failed to update project image (${res.status})`);
        }

        const newUrl: string = resData.imageUrl;
        setProjects(prev => prev.map(p => (p.id === targetId ? { ...p, imageUrl: newUrl } : p)));
        setSelectedStatsProject(prev => (prev && prev.id === targetId ? { ...prev, imageUrl: newUrl } : prev));
        if (currentProjectId === targetId) {
          setImage(newUrl);
        }

        const targetProjectName = projects.find(p => p.id === targetId)?.name;
        setNotification({
          message: targetProjectName ? `Updated image for "${targetProjectName}"` : "Project image updated!",
          type: "success",
        });
      } catch (err) {
        console.error("Failed to update project image:", err);
        setNotification({
          message: err instanceof Error ? err.message : "Failed to update project image.",
          type: "error",
        });
      } finally {
        setIsUpdatingProjectImage(false);
        setImageUpdateTargetProjectId(null);
        pendingChangeImageProjectIdRef.current = null;
      }
    };
    reader.onerror = () => {
      setNotification({ message: "Failed to read the selected image file.", type: "error" });
      pendingChangeImageProjectIdRef.current = null;
    };
    reader.readAsDataURL(file);
  };

  const updatePreferences = async (preferences: Partial<User> | string[]) => {
    if (!user) return;
    const payload = Array.isArray(preferences) ? { selectedFonts: preferences } : preferences;
    
    // Optimistic update
    const previousUser = { ...user };
    const newUser = { ...user, ...payload };
    setUser(newUser);
    
    try {
      const res = await fetch("/api/user/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: user.username, ...payload }),
      });
      if (!res.ok) {
        throw new Error("Server error updating preferences");
      }
    } catch (err) {
      console.error("Failed to update preferences", err);
      // Rollback on error
      setUser(previousUser);
      setNotification({ message: "Failed to save preferences", type: 'error' });
    }
  };

  const prefDebounceRef = useRef<NodeJS.Timeout | null>(null);

  const debouncedUpdatePreferences = (preferences: Partial<User>) => {
    if (!user) return;
    
    // Update local state immediately for snappy UI
    setUser({ ...user, ...preferences });
    
    // Debounce the server call
    if (prefDebounceRef.current) clearTimeout(prefDebounceRef.current);
    prefDebounceRef.current = setTimeout(() => {
      updatePreferences(preferences);
    }, 500);
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || user.role !== 'admin') return;
    setIsCreatingAccount(true);
    try {
      const res = await fetch("/api/v1/update", {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-sync-auth": btoa(user.username)
        },
        body: JSON.stringify({ 
          a: 'c',
          id: newAccountUsername,
          c: newAccountPassword,
          t: 'user'
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        console.error(`Create account failed with status ${res.status}:`, text);
        throw new Error(`Server returned ${res.status}`);
      }
      const data = await res.json();
      if (data.success) {
        setNewAccountUsername("");
        setNewAccountPassword("");
        await fetchAllUsers();
        setNotification({ message: "Account created successfully!", type: 'success' });
      } else {
        setNotification({ message: data.message || "Failed to create account", type: 'error' });
      }
    } catch (err) {
      console.error("Failed to create account", err);
      setNotification({ message: "Failed to create account", type: 'error' });
    } finally {
      setIsCreatingAccount(false);
    }
  };

  const addLayer = () => {
    const newLayer: TextLayer = {
      id: Math.random().toString(36).substr(2, 9),
      name: `Text Layer ${layers.length + 1}`,
      text: "New Text Layer",
      x: 50,
      y: 50,
      fontSize: user?.defaultFontSize || 60,
      color: user?.defaultFontColor || "#000064",
      fontFamily: user?.defaultFont || fonts[0]?.name || "sans-serif",
      strokeColor: "#000000",
      strokeWidth: 0,
      shadowBlur: 0,
      shadowColor: "#000000",
      textAlign: 'left',
      type: 'text',
      isBold: false,
      isItalic: false,
      isUnderline: false,
      hasSuffixList: false,
      suffixList: ["uy;d", "uy;añh", "ñh"],
      selectedSuffix: "uy;d",
      suffixGap: 4,
      showSuffixLine: false,
      suffixLineWidth: 3,
      suffixLines: {
        "uy;d": { x1: 45, y1: 54, x2: 65, y2: 54 },
        "uy;añh": { x1: 45, y1: 58, x2: 65, y2: 58 },
        "ñh": { x1: 45, y1: 62, x2: 65, y2: 62 },
      },
      resetAfterCopy: false,
    };
    setLayers([...layers, newLayer]);
    setSelectedLayerId(newLayer.id);
  };

  const addDateLayer = () => {
    const today = new Date().toISOString().split('T')[0];
    const newLayer: TextLayer = {
      id: Math.random().toString(36).substr(2, 9),
      name: `Date Layer ${layers.length + 1}`,
      text: today,
      x: 50,
      y: 50,
      fontSize: user?.defaultFontSize || 60,
      color: user?.defaultFontColor || "#000064",
      fontFamily: user?.defaultFont || fonts[0]?.name || "sans-serif",
      strokeColor: "#000000",
      strokeWidth: 0,
      shadowBlur: 0,
      shadowColor: "#000000",
      textAlign: 'left',
      type: 'date',
      useSinhalaMonth: false,
      sinhalaMonthFontSize: user?.defaultFontSize || 60,
      sinhalaMonths: ["ckjdß", "fmnrjdß", "ud¾;=", "wfma%,a", "uehs", "cQks", "cQ,s", "wf.daia;=", "iema;eïn¾", "Tlaf;dan¾", "fkdjeïn¾", "foieïn¾"],
      dateSuffix: "",
      showDateYear: true,
      showDateMonth: true,
      showDateDay: true,
      isBold: false,
      isItalic: false,
      isUnderline: false,
      resetAfterCopy: false,
    };
    setLayers([...layers, newLayer]);
    setSelectedLayerId(newLayer.id);
  };

  const addLabelLayer = () => {
    const newLayer: TextLayer = {
      id: Math.random().toString(36).substr(2, 9),
      name: `Label ${layers.filter(l => l.type === 'label').length + 1}`,
      text: "New Label",
      x: 50,
      y: 50,
      fontSize: user?.defaultFontSize || 60,
      color: user?.defaultFontColor || "#000064",
      fontFamily: user?.defaultFont || fonts[0]?.name || "sans-serif",
      strokeColor: "#000000",
      strokeWidth: 0,
      shadowBlur: 0,
      shadowColor: "#000000",
      textAlign: 'left',
      type: 'label',
      isBold: false,
      isItalic: false,
      isUnderline: false,
      resetAfterCopy: false,
    };
    setLayers([...layers, newLayer]);
    setSelectedLayerId(newLayer.id);
  };

  const addListLayer = () => {
    const newLayer: TextLayer = {
      id: Math.random().toString(36).substr(2, 9),
      name: `List Layer ${layers.filter(l => l.type === 'list').length + 1}`,
      text: "10",
      options: ["10", "20", "30"],
      optionLabels: ["Ten", "Twenty", "Thirty"],
      hasOptionLabel: false,
      x: 50,
      y: 50,
      fontSize: user?.defaultFontSize || 60,
      color: user?.defaultFontColor || "#000064",
      fontFamily: user?.defaultFont || fonts[0]?.name || "sans-serif",
      strokeColor: "#000000",
      strokeWidth: 0,
      shadowBlur: 0,
      shadowColor: "#000000",
      textAlign: 'left',
      type: 'list',
      isBold: false,
      isItalic: false,
      isUnderline: false,
      resetAfterCopy: false,
    };
    setLayers([...layers, newLayer]);
    setSelectedLayerId(newLayer.id);
  };

  const addNumberLayer = () => {
    const newLayer: TextLayer = {
      id: Math.random().toString(36).substr(2, 9),
      name: `Price Layer ${layers.filter(l => l.type === 'number').length + 1}`,
      text: "1000",
      x: 50,
      y: 50,
      fontSize: user?.defaultFontSize || 60,
      color: user?.defaultFontColor || "#000064",
      fontFamily: "sans-serif",
      strokeColor: "#000000",
      strokeWidth: 0,
      shadowBlur: 0,
      shadowColor: "#000000",
      textAlign: 'left',
      type: 'number',
      options: ["500", "1000", "1500", "2000", "2500", "5000", "10000"],
      hasNumberLabel: false,
      numberFontMode: 'fm',
      numberSuffix: 'auto',
      isBold: false,
      isItalic: false,
      isUnderline: false,
      resetAfterCopy: false,
    };
    setLayers([...layers, newLayer]);
    setSelectedLayerId(newLayer.id);
  };

  const toggleNumberOptionLabel = (numberLayerId: string) => {
    const numberLayer = layers.find(l => l.id === numberLayerId);
    if (!numberLayer) return;

    const willEnable = !numberLayer.hasNumberLabel;
    if (willEnable) {
      const mode = numberLayer.numberFontMode || 'fm';
      const labelSuffix = numberLayer.numberLabelSuffix || '';
      const convertedText = convertNumberToSinhala(numberLayer.text, mode, labelSuffix);
      const existingLabel = layers.find(l => l.linkedNumberId === numberLayerId);
      const labelFont = mode === 'unicode' ? 'sans-serif' : (fonts[0]?.name || 'sans-serif');

      if (existingLabel) {
        setLayers(layers.map(l => {
          if (l.id === numberLayerId) return { ...l, hasNumberLabel: true };
          if (l.id === existingLabel.id) return { ...l, visible: true, text: convertedText, fontFamily: existingLabel.fontFamily || labelFont };
          return l;
        }));
        setSelectedLayerId(existingLabel.id);
      } else {
        const newLabelLayer: TextLayer = {
          id: Math.random().toString(36).substr(2, 9),
          name: `${numberLayer.name} - Label`,
          text: convertedText,
          x: Math.min(numberLayer.x + 8, 85),
          y: Math.min(numberLayer.y + 6, 85),
          fontSize: Math.round(numberLayer.fontSize * 0.85),
          color: numberLayer.color,
          fontFamily: labelFont,
          strokeColor: numberLayer.strokeColor,
          strokeWidth: numberLayer.strokeWidth,
          shadowBlur: numberLayer.shadowBlur,
          shadowColor: numberLayer.shadowColor,
          textAlign: numberLayer.textAlign,
          type: 'label',
          isNumberLabel: true,
          linkedNumberId: numberLayerId,
          numberFontMode: mode,
          numberLabelSuffix: labelSuffix,
          isBold: numberLayer.isBold,
          isItalic: numberLayer.isItalic,
          isUnderline: numberLayer.isUnderline,
          visible: true,
          resetAfterCopy: false,
        };
        setLayers([
          ...layers.map(l => l.id === numberLayerId ? { ...l, hasNumberLabel: true } : l),
          newLabelLayer
        ]);
        setSelectedLayerId(newLabelLayer.id);
      }
    } else {
      setLayers(layers.filter(l => l.linkedNumberId !== numberLayerId).map(l => l.id === numberLayerId ? { ...l, hasNumberLabel: false } : l));
      if (selectedLayerId && layers.find(l => l.id === selectedLayerId)?.linkedNumberId === numberLayerId) {
        setSelectedLayerId(numberLayerId);
      }
    }
  };

  const handleNumberInputChange = (numberLayerId: string, newNumberText: string) => {
    const numberLayer = layers.find(l => l.id === numberLayerId);
    if (!numberLayer) return;

    const mode = numberLayer.numberFontMode || 'fm';
    const labelSuffix = numberLayer.numberLabelSuffix || '';
    const convertedLabelText = convertNumberToSinhala(newNumberText, mode, labelSuffix);

    setLayers(layers.map(l => {
      if (l.id === numberLayerId) return { ...l, text: newNumberText };
      if (l.linkedNumberId === numberLayerId) return { ...l, text: convertedLabelText };
      return l;
    }));
  };

  const handleNumberFontModeChange = (numberLayerId: string, newMode: 'fm' | 'unicode') => {
    const numberLayer = layers.find(l => l.id === numberLayerId);
    if (!numberLayer) return;

    const labelSuffix = numberLayer.numberLabelSuffix || '';
    const convertedLabelText = convertNumberToSinhala(numberLayer.text, newMode, labelSuffix);

    setLayers(layers.map(l => {
      if (l.id === numberLayerId) {
        return { 
          ...l, 
          numberFontMode: newMode,
          numberSuffix: newMode === 'unicode' ? '/=' : (l.numberSuffix === '/=' ? 'auto' : l.numberSuffix)
        };
      }
      if (l.linkedNumberId === numberLayerId) {
        let newFont = l.fontFamily;
        if (newMode === 'unicode' && fonts.some(f => f.name === l.fontFamily)) {
          newFont = 'sans-serif';
        } else if (newMode === 'fm' && (l.fontFamily === 'sans-serif' || !fonts.some(f => f.name === l.fontFamily))) {
          newFont = fonts[0]?.name || 'sans-serif';
        }
        return { ...l, text: convertedLabelText, numberFontMode: newMode, fontFamily: newFont };
      }
      return l;
    }));
  };

  const handleNumberLabelSuffixChange = (numberLayerId: string, newSuffix: string) => {
    const numberLayer = layers.find(l => l.id === numberLayerId);
    if (!numberLayer) return;

    const mode = numberLayer.numberFontMode || 'fm';
    const convertedLabelText = convertNumberToSinhala(numberLayer.text, mode, newSuffix);

    setLayers(layers.map(l => {
      if (l.id === numberLayerId) {
        return { ...l, numberLabelSuffix: newSuffix };
      }
      if (l.linkedNumberId === numberLayerId) {
        return { ...l, text: convertedLabelText, numberLabelSuffix: newSuffix };
      }
      return l;
    }));
  };

  const updateLayer = (id: string, updates: Partial<TextLayer>) => {
    setLayers(layers.map((l) => {
      if (l.id === id) {
        const updated = { ...l, ...updates };
        // If updating a number layer's text via generic updateLayer, sync linked label
        return updated;
      }
      if (l.linkedListId === id && updates.name) {
        return { ...l, name: `${updates.name} - Label` };
      }
      if (l.linkedNumberId === id && updates.name) {
        return { ...l, name: `${updates.name} - Label` };
      }
      if (l.linkedNumberId === id && updates.text !== undefined) {
        const parentNumber = layers.find(p => p.id === id);
        if (parentNumber) {
          const mode = parentNumber.numberFontMode || 'fm';
          const labelSuffix = parentNumber.numberLabelSuffix ?? l.numberLabelSuffix ?? '';
          return { ...l, text: convertNumberToSinhala(updates.text, mode, labelSuffix) };
        }
      }
      return l;
    }));
  };

  const deleteLayer = (id: string) => {
    const target = layers.find(l => l.id === id);
    if (target?.isListLabel && target.linkedListId) {
      setLayers(layers.filter((l) => l.id !== id).map(l => l.id === target.linkedListId ? { ...l, hasOptionLabel: false } : l));
    } else if (target?.isNumberLabel && target.linkedNumberId) {
      setLayers(layers.filter((l) => l.id !== id).map(l => l.id === target.linkedNumberId ? { ...l, hasNumberLabel: false } : l));
    } else {
      setLayers(layers.filter((l) => l.id !== id && l.linkedListId !== id && l.linkedNumberId !== id));
    }
    if (selectedLayerId === id) setSelectedLayerId(null);
  };

  const moveLayer = (id: string, direction: 'up' | 'down') => {
    setLayers((prev) => {
      const idx = prev.findIndex((l) => l.id === id);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const duplicateLayer = (id: string) => {
    const idx = layers.findIndex((l) => l.id === id);
    if (idx === -1) return;
    const target = layers[idx];

    const baseName = (target.name || "Layer").replace(/\s*\(Copy(?:\s+\d+)?\)$/i, "");
    const existingNames = new Set(layers.map((l) => l.name));
    let copyName = `${baseName} (Copy)`;
    let copyNum = 2;
    while (existingNames.has(copyName)) {
      copyName = `${baseName} (Copy ${copyNum})`;
      copyNum += 1;
    }

    const newX = Math.min(98, Math.round((target.x + 2) * 100) / 100);
    const newY = Math.min(98, Math.round((target.y + 4) * 100) / 100);
    const dx = newX - target.x;
    const dy = newY - target.y;

    let clonedSuffixLines: Record<string, SuffixLineConfig> | undefined;
    if (target.suffixLines) {
      clonedSuffixLines = {};
      for (const [key, cfg] of Object.entries(target.suffixLines) as Array<[string, SuffixLineConfig]>) {
        clonedSuffixLines[key] = {
          x1: Math.min(98, Math.max(0, Math.round((cfg.x1 + dx) * 100) / 100)),
          y1: Math.min(98, Math.max(0, Math.round((cfg.y1 + dy) * 100) / 100)),
          x2: Math.min(98, Math.max(0, Math.round((cfg.x2 + dx) * 100) / 100)),
          y2: Math.min(98, Math.max(0, Math.round((cfg.y2 + dy) * 100) / 100)),
        };
      }
    }

    const newId = Math.random().toString(36).substr(2, 9);
    const duplicated: TextLayer = {
      ...target,
      id: newId,
      name: copyName,
      x: newX,
      y: newY,
      options: target.options ? [...target.options] : undefined,
      optionLabels: target.optionLabels ? [...target.optionLabels] : undefined,
      sinhalaMonths: target.sinhalaMonths ? [...target.sinhalaMonths] : undefined,
      suffixList: target.suffixList ? [...target.suffixList] : undefined,
      suffixLines: clonedSuffixLines,
      hasOptionLabel: false,
      hasNumberLabel: false,
      isListLabel: false,
      linkedListId: undefined,
      isNumberLabel: false,
      linkedNumberId: undefined,
      type: (target.isListLabel || target.isNumberLabel) ? 'label' : target.type,
    };

    const nextLayers = [...layers];
    nextLayers.splice(idx + 1, 0, duplicated);
    setLayers(nextLayers);
    setSelectedLayerId(newId);
    setNotification({ message: `Duplicated "${target.name}"`, type: 'success' });
  };

  const toggleListOptionLabel = (listLayerId: string) => {
    const listLayer = layers.find(l => l.id === listLayerId);
    if (!listLayer) return;

    const willEnable = !listLayer.hasOptionLabel;
    if (willEnable) {
      const currentOpts = listLayer.options || ["10", "20", "30"];
      const currentLabels = listLayer.optionLabels && listLayer.optionLabels.length > 0 
        ? [...listLayer.optionLabels] 
        : currentOpts.map((opt, i) => i === 0 && opt === "10" ? "Ten" : `Label ${i + 1}`);
      while (currentLabels.length < currentOpts.length) {
        currentLabels.push(`Label ${currentLabels.length + 1}`);
      }

      const optIndex = currentOpts.indexOf(listLayer.text);
      const activeLabelText = optIndex >= 0 && currentLabels[optIndex] 
        ? currentLabels[optIndex] 
        : (currentLabels[0] || "Label");

      const existingLabel = layers.find(l => l.linkedListId === listLayerId);
      if (existingLabel) {
        setLayers(layers.map(l => {
          if (l.id === listLayerId) return { ...l, hasOptionLabel: true, optionLabels: currentLabels };
          if (l.id === existingLabel.id) return { ...l, visible: true, text: activeLabelText };
          return l;
        }));
        setSelectedLayerId(existingLabel.id);
      } else {
        const newLabelLayer: TextLayer = {
          id: Math.random().toString(36).substr(2, 9),
          name: `${listLayer.name} - Label`,
          text: activeLabelText,
          x: Math.min(listLayer.x + 8, 85),
          y: Math.min(listLayer.y + 6, 85),
          fontSize: Math.round(listLayer.fontSize * 0.85),
          color: listLayer.color,
          fontFamily: listLayer.fontFamily,
          strokeColor: listLayer.strokeColor,
          strokeWidth: listLayer.strokeWidth,
          shadowBlur: listLayer.shadowBlur,
          shadowColor: listLayer.shadowColor,
          textAlign: listLayer.textAlign,
          type: 'label',
          isListLabel: true,
          linkedListId: listLayerId,
          isBold: listLayer.isBold,
          isItalic: listLayer.isItalic,
          isUnderline: listLayer.isUnderline,
          visible: true,
          resetAfterCopy: false,
        };
        setLayers([
          ...layers.map(l => l.id === listLayerId ? { ...l, hasOptionLabel: true, optionLabels: currentLabels } : l),
          newLabelLayer
        ]);
        setSelectedLayerId(newLabelLayer.id);
      }
    } else {
      setLayers(layers.filter(l => l.linkedListId !== listLayerId).map(l => l.id === listLayerId ? { ...l, hasOptionLabel: false } : l));
      if (selectedLayerId && layers.find(l => l.id === selectedLayerId)?.linkedListId === listLayerId) {
        setSelectedLayerId(listLayerId);
      }
    }
  };

  const handleListSelectChange = (listLayerId: string, newSelectedVal: string) => {
    const listLayer = layers.find(l => l.id === listLayerId);
    if (!listLayer) return;

    const optIndex = listLayer.options ? listLayer.options.indexOf(newSelectedVal) : -1;
    const newLabelText = optIndex >= 0 && listLayer.optionLabels ? (listLayer.optionLabels[optIndex] || "") : "";

    setLayers(layers.map(l => {
      if (l.id === listLayerId) return { ...l, text: newSelectedVal };
      if (l.linkedListId === listLayerId) return { ...l, text: newLabelText };
      return l;
    }));
  };

  const handleListInputChange = (listLayerId: string, newText: string) => {
    const listLayer = layers.find(l => l.id === listLayerId);
    if (!listLayer) return;

    const optIndex = listLayer.options ? listLayer.options.indexOf(newText) : -1;
    const matchingLabel = optIndex >= 0 && listLayer.optionLabels ? listLayer.optionLabels[optIndex] : undefined;

    setLayers(layers.map(l => {
      if (l.id === listLayerId) return { ...l, text: newText };
      if (l.linkedListId === listLayerId && matchingLabel !== undefined) {
        return { ...l, text: matchingLabel };
      }
      return l;
    }));
  };

  const handleListLabelInputChange = (labelLayerId: string, newLabelText: string) => {
    const labelLayer = layers.find(l => l.id === labelLayerId);
    if (!labelLayer) return;

    setLayers(layers.map(l => {
      if (l.id === labelLayerId) return { ...l, text: newLabelText };
      if (l.id === labelLayer.linkedListId) {
        const optIndex = l.options ? l.options.indexOf(l.text) : -1;
        if (optIndex >= 0 && l.optionLabels) {
          const nextLabels = [...l.optionLabels];
          nextLabels[optIndex] = newLabelText;
          return { ...l, optionLabels: nextLabels };
        }
      }
      return l;
    }));
  };

  const updateListOption = (listLayerId: string, index: number, field: 'value' | 'label', newValue: string) => {
    const listLayer = layers.find(l => l.id === listLayerId);
    if (!listLayer) return;

    const newOptions = [...(listLayer.options || [])];
    const newLabels = [...(listLayer.optionLabels || [])];

    while (newLabels.length < newOptions.length) {
      newLabels.push("");
    }

    if (field === 'value') {
      const oldValue = newOptions[index];
      newOptions[index] = newValue;
      const isCurrentlySelected = listLayer.text === oldValue;
      const updatedText = isCurrentlySelected ? newValue : listLayer.text;

      setLayers(layers.map(l => {
        if (l.id === listLayerId) {
          return { ...l, options: newOptions, optionLabels: newLabels, text: updatedText };
        }
        return l;
      }));
    } else {
      newLabels[index] = newValue;
      const optIndex = newOptions.indexOf(listLayer.text);
      const shouldUpdateLinked = optIndex === index;

      setLayers(layers.map(l => {
        if (l.id === listLayerId) {
          return { ...l, options: newOptions, optionLabels: newLabels };
        }
        if (l.linkedListId === listLayerId && shouldUpdateLinked) {
          return { ...l, text: newValue };
        }
        return l;
      }));
    }
  };

  const addOptionToList = (listLayerId: string) => {
    const listLayer = layers.find(l => l.id === listLayerId);
    if (!listLayer) return;

    const count = (listLayer.options?.length || 0) + 1;
    const newOptions = [...(listLayer.options || []), `Item ${count}`];
    const newLabels = [...(listLayer.optionLabels || []), `Label ${count}`];

    updateLayer(listLayerId, { options: newOptions, optionLabels: newLabels });
  };

  const removeOptionFromList = (listLayerId: string, index: number) => {
    const listLayer = layers.find(l => l.id === listLayerId);
    if (!listLayer) return;

    const removedValue = listLayer.options?.[index];
    const newOptions = listLayer.options?.filter((_, idx) => idx !== index) || [];
    const newLabels = listLayer.optionLabels?.filter((_, idx) => idx !== index) || [];

    let nextSelectedText = listLayer.text;
    if (listLayer.text === removedValue) {
      nextSelectedText = newOptions[0] || "";
    }

    const nextOptIdx = newOptions.indexOf(nextSelectedText);
    const nextLabelText = nextOptIdx >= 0 && newLabels[nextOptIdx] ? newLabels[nextOptIdx] : "";

    setLayers(layers.map(l => {
      if (l.id === listLayerId) {
        return { ...l, options: newOptions, optionLabels: newLabels, text: nextSelectedText };
      }
      if (l.linkedListId === listLayerId) {
        return { ...l, text: nextLabelText };
      }
      return l;
    }));
  };

  const addPriceOption = (numberLayerId: string) => {
    const layer = layers.find(l => l.id === numberLayerId);
    if (!layer) return;

    const currentOptions = layer.options && layer.options.length > 0
      ? layer.options
      : ["500", "1000", "1500", "2000", "2500", "5000", "10000"];

    const lastVal = parseInt(currentOptions[currentOptions.length - 1], 10);
    const nextVal = !isNaN(lastVal) ? (lastVal + 500).toString() : "3000";
    const newOptions = [...currentOptions, nextVal];

    updateLayer(numberLayerId, { options: newOptions });
  };

  const updatePriceOption = (numberLayerId: string, index: number, newValue: string) => {
    const layer = layers.find(l => l.id === numberLayerId);
    if (!layer) return;

    const currentOptions = layer.options && layer.options.length > 0
      ? [...layer.options]
      : ["500", "1000", "1500", "2000", "2500", "5000", "10000"];

    const oldValue = currentOptions[index];
    currentOptions[index] = newValue;
    const isCurrentlySelected = layer.text === oldValue;
    
    if (isCurrentlySelected) {
      handleNumberInputChange(numberLayerId, newValue);
      updateLayer(numberLayerId, { options: currentOptions });
    } else {
      updateLayer(numberLayerId, { options: currentOptions });
    }
  };

  const removePriceOption = (numberLayerId: string, index: number) => {
    const layer = layers.find(l => l.id === numberLayerId);
    if (!layer) return;

    const currentOptions = layer.options && layer.options.length > 0
      ? layer.options
      : ["500", "1000", "1500", "2000", "2500", "5000", "10000"];

    const removedVal = currentOptions[index];
    const newOptions = currentOptions.filter((_, idx) => idx !== index);

    if (layer.text === removedVal && newOptions.length > 0) {
      handleNumberInputChange(numberLayerId, newOptions[0]);
    }

    updateLayer(numberLayerId, { options: newOptions });
  };

  const updateSuffixLineConfig = (layerId: string, suffixKey: string, partial: Partial<SuffixLineConfig>) => {
    const layer = layers.find(l => l.id === layerId);
    if (!layer) return;
    const current = getSuffixLineConfig(layer, suffixKey, layer.suffixList?.indexOf(suffixKey));
    const updated: SuffixLineConfig = {
      x1: partial.x1 !== undefined ? Math.round(partial.x1 * 10) / 10 : current.x1,
      y1: partial.y1 !== undefined ? Math.round(partial.y1 * 10) / 10 : current.y1,
      x2: partial.x2 !== undefined ? Math.round(partial.x2 * 10) / 10 : current.x2,
      y2: partial.y2 !== undefined ? Math.round(partial.y2 * 10) / 10 : current.y2,
    };
    const newLines = {
      ...(layer.suffixLines || {}),
      [suffixKey]: updated,
    };
    updateLayer(layerId, { suffixLines: newLines });
  };

  const toggleSuffixList = (layerId: string) => {
    const layer = layers.find(l => l.id === layerId);
    if (!layer) return;

    const willEnable = !layer.hasSuffixList;
    const defaultSuffixes = ["uy;d", "uy;añh", "ñh"];
    const suffixList = layer.suffixList && layer.suffixList.length > 0 ? layer.suffixList : defaultSuffixes;
    const selectedSuffix = layer.selectedSuffix || suffixList[0] || "uy;d";

    const suffixLines = { ...(layer.suffixLines || {}) };
    suffixList.forEach((suf, idx) => {
      if (!suffixLines[suf]) {
        suffixLines[suf] = {
          x1: Math.round(Math.max(2, Math.min(85, layer.x))),
          y1: Math.round(Math.max(2, Math.min(95, layer.y + 4 + idx * 3.5))),
          x2: Math.round(Math.max(5, Math.min(98, layer.x + 20))),
          y2: Math.round(Math.max(2, Math.min(95, layer.y + 4 + idx * 3.5))),
        };
      }
    });

    updateLayer(layerId, {
      hasSuffixList: willEnable,
      suffixList,
      selectedSuffix: willEnable ? selectedSuffix : layer.selectedSuffix,
      suffixGap: layer.suffixGap !== undefined ? layer.suffixGap : 4,
      suffixLines,
    });
  };

  const addSuffixOption = (layerId: string) => {
    const layer = layers.find(l => l.id === layerId);
    if (!layer) return;

    const count = (layer.suffixList?.length || 0) + 1;
    const newSuffix = `/${count}`;
    const newSuffixList = [...(layer.suffixList || []), newSuffix];

    const newSuffixLines = { ...(layer.suffixLines || {}) };
    if (!newSuffixLines[newSuffix]) {
      newSuffixLines[newSuffix] = getSuffixLineConfig(layer, newSuffix, newSuffixList.length - 1);
    }

    updateLayer(layerId, {
      suffixList: newSuffixList,
      selectedSuffix: layer.selectedSuffix || newSuffix,
      suffixLines: newSuffixLines,
    });
  };

  const updateSuffixOption = (layerId: string, index: number, newValue: string) => {
    const layer = layers.find(l => l.id === layerId);
    if (!layer) return;

    const oldVal = layer.suffixList?.[index];
    const newSuffixList = [...(layer.suffixList || [])];
    newSuffixList[index] = newValue;

    const isCurrent = layer.selectedSuffix === oldVal;
    const newSuffixLines = { ...(layer.suffixLines || {}) };
    if (oldVal && newSuffixLines[oldVal]) {
      newSuffixLines[newValue] = newSuffixLines[oldVal];
      delete newSuffixLines[oldVal];
    }

    updateLayer(layerId, {
      suffixList: newSuffixList,
      selectedSuffix: isCurrent ? newValue : layer.selectedSuffix,
      suffixLines: newSuffixLines,
    });
  };

  const removeSuffixOption = (layerId: string, index: number) => {
    const layer = layers.find(l => l.id === layerId);
    if (!layer) return;

    const removedVal = layer.suffixList?.[index];
    const newSuffixList = (layer.suffixList || []).filter((_, idx) => idx !== index);
    let nextSelected = layer.selectedSuffix;
    if (layer.selectedSuffix === removedVal) {
      nextSelected = newSuffixList[0] || "";
    }

    const newSuffixLines = { ...(layer.suffixLines || {}) };
    if (removedVal && newSuffixLines[removedVal]) {
      delete newSuffixLines[removedVal];
    }

    updateLayer(layerId, {
      suffixList: newSuffixList,
      selectedSuffix: nextSelected,
      suffixLines: newSuffixLines,
    });
  };

  const copyImageToClipboard = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      // 1. Save current layers state to memory (localStorage) before clearing
      if (currentProjectId) {
        localStorage.setItem(`prev_layers_${currentProjectId}`, JSON.stringify(layers));
      }

      // 2. Hide editing handles & empty watermarks for clean export
      isExportingRef.current = true;
      await renderCanvasNow(true);

      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve));
      isExportingRef.current = false;

      if (blob) {
        try {
          const item = new ClipboardItem({ "image/png": blob });
          await navigator.clipboard.write([item]);
          setNotification({ message: "Image copied to clipboard!", type: 'success' });
          if (currentProjectId) {
            recordCreationEvent(currentProjectId, 'copy');
          }
        } catch (clipErr) {
          console.error("Clipboard copy error:", clipErr);
          setNotification({ message: "Failed to copy image to clipboard", type: 'error' });
        }
      }

      // 3. Reset content ONLY for layers where resetAfterCopy is ticked. Otherwise stay unchanged!
      setLayers(prev => {
        const resettingParentIds = new Set(
          prev.filter(l => !!l.resetAfterCopy).map(l => l.id)
        );

        return prev.map(layer => {
          const shouldReset = !!layer.resetAfterCopy;
          const parentIsResetting = Boolean(
            (layer.linkedListId && resettingParentIds.has(layer.linkedListId)) ||
            (layer.linkedNumberId && resettingParentIds.has(layer.linkedNumberId))
          );

          if (shouldReset || parentIsResetting) {
            return { ...layer, text: "" };
          }
          return layer;
        });
      });
      drawCanvas();
    } catch (err) {
      isExportingRef.current = false;
      drawCanvas();
      console.error("Failed to copy image", err);
      setNotification({ message: "Failed to copy image", type: 'error' });
    }
  };

  const restorePreviousState = () => {
    if (!currentProjectId) return;
    const saved = localStorage.getItem(`prev_layers_${currentProjectId}`);
    if (saved) {
      try {
        const restoredLayers = JSON.parse(saved);
        setLayers(restoredLayers);
        setNotification({ message: "Previous state restored", type: 'success' });
      } catch (err) {
        console.error("Failed to restore layers", err);
      }
    } else {
      setNotification({ message: "No previous state found", type: 'error' });
    }
  };

  const drawCanvasRef = useRef<number | null>(null);
  const drawTimerRef = useRef<NodeJS.Timeout | null>(null);

  const renderCanvasNow = async (forExport = isExportingRef.current) => {
    const canvas = canvasRef.current;
    if (!canvas || !imageCacheRef.current) return;

    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const img = imageCacheRef.current;
    if (canvas.width !== img.width || canvas.height !== img.height) {
      canvas.width = img.width;
      canvas.height = img.height;
      setCanvasSize({ width: img.width, height: img.height });
    }

    ctx.drawImage(img, 0, 0);

    const hideEmptyWatermarks = isPreviewMode || forExport;

    for (const layer of layers) {
      if (layer.visible === false) continue;
      ctx.save();
      const fontFamily = layer.fontFamily || "sans-serif";
      const matchedFont = fonts.find(f => f.name === fontFamily || normalizeFontLookup(f.name) === normalizeFontLookup(fontFamily));
      const fallbackAlias = matchedFont && matchedFont.name !== fontFamily ? matchedFont.name : undefined;
      const fontStr = buildCanvasFontSpec(layer.fontSize, fontFamily, layer.isBold, layer.isItalic, true, fallbackAlias);
      const checkFontStr = buildCanvasFontSpec(layer.fontSize, fontFamily, layer.isBold, layer.isItalic, false);

      if (!isGenericCssFont(fontFamily)) {
        try {
          if (!document.fonts.check(checkFontStr)) {
            await document.fonts.load(checkFontStr);
          }
          if (fallbackAlias) {
            const aliasCheckStr = buildCanvasFontSpec(layer.fontSize, fallbackAlias, layer.isBold, layer.isItalic, false);
            if (!document.fonts.check(aliasCheckStr)) {
              await document.fonts.load(aliasCheckStr);
            }
          }
        } catch (e) {
          console.warn(`Failed to load font for canvas: ${checkFontStr}`, e);
        }
      }

      if (layer.hasSuffixList && layer.selectedSuffix && layer.suffixFontFamily && !isGenericCssFont(layer.suffixFontFamily) && layer.suffixFontFamily !== fontFamily) {
        const matchedSuf = fonts.find(f => f.name === layer.suffixFontFamily || normalizeFontLookup(f.name) === normalizeFontLookup(layer.suffixFontFamily));
        const sufCheckStr = buildCanvasFontSpec(layer.suffixFontSize || layer.fontSize, layer.suffixFontFamily, layer.isBold, layer.isItalic, false);
        if (!document.fonts.check(sufCheckStr)) {
          try {
            await document.fonts.load(sufCheckStr);
          } catch (_) {}
        }
        if (matchedSuf && matchedSuf.name !== layer.suffixFontFamily) {
          const matchedSufCheck = buildCanvasFontSpec(layer.suffixFontSize || layer.fontSize, matchedSuf.name, layer.isBold, layer.isItalic, false);
          if (!document.fonts.check(matchedSufCheck)) {
            try {
              await document.fonts.load(matchedSufCheck);
            } catch (_) {}
          }
        }
      }

      ctx.font = fontStr;
      ctx.textAlign = layer.textAlign || "center";
      ctx.textBaseline = "middle";

      const x = (layer.x / 100) * canvas.width;
      const y = (layer.y / 100) * canvas.height;

      let displayText = layer.text || "";
      if (layer.type === 'number') {
        const linkedLabel = layers.find(l => l.linkedNumberId === layer.id);
        const effectiveMode = linkedLabel?.numberFontMode || layer.numberFontMode;
        displayText = formatNumberForCanvas(layer.text, layer.numberSuffix, layer.fontFamily, effectiveMode);
      } else if (layer.isListLabel && layer.linkedListId) {
        const parentList = layers.find(l => l.id === layer.linkedListId);
        if (parentList) {
          const optIndex = parentList.options ? parentList.options.indexOf(parentList.text) : -1;
          if (optIndex >= 0 && parentList.optionLabels && parentList.optionLabels[optIndex] !== undefined && parentList.optionLabels[optIndex] !== "") {
            displayText = parentList.optionLabels[optIndex];
          } else if (layer.text) {
            displayText = layer.text;
          } else if (parentList.text === "") {
            displayText = "";
          }
        }
      } else if (layer.isNumberLabel && layer.linkedNumberId) {
        const parentNumber = layers.find(l => l.id === layer.linkedNumberId);
        if (parentNumber) {
          const mode = parentNumber.numberFontMode || layer.numberFontMode || 'fm';
          const labelSuffix = parentNumber.numberLabelSuffix ?? layer.numberLabelSuffix ?? '';
          displayText = convertNumberToSinhala(parentNumber.text, mode, labelSuffix) || layer.text || "";
        }
      }
      let isSinhalaDate = false;
      let yearStr = "";
      let monthStr = "";
      let dayStr = "";

      if (layer.type === 'date' && displayText.trim() !== "") {
        const resolvedDate = resolveDateDisplay(layer, displayText);
        displayText = resolvedDate.displayText;
        isSinhalaDate = resolvedDate.isSinhalaDate;
        yearStr = resolvedDate.yearStr;
        monthStr = resolvedDate.monthStr;
        dayStr = resolvedDate.dayStr;
      }

      const isEmptyContent = displayText.trim() === "";
      const currentProjectForLock = projects.find(p => p.id === currentProjectId);
      const isProjectLocked = currentProjectForLock?.isLocked;

      const drawMaxWidthGuide = (lineCount = 1, lineGapPx = layer.fontSize * 1.35, effectiveFs = layer.fontSize) => {
        const maxPct = Number(layer.maxWidthPercent || 0);
        if (maxPct <= 0 || selectedLayerId !== layer.id || isProjectLocked || isPreviewMode || forExport) return;
        const align = layer.textAlign || "center";
        const getAlignedBoxX = (anchorX: number, w: number) => {
          if (align === 'left') return anchorX;
          if (align === 'right') return anchorX - w;
          return anchorX - w / 2;
        };

        const boxW = Math.max(20, (maxPct / 100) * canvas.width);
        const boxX = getAlignedBoxX(x, boxW);
        const singleH = Math.max(24, effectiveFs * 1.25);
        const boxY = y - singleH / 2;

        const isWrapMode = layer.overflowMode === 'wrap';
        const line2MaxPct = Number(layer.wrapLine2MaxWidthPercent || 0) > 0
          ? Number(layer.wrapLine2MaxWidthPercent)
          : maxPct;
        const line2OffsetPx = ((layer.wrapLine2OffsetX || 0) / 100) * canvas.width;
        const hasDistinctLine2Guide = isWrapMode && (
          lineCount > 1 ||
          line2MaxPct !== maxPct ||
          line2OffsetPx !== 0
        );

        ctx.save();
        ctx.shadowBlur = 0;
        ctx.lineWidth = Math.max(1.5, 2 * (canvas.width / 1000));
        ctx.setLineDash([Math.max(5, 8 * (canvas.width / 1000)), Math.max(4, 6 * (canvas.width / 1000))]);

        if (!hasDistinctLine2Guide) {
          const totalH = singleH + Math.max(0, lineCount - 1) * lineGapPx;
          ctx.globalAlpha = 0.85;
          ctx.strokeStyle = '#06b6d4';
          ctx.strokeRect(boxX, boxY, boxW, totalH);
        } else {
          // Line 1 guide box
          ctx.globalAlpha = 0.85;
          ctx.strokeStyle = '#06b6d4';
          ctx.strokeRect(boxX, boxY, boxW, singleH);

          // Line 2+ guide box
          const box2W = Math.max(20, (line2MaxPct / 100) * canvas.width);
          const box2X = getAlignedBoxX(x + line2OffsetPx, box2W);
          const box2Y = boxY + lineGapPx;
          const box2H = lineCount > 1
            ? singleH + Math.max(0, lineCount - 2) * lineGapPx
            : singleH;
          ctx.globalAlpha = lineCount > 1 ? 0.85 : 0.45;
          ctx.strokeStyle = '#38bdf8';
          ctx.strokeRect(box2X, box2Y, box2W, box2H);
        }

        // Draw custom center anchor marker when center alignment is active
        if (align === 'center') {
          const rawPos = layer.centerAlignPos !== undefined ? Number(layer.centerAlignPos) : 50;
          const clampedPos = Math.max(0, Math.min(100, isNaN(rawPos) ? 50 : rawPos));
          const isCustomCenter = Math.abs(clampedPos - 50) > 0.01;
          const markerColor = isCustomCenter ? '#f59e0b' : '#06b6d4';
          const markerX = boxX + (clampedPos / 100) * boxW;
          const markerTop = boxY;
          const markerBottom = hasDistinctLine2Guide ? boxY + singleH : boxY + (singleH + Math.max(0, lineCount - 1) * lineGapPx);
          const tick = Math.max(4, 6 * (canvas.width / 1000));

          ctx.globalAlpha = isCustomCenter ? 0.95 : 0.65;
          ctx.strokeStyle = markerColor;
          ctx.lineWidth = Math.max(1.5, 2 * (canvas.width / 1000));
          ctx.setLineDash([Math.max(3, 4 * (canvas.width / 1000)), Math.max(2, 3 * (canvas.width / 1000))]);
          ctx.beginPath();
          ctx.moveTo(markerX, markerTop - tick);
          ctx.lineTo(markerX, markerBottom + tick);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.fillStyle = markerColor;
          ctx.beginPath();
          ctx.moveTo(markerX, markerTop - tick - tick * 0.8);
          ctx.lineTo(markerX + tick * 0.75, markerTop - tick * 0.35);
          ctx.lineTo(markerX, markerTop + tick * 0.15);
          ctx.lineTo(markerX - tick * 0.75, markerTop - tick * 0.35);
          ctx.closePath();
          ctx.fill();

          if (hasDistinctLine2Guide) {
            const box2W = Math.max(20, (line2MaxPct / 100) * canvas.width);
            const box2X = getAlignedBoxX(x + line2OffsetPx, box2W);
            const marker2X = box2X + (clampedPos / 100) * box2W;
            const box2Y = boxY + lineGapPx;
            const box2H = lineCount > 1
              ? singleH + Math.max(0, lineCount - 2) * lineGapPx
              : singleH;
            ctx.globalAlpha = lineCount > 1 ? 0.8 : 0.4;
            ctx.setLineDash([Math.max(3, 4 * (canvas.width / 1000)), Math.max(2, 3 * (canvas.width / 1000))]);
            ctx.beginPath();
            ctx.moveTo(marker2X, box2Y);
            ctx.lineTo(marker2X, box2Y + box2H);
            ctx.stroke();
          }
        }
        ctx.restore();
      };

      if (isEmptyContent) {
        if (!hideEmptyWatermarks && (layer.name || "").trim() !== "") {
          ctx.globalAlpha = 0.3;
          ctx.fillStyle = layer.color;
          const placeholderW = ctx.measureText(layer.name).width;
          const placeholderX = resolveCustomCenterAnchorX(x, canvas.width, layer, undefined, placeholderW);
          ctx.fillText(layer.name, placeholderX, y);
        }
        drawMaxWidthGuide(1, layer.fontSize * (layer.wrapLineHeight || 1.35), layer.fontSize);
        ctx.restore();
      } else {
        if (layer.shadowBlur > 0) {
          ctx.shadowBlur = layer.shadowBlur * (canvas.width / 1000);
          ctx.shadowColor = layer.shadowColor;
        }

        let sinhalaTotalW = 0;
        let renderedLinesCount = 1;
        let renderedLineGap = layer.fontSize * (layer.wrapLineHeight || 1.35);
        let renderedEffectiveFontSize = layer.fontSize;

        if (isSinhalaDate) {
          const monthFontSize = ((layer.sinhalaMonthFontSize || layer.fontSize) * (canvas.width / 1000));
          const monthFontStr = buildCanvasFontSpec(monthFontSize, layer.fontFamily, layer.isBold, layer.isItalic, true, fallbackAlias);
          const originalFont = ctx.font;
          const parts = getSinhalaDateParts(yearStr, monthStr, dayStr);
          const measuredParts = parts.map((p) => {
            ctx.font = p.isMonth ? monthFontStr : originalFont;
            return {
              ...p,
              width: ctx.measureText(p.text).width,
            };
          });
          ctx.font = originalFont;

          const totalW = measuredParts.reduce((sum, p) => sum + p.width, 0);
          sinhalaTotalW = totalW;

          const dateAnchorX = resolveCustomCenterAnchorX(x, canvas.width, layer, undefined, totalW);
          let startX = dateAnchorX;
          if (ctx.textAlign === 'center') startX = dateAnchorX - totalW / 2;
          else if (ctx.textAlign === 'right') startX = dateAnchorX - totalW;

          const originalAlign = ctx.textAlign;
          ctx.textAlign = 'left';

          if (layer.strokeWidth > 0) {
            ctx.strokeStyle = layer.strokeColor;
            ctx.lineWidth = layer.strokeWidth * (canvas.width / 1000);
            let curX = startX;
            for (const part of measuredParts) {
              ctx.font = part.isMonth ? monthFontStr : originalFont;
              ctx.strokeText(part.text, curX, y);
              curX += part.width;
            }
            ctx.font = originalFont;
          }

          ctx.fillStyle = layer.color;
          let curX = startX;
          for (const part of measuredParts) {
            ctx.font = part.isMonth ? monthFontStr : originalFont;
            ctx.fillText(part.text, curX, y);
            curX += part.width;
          }
          ctx.font = originalFont;

          ctx.textAlign = originalAlign;

          if (layer.isUnderline && displayText.trim() !== "") {
            const width = sinhalaTotalW;
            const height = layer.fontSize;
            const dateAnchorX = resolveCustomCenterAnchorX(x, canvas.width, layer, undefined, width);
            let underlineX = dateAnchorX;
            if (ctx.textAlign === 'center') underlineX = dateAnchorX - width / 2;
            if (ctx.textAlign === 'right') underlineX = dateAnchorX - width;

            ctx.beginPath();
            ctx.strokeStyle = layer.color;
            ctx.lineWidth = Math.max(1, layer.fontSize / 15);
            ctx.moveTo(underlineX, y + height / 2);
            ctx.lineTo(underlineX + width, y + height / 2);
            ctx.stroke();
          }
        } else {
          const baseFontSize = Math.max(8, layer.fontSize);
          const layout = computeLayerTextLayout(ctx, canvas.width, layer, displayText, baseFontSize, fallbackAlias, fonts, 1);
          const effectiveFontSize = layout.effectiveFontSize;
          const effectiveScaleRatio = baseFontSize > 0 ? (effectiveFontSize / baseFontSize) : 1;
          const lines = layout.lines;
          const lineGapPx = effectiveFontSize * (layer.wrapLineHeight || 1.35);
          const line2OffsetPx = ((layer.wrapLine2OffsetX || 0) / 100) * canvas.width;

          renderedLinesCount = lines.length;
          renderedLineGap = lineGapPx;
          renderedEffectiveFontSize = effectiveFontSize;

          ctx.font = buildCanvasFontSpec(effectiveFontSize, fontFamily, layer.isBold, layer.isItalic, true, fallbackAlias);

          for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
            const lineText = lines[lineIdx];
            const baseLineX = lineIdx === 0 ? x : x + line2OffsetPx;
            const lineMaxPct = lineIdx === 0
              ? Number(layer.maxWidthPercent || 0)
              : (Number(layer.wrapLine2MaxWidthPercent || 0) > 0
                  ? Number(layer.wrapLine2MaxWidthPercent)
                  : Number(layer.maxWidthPercent || 0));
            const measuredLineW = ctx.measureText(lineText).width;
            const lineX = resolveCustomCenterAnchorX(
              baseLineX,
              canvas.width,
              { ...layer, maxWidthPercent: lineMaxPct },
              undefined,
              measuredLineW
            );
            const lineY = y + lineIdx * lineGapPx;

            if (layer.strokeWidth > 0) {
              ctx.strokeStyle = layer.strokeColor;
              ctx.lineWidth = layer.strokeWidth * (canvas.width / 1000) * effectiveScaleRatio;
              ctx.strokeText(lineText, lineX, lineY);
            }

            ctx.fillStyle = layer.color;
            ctx.fillText(lineText, lineX, lineY);

            const isLastLine = lineIdx === lines.length - 1;
            if (isLastLine && layer.hasSuffixList && layer.selectedSuffix) {
              const mainMetrics = ctx.measureText(lineText);
              const mainWidth = mainMetrics.width;

              let lastCharEndX = lineX;
              if (ctx.textAlign === 'left') {
                lastCharEndX = lineX + mainWidth;
              } else if (ctx.textAlign === 'center') {
                lastCharEndX = lineX + (mainWidth / 2);
              } else if (ctx.textAlign === 'right') {
                lastCharEndX = lineX;
              }

              const gap = (layer.suffixGap !== undefined ? layer.suffixGap : 4) * effectiveScaleRatio;
              const suffixX = lastCharEndX + gap;

              const prevFont = ctx.font;
              const prevAlign = ctx.textAlign;

              const suffixFontSize = (layer.suffixFontSize || layer.fontSize) * effectiveScaleRatio;
              const suffixFontFamily = layer.suffixFontFamily || layer.fontFamily;
              const matchedSuffixFont = fonts.find(f => f.name === suffixFontFamily || normalizeFontLookup(f.name) === normalizeFontLookup(suffixFontFamily));
              const suffixFallbackAlias = matchedSuffixFont && matchedSuffixFont.name !== suffixFontFamily ? matchedSuffixFont.name : undefined;
              const suffixFontStr = buildCanvasFontSpec(suffixFontSize, suffixFontFamily, layer.isBold, layer.isItalic, true, suffixFallbackAlias);

              ctx.font = suffixFontStr;
              ctx.textAlign = 'left';

              if (layer.strokeWidth > 0) {
                ctx.strokeStyle = layer.strokeColor;
                ctx.lineWidth = layer.strokeWidth * (canvas.width / 1000) * effectiveScaleRatio;
                ctx.strokeText(layer.selectedSuffix, suffixX, lineY);
              }

              ctx.fillStyle = layer.suffixColor || layer.color;
              ctx.fillText(layer.selectedSuffix, suffixX, lineY);

              ctx.font = prevFont;
              ctx.textAlign = prevAlign;
            }

            if (layer.isUnderline && lineText.trim() !== "") {
              const width = ctx.measureText(lineText).width;
              const height = effectiveFontSize;
              let underlineX = lineX;
              if (ctx.textAlign === 'center') underlineX = lineX - width / 2;
              if (ctx.textAlign === 'right') underlineX = lineX - width;

              let totalWidth = width;
              if (isLastLine && layer.hasSuffixList && layer.selectedSuffix) {
                const prevFont = ctx.font;
                const suffixFontSize = (layer.suffixFontSize || layer.fontSize) * effectiveScaleRatio;
                const suffixFontFamily = layer.suffixFontFamily || layer.fontFamily;
                ctx.font = buildCanvasFontSpec(suffixFontSize, suffixFontFamily, layer.isBold, layer.isItalic, true);
                const sufMetrics = ctx.measureText(layer.selectedSuffix);
                const gap = (layer.suffixGap !== undefined ? layer.suffixGap : 4) * effectiveScaleRatio;
                totalWidth += gap + sufMetrics.width;
                ctx.font = prevFont;
              }

              ctx.beginPath();
              ctx.strokeStyle = layer.color;
              ctx.lineWidth = Math.max(1, effectiveFontSize / 15);
              ctx.moveTo(underlineX, lineY + height / 2);
              ctx.lineTo(underlineX + totalWidth, lineY + height / 2);
              ctx.stroke();
            }
          }
        }

        drawMaxWidthGuide(renderedLinesCount, renderedLineGap, renderedEffectiveFontSize);
        ctx.restore();
      }

      // Draw suffix line if enabled and has selected suffix
      if (layer.hasSuffixList && layer.showSuffixLine && layer.selectedSuffix) {
        const lineCfg = getSuffixLineConfig(layer, layer.selectedSuffix, layer.suffixList?.indexOf(layer.selectedSuffix));
        if (lineCfg) {
          const lx1 = (lineCfg.x1 / 100) * canvas.width;
          const ly1 = (lineCfg.y1 / 100) * canvas.height;
          const lx2 = (lineCfg.x2 / 100) * canvas.width;
          const ly2 = (lineCfg.y2 / 100) * canvas.height;

          ctx.save();
          ctx.beginPath();
          ctx.strokeStyle = layer.suffixLineColor || layer.color;
          const lineThickness = (layer.suffixLineWidth || 3) * (canvas.width / 1000);
          ctx.lineWidth = Math.max(1, lineThickness);
          ctx.lineCap = 'round';
          ctx.moveTo(lx1, ly1);
          ctx.lineTo(lx2, ly2);
          ctx.stroke();

          const currentProject = projects.find(p => p.id === currentProjectId);
          const isLocked = currentProject?.isLocked;
          if (selectedLayerId === layer.id && !isLocked && !isPreviewMode && !forExport) {
            const handleR = Math.max(5, 7 * (canvas.width / 1000));

            // Endpoint 1 Handle
            ctx.beginPath();
            ctx.arc(lx1, ly1, handleR, 0, Math.PI * 2);
            ctx.fillStyle = '#0284c7';
            ctx.fill();
            ctx.lineWidth = Math.max(1.5, 2 * (canvas.width / 1000));
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();

            // Endpoint 2 Handle
            ctx.beginPath();
            ctx.arc(lx2, ly2, handleR, 0, Math.PI * 2);
            ctx.fillStyle = '#0284c7';
            ctx.fill();
            ctx.lineWidth = Math.max(1.5, 2 * (canvas.width / 1000));
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }

    // Draw editor selection frames, marquee box, and smart snap alignment guides
    const activeProject = projects.find(p => p.id === currentProjectId);
    const isLockedProject = Boolean(activeProject?.isLocked);
    if (!isPreviewMode && !forExport && !isLockedProject) {
      const activeIds = selectedLayerIds.length > 0 ? selectedLayerIds : (selectedLayerId ? [selectedLayerId] : []);
      const showSelectionFrames = activeIds.length > 1 || isDraggingRef.current;

      if (showSelectionFrames && activeIds.length > 0) {
        ctx.save();
        for (const selId of activeIds) {
          const selLayer = layers.find(l => l.id === selId);
          if (!selLayer || selLayer.visible === false) continue;
          const b = getLayerBoundsPct(ctx, canvas.width, canvas.height, selLayer);
          const bx = (b.left / 100) * canvas.width - 4;
          const by = (b.top / 100) * canvas.height - 3;
          const bw = Math.max(12, ((b.right - b.left) / 100) * canvas.width + 8);
          const bh = Math.max(12, ((b.bottom - b.top) / 100) * canvas.height + 6);

          ctx.strokeStyle = selId === selectedLayerId ? '#3b82f6' : '#60a5fa';
          ctx.lineWidth = Math.max(1.5, 1.8 * (canvas.width / 1000));
          ctx.setLineDash([Math.max(4, 6 * (canvas.width / 1000)), Math.max(3, 4 * (canvas.width / 1000))]);
          ctx.strokeRect(bx, by, bw, bh);

          // Corner handles for multi-selection clarity
          if (activeIds.length > 1) {
            ctx.setLineDash([]);
            ctx.fillStyle = '#ffffff';
            const hs = Math.max(4, 5 * (canvas.width / 1000));
            for (const [cx, cy] of [[bx, by], [bx + bw, by], [bx, by + bh], [bx + bw, by + bh]]) {
              ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
              ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
            }
          }
        }
        ctx.restore();
      }

      // Smart snap guide lines
      const guides = activeGuidesRef.current;
      if (guides.vertical.length > 0 || guides.horizontal.length > 0) {
        ctx.save();
        const scrollEl = canvasScrollRef.current;
        let visLeftPx = 0;
        let visTopPx = 0;
        let visRightPx = canvas.width;
        let visBottomPx = canvas.height;
        if (scrollEl) {
          const cRect = canvas.getBoundingClientRect();
          const sRect = scrollEl.getBoundingClientRect();
          if (cRect.width > 0 && cRect.height > 0) {
            visLeftPx = Math.max(0, ((sRect.left - cRect.left) / cRect.width) * canvas.width);
            visTopPx = Math.max(0, ((sRect.top - cRect.top) / cRect.height) * canvas.height);
            visRightPx = Math.min(canvas.width, ((sRect.right - cRect.left) / cRect.width) * canvas.width);
            visBottomPx = Math.min(canvas.height, ((sRect.bottom - cRect.top) / cRect.height) * canvas.height);
          }
        }

        const uiScale = 1 / Math.max(0.25, zoom);
        const fs = Math.max(10, Math.round(12 * uiScale));
        const padX = Math.max(4, Math.round(6 * uiScale));
        const marginPx = Math.max(4, Math.round(8 * uiScale));
        const lineW = Math.max(1.2, 1.5 * uiScale);
        ctx.lineWidth = lineW;

        for (const vg of guides.vertical) {
          const gx = (vg.pct / 100) * canvas.width;
          ctx.strokeStyle = vg.kind === 'canvas' ? '#06b6d4' : '#f43f5e';
          ctx.setLineDash(vg.kind === 'canvas' ? [Math.max(5, 7 * uiScale), Math.max(3, 5 * uiScale)] : []);
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, canvas.height);
          ctx.stroke();

          // Coordinate tag anchored to top of current visible viewport
          const badgeText = vg.kind === 'canvas' ? 'Center X' : `X ${vg.pct.toFixed(1)}%`;
          ctx.font = `600 ${fs}px sans-serif`;
          const tw = ctx.measureText(badgeText).width;
          const boxW = tw + padX * 2;
          const boxH = fs + padX * 1.4;
          const boxX = Math.min(
            Math.max(marginPx, visRightPx - boxW - marginPx),
            Math.max(visLeftPx + marginPx, gx - boxW / 2)
          );
          const boxY = Math.min(canvas.height - boxH - marginPx, Math.max(marginPx, visTopPx + marginPx));
          ctx.fillStyle = vg.kind === 'canvas' ? '#0891b2' : '#e11d48';
          ctx.fillRect(boxX, boxY, boxW, boxH);
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badgeText, boxX + boxW / 2, boxY + boxH / 2);
        }

        for (const hg of guides.horizontal) {
          const gy = (hg.pct / 100) * canvas.height;
          ctx.strokeStyle = hg.kind === 'canvas' ? '#06b6d4' : '#f43f5e';
          ctx.setLineDash(hg.kind === 'canvas' ? [Math.max(5, 7 * uiScale), Math.max(3, 5 * uiScale)] : []);
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(canvas.width, gy);
          ctx.stroke();

          // Coordinate tag anchored to left of current visible viewport
          const badgeText = hg.kind === 'canvas' ? 'Center Y' : `Y ${hg.pct.toFixed(1)}%`;
          ctx.font = `600 ${fs}px sans-serif`;
          const tw = ctx.measureText(badgeText).width;
          const boxW = tw + padX * 2;
          const boxH = fs + padX * 1.4;
          const boxX = Math.min(canvas.width - boxW - marginPx, Math.max(marginPx, visLeftPx + marginPx));
          const boxY = Math.min(
            Math.max(marginPx, visBottomPx - boxH - marginPx),
            Math.max(visTopPx + marginPx, gy - boxH / 2)
          );
          ctx.fillStyle = hg.kind === 'canvas' ? '#0891b2' : '#e11d48';
          ctx.fillRect(boxX, boxY, boxW, boxH);
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badgeText, boxX + boxW / 2, boxY + boxH / 2);
        }
        ctx.restore();
      }

      // Marquee box selection overlay
      if (marqueeRef.current) {
        const mq = marqueeRef.current;
        const rx = Math.min(mq.startX, mq.endX);
        const ry = Math.min(mq.startY, mq.endY);
        const rw = Math.abs(mq.endX - mq.startX);
        const rh = Math.abs(mq.endY - mq.startY);
        if (rw > 2 || rh > 2) {
          ctx.save();
          ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
          ctx.strokeStyle = '#3b82f6';
          ctx.lineWidth = Math.max(1.5, 1.8 * (canvas.width / 1000));
          ctx.setLineDash([Math.max(4, 6 * (canvas.width / 1000)), Math.max(3, 4 * (canvas.width / 1000))]);
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.restore();
        }
      }
    }
  };

  const drawCanvas = () => {
    if (drawTimerRef.current) clearTimeout(drawTimerRef.current);

    drawTimerRef.current = setTimeout(() => {
      if (drawCanvasRef.current) cancelAnimationFrame(drawCanvasRef.current);

      drawCanvasRef.current = requestAnimationFrame(() => {
        void renderCanvasNow();
      });
    }, 16);
  };

  useEffect(() => {
    drawCanvas();
  }, [image, layers, fonts, fontsLoadedTick, selectedLayerId, selectedLayerIds, isPreviewMode]);

  // Auto-save effect (persists layer edits, including text content values on both unlocked and locked projects)
  useEffect(() => {
    if (!user || !image || !currentProjectId) return;

    // Check if layers actually changed from last saved state
    const currentLayersStr = JSON.stringify(layers);
    if (currentLayersStr === lastSavedLayersRef.current) {
      return;
    }

    const timer = setTimeout(() => {
      saveProject();
    }, 700);

    return () => clearTimeout(timer);
  }, [layers, image, currentProjectId, projects]);

  const getLayerBoundsPct = (
    ctx: CanvasRenderingContext2D,
    canvasWidth: number,
    canvasHeight: number,
    layer: TextLayer
  ) => {
    let displayText = layer.text || layer.name || "Text Layer";
    if (layer.type === 'number') {
      const linkedLabel = layers.find(l => l.linkedNumberId === layer.id);
      const effectiveMode = linkedLabel?.numberFontMode || layer.numberFontMode;
      displayText = formatNumberForCanvas(layer.text, layer.numberSuffix, layer.fontFamily, effectiveMode) || layer.name || "Price";
    } else if (layer.isListLabel && layer.linkedListId) {
      const parentList = layers.find(l => l.id === layer.linkedListId);
      if (parentList) {
        const optIndex = parentList.options ? parentList.options.indexOf(parentList.text) : -1;
        if (optIndex >= 0 && parentList.optionLabels && parentList.optionLabels[optIndex] !== undefined && parentList.optionLabels[optIndex] !== "") {
          displayText = parentList.optionLabels[optIndex];
        } else if (layer.text) {
          displayText = layer.text;
        }
      }
    } else if (layer.isNumberLabel && layer.linkedNumberId) {
      const parentNumber = layers.find(l => l.id === layer.linkedNumberId);
      if (parentNumber) {
        const mode = parentNumber.numberFontMode || layer.numberFontMode || 'fm';
        const labelSuffix = parentNumber.numberLabelSuffix ?? layer.numberLabelSuffix ?? '';
        displayText = convertNumberToSinhala(parentNumber.text, mode, labelSuffix) || layer.text || "";
      }
    }

    const matchedHitFont = fonts.find(
      f => f.name === layer.fontFamily || normalizeFontLookup(f.name) === normalizeFontLookup(layer.fontFamily)
    );
    const hitFallback = matchedHitFont && matchedHitFont.name !== layer.fontFamily ? matchedHitFont.name : undefined;
    ctx.font = buildCanvasFontSpec(layer.fontSize, layer.fontFamily, layer.isBold, layer.isItalic, true, hitFallback);

    let width = 0;
    let lineCount = 1;
    let effectiveFs = Math.max(8, layer.fontSize);

    if (layer.type === 'date') {
      const resolvedDate = resolveDateDisplay(layer, displayText);
      if (resolvedDate.isSinhalaDate) {
        const monthFontSize = (layer.sinhalaMonthFontSize || layer.fontSize) * (canvasWidth / 1000);
        const monthFontStr = buildCanvasFontSpec(monthFontSize, layer.fontFamily, layer.isBold, layer.isItalic, true, hitFallback);
        const origFont = ctx.font;
        const parts = getSinhalaDateParts(resolvedDate.yearStr, resolvedDate.monthStr, resolvedDate.dayStr);
        width = parts.reduce((sum, p) => {
          ctx.font = p.isMonth ? monthFontStr : origFont;
          return sum + ctx.measureText(p.text).width;
        }, 0);
        ctx.font = origFont;
      } else {
        displayText = resolvedDate.displayText;
        width = ctx.measureText(displayText).width;
      }
    } else if ((layer.text || "").trim() !== "") {
      const layout = computeLayerTextLayout(ctx, canvasWidth, layer, displayText, effectiveFs, hitFallback, fonts, 1);
      effectiveFs = layout.effectiveFontSize;
      lineCount = layout.lines.length;
      ctx.font = buildCanvasFontSpec(effectiveFs, layer.fontFamily, layer.isBold, layer.isItalic, true, hitFallback);
      width = layout.lines.reduce((maxW, ln) => Math.max(maxW, ctx.measureText(ln).width), 0);
    } else {
      width = ctx.measureText(displayText).width;
    }

    const xPx = (layer.x / 100) * canvasWidth;
    const yPx = (layer.y / 100) * canvasHeight;
    const align = layer.textAlign || 'center';
    const effectiveAnchorX = resolveCustomCenterAnchorX(xPx, canvasWidth, layer, align, width);

    let startX = effectiveAnchorX - width / 2;
    if (align === 'left') startX = xPx;
    if (align === 'right') startX = xPx - width;

    let endX = startX + width;
    if (layer.hasSuffixList && layer.selectedSuffix) {
      const prevFont = ctx.font;
      const sufFamily = layer.suffixFontFamily || layer.fontFamily;
      const matchedHitSuf = fonts.find(
        f => f.name === sufFamily || normalizeFontLookup(f.name) === normalizeFontLookup(sufFamily)
      );
      const sufHitFallback = matchedHitSuf && matchedHitSuf.name !== sufFamily ? matchedHitSuf.name : undefined;
      ctx.font = buildCanvasFontSpec(layer.suffixFontSize || effectiveFs, sufFamily, layer.isBold, layer.isItalic, true, sufHitFallback);
      const sufMetrics = ctx.measureText(layer.selectedSuffix);
      const gap = layer.suffixGap !== undefined ? layer.suffixGap : 4;
      endX += gap + sufMetrics.width;
      ctx.font = prevFont;
    }

    const lineGapPx = effectiveFs * (layer.wrapLineHeight || 1.35);
    const startY = yPx - effectiveFs / 2;
    const endY = yPx + effectiveFs / 2 + Math.max(0, lineCount - 1) * lineGapPx;

    const leftPct = (startX / canvasWidth) * 100;
    const rightPct = (endX / canvasWidth) * 100;
    const topPct = (startY / canvasHeight) * 100;
    const bottomPct = (endY / canvasHeight) * 100;

    return {
      left: leftPct,
      centerX: (leftPct + rightPct) / 2,
      right: rightPct,
      top: topPct,
      middleY: layer.y,
      bottom: bottomPct,
      widthPct: Math.max(0.5, rightPct - leftPct),
      heightPct: Math.max(0.5, bottomPct - topPct),
      startXPx: startX,
      endXPx: endX,
      startYPx: startY,
      endYPx: endY,
    };
  };

  const getLayerAtPosition = (mouseX: number, mouseY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    return [...layers].reverse().find((layer) => {
      if (layer.visible === false) return false;
      const bounds = getLayerBoundsPct(ctx, canvas.width, canvas.height, layer);
      return (
        mouseX >= bounds.startXPx &&
        mouseX <= bounds.endXPx &&
        mouseY >= bounds.startYPx &&
        mouseY <= bounds.endYPx
      );
    });
  };

  const toggleLayerInSelection = (id: string) => {
    isMultiSelectChangeRef.current = true;
    setSelectedLayerIds(prev => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter(item => item !== id) : [...prev, id];
      const nextPrimary = exists ? (next[next.length - 1] || null) : id;
      setSelectedLayerId(nextPrimary);
      return next;
    });
  };

  const getEffectiveSelectedIds = (): string[] => {
    if (selectedLayerIds.length > 0) return selectedLayerIds;
    return selectedLayerId ? [selectedLayerId] : [];
  };

  const nudgeSelectedLayers = (dxPct: number, dyPct: number) => {
    const currentProject = projects.find(p => p.id === currentProjectId);
    if (currentProject?.isLocked) return;
    const targetIds = new Set(getEffectiveSelectedIds());
    if (targetIds.size === 0) return;

    setLayers(prev =>
      prev.map(l =>
        targetIds.has(l.id)
          ? {
              ...l,
              x: Math.round((l.x + dxPct) * 100) / 100,
              y: Math.round((l.y + dyPct) * 100) / 100,
            }
          : l
      )
    );
  };

  const alignSelectedLayers = (mode: 'left' | 'centerX' | 'right' | 'top' | 'middleY' | 'bottom') => {
    const currentProject = projects.find(p => p.id === currentProjectId);
    if (currentProject?.isLocked) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const targetIds = getEffectiveSelectedIds();
    if (targetIds.length < 2) return;

    const entries = targetIds
      .map(id => layers.find(l => l.id === id))
      .filter((l): l is TextLayer => Boolean(l))
      .map(layer => ({
        layer,
        bounds: getLayerBoundsPct(ctx, canvas.width, canvas.height, layer),
      }));

    if (entries.length < 2) return;

    const minLeft = Math.min(...entries.map(e => e.bounds.left));
    const maxRight = Math.max(...entries.map(e => e.bounds.right));
    const midCenterX = (minLeft + maxRight) / 2;
    const minTop = Math.min(...entries.map(e => e.bounds.top));
    const maxBottom = Math.max(...entries.map(e => e.bounds.bottom));
    const minAnchorY = Math.min(...entries.map(e => e.layer.y));
    const maxAnchorY = Math.max(...entries.map(e => e.layer.y));
    const midRowY = (minAnchorY + maxAnchorY) / 2;

    const updates = new Map<string, { x?: number; y?: number }>();
    for (const { layer, bounds } of entries) {
      if (mode === 'left') {
        updates.set(layer.id, { x: Math.round((layer.x + (minLeft - bounds.left)) * 100) / 100 });
      } else if (mode === 'centerX') {
        updates.set(layer.id, { x: Math.round((layer.x + (midCenterX - bounds.centerX)) * 100) / 100 });
      } else if (mode === 'right') {
        updates.set(layer.id, { x: Math.round((layer.x + (maxRight - bounds.right)) * 100) / 100 });
      } else if (mode === 'top') {
        updates.set(layer.id, { y: Math.round((layer.y + (minTop - bounds.top)) * 100) / 100 });
      } else if (mode === 'middleY') {
        updates.set(layer.id, { y: Math.round(midRowY * 100) / 100 });
      } else if (mode === 'bottom') {
        updates.set(layer.id, { y: Math.round((layer.y + (maxBottom - bounds.bottom)) * 100) / 100 });
      }
    }

    setLayers(prev =>
      prev.map(l => {
        const patch = updates.get(l.id);
        return patch ? { ...l, ...patch } : l;
      })
    );
  };

  const distributeSelectedLayers = (axis: 'horizontal' | 'vertical') => {
    const currentProject = projects.find(p => p.id === currentProjectId);
    if (currentProject?.isLocked) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const targetIds = getEffectiveSelectedIds();
    if (targetIds.length < 3) return;

    const entries = targetIds
      .map(id => layers.find(l => l.id === id))
      .filter((l): l is TextLayer => Boolean(l))
      .map(layer => ({
        layer,
        bounds: getLayerBoundsPct(ctx, canvas.width, canvas.height, layer),
      }));

    if (entries.length < 3) return;
    const updates = new Map<string, { x?: number; y?: number }>();

    if (axis === 'vertical') {
      const sorted = [...entries].sort((a, b) => a.layer.y - b.layer.y);
      const firstY = sorted[0].layer.y;
      const lastY = sorted[sorted.length - 1].layer.y;
      const step = (lastY - firstY) / (sorted.length - 1);
      sorted.forEach((entry, i) => {
        updates.set(entry.layer.id, { y: Math.round((firstY + i * step) * 100) / 100 });
      });
    } else {
      const sorted = [...entries].sort((a, b) => a.bounds.centerX - b.bounds.centerX);
      const firstLeft = sorted[0].bounds.left;
      const lastRight = sorted[sorted.length - 1].bounds.right;
      const totalWidths = sorted.reduce((acc, e) => acc + e.bounds.widthPct, 0);
      const freeSpace = lastRight - firstLeft - totalWidths;

      if (freeSpace > 0) {
        const gap = freeSpace / (sorted.length - 1);
        let cursorLeft = firstLeft;
        sorted.forEach((entry, i) => {
          if (i > 0 && i < sorted.length - 1) {
            const deltaX = cursorLeft - entry.bounds.left;
            updates.set(entry.layer.id, { x: Math.round((entry.layer.x + deltaX) * 100) / 100 });
          }
          cursorLeft += entry.bounds.widthPct + gap;
        });
      } else {
        const firstCx = sorted[0].bounds.centerX;
        const lastCx = sorted[sorted.length - 1].bounds.centerX;
        const step = (lastCx - firstCx) / (sorted.length - 1);
        sorted.forEach((entry, i) => {
          const targetCx = firstCx + i * step;
          const deltaX = targetCx - entry.bounds.centerX;
          updates.set(entry.layer.id, { x: Math.round((entry.layer.x + deltaX) * 100) / 100 });
        });
      }
    }

    setLayers(prev =>
      prev.map(l => {
        const patch = updates.get(l.id);
        return patch ? { ...l, ...patch } : l;
      })
    );
  };

  const matchSelectedLayerAxis = (axis: 'x' | 'y', referenceLayerId: string) => {
    const currentProject = projects.find(p => p.id === currentProjectId);
    if (currentProject?.isLocked) return;
    if (referenceLayerId === '__canvas_center__') {
      const targetIds = new Set(getEffectiveSelectedIds());
      if (targetIds.size === 0) return;
      setLayers(prev => prev.map(l => (targetIds.has(l.id) ? { ...l, [axis]: 50 } : l)));
      return;
    }
    const refLayer = layers.find(l => l.id === referenceLayerId);
    if (!refLayer) return;
    const targetIds = new Set(getEffectiveSelectedIds());
    if (targetIds.size === 0) return;
    setLayers(prev =>
      prev.map(l => (targetIds.has(l.id) ? { ...l, [axis]: Math.round(refLayer[axis] * 100) / 100 } : l))
    );
  };

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;

    const currentProject = projects.find(p => p.id === currentProjectId);
    const isLocked = currentProject?.isLocked;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const mouseX = (e.clientX - rect.left) * scaleX;
    const mouseY = (e.clientY - rect.top) * scaleY;

    // 1. Check if clicked on suffix line handle or line for CURRENTLY selected layer
    if (selectedLayerId && !isLocked) {
      const selected = layers.find(l => l.id === selectedLayerId);
      if (selected?.hasSuffixList && selected?.showSuffixLine && selected?.selectedSuffix) {
        const lineCfg = getSuffixLineConfig(selected, selected.selectedSuffix, selected.suffixList?.indexOf(selected.selectedSuffix));
        const lx1 = (lineCfg.x1 / 100) * canvas.width;
        const ly1 = (lineCfg.y1 / 100) * canvas.height;
        const lx2 = (lineCfg.x2 / 100) * canvas.width;
        const ly2 = (lineCfg.y2 / 100) * canvas.height;
        const handleThreshold = Math.max(14, 18 * (canvas.width / 1000));

        if (Math.hypot(mouseX - lx1, mouseY - ly1) <= handleThreshold) {
          dragTargetRef.current = 'line-p1';
          isDraggingRef.current = true;
          return;
        }
        if (Math.hypot(mouseX - lx2, mouseY - ly2) <= handleThreshold) {
          dragTargetRef.current = 'line-p2';
          isDraggingRef.current = true;
          return;
        }
        if (distToSegment(mouseX, mouseY, lx1, ly1, lx2, ly2) <= handleThreshold) {
          dragTargetRef.current = 'line-move';
          isDraggingRef.current = true;
          lineDragStartRef.current = {
            x1: lineCfg.x1,
            y1: lineCfg.y1,
            x2: lineCfg.x2,
            y2: lineCfg.y2,
            mouseX,
            mouseY,
          };
          return;
        }
      }
    }

    // 2. Check if clicked on any layer's suffix line to select it
    for (const layer of [...layers].reverse()) {
      if (layer.visible === false || !layer.hasSuffixList || !layer.showSuffixLine || !layer.selectedSuffix) continue;
      const lineCfg = getSuffixLineConfig(layer, layer.selectedSuffix, layer.suffixList?.indexOf(layer.selectedSuffix));
      const lx1 = (lineCfg.x1 / 100) * canvas.width;
      const ly1 = (lineCfg.y1 / 100) * canvas.height;
      const lx2 = (lineCfg.x2 / 100) * canvas.width;
      const ly2 = (lineCfg.y2 / 100) * canvas.height;
      const handleThreshold = Math.max(14, 18 * (canvas.width / 1000));

      if (distToSegment(mouseX, mouseY, lx1, ly1, lx2, ly2) <= handleThreshold) {
        if (!isLocked) {
          setSelectedLayerId(layer.id);
          dragTargetRef.current = 'line-move';
          isDraggingRef.current = true;
          lineDragStartRef.current = {
            x1: lineCfg.x1,
            y1: lineCfg.y1,
            x2: lineCfg.x2,
            y2: lineCfg.y2,
            mouseX,
            mouseY,
          };
        }
        return;
      }
    }

    // 3. Text layer selection (supports Shift+Click multi-select + group drag + smart snapping)
    const clickedLayer = getLayerAtPosition(mouseX, mouseY);

    if (clickedLayer) {
      if (!isLocked) {
        let activeIds: string[];
        if (e.shiftKey) {
          const exists = selectedLayerIds.includes(clickedLayer.id);
          activeIds = exists
            ? selectedLayerIds.filter(id => id !== clickedLayer.id)
            : [...selectedLayerIds, clickedLayer.id];
          isMultiSelectChangeRef.current = true;
          setSelectedLayerIds(activeIds);
          setSelectedLayerId(exists ? (activeIds[activeIds.length - 1] || null) : clickedLayer.id);
        } else if (selectedLayerIds.includes(clickedLayer.id) && selectedLayerIds.length > 1) {
          activeIds = selectedLayerIds;
          isMultiSelectChangeRef.current = true;
          setSelectedLayerId(clickedLayer.id);
        } else {
          activeIds = [clickedLayer.id];
          isMultiSelectChangeRef.current = true;
          setSelectedLayerIds(activeIds);
          setSelectedLayerId(clickedLayer.id);
        }

        if (!activeIds.includes(clickedLayer.id)) {
          return;
        }

        const ctx = canvas.getContext("2d");
        const initialPositions: Record<string, { x: number; y: number }> = {};
        activeIds.forEach(id => {
          const l = layers.find(item => item.id === id);
          if (l) initialPositions[id] = { x: l.x, y: l.y };
        });

        const anchorBounds = ctx
          ? getLayerBoundsPct(ctx, canvas.width, canvas.height, clickedLayer)
          : {
              left: clickedLayer.x,
              centerX: clickedLayer.x,
              right: clickedLayer.x,
              top: clickedLayer.y,
              bottom: clickedLayer.y,
            };

        const xTargets: Array<{ pct: number; kind: 'canvas' | 'anchor' | 'edge'; label?: string }> = [
          { pct: 50, kind: 'canvas', label: 'Center X' },
        ];
        const yTargets: Array<{ pct: number; kind: 'canvas' | 'anchor' | 'edge'; label?: string }> = [
          { pct: 50, kind: 'canvas', label: 'Center Y' },
        ];

        const activeSet = new Set(activeIds);
        for (const other of layers) {
          if (activeSet.has(other.id) || other.visible === false) continue;
          const ob = ctx
            ? getLayerBoundsPct(ctx, canvas.width, canvas.height, other)
            : { left: other.x, centerX: other.x, right: other.x, top: other.y, bottom: other.y };
          xTargets.push({ pct: other.x, kind: 'anchor', label: other.name });
          xTargets.push({ pct: ob.left, kind: 'edge', label: other.name });
          xTargets.push({ pct: ob.centerX, kind: 'edge', label: other.name });
          xTargets.push({ pct: ob.right, kind: 'edge', label: other.name });

          yTargets.push({ pct: other.y, kind: 'anchor', label: other.name });
          yTargets.push({ pct: ob.top, kind: 'edge', label: other.name });
          yTargets.push({ pct: ob.bottom, kind: 'edge', label: other.name });
        }

        dragSnapTargetsRef.current = { x: xTargets, y: yTargets };
        activeGuidesRef.current = { vertical: [], horizontal: [] };
        multiDragStartRef.current = {
          mouseX,
          mouseY,
          anchorLayerId: clickedLayer.id,
          anchorInitial: {
            x: clickedLayer.x,
            y: clickedLayer.y,
            left: anchorBounds.left,
            centerX: anchorBounds.centerX,
            right: anchorBounds.right,
            top: anchorBounds.top,
            bottom: anchorBounds.bottom,
          },
          initialPositions,
        };

        dragTargetRef.current = 'layer';
        isDraggingRef.current = true;
        dragStartPos.current = {
          x: mouseX - (clickedLayer.x / 100) * canvas.width,
          y: mouseY - (clickedLayer.y / 100) * canvas.height,
        };
      }
    } else {
      if (!isLocked && e.button === 0) {
        dragTargetRef.current = 'marquee';
        isDraggingRef.current = true;
        marqueeRef.current = { startX: mouseX, startY: mouseY, endX: mouseX, endY: mouseY };
      } else {
        setSelectedLayerId(null);
        dragTargetRef.current = null;
      }
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;

    const currentProject = projects.find(p => p.id === currentProjectId);
    const isLocked = currentProject?.isLocked;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const mouseX = (e.clientX - rect.left) * scaleX;
    const mouseY = (e.clientY - rect.top) * scaleY;

    if (isDraggingRef.current && dragTargetRef.current === 'marquee' && !isLocked && marqueeRef.current) {
      marqueeRef.current = { ...marqueeRef.current, endX: mouseX, endY: mouseY };
      canvas.style.cursor = 'crosshair';
      drawCanvas();
      return;
    }

    if (isDraggingRef.current && selectedLayerId && !isLocked) {
      const selected = layers.find(l => l.id === selectedLayerId);
      if (!selected) return;

      if (dragTargetRef.current === 'line-p1' && selected.selectedSuffix) {
        const newX1 = Math.max(0, Math.min(100, (mouseX / canvas.width) * 100));
        const newY1 = Math.max(0, Math.min(100, (mouseY / canvas.height) * 100));
        updateSuffixLineConfig(selectedLayerId, selected.selectedSuffix, {
          x1: Math.round(newX1 * 10) / 10,
          y1: Math.round(newY1 * 10) / 10,
        });
        canvas.style.cursor = 'crosshair';
        return;
      }

      if (dragTargetRef.current === 'line-p2' && selected.selectedSuffix) {
        const newX2 = Math.max(0, Math.min(100, (mouseX / canvas.width) * 100));
        const newY2 = Math.max(0, Math.min(100, (mouseY / canvas.height) * 100));
        updateSuffixLineConfig(selectedLayerId, selected.selectedSuffix, {
          x2: Math.round(newX2 * 10) / 10,
          y2: Math.round(newY2 * 10) / 10,
        });
        canvas.style.cursor = 'crosshair';
        return;
      }

      if (dragTargetRef.current === 'line-move' && selected.selectedSuffix) {
        const dx = ((mouseX - lineDragStartRef.current.mouseX) / canvas.width) * 100;
        const dy = ((mouseY - lineDragStartRef.current.mouseY) / canvas.height) * 100;
        const w = lineDragStartRef.current.x2 - lineDragStartRef.current.x1;
        const h = lineDragStartRef.current.y2 - lineDragStartRef.current.y1;
        const newX1 = Math.max(0, Math.min(100 - Math.max(0, w), lineDragStartRef.current.x1 + dx));
        const newY1 = Math.max(0, Math.min(100 - Math.max(0, h), lineDragStartRef.current.y1 + dy));
        updateSuffixLineConfig(selectedLayerId, selected.selectedSuffix, {
          x1: Math.round(newX1 * 10) / 10,
          y1: Math.round(newY1 * 10) / 10,
          x2: Math.round((newX1 + w) * 10) / 10,
          y2: Math.round((newY1 + h) * 10) / 10,
        });
        canvas.style.cursor = 'move';
        return;
      }

      // Dragging layer(s) with optional Shift axis-lock & Smart Magnetic Snapping (Alt temporarily disables snap)
      const dragInfo = multiDragStartRef.current;
      if (dragInfo) {
        let dxPct = ((mouseX - dragInfo.mouseX) / canvas.width) * 100;
        let dyPct = ((mouseY - dragInfo.mouseY) / canvas.height) * 100;

        if (e.shiftKey) {
          if (Math.abs(dxPct) >= Math.abs(dyPct)) dyPct = 0;
          else dxPct = 0;
        }

        const nextVerticalGuides: Array<{ pct: number; kind: 'canvas' | 'anchor' | 'edge'; label?: string }> = [];
        const nextHorizontalGuides: Array<{ pct: number; kind: 'canvas' | 'anchor' | 'edge'; label?: string }> = [];

        if (snapEnabled && !e.altKey) {
          const thresholdX = Math.max(0.38, Math.min(1.1, (7 / Math.max(200, canvas.width * zoom)) * 100));
          const thresholdY = Math.max(0.38, Math.min(1.1, (7 / Math.max(200, canvas.height * zoom)) * 100));

          const a0 = dragInfo.anchorInitial;
          const xCandidates = [
            { val: a0.x + dxPct, bonus: 0.08 },
            { val: a0.left + dxPct, bonus: 0.04 },
            { val: a0.centerX + dxPct, bonus: 0.04 },
            { val: a0.right + dxPct, bonus: 0.04 },
          ];
          let bestXMatch: { delta: number; score: number; target: { pct: number; kind: 'canvas' | 'anchor' | 'edge'; label?: string } } | null = null;
          for (const cand of xCandidates) {
            for (const target of dragSnapTargetsRef.current.x) {
              const dist = Math.abs(target.pct - cand.val);
              if (dist <= thresholdX) {
                const score = dist - (target.kind === 'anchor' || target.kind === 'canvas' ? cand.bonus : 0);
                if (!bestXMatch || score < bestXMatch.score) {
                  bestXMatch = { delta: target.pct - cand.val, score, target };
                }
              }
            }
          }
          if (bestXMatch) {
            dxPct += bestXMatch.delta;
            nextVerticalGuides.push(bestXMatch.target);
          }

          const yCandidates = [
            { val: a0.y + dyPct, bonus: 0.12 },
            { val: a0.top + dyPct, bonus: 0 },
            { val: a0.bottom + dyPct, bonus: 0 },
          ];
          let bestYMatch: { delta: number; score: number; target: { pct: number; kind: 'canvas' | 'anchor' | 'edge'; label?: string } } | null = null;
          for (const cand of yCandidates) {
            for (const target of dragSnapTargetsRef.current.y) {
              const dist = Math.abs(target.pct - cand.val);
              if (dist <= thresholdY) {
                const score = dist - (target.kind === 'anchor' || target.kind === 'canvas' ? cand.bonus : 0);
                if (!bestYMatch || score < bestYMatch.score) {
                  bestYMatch = { delta: target.pct - cand.val, score, target };
                }
              }
            }
          }
          if (bestYMatch) {
            dyPct += bestYMatch.delta;
            nextHorizontalGuides.push(bestYMatch.target);
          }
        }

        activeGuidesRef.current = {
          vertical: nextVerticalGuides,
          horizontal: nextHorizontalGuides,
        };

        const initPos = dragInfo.initialPositions;
        setLayers(prev =>
          prev.map(l => {
            const base = initPos[l.id];
            if (!base) return l;
            return {
              ...l,
              x: Math.round((base.x + dxPct) * 100) / 100,
              y: Math.round((base.y + dyPct) * 100) / 100,
            };
          })
        );
      } else {
        const newX = ((mouseX - dragStartPos.current.x) / canvas.width) * 100;
        const newY = ((mouseY - dragStartPos.current.y) / canvas.height) * 100;
        updateLayer(selectedLayerId, { x: Math.round(newX * 100) / 100, y: Math.round(newY * 100) / 100 });
      }
      canvas.style.cursor = 'move';
    } else {
      // Check if cursor hovers over selected layer's line handles or line
      if (selectedLayerId && !isLocked) {
        const selected = layers.find(l => l.id === selectedLayerId);
        if (selected?.hasSuffixList && selected?.showSuffixLine && selected?.selectedSuffix) {
          const lineCfg = getSuffixLineConfig(selected, selected.selectedSuffix, selected.suffixList?.indexOf(selected.selectedSuffix));
          const lx1 = (lineCfg.x1 / 100) * canvas.width;
          const ly1 = (lineCfg.y1 / 100) * canvas.height;
          const lx2 = (lineCfg.x2 / 100) * canvas.width;
          const ly2 = (lineCfg.y2 / 100) * canvas.height;
          const handleThreshold = Math.max(14, 18 * (canvas.width / 1000));

          if (Math.hypot(mouseX - lx1, mouseY - ly1) <= handleThreshold || Math.hypot(mouseX - lx2, mouseY - ly2) <= handleThreshold) {
            canvas.style.cursor = 'crosshair';
            return;
          }
          if (distToSegment(mouseX, mouseY, lx1, ly1, lx2, ly2) <= handleThreshold) {
            canvas.style.cursor = 'move';
            return;
          }
        }
      }

      const hoveredLayer = getLayerAtPosition(mouseX, mouseY);
      if (hoveredLayer) {
        canvas.style.cursor = isLocked ? 'pointer' : 'move';
      } else {
        canvas.style.cursor = 'default';
      }
    }
  };

  const handleCanvasMouseUp = () => {
    const wasMarquee = dragTargetRef.current === 'marquee';
    const mq = marqueeRef.current;
    const hadGuides =
      activeGuidesRef.current.vertical.length > 0 ||
      activeGuidesRef.current.horizontal.length > 0;

    isDraggingRef.current = false;
    dragTargetRef.current = null;
    multiDragStartRef.current = null;
    activeGuidesRef.current = { vertical: [], horizontal: [] };
    marqueeRef.current = null;

    if (wasMarquee && mq) {
      const rx1 = Math.min(mq.startX, mq.endX);
      const ry1 = Math.min(mq.startY, mq.endY);
      const rx2 = Math.max(mq.startX, mq.endX);
      const ry2 = Math.max(mq.startY, mq.endY);

      if (Math.hypot(rx2 - rx1, ry2 - ry1) > 6 && canvasRef.current) {
        const ctx = canvasRef.current.getContext("2d");
        if (ctx) {
          const hitIds: string[] = [];
          for (const layer of layers) {
            if (layer.visible === false) continue;
            const b = getLayerBoundsPct(ctx, canvasRef.current.width, canvasRef.current.height, layer);
            const intersects = !(b.endXPx < rx1 || b.startXPx > rx2 || b.endYPx < ry1 || b.startYPx > ry2);
            if (intersects) hitIds.push(layer.id);
          }
          isMultiSelectChangeRef.current = true;
          setSelectedLayerIds(hitIds);
          setSelectedLayerId(hitIds[0] || null);
        }
      } else {
        setSelectedLayerId(null);
      }
    }

    if (hadGuides || wasMarquee) {
      drawCanvas();
    }
  };

  useEffect(() => {
    const handleGlobalMouseUp = () => {
      if (isDraggingRef.current) {
        handleCanvasMouseUp();
      }
    };
    window.addEventListener("mouseup", handleGlobalMouseUp);
    return () => window.removeEventListener("mouseup", handleGlobalMouseUp);
  });

  const downloadImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    isExportingRef.current = true;
    try {
      await renderCanvasNow(true);
      const link = document.createElement("a");
      link.download = "overlay-image.jpg";
      link.href = canvas.toDataURL("image/jpeg", 0.95);
      link.click();
      if (currentProjectId) {
        recordCreationEvent(currentProjectId, 'download');
      }
      setNotification({ message: "Image downloaded successfully!", type: 'success' });
    } finally {
      isExportingRef.current = false;
      drawCanvas();
    }
  };

  const shareImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    isExportingRef.current = true;
    try {
      await renderCanvasNow(true);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95));
      if (!blob) return;

      const file = new File([blob], 'shared-image.jpg', { type: 'image/jpeg' });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: '',
          text: '',
        });
        if (currentProjectId) {
          recordCreationEvent(currentProjectId, 'share');
        }
      } else {
        setNotification({ message: "Sharing is not supported on this browser. You can download the image instead.", type: 'error' });
      }
    } catch (err) {
      console.error("Error sharing image:", err);
    } finally {
      isExportingRef.current = false;
      drawCanvas();
    }
  };

  const shareWhatsApp = () => {
    const currentProject = projects.find(p => p.id === currentProjectId);
    const text = `Check out this image: ${currentProject?.name || 'Image'}`;
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
    if (currentProjectId) {
      recordCreationEvent(currentProjectId, 'share');
    }
  };

  // Keyboard shortcuts: Ctrl+C copy & Arrow keys to nudge selected layer(s) horizontally/vertically
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C')) {
        if (image && currentProjectId) {
          e.preventDefault();
          copyImageToClipboard();
        }
        return;
      }
      if (!image || isPreviewMode) return;
      const currentProject = projects.find(p => p.id === currentProjectId);
      if (currentProject?.isLocked) return;

      const step = e.shiftKey ? 1 : 0.25;
      if (e.key === 'ArrowLeft') {
        if (getEffectiveSelectedIds().length > 0) {
          e.preventDefault();
          nudgeSelectedLayers(-step, 0);
        }
      } else if (e.key === 'ArrowRight') {
        if (getEffectiveSelectedIds().length > 0) {
          e.preventDefault();
          nudgeSelectedLayers(step, 0);
        }
      } else if (e.key === 'ArrowUp') {
        if (getEffectiveSelectedIds().length > 0) {
          e.preventDefault();
          nudgeSelectedLayers(0, -step);
        }
      } else if (e.key === 'ArrowDown') {
        if (getEffectiveSelectedIds().length > 0) {
          e.preventDefault();
          nudgeSelectedLayers(0, step);
        }
      } else if (e.key === 'Escape' && selectedLayerIds.length > 1) {
        setSelectedLayerId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [image, currentProjectId, layers, selectedLayerId, selectedLayerIds, isPreviewMode, projects]);

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-slate-900 border border-slate-800 p-8 rounded-2xl w-full max-w-md shadow-2xl"
        >
          <div className="flex flex-col items-center mb-6">
            <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center mb-4 shadow-lg shadow-blue-900/20">
              <ImageIcon className="text-white w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold text-white">FontOverlay Pro</h1>
            <p className="text-slate-400 text-sm mt-1">
              {isRegisterMode ? "Create an account to start creating" : "Sign in to start creating"}
            </p>
          </div>

          {/* Mode Switcher */}
          <div className="flex bg-slate-800/80 p-1 rounded-xl mb-6 border border-slate-700/60">
            <button
              type="button"
              onClick={() => {
                setIsRegisterMode(false);
                setError("");
              }}
              className={cn(
                "flex-1 py-2 text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5",
                !isRegisterMode
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-400 hover:text-white"
              )}
            >
              <UserCircle size={14} />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setIsRegisterMode(true);
                setError("");
              }}
              className={cn(
                "flex-1 py-2 text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5",
                isRegisterMode
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-400 hover:text-white"
              )}
            >
              <UserPlus size={14} />
              Create Account
            </button>
          </div>

          <form onSubmit={isRegisterMode ? handleRegister : handleLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                placeholder={isRegisterMode ? "Choose a username" : "Enter your username"}
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                placeholder={isRegisterMode ? "At least 4 characters" : "••••"}
                required
              />
            </div>
            {isRegisterMode && (
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">Confirm Password</label>
                <input
                  type="password"
                  value={registerConfirmPassword}
                  onChange={(e) => setRegisterConfirmPassword(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                  placeholder="Re-enter your password"
                  required
                />
              </div>
            )}
            {error && <p className="text-red-400 text-sm text-center">{error}</p>}
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-blue-600 hover:bg-blue-500 text-white font-semibold py-3 rounded-xl transition-colors shadow-lg shadow-blue-900/20 flex items-center justify-center gap-2"
            >
              {loading ? (
                isRegisterMode ? "Creating Account..." : "Signing in..."
              ) : isRegisterMode ? (
                <>
                  <UserPlus size={16} />
                  Create Account
                </>
              ) : (
                <>
                  <UserCircle size={16} />
                  Sign In
                </>
              )}
            </button>
          </form>

          <div className="mt-6 text-center text-xs text-slate-400">
            {isRegisterMode ? (
              <p>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setIsRegisterMode(false);
                    setError("");
                  }}
                  className="text-blue-400 hover:text-blue-300 font-semibold transition-colors underline-offset-2 hover:underline ml-1"
                >
                  Sign In
                </button>
              </p>
            ) : (
              <p>
                Don't have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setIsRegisterMode(true);
                    setError("");
                  }}
                  className="text-blue-400 hover:text-blue-300 font-semibold transition-colors underline-offset-2 hover:underline ml-1"
                >
                  Create Account
                </button>
              </p>
            )}
          </div>
        </motion.div>
      </div>
    );
  }

  const selectedLayer = layers.find((l) => l.id === selectedLayerId);

  return (
    <div className="h-screen supports-[height:100dvh]:h-dvh bg-slate-950 text-slate-200 flex flex-col overflow-hidden">
      <input
        ref={changeProjectImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleChangeProjectImageFile}
      />
      {/* Notification Toast */}
      <AnimatePresence>
        {notification && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={cn(
              "fixed top-6 left-1/2 -translate-x-1/2 z-[200] px-6 py-3 rounded-2xl shadow-2xl flex items-center gap-3 border backdrop-blur-md",
              notification.type === 'success' ? "bg-green-600/20 border-green-500/50 text-green-400" : "bg-red-600/20 border-red-500/50 text-red-400"
            )}
          >
            {notification.type === 'success' ? <Check size={18} /> : <X size={18} />}
            <span className="text-sm font-bold">{notification.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Header */}
      <header className="h-16 border-b border-slate-800 flex items-center justify-between px-2 sm:px-4 md:px-6 bg-slate-900/50 backdrop-blur-md sticky top-0 z-[100] gap-1.5 sm:gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center shrink-0 shadow-sm">
            <ImageIcon className="text-white w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <span className={cn(
            "font-bold text-base md:text-lg tracking-tight shrink-0",
            currentProjectId ? "hidden xl:inline" : "hidden md:inline"
          )}>
            My Card Creator
          </span>

          {/* Current Project Name */}
          {(() => {
            const currentProject = projects.find(p => p.id === currentProjectId);
            if (!currentProject) return null;

            return (
              <div className="flex items-center gap-1 sm:gap-1.5 ml-1 sm:ml-2 pl-1.5 sm:pl-2.5 border-l border-slate-800 min-w-0">
                <div
                  className="flex items-center gap-1 sm:gap-1.5 text-xs sm:text-sm font-medium text-slate-200 bg-slate-800/70 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg border border-slate-700/60 max-w-[90px] xs:max-w-[130px] sm:max-w-[180px] md:max-w-xs min-w-0 shrink"
                  title={currentProject.name}
                >
                  <span className="truncate">{currentProject.name}</span>
                </div>

                {/* Creation Count Pill */}
                <button
                  type="button"
                  onClick={() => setSelectedStatsProject(currentProject)}
                  className="flex items-center gap-1 text-[11px] sm:text-xs font-semibold px-1.5 sm:px-2 py-1 sm:py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 transition-all shadow-sm group shrink-0"
                  title={`Image Creations: ${currentProject.creationsCount || 0} (${currentProject.copiesCount || 0} copies, ${currentProject.downloadsCount || 0} downloads, ${currentProject.sharesCount || 0} shares). Click for details.`}
                >
                  <Sparkles size={12} className="text-amber-400 group-hover:scale-110 transition-transform" />
                  <span>{currentProject.creationsCount || 0}</span>
                  <span className="text-amber-400/80 hidden sm:inline text-[11px] font-normal">Creations</span>
                </button>
              </div>
            );
          })()}
        </div>
        <div className="flex items-center gap-1 sm:gap-1.5 md:gap-3 shrink-0">
          {image && (
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                onClick={shareWhatsApp}
                title="Share on WhatsApp"
                className="hidden p-1.5 sm:p-2 bg-green-600/20 hover:bg-green-600/30 text-green-400 rounded-lg transition-all border border-green-600/30 shrink-0"
              >
                <MessageCircle className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
              </button>
              <button
                onClick={shareImage}
                title="Share Image"
                className="p-1.5 sm:p-2 bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 rounded-lg transition-all border border-blue-600/30 shrink-0"
              >
                <Share2 className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
              </button>
              <button
                onClick={downloadImage}
                title="Download Image"
                className="p-1.5 sm:p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition-all border border-slate-700 shrink-0"
              >
                <Download className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
              </button>
              {currentProjectId && (
                <button
                  onClick={() => setShowDataListModal(true)}
                  title="Saved Project Data List (Add, edit, delete, or import JSON/CSV records)"
                  className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-2 bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 hover:text-white rounded-lg transition-all border border-emerald-500/40 shadow-sm shrink-0"
                >
                  <Database className="w-4 h-4 text-emerald-400" />
                  <span className="hidden xl:inline text-xs font-semibold">Data List</span>
                </button>
              )}
            </div>
          )}
          <button 
            onClick={() => setIsPreviewMode(!isPreviewMode)}
            className={cn(
              "p-1.5 sm:p-2 rounded-lg transition-all shrink-0",
              isPreviewMode ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            )}
            title={isPreviewMode ? "Exit Preview" : "Enter Preview"}
          >
            <ImageIcon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
          </button>
          <button 
            onClick={() => setShowSidebar(!showSidebar)}
            className="md:hidden p-1.5 sm:p-2 bg-slate-800 rounded-lg text-slate-300 hover:bg-slate-700 transition-colors shrink-0"
            title={showSidebar ? "Close Sidebar" : "Open Sidebar"}
          >
            {showSidebar ? <X className="w-4 h-4 sm:w-5 sm:h-5" /> : <Menu className="w-4 h-4 sm:w-5 sm:h-5" />}
          </button>
          <div className="hidden md:flex items-center gap-1.5 bg-slate-800 rounded-lg px-2 sm:px-2.5 py-1 sm:py-1.5 shrink-0">
            <button onClick={() => setZoom(Math.max(0.05, Number((zoom - 0.1).toFixed(2))))} className="hover:text-blue-400 p-0.5" title="Zoom Out">
              <Minus size={14} />
            </button>
            <button
              type="button"
              onClick={() => fitImageToScreen()}
              className="text-[10px] sm:text-xs font-mono w-9 sm:w-11 text-center hover:text-blue-400 transition-colors"
              title="Fit to Screen"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button onClick={() => setZoom(Math.min(3, Number((zoom + 0.1).toFixed(2))))} className="hover:text-blue-400 p-0.5" title="Zoom In">
              <Plus size={14} />
            </button>
          </div>
          
          <div ref={userMenuRef} className="relative shrink-0">
            <button 
              onClick={() => setShowUserMenu(!showUserMenu)}
              className="flex items-center gap-1.5 sm:gap-2 bg-slate-800 hover:bg-slate-700 rounded-lg px-2 sm:px-3 py-1.5 transition-all shrink-0"
              title="User Account Menu"
            >
              <UserCircle size={18} className="text-blue-400 shrink-0" />
              <span className="text-xs sm:text-sm font-medium hidden sm:inline max-w-[80px] md:max-w-[120px] truncate">{user.username}</span>
              <ChevronDown size={14} className={cn("transition-transform shrink-0", showUserMenu && "rotate-180")} />
            </button>

            <AnimatePresence>
              {showUserMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                  className="absolute right-0 mt-2 w-56 bg-slate-900 border border-slate-800 rounded-xl shadow-2xl z-[120] overflow-hidden"
                >
                    <div className="p-3 border-b border-slate-800">
                      <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Account</p>
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 bg-blue-600/20 rounded-full flex items-center justify-center">
                          <span className="text-blue-400 font-bold text-sm">{user.username[0].toUpperCase()}</span>
                        </div>
                        <div>
                          <p className="text-sm font-bold text-white">{user.username}</p>
                          <p className="text-[10px] text-slate-500 flex items-center gap-1">
                            {user.role === 'admin' ? <Shield size={10} /> : <UserCircle size={10} />}
                            {user.role.toUpperCase()}
                          </p>
                        </div>
                      </div>
                    </div>
                    
                    <div className="p-1">
                      <button 
                        onClick={() => {
                          setShowUserMenu(false);
                          setShowChangePasswordModal(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors"
                      >
                        <Key size={16} />
                        Change Password
                      </button>
                      
                      <button 
                        onClick={() => {
                          setShowUserMenu(false);
                          setShowFontManagementModal(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors"
                      >
                        <FontIcon size={16} />
                        Manage Fonts
                      </button>

                      {user.role === 'admin' && (
                        <>
                          <button 
                            onClick={() => {
                              setShowUserMenu(false);
                              setUserManagementTab('users');
                              setShowUserManagementModal(true);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors"
                          >
                            <Users size={16} />
                            Manage Users
                          </button>
                          <button 
                            onClick={() => {
                              setShowUserMenu(false);
                              setUserManagementTab('metrics');
                              setShowUserManagementModal(true);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors"
                          >
                            <Sparkles size={16} className="text-amber-400" />
                            Creation Metrics
                          </button>
                        </>
                      )}
                      <button 
                        onClick={() => {
                          setShowUserMenu(false);
                          setShowUserGuideModal(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors"
                      >
                        <BookOpen size={16} className="text-emerald-400" />
                        User Guide (සිංහල)
                      </button>
                    </div>
                    
                    <div className="p-1 border-t border-slate-800">
                      <button 
                        onClick={() => {
                          setShowUserMenu(false);
                          setUser(null);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:bg-red-400/10 rounded-lg transition-colors"
                      >
                        <LogOut size={16} />
                        Sign Out
                      </button>
                    </div>
                  </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {showChangePasswordModal && (
          <div 
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={() => setShowChangePasswordModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-sm shadow-2xl"
            >
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold text-white">Change Password</h3>
                <button onClick={() => setShowChangePasswordModal(false)} className="text-slate-500 hover:text-white">
                  <Plus size={20} className="rotate-45" />
                </button>
              </div>
              <form onSubmit={handleChangePassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Old Password</label>
                  <input
                    type="password"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-white outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                    placeholder="Enter old password"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">New Password</label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-white outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                    placeholder="Enter new password"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Confirm New Password</label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-white outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                    placeholder="Confirm new password"
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-xl transition-all shadow-lg shadow-blue-900/20"
                >
                  Update Password
                </button>
              </form>
            </motion.div>
          </div>
        )}

        {showFontManagementModal && (
          <div 
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={() => setShowFontManagementModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="flex items-center justify-between mb-6 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-600/20 rounded-xl flex items-center justify-center">
                    <FontIcon size={20} className="text-blue-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white leading-tight">Font Management</h3>
                    <p className="text-xs text-slate-500">Select, order and manage custom fonts</p>
                  </div>
                </div>
                <button onClick={() => setShowFontManagementModal(false)} className="text-slate-500 hover:text-white transition-colors">
                  <Plus size={24} className="rotate-45" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar pr-2 space-y-6">
                {/* Default Preferences Section */}
                <div className="bg-slate-800/30 border border-slate-800 p-4 rounded-xl space-y-4">
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    <Settings size={16} className="text-blue-400" />
                    Default Text Settings
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="text-[10px] text-slate-500 uppercase tracking-widest block mb-1.5">Default Font</label>
                      <select 
                        value={user?.defaultFont || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          debouncedUpdatePreferences({ defaultFont: val });
                          if (selectedLayerId) {
                            updateLayer(selectedLayerId, { fontFamily: val });
                          }
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        <option value="">Select Font</option>
                        <option value="sans-serif">System Sans</option>
                        {fonts.map(f => (
                          <option key={f.name} value={f.name}>{formatFontDisplayName(f.name)}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 uppercase tracking-widest block mb-1.5">Default Size</label>
                      <input 
                        type="number"
                        value={user?.defaultFontSize || 60}
                        onChange={(e) => {
                          const val = parseInt(e.target.value);
                          if (!isNaN(val)) {
                            debouncedUpdatePreferences({ defaultFontSize: val });
                            if (selectedLayerId) {
                              updateLayer(selectedLayerId, { fontSize: val });
                            }
                          }
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 uppercase tracking-widest block mb-1.5">Default Color</label>
                      <div className="flex items-center gap-2">
                        <input 
                          type="color"
                          value={user?.defaultFontColor || '#000064'}
                          onChange={(e) => {
                            const val = e.target.value;
                            debouncedUpdatePreferences({ defaultFontColor: val });
                            if (selectedLayerId) {
                              updateLayer(selectedLayerId, { color: val });
                            }
                          }}
                          className="w-8 h-8 bg-transparent border-none cursor-pointer"
                        />
                        <span className="text-xs text-slate-400 font-mono uppercase">{user?.defaultFontColor || '#000064'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Upload Section */}
                <div className="bg-slate-800/30 border border-slate-800 p-4 rounded-xl">
                  <h4 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
                    <Upload size={16} className="text-green-400" />
                    Upload New Font
                  </h4>
                  <div className="flex items-center gap-4">
                    <label className="flex-1 cursor-pointer bg-slate-900 border border-slate-700 border-dashed rounded-xl p-6 hover:border-blue-500 hover:bg-blue-500/5 transition-all text-center group">
                      <input type="file" accept=".woff,.woff2,.ttf,.otf" multiple className="hidden" onChange={handleFontUpload} />
                      <div className="flex flex-col items-center gap-2">
                        <Plus size={24} className="text-slate-500 group-hover:text-blue-400 transition-colors" />
                        <span className="text-sm text-slate-400 group-hover:text-slate-300">Click to browse font files</span>
                        <span className="text-[10px] text-slate-600 uppercase tracking-widest">WOFF2, WOFF, TTF, OTF</span>
                      </div>
                    </label>
                    {isFontLoading && (
                      <div className="w-12 h-12 border-2 border-blue-500/20 border-t-blue-500 rounded-full animate-spin shrink-0" />
                    )}
                  </div>
                </div>

                {/* Font List Section */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Installed Fonts ({fonts.length})</h4>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          debouncedUpdatePreferences({ selectedFonts: fonts.map(f => f.name) });
                        }}
                        className="text-[11px] text-blue-400 hover:text-blue-300 font-medium px-2 py-0.5 rounded bg-blue-600/10 border border-blue-500/20 transition-colors"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          debouncedUpdatePreferences({ selectedFonts: [] });
                        }}
                        className="text-[11px] text-slate-400 hover:text-slate-300 font-medium px-2 py-0.5 rounded bg-slate-800 border border-slate-700 transition-colors"
                      >
                        Deselect All
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {fonts.length === 0 ? (
                      <div className="text-center py-8 bg-slate-800/20 rounded-xl border border-slate-800 border-dashed">
                        <p className="text-sm text-slate-500 italic">No custom fonts installed</p>
                      </div>
                    ) : (
                      fonts.map((f, index) => {
                        const isSelected = user?.selectedFonts?.includes(f.name);
                        const selectedIndex = user?.selectedFonts?.indexOf(f.name) ?? -1;
                        
                        return (
                          <div key={`${f.name}-${index}`} className="bg-slate-800/30 border border-slate-800 p-3 rounded-xl flex items-center justify-between group">
                            <div className="flex items-center gap-3 flex-1">
                              <button 
                                onClick={() => {
                                  const currentSelected = user?.selectedFonts || [];
                                  if (isSelected) {
                                    debouncedUpdatePreferences({ selectedFonts: currentSelected.filter(name => name !== f.name) });
                                  } else {
                                    debouncedUpdatePreferences({ selectedFonts: [...currentSelected, f.name] });
                                    if (selectedLayer) {
                                      updateLayer(selectedLayer.id, { fontFamily: f.name });
                                    }
                                  }
                                }}
                                className={cn(
                                  "w-6 h-6 rounded border flex items-center justify-center transition-all",
                                  isSelected ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-900 border-slate-700 text-transparent"
                                )}
                              >
                                {isSelected ? <Check size={14} /> : <Plus size={14} className="opacity-0" />}
                              </button>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between mb-1">
                                  <p className="text-sm font-bold text-white truncate">{formatFontDisplayName(f.name)}</p>
                                  <p className="text-[10px] text-slate-500 uppercase tracking-widest">
                                    {isSelected ? `Selected (Position: ${selectedIndex + 1})` : 'Not Selected'}
                                  </p>
                                </div>
                                <div className="bg-slate-900/50 rounded-lg p-3 border border-slate-800/50">
                                  <p className="text-xl sm:text-2xl text-white truncate" style={{ fontFamily: `"${f.name}", sans-serif` }}>
                                    The quick brown fox
                                  </p>
                                </div>
                              </div>
                            </div>
                            
                            <div className="flex items-center gap-2 ml-4">
                              {isSelected && (
                                <div className="flex gap-1 mr-2">
                                  <button 
                                    disabled={selectedIndex === 0}
                                    onClick={() => {
                                      const currentSelected = [...(user?.selectedFonts || [])];
                                      if (selectedIndex > 0) {
                                        [currentSelected[selectedIndex - 1], currentSelected[selectedIndex]] = [currentSelected[selectedIndex], currentSelected[selectedIndex - 1]];
                                        updatePreferences(currentSelected);
                                      }
                                    }}
                                    className="p-1.5 hover:bg-slate-700 text-slate-400 rounded disabled:opacity-30"
                                  >
                                    <ChevronDown size={14} className="rotate-180" />
                                  </button>
                                  <button 
                                    disabled={selectedIndex === (user?.selectedFonts?.length || 0) - 1}
                                    onClick={() => {
                                      const currentSelected = [...(user?.selectedFonts || [])];
                                      if (selectedIndex < currentSelected.length - 1) {
                                        [currentSelected[selectedIndex + 1], currentSelected[selectedIndex]] = [currentSelected[selectedIndex], currentSelected[selectedIndex + 1]];
                                        updatePreferences(currentSelected);
                                      }
                                    }}
                                    className="p-1.5 hover:bg-slate-700 text-slate-400 rounded disabled:opacity-30"
                                  >
                                    <ChevronDown size={14} />
                                  </button>
                                </div>
                              )}

                              {user?.role === 'admin' && (
                                <>
                                  <button 
                                    onClick={() => {
                                      setEditingFont(f);
                                      setNewFontName(f.name);
                                    }}
                                    className="p-2 hover:bg-blue-600/20 text-slate-400 hover:text-blue-400 rounded-lg transition-all"
                                    title="Rename Font"
                                  >
                                    <Edit2 size={16} />
                                  </button>
                                  <button 
                                    onClick={() => {
                                      setFontToDelete(f);
                                    }}
                                    className="p-2 hover:bg-red-600/20 text-slate-400 hover:text-red-400 rounded-lg transition-all"
                                    title="Delete Font"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* Rename Font Modal Overlay */}
              <AnimatePresence>
                {editingFont && (
                  <div className="absolute inset-0 z-[110] flex items-center justify-center p-6 bg-slate-950/90 backdrop-blur-md rounded-2xl">
                    <div className="w-full max-w-sm space-y-6">
                      <div className="flex items-center justify-between">
                        <h4 className="text-lg font-bold text-white">Rename Font: {editingFont.name}</h4>
                        <button onClick={() => setEditingFont(null)} className="text-slate-500 hover:text-white">
                          <Plus size={20} className="rotate-45" />
                        </button>
                      </div>
                      <div className="space-y-4">
                        <div>
                          <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">New Font Name</label>
                          <input
                            type="text"
                            value={newFontName}
                            onChange={(e) => setNewFontName(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-2.5 text-white outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                            placeholder="Enter new name"
                          />
                        </div>
                        <div className="flex gap-3">
                          <button
                            onClick={() => setEditingFont(null)}
                            className="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-bold py-2.5 rounded-xl transition-all"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={async () => {
                              if (!newFontName || newFontName === editingFont.name) return;
                              try {
                                const res = await fetch("/api/fonts/rename", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ oldName: editingFont.name, newName: newFontName }),
                                });
                                if (res.ok) {
                                  await fetchFonts(true);
                                  setEditingFont(null);
                                  setNotification({ message: "Font renamed successfully", type: 'success' });
                                } else {
                                  const data = await res.json();
                                  setNotification({ message: data.message || "Failed to rename font", type: 'error' });
                                }
                              } catch (err) {
                                console.error("Failed to rename font", err);
                                setNotification({ message: "Failed to rename font", type: 'error' });
                              }
                            }}
                            className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-xl transition-all"
                          >
                            Save Changes
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </AnimatePresence>

              {/* Delete Font Modal Overlay */}
              <AnimatePresence>
                {fontToDelete && (
                  <div className="absolute inset-0 z-[110] flex items-center justify-center p-6 bg-slate-950/90 backdrop-blur-md rounded-2xl">
                    <div className="w-full max-w-sm space-y-6 text-center">
                      <div className="w-16 h-16 bg-red-600/20 rounded-full flex items-center justify-center mx-auto">
                        <Trash2 size={32} className="text-red-500" />
                      </div>
                      <div>
                        <h4 className="text-lg font-bold text-white mb-2">Delete Font?</h4>
                        <p className="text-sm text-slate-400">
                          Are you sure you want to delete the font <span className="text-white font-bold">"{fontToDelete.name}"</span>? This action cannot be undone.
                        </p>
                      </div>
                      <div className="flex gap-3">
                        <button
                          onClick={() => setFontToDelete(null)}
                          className="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-bold py-2.5 rounded-xl transition-all"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={async () => {
                            await deleteFont(fontToDelete.name);
                            setFontToDelete(null);
                          }}
                          className="flex-1 bg-red-600 hover:bg-red-500 text-white font-bold py-2.5 rounded-xl transition-all"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </AnimatePresence>
            </motion.div>
          </div>
        )}

        {showUserManagementModal && (
          <div 
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
            onClick={() => setShowUserManagementModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-4xl shadow-2xl max-h-[88vh] flex flex-col"
            >
              {/* Modal Top Header */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
                    <Users size={20} />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">User Management</h3>
                    <p className="text-xs text-slate-400">Manage user accounts and view creation metrics across all projects</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowUserManagementModal(false)} 
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                >
                  <Plus size={20} className="rotate-45" />
                </button>
              </div>

              {/* Tabs Switcher */}
              <div className="flex items-center gap-2 py-3 border-b border-slate-800/80 mb-4">
                <button
                  type="button"
                  onClick={() => setUserManagementTab('users')}
                  className={cn(
                    "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all",
                    userManagementTab === 'users'
                      ? "bg-blue-600 text-white shadow-md shadow-blue-900/30"
                      : "bg-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                  )}
                >
                  <Users size={14} />
                  <span>User Accounts</span>
                  <span className={cn(
                    "text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold ml-1",
                    userManagementTab === 'users' ? "bg-white/20 text-white" : "bg-slate-700 text-slate-300"
                  )}>
                    {allUsers.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setUserManagementTab('metrics');
                    if (!adminMetricsData) {
                      fetchAdminCreationMetrics();
                    }
                  }}
                  className={cn(
                    "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all",
                    userManagementTab === 'metrics'
                      ? "bg-amber-500 text-slate-950 font-bold shadow-md shadow-amber-500/20"
                      : "bg-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                  )}
                >
                  <Sparkles size={14} className={userManagementTab === 'metrics' ? "text-slate-950" : "text-amber-400"} />
                  <span>Image Creation Metrics</span>
                  {adminMetricsData && (
                    <span className={cn(
                      "text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold ml-1",
                      userManagementTab === 'metrics' ? "bg-black/20 text-slate-950" : "bg-amber-500/20 text-amber-300"
                    )}>
                      {adminMetricsData.summary.totalCreations}
                    </span>
                  )}
                </button>
              </div>

              {/* Tab 1: Users & Accounts */}
              {userManagementTab === 'users' && (
                <div className="flex-1 overflow-y-auto space-y-6 pr-2 custom-scrollbar">
                  {/* Create New User Section */}
                  <div className="bg-slate-800/50 border border-slate-800 p-4 rounded-xl">
                    <h4 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
                      <UserPlus size={16} className="text-green-400" />
                      Create New User
                    </h4>
                    <form onSubmit={handleCreateAccount} className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <input
                          type="text"
                          value={newAccountUsername}
                          onChange={(e) => setNewAccountUsername(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:ring-1 focus:ring-blue-500 transition-all"
                          placeholder="Username"
                          required
                        />
                      </div>
                      <div>
                        <input
                          type="password"
                          value={newAccountPassword}
                          onChange={(e) => setNewAccountPassword(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:ring-1 focus:ring-blue-500 transition-all"
                          placeholder="Password"
                          required
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isCreatingAccount}
                        className="bg-blue-600 hover:bg-blue-500 text-white font-bold py-2 rounded-lg text-sm transition-all"
                      >
                        {isCreatingAccount ? "Creating..." : "Add User"}
                      </button>
                    </form>
                  </div>

                  {/* User List Section */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Existing Users ({allUsers.length})</h4>
                      <p className="text-[11px] text-slate-500">Click a user's creation badge to inspect their metrics</p>
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {allUsers.map((u, index) => {
                        const userMetric = adminMetricsData?.users.find(m => m.username === u.username);
                        const creationsCount = userMetric ? userMetric.totalCreations : 0;
                        return (
                          <div key={`${u.username}-${index}`} className="bg-slate-800/30 border border-slate-800 p-3 rounded-xl flex items-center justify-between group">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 bg-slate-800 rounded-full flex items-center justify-center">
                                <span className="text-slate-400 font-bold">{u.username[0].toUpperCase()}</span>
                              </div>
                              <div>
                                <p className="text-sm font-bold text-white flex items-center gap-2">
                                  {u.username}
                                  {u.role === 'admin' && <Shield size={12} className="text-blue-400" />}
                                </p>
                                <p className="text-[10px] text-slate-500 uppercase tracking-widest">{u.role}</p>
                              </div>
                            </div>
                            
                            <div className="flex items-center gap-2">
                              {/* Quick jump to User Creation Metrics */}
                              <button
                                type="button"
                                onClick={() => {
                                  setUserManagementTab('metrics');
                                  setAdminMetricsUserFilter(u.username);
                                  fetchAdminCreationMetrics(adminMetricsRange, adminMetricsStartDate, adminMetricsEndDate, u.username);
                                }}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 text-xs font-semibold transition-all group/pill"
                                title={`View creation metrics for ${u.username}`}
                              >
                                <Sparkles size={12} className="text-amber-400 group-hover/pill:scale-110 transition-transform" />
                                <span>{creationsCount}</span>
                                <span className="hidden sm:inline text-amber-400/80 font-normal text-[11px]">Creations</span>
                              </button>

                              <button 
                                onClick={() => setEditingUser(u)}
                                className="p-2 hover:bg-blue-600/20 text-slate-400 hover:text-blue-400 rounded-lg transition-all"
                                title="Edit User"
                              >
                                <Edit2 size={16} />
                              </button>
                              {u.username !== 'admin' && (
                                <button 
                                  onClick={() => setUserToDelete(u.username)}
                                  className="p-2 hover:bg-red-600/20 text-slate-400 hover:text-red-400 rounded-lg transition-all"
                                  title="Delete User"
                                >
                                  <UserMinus size={16} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 2: Image Creation Metrics for each user & each project */}
              {userManagementTab === 'metrics' && (
                <div className="flex-1 overflow-y-auto space-y-4 pr-2 custom-scrollbar">
                  {/* Filter Toolbar */}
                  <div className="bg-slate-800/50 border border-slate-800 p-3.5 rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      {/* Date Range Dropdown */}
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                          <Calendar size={13} className="text-blue-400" />
                          <span>Date Range:</span>
                        </label>
                        <select
                          value={adminMetricsRange}
                          onChange={(e) => {
                            const val = e.target.value as any;
                            setAdminMetricsRange(val);
                            if (val !== 'custom') {
                              fetchAdminCreationMetrics(val, '', '', adminMetricsUserFilter);
                            }
                          }}
                          className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:ring-1 focus:ring-amber-500 cursor-pointer"
                        >
                          <option value="alltime">All Time</option>
                          <option value="today">Today</option>
                          <option value="yesterday">Yesterday</option>
                          <option value="week">Past 7 Days</option>
                          <option value="month">Past 30 Days</option>
                          <option value="custom">Custom Date Range...</option>
                        </select>
                      </div>

                      {/* User Filter Dropdown */}
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                          <UserCircle size={13} className="text-indigo-400" />
                          <span>Filter User:</span>
                        </label>
                        <select
                          value={adminMetricsUserFilter}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAdminMetricsUserFilter(val);
                            fetchAdminCreationMetrics(adminMetricsRange, adminMetricsStartDate, adminMetricsEndDate, val);
                          }}
                          className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:ring-1 focus:ring-amber-500 cursor-pointer"
                        >
                          <option value="">All Users ({allUsers.length})</option>
                          {allUsers.map(u => (
                            <option key={u.username} value={u.username}>
                              {u.username} {u.role === 'admin' ? '(Admin)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Refresh Button */}
                      <button
                        type="button"
                        onClick={() => fetchAdminCreationMetrics(adminMetricsRange, adminMetricsStartDate, adminMetricsEndDate, adminMetricsUserFilter)}
                        disabled={isAdminMetricsLoading}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ml-auto"
                        title="Refresh Metrics"
                      >
                        <RefreshCw size={12} className={cn(isAdminMetricsLoading && "animate-spin text-amber-400")} />
                        <span>Refresh</span>
                      </button>
                    </div>

                    {/* Custom Range Inputs */}
                    {adminMetricsRange === 'custom' && (
                      <div className="pt-2.5 border-t border-slate-700/50 flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-400 font-medium">From:</span>
                          <input
                            type="date"
                            value={adminMetricsStartDate}
                            onChange={(e) => setAdminMetricsStartDate(e.target.value)}
                            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white outline-none focus:ring-1 focus:ring-amber-500"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-400 font-medium">To:</span>
                          <input
                            type="date"
                            value={adminMetricsEndDate}
                            onChange={(e) => setAdminMetricsEndDate(e.target.value)}
                            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white outline-none focus:ring-1 focus:ring-amber-500"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => fetchAdminCreationMetrics('custom', adminMetricsStartDate, adminMetricsEndDate, adminMetricsUserFilter)}
                          className="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-xs font-bold transition-colors shadow-sm"
                        >
                          Apply Custom Range
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Summary Metric KPI Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-gradient-to-br from-amber-500/15 via-amber-500/5 to-transparent border border-amber-500/30 rounded-xl p-3 text-center">
                      <div className="flex items-center justify-center gap-1.5 text-amber-400 mb-1">
                        <Sparkles size={14} />
                        <span className="text-[11px] font-bold uppercase tracking-wider">Total Creations</span>
                      </div>
                      <div className="text-2xl font-extrabold text-amber-300 font-mono">
                        {isAdminMetricsLoading ? <Loader2 size={20} className="animate-spin inline text-amber-400" /> : (adminMetricsData?.summary.totalCreations || 0)}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">Copies + Downloads + Shares</div>
                    </div>

                    <div className="bg-slate-800/40 border border-slate-700/60 rounded-xl p-3 text-center">
                      <div className="flex items-center justify-center gap-1.5 text-teal-400 mb-1">
                        <Copy size={14} />
                        <span className="text-[11px] font-bold uppercase tracking-wider">Total Copies</span>
                      </div>
                      <div className="text-2xl font-extrabold text-white font-mono">
                        {isAdminMetricsLoading ? <Loader2 size={20} className="animate-spin inline text-teal-400" /> : (adminMetricsData?.summary.totalCopies || 0)}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">Direct button & clipboard</div>
                    </div>

                    <div className="bg-slate-800/40 border border-slate-700/60 rounded-xl p-3 text-center">
                      <div className="flex items-center justify-center gap-1.5 text-blue-400 mb-1">
                        <Download size={14} />
                        <span className="text-[11px] font-bold uppercase tracking-wider">Total Downloads</span>
                      </div>
                      <div className="text-2xl font-extrabold text-white font-mono">
                        {isAdminMetricsLoading ? <Loader2 size={20} className="animate-spin inline text-blue-400" /> : (adminMetricsData?.summary.totalDownloads || 0)}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">JPG image files saved</div>
                    </div>

                    <div className="bg-slate-800/40 border border-slate-700/60 rounded-xl p-3 text-center">
                      <div className="flex items-center justify-center gap-1.5 text-green-400 mb-1">
                        <Share2 size={14} />
                        <span className="text-[11px] font-bold uppercase tracking-wider">Total Shares</span>
                      </div>
                      <div className="text-2xl font-extrabold text-white font-mono">
                        {isAdminMetricsLoading ? <Loader2 size={20} className="animate-spin inline text-green-400" /> : (adminMetricsData?.summary.totalShares || 0)}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">WhatsApp & Web Share</div>
                    </div>
                  </div>

                  {/* Users and their respective Projects Breakdown */}
                  <div className="space-y-3.5 pt-1">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                        Image Creation Metrics Per User & Project
                      </h4>
                      <span className="text-[11px] text-slate-500 font-mono">
                        {adminMetricsData?.users.length || 0} user{adminMetricsData?.users.length === 1 ? '' : 's'} · {adminMetricsData?.summary.totalProjects || 0} project{adminMetricsData?.summary.totalProjects === 1 ? '' : 's'}
                      </span>
                    </div>

                    {isAdminMetricsLoading && !adminMetricsData ? (
                      <div className="flex items-center justify-center py-12 text-slate-400 gap-2">
                        <Loader2 size={20} className="animate-spin text-amber-400" />
                        <span className="text-sm">Loading user & project metrics...</span>
                      </div>
                    ) : (!adminMetricsData || adminMetricsData.users.length === 0) ? (
                      <div className="text-center py-10 bg-slate-800/20 border border-slate-800 rounded-xl">
                        <p className="text-sm text-slate-400">No creation metrics or projects found for this period.</p>
                      </div>
                    ) : (
                      adminMetricsData.users.map((u) => {
                        const isExpanded = expandedUsers[u.username] !== false; // default open
                        return (
                          <div key={u.username} className="bg-slate-800/30 border border-slate-800 rounded-xl overflow-hidden transition-all">
                            {/* User Row Header */}
                            <div 
                              onClick={() => setExpandedUsers(prev => ({ ...prev, [u.username]: !isExpanded }))}
                              className="p-3.5 bg-slate-800/60 hover:bg-slate-800/80 cursor-pointer flex flex-wrap items-center justify-between gap-3 select-none transition-colors"
                            >
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 bg-slate-700/60 border border-slate-600/40 rounded-xl flex items-center justify-center text-sm font-bold text-white shadow-inner">
                                  {u.username[0].toUpperCase()}
                                </div>
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="text-sm font-bold text-white">{u.username}</span>
                                    {u.role === 'admin' && (
                                      <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-semibold border border-blue-500/30">
                                        <Shield size={10} /> Admin
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-400 mt-0.5">
                                    {u.projectCount} {u.projectCount === 1 ? "project" : "projects"}
                                  </p>
                                </div>
                              </div>

                              {/* User Total Creations Badge & Counts */}
                              <div className="flex items-center gap-2.5">
                                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-bold">
                                  <Sparkles size={12} className="text-amber-400" />
                                  <span>{u.totalCreations}</span>
                                  <span className="text-amber-400/80 text-[10px] font-normal uppercase">Creations</span>
                                </div>

                                <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-400 bg-slate-900/60 px-2.5 py-1 rounded-md border border-slate-700/50 font-mono">
                                  <span title="Copies" className="text-teal-400">{u.totalCopies} Copies</span>
                                  <span className="text-slate-600">·</span>
                                  <span title="Downloads" className="text-blue-400">{u.totalDownloads} Downloads</span>
                                  <span className="text-slate-600">·</span>
                                  <span title="Shares" className="text-green-400">{u.totalShares} Shares</span>
                                </div>

                                <div className="p-1 text-slate-400 hover:text-white transition-transform">
                                  {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                </div>
                              </div>
                            </div>

                            {/* User Projects Grid */}
                            {isExpanded && (
                              <div className="p-3.5 border-t border-slate-800/80 bg-slate-900/30">
                                {u.projects.length === 0 ? (
                                  <p className="text-xs text-slate-500 italic py-2 text-center">
                                    No projects created by {u.username} yet
                                  </p>
                                ) : (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                    {u.projects.map((proj) => (
                                      <div 
                                        key={proj.id}
                                        className="bg-slate-800/50 hover:bg-slate-800/80 border border-slate-700/60 hover:border-amber-500/40 rounded-xl p-3 flex flex-col justify-between transition-all group"
                                      >
                                        <div>
                                          {/* Project Image & Name */}
                                          <div className="flex gap-3 mb-2.5">
                                            <div className="w-14 h-14 rounded-lg bg-slate-900 border border-slate-700 overflow-hidden shrink-0 relative">
                                              <img
                                                src={proj.imageUrl}
                                                alt={proj.name}
                                                className="w-full h-full object-cover"
                                                onError={(e) => {
                                                  (e.target as HTMLElement).style.display = 'none';
                                                }}
                                              />
                                              {proj.isLocked && (
                                                <div className="absolute top-1 left-1 p-0.5 rounded bg-amber-500/90 text-slate-950" title="Locked">
                                                  <Lock size={10} />
                                                </div>
                                              )}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                              <h5 className="text-xs font-bold text-white truncate group-hover:text-amber-300 transition-colors" title={proj.name}>
                                                {proj.name}
                                              </h5>
                                              <p className="text-[10px] text-slate-400 mt-0.5">
                                                {new Date(proj.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                                              </p>
                                              <div className="mt-1 flex items-center gap-1">
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] border border-amber-500/30">
                                                  <Sparkles size={10} className="text-amber-400" />
                                                  {proj.creationsCount} Creations
                                                </span>
                                              </div>
                                            </div>
                                          </div>

                                          {/* Metrics Breakdown Chips */}
                                          <div className="grid grid-cols-3 gap-1.5 text-center my-2">
                                            <div className="bg-slate-900/60 rounded p-1 border border-slate-700/40">
                                              <div className="text-[11px] font-bold text-teal-400 font-mono">{proj.copiesCount}</div>
                                              <div className="text-[9px] text-slate-400">Copies</div>
                                            </div>
                                            <div className="bg-slate-900/60 rounded p-1 border border-slate-700/40">
                                              <div className="text-[11px] font-bold text-blue-400 font-mono">{proj.downloadsCount}</div>
                                              <div className="text-[9px] text-slate-400">Downloads</div>
                                            </div>
                                            <div className="bg-slate-900/60 rounded p-1 border border-slate-700/40">
                                              <div className="text-[11px] font-bold text-green-400 font-mono">{proj.sharesCount}</div>
                                              <div className="text-[9px] text-slate-400">Shares</div>
                                            </div>
                                          </div>
                                        </div>

                                        {/* Project Action Buttons */}
                                        <div className="mt-2 grid grid-cols-2 gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setSelectedStatsProject({
                                                id: proj.id,
                                                name: proj.name,
                                                imageUrl: proj.imageUrl,
                                                layers: [],
                                                isLocked: proj.isLocked,
                                                createdAt: proj.createdAt,
                                                copiesCount: proj.copiesCount,
                                                downloadsCount: proj.downloadsCount,
                                                sharesCount: proj.sharesCount,
                                                creationsCount: proj.creationsCount
                                              });
                                            }}
                                            className="py-1.5 px-2 bg-slate-700/50 hover:bg-amber-500/20 text-slate-300 hover:text-amber-300 border border-slate-700 hover:border-amber-500/30 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 transition-all"
                                          >
                                            <Sparkles size={11} className="text-amber-400 shrink-0" />
                                            <span className="truncate">Stats</span>
                                          </button>

                                          <button
                                            type="button"
                                            onClick={() =>
                                              openCopyProjectModal({
                                                id: proj.id,
                                                name: proj.name,
                                                username: u.username,
                                                imageUrl: proj.imageUrl,
                                                isLocked: proj.isLocked,
                                              })
                                            }
                                            className="py-1.5 px-2 bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 hover:text-white border border-indigo-500/30 hover:border-indigo-400/50 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 transition-all"
                                            title={`Copy "${proj.name}" to another account`}
                                          >
                                            <ArrowRightLeft size={11} className="text-indigo-400 shrink-0" />
                                            <span className="truncate">Copy To</span>
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Edit User Modal Overlay */}
              <AnimatePresence>
                {editingUser && (
                  <div className="absolute inset-0 z-[110] flex items-center justify-center p-6 bg-slate-950/90 backdrop-blur-md rounded-2xl">
                    <div className="w-full max-w-sm space-y-6">
                      <div className="flex items-center justify-between">
                        <h4 className="text-lg font-bold text-white">Edit User: {editingUser.username}</h4>
                        <button onClick={() => setEditingUser(null)} className="text-slate-500 hover:text-white">
                          <Plus size={20} className="rotate-45" />
                        </button>
                      </div>
                      <form onSubmit={handleUpdateUser} className="space-y-4">
                        <div>
                          <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">New Password (leave blank to keep current)</label>
                          <input
                            type="password"
                            value={userManagementPassword}
                            onChange={(e) => setUserManagementPassword(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-2.5 text-white outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                            placeholder="Enter new password"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Role</label>
                          <select
                            value={editingUser.role}
                            onChange={(e) => setEditingUser({ ...editingUser, role: e.target.value as 'admin' | 'user' })}
                            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-2.5 text-white outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                            disabled={editingUser.username === 'admin'}
                          >
                            <option value="user">User</option>
                            <option value="admin">Admin</option>
                          </select>
                        </div>
                        <div className="flex gap-3 pt-2">
                          <button
                            type="button"
                            onClick={() => setEditingUser(null)}
                            className="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-bold py-3 rounded-xl transition-all"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-xl transition-all shadow-lg shadow-blue-900/20"
                          >
                            Save Changes
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}
              </AnimatePresence>

              {/* Delete User Modal Overlay */}
              <AnimatePresence>
                {userToDelete && (
                  <div className="absolute inset-0 z-[110] flex items-center justify-center p-6 bg-slate-950/90 backdrop-blur-md rounded-2xl">
                    <div className="w-full max-w-sm space-y-6 text-center">
                      <div className="w-16 h-16 bg-red-600/20 rounded-full flex items-center justify-center mx-auto">
                        <UserMinus size={32} className="text-red-500" />
                      </div>
                      <div>
                        <h4 className="text-lg font-bold text-white mb-2">Delete User?</h4>
                        <p className="text-sm text-slate-400">
                          Are you sure you want to delete user <span className="text-white font-bold">"{userToDelete}"</span>? This action cannot be undone.
                        </p>
                      </div>
                      <div className="flex gap-3">
                        <button
                          onClick={() => setUserToDelete(null)}
                          className="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-bold py-2.5 rounded-xl transition-all"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={async () => {
                            await handleDeleteUser(userToDelete);
                            setUserToDelete(null);
                          }}
                          className="flex-1 bg-red-600 hover:bg-red-500 text-white font-bold py-2.5 rounded-xl transition-all"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </AnimatePresence>
            </motion.div>
          </div>
        )}

        {projectToDeleteId && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-sm shadow-2xl"
            >
              <h3 className="text-lg font-bold text-white mb-2">Delete Project?</h3>
              <p className="text-slate-400 text-sm mb-6">This action cannot be undone. Are you sure you want to delete this project?</p>
              <div className="flex gap-3">
                <button
                  onClick={() => setProjectToDeleteId(null)}
                  className="flex-1 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition-all font-medium"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmDeleteProject}
                  className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl transition-all font-medium"
                >
                  Delete
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {projectToRename && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-sm shadow-2xl"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Edit2 size={18} className="text-blue-500" />
                  Rename Project
                </h3>
                <button
                  onClick={() => setProjectToRename(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (renameInputVal.trim()) {
                    renameProject(projectToRename.id, renameInputVal.trim());
                    setProjectToRename(null);
                  }
                }}
              >
                <div className="mb-5">
                  <label className="text-xs text-slate-400 block mb-2 font-medium">Project Name</label>
                  <input
                    type="text"
                    value={renameInputVal}
                    onChange={(e) => setRenameInputVal(e.target.value)}
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    placeholder="Enter project name..."
                    className="w-full bg-slate-800/80 border border-slate-700 focus:border-blue-500 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition-colors shadow-inner"
                  />
                </div>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setProjectToRename(null)}
                    className="flex-1 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition-all font-medium text-sm"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!renameInputVal.trim()}
                    className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl transition-all font-medium text-sm flex items-center justify-center gap-1.5 shadow-lg shadow-blue-600/20"
                  >
                    <Check size={16} />
                    Save
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {copyProjectTarget && user?.role === 'admin' && (
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
            onClick={() => !isCopyingProject && setCopyProjectTarget(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-900 border border-slate-700/80 p-5 sm:p-6 rounded-2xl w-full max-w-lg shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-3.5 border-b border-slate-800 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
                    <ArrowRightLeft size={18} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold text-white truncate">
                      Copy Project to Account
                    </h3>
                    <p className="text-xs text-slate-400 truncate">
                      Admin transfer • Duplicate template &amp; settings to another user
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isCopyingProject}
                  onClick={() => setCopyProjectTarget(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleCopyProjectToAccounts} className="flex-1 overflow-y-auto pt-4 space-y-4 pr-1 custom-scrollbar">
                {/* Source Project Summary */}
                <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                  <div className="w-12 h-12 rounded-lg bg-slate-900 border border-slate-700 overflow-hidden shrink-0">
                    <img
                      src={copyProjectTarget.imageUrl}
                      alt={copyProjectTarget.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-white truncate">{copyProjectTarget.name}</span>
                      {copyProjectTarget.isLocked && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">
                          <Lock size={9} /> Locked
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Source owner: <span className="text-indigo-300 font-semibold">{copyProjectTarget.username}</span>
                    </p>
                  </div>
                </div>

                {/* New Name for Copied Project */}
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1.5">
                    Project Name for Copy
                  </label>
                  <input
                    type="text"
                    value={copyProjectNewName}
                    onChange={(e) => setCopyProjectNewName(e.target.value)}
                    placeholder="Enter project name..."
                    className="w-full bg-slate-950 border border-slate-700 focus:border-indigo-500 rounded-xl px-3.5 py-2 text-sm text-white placeholder-slate-500 outline-none transition-colors"
                    required
                  />
                </div>

                {/* Target Account Selection */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-300">
                      Select Target Account(s)
                      {copyProjectSelectedUsers.length > 0 && (
                        <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-mono">
                          {copyProjectSelectedUsers.length} selected
                        </span>
                      )}
                    </label>
                    <div className="flex items-center gap-2 text-[11px]">
                      {allUsers.some(u => u.username !== copyProjectTarget.username) && (
                        <button
                          type="button"
                          onClick={() =>
                            setCopyProjectSelectedUsers(
                              allUsers
                                .filter(u => u.username !== copyProjectTarget.username)
                                .map(u => u.username)
                            )
                          }
                          className="text-indigo-400 hover:text-indigo-300 font-medium"
                        >
                          Select All Others
                        </button>
                      )}
                      {copyProjectSelectedUsers.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setCopyProjectSelectedUsers([])}
                          className="text-slate-400 hover:text-white font-medium"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {allUsers.length > 4 && (
                    <div className="relative">
                      <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input
                        type="text"
                        value={copyProjectUserSearch}
                        onChange={(e) => setCopyProjectUserSearch(e.target.value)}
                        placeholder="Filter accounts..."
                        className="w-full bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 outline-none"
                      />
                    </div>
                  )}

                  <div className="bg-slate-950 border border-slate-800 rounded-xl divide-y divide-slate-800/70 max-h-48 overflow-y-auto custom-scrollbar">
                    {allUsers.length === 0 ? (
                      <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-400">
                        <Loader2 size={14} className="animate-spin text-indigo-400" />
                        <span>Loading accounts...</span>
                      </div>
                    ) : (
                      allUsers
                        .filter(u =>
                          !copyProjectUserSearch.trim() ||
                          u.username.toLowerCase().includes(copyProjectUserSearch.trim().toLowerCase())
                        )
                        .map(u => {
                          const isChecked = copyProjectSelectedUsers.includes(u.username);
                          const isOwner = u.username === copyProjectTarget.username;
                          return (
                            <label
                              key={u.username}
                              className={cn(
                                "flex items-center justify-between gap-3 px-3 py-2.5 cursor-pointer transition-colors",
                                isChecked ? "bg-indigo-600/15" : "hover:bg-slate-900/80"
                              )}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleCopyTargetUser(u.username)}
                                  className="rounded bg-slate-900 border-slate-700 text-indigo-500 focus:ring-0"
                                />
                                <div className="w-7 h-7 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-bold text-slate-300 shrink-0">
                                  {u.username[0]?.toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-xs font-semibold text-white truncate">
                                      {u.username}
                                    </span>
                                    {u.role === 'admin' && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.2 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30">
                                        <Shield size={9} /> Admin
                                      </span>
                                    )}
                                    {isOwner && (
                                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700">
                                        Current owner
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              {isChecked && <Check size={14} className="text-indigo-400 shrink-0" />}
                            </label>
                          );
                        })
                    )}
                  </div>
                </div>

                {/* Copy Options */}
                <div className="space-y-2 pt-1">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                    What to Copy
                  </label>
                  <div className="space-y-1.5 bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs">
                    <label className="flex items-center justify-between gap-2 cursor-pointer py-0.5">
                      <div>
                        <span className="text-slate-200 font-medium block">Include Saved Data List</span>
                        <span className="text-[10px] text-slate-500">Copy all saved database entries for this project</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={copyProjectIncludeDataList}
                        onChange={(e) => setCopyProjectIncludeDataList(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-500 focus:ring-0"
                      />
                    </label>

                    <div className="border-t border-slate-800/80 my-1" />

                    <label className="flex items-center justify-between gap-2 cursor-pointer py-0.5">
                      <div>
                        <span className="text-slate-200 font-medium block">Include Group &amp; Layout Settings</span>
                        <span className="text-[10px] text-slate-500">Copy Group By field, field order, spacing &amp; font scale</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={copyProjectIncludeSettings}
                        onChange={(e) => setCopyProjectIncludeSettings(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-500 focus:ring-0"
                      />
                    </label>

                    <div className="border-t border-slate-800/80 my-1" />

                    <label className="flex items-center justify-between gap-2 cursor-pointer py-0.5">
                      <div>
                        <span className="text-slate-200 font-medium block">Keep Lock Status</span>
                        <span className="text-[10px] text-slate-500">
                          {copyProjectTarget.isLocked
                            ? "Source project is locked (copied project will also be locked)"
                            : "Copied project starts unlocked unless checked"}
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={copyProjectPreserveLock}
                        onChange={(e) => setCopyProjectPreserveLock(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-500 focus:ring-0"
                      />
                    </label>
                  </div>
                </div>

                {/* Footer */}
                <div className="flex gap-3 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    disabled={isCopyingProject}
                    onClick={() => setCopyProjectTarget(null)}
                    className="flex-1 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition-all font-medium text-sm disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isCopyingProject || copyProjectSelectedUsers.length === 0 || !copyProjectNewName.trim()}
                    className="flex-1 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl transition-all font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20"
                  >
                    {isCopyingProject ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        <span>Copying...</span>
                      </>
                    ) : (
                      <>
                        <ArrowRightLeft size={15} />
                        <span>
                          {copyProjectSelectedUsers.length > 1
                            ? `Copy to ${copyProjectSelectedUsers.length} Accounts`
                            : "Copy Project"}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {/* Floating Viewport-Clamped Project Kebab Menu */}
        {openKebabProjectId && kebabMenuPos && (() => {
          const proj = projects.find(p => p.id === openKebabProjectId);
          if (!proj) return null;
          const closeKebab = () => {
            setOpenKebabProjectId(null);
            setKebabMenuPos(null);
          };
          return (
            <>
              <div
                className="fixed inset-0 z-[124] cursor-default"
                onClick={(e) => {
                  e.stopPropagation();
                  closeKebab();
                }}
              />
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  left: `${kebabMenuPos.left}px`,
                  top: kebabMenuPos.top !== undefined ? `${kebabMenuPos.top}px` : undefined,
                  bottom: kebabMenuPos.bottom !== undefined ? `${kebabMenuPos.bottom}px` : undefined,
                }}
                className="fixed z-[125] w-46 min-w-[184px] max-h-[calc(100vh-16px)] overflow-y-auto bg-slate-900/95 backdrop-blur-md border border-slate-700/90 rounded-xl shadow-2xl p-1 animate-in fade-in zoom-in-95 duration-100 flex flex-col gap-0.5 text-xs text-slate-200"
              >
                {/* Lock / Unlock */}
                <button
                  type="button"
                  onClick={() => {
                    closeKebab();
                    toggleProjectLock(proj.id);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left transition-colors"
                >
                  {proj.isLocked ? (
                    <>
                      <Unlock size={13} className="text-amber-400 shrink-0" />
                      <span>Unlock Project</span>
                    </>
                  ) : (
                    <>
                      <Lock size={13} className="text-slate-400 shrink-0" />
                      <span>Lock Project</span>
                    </>
                  )}
                </button>

                {/* Rename */}
                <button
                  type="button"
                  onClick={() => {
                    closeKebab();
                    setProjectToRename({ id: proj.id, name: proj.name });
                    setRenameInputVal(proj.name);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left transition-colors"
                >
                  <Edit2 size={13} className="text-blue-400 shrink-0" />
                  <span>Rename</span>
                </button>

                {/* Change Image */}
                <button
                  type="button"
                  disabled={isUpdatingProjectImage && imageUpdateTargetProjectId === proj.id}
                  onClick={() => {
                    closeKebab();
                    triggerChangeProjectImage(proj.id);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left transition-colors disabled:opacity-50"
                >
                  {isUpdatingProjectImage && imageUpdateTargetProjectId === proj.id ? (
                    <Loader2 size={13} className="text-sky-400 animate-spin shrink-0" />
                  ) : (
                    <ImageIcon size={13} className="text-sky-400 shrink-0" />
                  )}
                  <span>Change Image</span>
                </button>

                {/* Export Layers */}
                <button
                  type="button"
                  onClick={() => {
                    closeKebab();
                    exportLayers(proj.id, proj.layers);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left transition-colors"
                >
                  <FileDown size={13} className="text-cyan-400 shrink-0" />
                  <span>Export Layers</span>
                </button>

                {/* Import Layers */}
                <label
                  className={cn(
                    "flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer",
                    proj.isLocked
                      ? "opacity-50 cursor-not-allowed text-slate-500"
                      : "hover:bg-slate-800 text-slate-200"
                  )}
                >
                  <input
                    type="file"
                    className="hidden"
                    accept=".json"
                    onChange={(e) => {
                      closeKebab();
                      importLayers(e, proj.id);
                    }}
                    disabled={proj.isLocked}
                  />
                  <FileUp size={13} className="text-green-400 shrink-0" />
                  <span>Import Layers</span>
                </label>

                {/* Creation Stats */}
                <button
                  type="button"
                  onClick={() => {
                    closeKebab();
                    setSelectedStatsProject(proj);
                  }}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-amber-500/10 text-amber-300 text-left transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Sparkles size={13} className="text-amber-400 shrink-0" />
                    <span>Creation Stats</span>
                  </div>
                  <span className="text-[10px] font-bold font-mono px-1 rounded bg-amber-500/20">
                    {proj.creationsCount || 0}
                  </span>
                </button>

                <div className="my-0.5 border-t border-slate-800" />

                {/* Saved Data List */}
                <button
                  type="button"
                  onClick={() => {
                    closeKebab();
                    if (currentProjectId !== proj.id) {
                      loadProject(proj);
                    }
                    setShowDataListModal(true);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-emerald-600/20 text-emerald-300 hover:text-white text-left transition-colors"
                >
                  <Database size={13} className="text-emerald-400 shrink-0" />
                  <span>Saved Data List</span>
                </button>

                {/* Admin: Copy Project to Another Account */}
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => {
                      closeKebab();
                      openCopyProjectModal(proj);
                    }}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-indigo-600/20 text-indigo-300 hover:text-white text-left transition-colors"
                  >
                    <ArrowRightLeft size={13} className="text-indigo-400 shrink-0" />
                    <span>Copy to Account</span>
                  </button>
                )}

                {/* Delete */}
                <button
                  type="button"
                  onClick={() => {
                    closeKebab();
                    deleteProject(proj.id);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-red-500/20 text-red-400 hover:text-red-300 text-left transition-colors"
                >
                  <Trash2 size={13} className="shrink-0" />
                  <span>Delete Project</span>
                </button>
              </div>
            </>
          );
        })()}

        {/* Floating Viewport-Clamped Layer Kebab Menu */}
        {openLayerKebabId && layerKebabPos && (() => {
          const layerIndex = layers.findIndex(l => l.id === openLayerKebabId);
          if (layerIndex === -1) return null;
          const layer = layers[layerIndex];
          const isProjectLocked = Boolean(projects.find(p => p.id === currentProjectId)?.isLocked);
          const closeLayerKebab = () => {
            setOpenLayerKebabId(null);
            setLayerKebabPos(null);
          };
          return (
            <>
              <div
                className="fixed inset-0 z-[124] cursor-default"
                onClick={(e) => {
                  e.stopPropagation();
                  closeLayerKebab();
                }}
              />
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  left: `${layerKebabPos.left}px`,
                  top: layerKebabPos.top !== undefined ? `${layerKebabPos.top}px` : undefined,
                  bottom: layerKebabPos.bottom !== undefined ? `${layerKebabPos.bottom}px` : undefined,
                }}
                className="fixed z-[125] w-48 min-w-[192px] max-h-[calc(100vh-16px)] overflow-y-auto bg-slate-900/95 backdrop-blur-md border border-slate-700/90 rounded-xl shadow-2xl p-1 animate-in fade-in zoom-in-95 duration-100 flex flex-col gap-0.5 text-xs text-slate-200"
              >
                {/* Visibility Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    closeLayerKebab();
                    updateLayer(layer.id, { visible: layer.visible !== false ? false : true });
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left transition-colors"
                >
                  {layer.visible !== false ? (
                    <>
                      <EyeOff size={13} className="text-slate-400 shrink-0" />
                      <span>Hide Layer</span>
                    </>
                  ) : (
                    <>
                      <Eye size={13} className="text-blue-400 shrink-0" />
                      <span>Show Layer</span>
                    </>
                  )}
                </button>

                {/* Stay / Reset After Copy Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    closeLayerKebab();
                    updateLayer(layer.id, { resetAfterCopy: !layer.resetAfterCopy });
                  }}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left transition-colors"
                  title={layer.resetAfterCopy ? "Reset after copy: Content clears on copy" : "Stay on copy: Content stays unchanged on copy"}
                >
                  <span className="flex items-center gap-2">
                    <RefreshCw size={13} className={layer.resetAfterCopy ? "text-amber-400 shrink-0" : "text-slate-400 shrink-0"} />
                    <span>After Copy</span>
                  </span>
                  <span
                    className={cn(
                      "px-1.5 py-0.5 rounded text-[10px] font-semibold border",
                      layer.resetAfterCopy
                        ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                        : "bg-slate-800 text-slate-300 border-slate-700"
                    )}
                  >
                    {layer.resetAfterCopy ? "Reset" : "Stay"}
                  </span>
                </button>

                <div className="my-0.5 border-t border-slate-800" />

                {/* Move Up */}
                <button
                  type="button"
                  disabled={isProjectLocked || layerIndex === 0}
                  onClick={() => {
                    closeLayerKebab();
                    moveLayer(layer.id, 'up');
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <ChevronUp size={13} className="text-slate-400 shrink-0" />
                  <span>Move Up</span>
                </button>

                {/* Move Down */}
                <button
                  type="button"
                  disabled={isProjectLocked || layerIndex === layers.length - 1}
                  onClick={() => {
                    closeLayerKebab();
                    moveLayer(layer.id, 'down');
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <ChevronDown size={13} className="text-slate-400 shrink-0" />
                  <span>Move Down</span>
                </button>

                {/* Duplicate Layer */}
                <button
                  type="button"
                  disabled={isProjectLocked}
                  onClick={() => {
                    closeLayerKebab();
                    duplicateLayer(layer.id);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-left transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <Copy size={13} className="text-blue-400 shrink-0" />
                  <span>Duplicate Layer</span>
                </button>

                <div className="my-0.5 border-t border-slate-800" />

                {/* Delete Layer */}
                <button
                  type="button"
                  disabled={isProjectLocked}
                  onClick={() => {
                    closeLayerKebab();
                    deleteLayer(layer.id);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-red-500/20 text-red-400 hover:text-red-300 text-left transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <Trash2 size={13} className="shrink-0" />
                  <span>Delete Layer</span>
                </button>
              </div>
            </>
          );
        })()}

        {/* Image Creation Analytics Modal */}
        {selectedStatsProject && (
          <div 
            className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
            onClick={() => setSelectedStatsProject(null)}
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
            >
              {/* Modal Header */}
              <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
                    <Sparkles size={16} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Image Creation Metrics</h3>
                    <p className="text-xs text-slate-400 truncate max-w-[240px]">{selectedStatsProject.name}</p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedStatsProject(null)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Modal Content */}
              <div className="p-5 space-y-4">
                {/* Date Range Dropdown Selector */}
                <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-2.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                      <Calendar size={14} className="text-amber-400 shrink-0" />
                      <span>Date Range</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {isMetricsLoading && (
                        <Loader2 size={13} className="animate-spin text-amber-400" />
                      )}
                      <select
                        value={metricsDateRange}
                        onChange={(e) => setMetricsDateRange(e.target.value as any)}
                        className="bg-slate-900 border border-slate-700 text-slate-100 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 cursor-pointer font-medium"
                      >
                        <option value="alltime">All Time</option>
                        <option value="today">Today</option>
                        <option value="yesterday">Yesterday</option>
                        <option value="week">Week (Last 7 Days)</option>
                        <option value="month">Month (Last 30 Days)</option>
                        <option value="custom">Custom Range...</option>
                      </select>
                    </div>
                  </div>

                  {/* Custom Date Pickers when custom is selected */}
                  {metricsDateRange === "custom" && (
                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-700/50">
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1 font-medium">From Date</label>
                        <input
                          type="date"
                          value={metricsCustomStartDate}
                          onChange={(e) => setMetricsCustomStartDate(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-amber-500 font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1 font-medium">To Date</label>
                        <input
                          type="date"
                          value={metricsCustomEndDate}
                          onChange={(e) => setMetricsCustomEndDate(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-amber-500 font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Total creations showcase banner */}
                <div className="bg-gradient-to-br from-amber-500/15 via-amber-500/5 to-transparent border border-amber-500/30 rounded-xl p-4 text-center relative overflow-hidden">
                  <div className="text-[11px] font-semibold text-amber-400 uppercase tracking-wider mb-1">
                    {metricsDateRange === 'alltime' && "Total Creations Recorded"}
                    {metricsDateRange === 'today' && "Creations Recorded Today"}
                    {metricsDateRange === 'yesterday' && "Creations Recorded Yesterday"}
                    {metricsDateRange === 'week' && "Creations In The Last 7 Days"}
                    {metricsDateRange === 'month' && "Creations In The Last 30 Days"}
                    {metricsDateRange === 'custom' && "Creations In Custom Date Range"}
                  </div>
                  <div className="text-4xl font-extrabold text-amber-300 font-mono tracking-tight flex items-center justify-center gap-2">
                    {isMetricsLoading ? (
                      <Loader2 size={28} className="animate-spin text-amber-400 my-1" />
                    ) : (
                      metricsData !== null ? metricsData.creationsCount : (selectedStatsProject.creationsCount || 0)
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    {metricsDateRange === 'alltime' && "Accumulated copies (button or right-click), shares, and downloads"}
                    {metricsDateRange === 'today' && "Recorded since 00:00 today"}
                    {metricsDateRange === 'yesterday' && "Recorded during yesterday"}
                    {metricsDateRange === 'week' && "Recorded across the past 7 days"}
                    {metricsDateRange === 'month' && "Recorded across the past 30 days"}
                    {metricsDateRange === 'custom' && `Recorded between ${metricsCustomStartDate || 'start'} and ${metricsCustomEndDate || 'today'}`}
                  </p>
                </div>

                {/* Breakdown cards */}
                <div className="grid grid-cols-3 gap-2.5">
                  {/* Copies */}
                  <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3 text-center flex flex-col items-center">
                    <div className="w-7 h-7 rounded-lg bg-teal-500/20 border border-teal-500/30 flex items-center justify-center text-teal-400 mb-1.5">
                      <Copy size={14} />
                    </div>
                    <div className="text-xl font-bold text-white font-mono">
                      {metricsData !== null ? metricsData.copiesCount : (selectedStatsProject.copiesCount || 0)}
                    </div>
                    <div className="text-[11px] font-medium text-slate-300 mt-0.5">Copies</div>
                    <div className="text-[9px] text-slate-500">Button & R-click</div>
                  </div>

                  {/* Downloads */}
                  <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3 text-center flex flex-col items-center">
                    <div className="w-7 h-7 rounded-lg bg-blue-500/20 border border-blue-500/30 flex items-center justify-center text-blue-400 mb-1.5">
                      <Download size={14} />
                    </div>
                    <div className="text-xl font-bold text-white font-mono">
                      {metricsData !== null ? metricsData.downloadsCount : (selectedStatsProject.downloadsCount || 0)}
                    </div>
                    <div className="text-[11px] font-medium text-slate-300 mt-0.5">Downloads</div>
                    <div className="text-[9px] text-slate-500">JPG exports</div>
                  </div>

                  {/* Shares */}
                  <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3 text-center flex flex-col items-center">
                    <div className="w-7 h-7 rounded-lg bg-green-500/20 border border-green-500/30 flex items-center justify-center text-green-400 mb-1.5">
                      <Share2 size={14} />
                    </div>
                    <div className="text-xl font-bold text-white font-mono">
                      {metricsData !== null ? metricsData.sharesCount : (selectedStatsProject.sharesCount || 0)}
                    </div>
                    <div className="text-[11px] font-medium text-slate-300 mt-0.5">Shares</div>
                    <div className="text-[9px] text-slate-500">Direct / WhatsApp</div>
                  </div>
                </div>

                {/* Project Details Footer */}
                <div className="flex items-center gap-3 p-2.5 bg-slate-800/40 rounded-xl border border-slate-800">
                  <img 
                    src={selectedStatsProject.imageUrl} 
                    alt={selectedStatsProject.name} 
                    className="w-11 h-11 rounded-lg object-cover border border-slate-700 shrink-0" 
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate">{selectedStatsProject.name}</div>
                    <div className="text-[10px] text-slate-400">
                      ID: <span className="font-mono">{selectedStatsProject.id.slice(0, 8)}</span>
                    </div>
                  </div>
                  {currentProjectId !== selectedStatsProject.id && (
                    <button
                      onClick={() => {
                        loadProject(selectedStatsProject);
                        setSelectedStatsProject(null);
                      }}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-medium transition-colors shrink-0"
                    >
                      Open Project
                    </button>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="p-3.5 bg-slate-900/90 border-t border-slate-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedStatsProject(null)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold transition-colors"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="flex-1 flex flex-col md:flex-row overflow-hidden relative">
        {/* Mobile Default Projects Strip (visible by default on mobile without opening the menu) */}
        {!isPreviewMode && (
          <div className="md:hidden shrink-0 bg-slate-900/95 border-b border-slate-800 px-2.5 py-2 flex flex-col gap-1.5 z-20">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">My Projects</h3>
                {projects.length > 0 && (
                  <span className="text-[10px] text-slate-500 font-mono">({projects.length})</span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {projects.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setProjectSortMode(prev => prev === 'recent' ? 'creations' : 'recent')}
                    className={cn(
                      "text-[10px] px-2 py-0.5 rounded-md flex items-center gap-1 border transition-all",
                      projectSortMode === 'creations'
                        ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                        : "bg-slate-800 text-slate-300 border-slate-700"
                    )}
                    title="Toggle sorting between Most Recent and Top Creations"
                  >
                    <Sparkles size={10} className={projectSortMode === 'creations' ? 'text-amber-400' : 'text-slate-400'} />
                    <span>{projectSortMode === 'creations' ? 'Top' : 'Recent'}</span>
                  </button>
                )}
                {currentProjectId && (
                  <button
                    type="button"
                    disabled={isUpdatingProjectImage}
                    onClick={() => triggerChangeProjectImage(currentProjectId)}
                    className="text-[10px] px-2 py-0.5 rounded-md bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 flex items-center gap-1 transition-colors disabled:opacity-50"
                    title="Change active project image"
                  >
                    {isUpdatingProjectImage && imageUpdateTargetProjectId === currentProjectId ? (
                      <Loader2 size={10} className="animate-spin text-sky-400" />
                    ) : (
                      <ImageIcon size={10} className="text-sky-400" />
                    )}
                    <span>Change Image</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSidebar(true)}
                  className="text-[10px] px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700 hover:text-white transition-colors"
                  title="Open Projects & Layers Menu"
                >
                  All
                </button>
              </div>
            </div>

            {isProjectsLoading && projects.length === 0 ? (
              <div className="flex items-center gap-2 py-2 text-xs text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                <span>Loading projects...</span>
              </div>
            ) : projects.length === 0 ? (
              <div className="flex items-center justify-between py-1 text-[11px] text-slate-500">
                <span>No projects yet</span>
                <button
                  type="button"
                  onClick={() => setShowSidebar(true)}
                  className="text-blue-400 font-medium"
                >
                  Upload Image
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5 custom-scrollbar">
                {[...projects]
                  .sort((a, b) => {
                    if (projectSortMode === 'creations') {
                      return (b.creationsCount || 0) - (a.creationsCount || 0);
                    }
                    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                    return timeB - timeA;
                  })
                  .map((proj) => (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => loadProject(proj)}
                      className={cn(
                        "relative w-14 h-14 shrink-0 rounded-lg overflow-hidden border-2 transition-all text-left",
                        currentProjectId === proj.id
                          ? "border-blue-500 ring-1 ring-blue-500/40 shadow-md"
                          : "border-slate-700/80 hover:border-slate-500"
                      )}
                      title={proj.name}
                    >
                      <img
                        src={proj.imageUrl}
                        alt={proj.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                      {isUpdatingProjectImage && imageUpdateTargetProjectId === proj.id && (
                        <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-20">
                          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                        </div>
                      )}
                      <div className="absolute top-0.5 left-0.5 px-1 py-px rounded bg-black/80 text-[8px] font-bold text-amber-300 border border-amber-500/30 flex items-center gap-0.5">
                        <Sparkles size={7} className="text-amber-400 shrink-0" />
                        <span>{proj.creationsCount || 0}</span>
                      </div>
                      {proj.isLocked && (
                        <div className="absolute top-0.5 right-0.5 p-0.5 rounded bg-red-600/85 text-white">
                          <Lock size={8} />
                        </div>
                      )}
                      <div className="absolute bottom-0 left-0 right-0 px-1 py-0.5 bg-black/75 backdrop-blur-sm">
                        <span className="block text-[9px] text-white font-medium truncate text-center leading-tight">
                          {proj.name}
                        </span>
                      </div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}

        {/* Sidebar Left - Layers & Controls */}
        <aside 
          ref={sidebarRef}
          style={{ 
            width: window.innerWidth >= 768 ? sidebarWidth : undefined,
            height: mobileViewportHeight && window.innerWidth < 768 ? `${mobileViewportHeight}px` : undefined,
            maxHeight: mobileViewportHeight && window.innerWidth < 768 ? `${mobileViewportHeight}px` : undefined
          }}
          className={cn(
            "fixed inset-y-0 left-0 z-[60] bg-slate-900 border-r border-slate-800 flex flex-col transition-transform duration-300 md:relative md:translate-x-0 group/sidebar max-h-[100dvh] overflow-x-hidden w-[90vw] max-w-sm sm:max-w-md md:w-auto",
            showSidebar ? "translate-x-0" : "-translate-x-full",
            isPreviewMode && "md:-translate-x-full md:absolute"
          )}
        >
          {/* Resize Handle */}
          <div 
            onMouseDown={() => setIsResizing(true)}
            className="hidden md:block absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-blue-500/50 transition-colors z-[70]"
          />
          {/* Mobile Close Button */}
          <button 
            onClick={() => setShowSidebar(false)}
            className="md:hidden absolute top-4 right-4 p-2 text-slate-400 hover:text-white"
          >
            <X size={20} />
          </button>
          <div className="p-4 border-b border-slate-800 space-y-4 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div
                {...getSidebarRootProps()}
                className={cn(
                  "flex-1 border-2 border-dashed rounded-lg py-2 flex flex-col items-center justify-center transition-all cursor-pointer text-xs",
                  isSidebarDragActive ? "border-blue-500 bg-blue-500/5" : "border-slate-800 hover:border-slate-700 bg-slate-800/50"
                )}
              >
                <input {...getSidebarInputProps()} />
                <span className="text-slate-400">Upload Image(s)</span>
              </div>
              
              {currentProjectId && (
                <div className="flex gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => triggerChangeProjectImage(currentProjectId)}
                    disabled={isUpdatingProjectImage}
                    className="p-2.5 rounded-lg transition-all border bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700 hover:text-sky-400 disabled:opacity-50"
                    title="Change Project Image"
                  >
                    {isUpdatingProjectImage && imageUpdateTargetProjectId === currentProjectId ? (
                      <Loader2 size={16} className="animate-spin text-sky-400" />
                    ) : (
                      <ImageIcon size={16} />
                    )}
                  </button>
                  <button
                    onClick={exportLayers}
                    className="p-2.5 rounded-lg transition-all border bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700 hover:text-blue-400"
                    title="Export Layers"
                  >
                    <FileDown size={16} />
                  </button>
                  <label 
                    className={cn(
                      "p-2.5 rounded-lg transition-all border bg-slate-800 border-slate-700 text-slate-400 cursor-pointer flex items-center justify-center",
                      projects.find(p => p.id === currentProjectId)?.isLocked ? "opacity-30 cursor-not-allowed" : "hover:bg-slate-700 hover:text-green-400"
                    )}
                    title="Import Layers"
                  >
                    <input 
                      type="file" 
                      className="hidden" 
                      accept=".json" 
                      onChange={importLayers} 
                      disabled={projects.find(p => p.id === currentProjectId)?.isLocked}
                    />
                    <FileUp size={16} />
                  </label>
                  <button
                    onClick={toggleProjectLock}
                    className={cn(
                      "p-2.5 rounded-lg transition-all border shrink-0",
                      projects.find(p => p.id === currentProjectId)?.isLocked 
                        ? "bg-red-600/20 border-red-600/30 text-red-400 shadow-lg shadow-red-900/10" 
                        : "bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700"
                    )}
                    title={projects.find(p => p.id === currentProjectId)?.isLocked ? "Unlock Project" : "Lock Project"}
                  >
                    {projects.find(p => p.id === currentProjectId)?.isLocked ? <Lock size={16} /> : <Unlock size={16} />}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div
            onScroll={() => {
              if (openKebabProjectId) {
                setOpenKebabProjectId(null);
                setKebabMenuPos(null);
              }
              if (openLayerKebabId) {
                setOpenLayerKebabId(null);
                setLayerKebabPos(null);
              }
            }}
            className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar pb-72 md:pb-8"
          >
            {/* Projects Section */}
            <div className="border-b border-slate-800">
              <div className="p-4 pb-2 flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">My Projects</h3>
                  {projects.length > 0 && (
                    <span className="text-[10px] text-slate-500 font-mono">({projects.length})</span>
                  )}
                </div>
                {projects.length > 1 && (
                  <button
                    onClick={() => setProjectSortMode(prev => prev === 'recent' ? 'creations' : 'recent')}
                    className={cn(
                      "text-[10px] px-2 py-0.5 rounded-md flex items-center gap-1 border transition-all",
                      projectSortMode === 'creations'
                        ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                        : "bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200"
                    )}
                    title="Toggle sorting between Most Recent and Top Creations"
                  >
                    <Sparkles size={10} className={projectSortMode === 'creations' ? 'text-amber-400' : 'text-slate-500'} />
                    <span>{projectSortMode === 'creations' ? 'Top Creations' : 'Recent'}</span>
                  </button>
                )}
              </div>
              <div className="p-4 pt-0">
                <div className="grid grid-cols-4 gap-1.5">
                  {isProjectsLoading && projects.length === 0 ? (
                    <div className="col-span-4 flex items-center justify-center py-6 gap-2 text-xs text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                      <span>Loading projects...</span>
                    </div>
                  ) : projects.length === 0 ? (
                    <p className="text-[10px] text-slate-600 italic col-span-4 text-center py-4">No projects yet</p>
                  ) : (
                    [...projects]
                      .sort((a, b) => {
                        if (projectSortMode === 'creations') {
                          return (b.creationsCount || 0) - (a.creationsCount || 0);
                        }
                        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                        return timeB - timeA;
                      })
                      .map((proj) => (
                      <div
                        key={proj.id}
                        onClick={() => loadProject(proj)}
                        className={cn(
                          "relative aspect-square rounded-lg cursor-pointer border-2 transition-all group",
                          currentProjectId === proj.id ? "border-blue-500 shadow-md" : "border-transparent hover:border-slate-700",
                          openKebabProjectId === proj.id ? "z-30" : "z-0"
                        )}
                      >
                        {/* Image Preview & Name Overlay (Clipped) */}
                        <div className="w-full h-full rounded-md overflow-hidden relative">
                          <img 
                            src={proj.imageUrl} 
                            alt={proj.name} 
                            loading="lazy" 
                            className="w-full h-full object-cover" 
                            referrerPolicy="no-referrer" 
                          />
                          {isUpdatingProjectImage && imageUpdateTargetProjectId === proj.id && (
                            <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-20">
                              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                            </div>
                          )}

                          {/* Lock status indicator */}
                          {proj.isLocked && (
                            <div 
                              className="absolute top-1 right-7 p-1 rounded bg-red-600/85 text-white backdrop-blur-sm border border-red-500/40 shadow-sm z-10"
                              title="Project is locked"
                            >
                              <Lock size={10} />
                            </div>
                          )}

                          {/* Name Overlay */}
                          <div
                            className="absolute bottom-0 left-0 right-0 p-1 bg-black/75 backdrop-blur-md flex items-center justify-center"
                            title={proj.name}
                          >
                            <span className="text-[10px] text-white font-medium truncate text-center select-none max-w-[92%]">
                              {proj.name}
                            </span>
                          </div>
                        </div>

                        {/* Creation Count Badge (Top-Left) */}
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedStatsProject(proj);
                          }}
                          className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/80 hover:bg-black text-[9px] font-bold text-amber-300 border border-amber-500/40 backdrop-blur-sm flex items-center gap-1 shadow-md z-10 transition-all cursor-pointer hover:scale-105"
                          title={`Total creations: ${proj.creationsCount || 0} (${proj.copiesCount || 0} copies, ${proj.downloadsCount || 0} downloads, ${proj.sharesCount || 0} shares). Click for breakdown.`}
                        >
                          <Sparkles size={9} className="text-amber-400 shrink-0" />
                          <span>{proj.creationsCount || 0}</span>
                        </div>
                        
                        {/* Kebab Menu (Top-Right) */}
                        <div className="absolute top-1 right-1 z-20">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (openKebabProjectId === proj.id) {
                                setOpenKebabProjectId(null);
                                setKebabMenuPos(null);
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              const menuWidth = 188;
                              const margin = 10;
                              const idealLeft = rect.right - menuWidth >= margin
                                ? rect.right - menuWidth
                                : Math.max(margin, rect.left - 36);
                              const clampedLeft = Math.max(margin, Math.min(idealLeft, window.innerWidth - menuWidth - margin));
                              const approxMenuHeight = 320;
                              const openUpward = rect.bottom + approxMenuHeight > window.innerHeight - margin && rect.top > approxMenuHeight;
                              setKebabMenuPos(
                                openUpward
                                  ? { left: clampedLeft, bottom: Math.max(margin, window.innerHeight - rect.top + 4) }
                                  : { left: clampedLeft, top: Math.max(margin, rect.bottom + 4) }
                              );
                              setOpenKebabProjectId(proj.id);
                            }}
                            className={cn(
                              "p-1 rounded bg-black/75 hover:bg-black text-slate-200 hover:text-white border border-slate-700/60 shadow-md backdrop-blur-sm transition-all flex items-center justify-center",
                              openKebabProjectId === proj.id 
                                ? "opacity-100 ring-1 ring-blue-500 bg-slate-900 text-white" 
                                : "opacity-80 group-hover:opacity-100"
                            )}
                            title="Project Actions"
                          >
                            <MoreVertical size={13} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Layers & Properties Section */}
            <div className="p-4 space-y-4">
              <div>
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <button
                    onClick={addLayer}
                    disabled={!image || projects.find(p => p.id === currentProjectId)?.isLocked}
                    className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-2 rounded-lg flex items-center justify-center gap-1.5 transition-all text-xs"
                  >
                    <Plus size={14} /> Add Text
                  </button>
                  <button
                    onClick={addLabelLayer}
                    disabled={!image || projects.find(p => p.id === currentProjectId)?.isLocked}
                    className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-2 rounded-lg flex items-center justify-center gap-1.5 transition-all text-xs"
                  >
                    <Plus size={14} /> Add Label
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5 mb-4">
                  <button
                    onClick={addDateLayer}
                    disabled={!image || projects.find(p => p.id === currentProjectId)?.isLocked}
                    className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-2 rounded-lg flex items-center justify-center gap-1 transition-all text-xs"
                  >
                    <Calendar size={13} /> Date
                  </button>
                  <button
                    onClick={addListLayer}
                    disabled={!image || projects.find(p => p.id === currentProjectId)?.isLocked}
                    className="bg-violet-600 hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-2 rounded-lg flex items-center justify-center gap-1 transition-all text-xs"
                  >
                    <List size={13} /> List
                  </button>
                  <button
                    onClick={addNumberLayer}
                    disabled={!image || projects.find(p => p.id === currentProjectId)?.isLocked}
                    className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium py-2 rounded-lg flex items-center justify-center gap-1 transition-all text-xs shadow-sm"
                    title="Add Price Layer with automatic Sinhala words conversion"
                  >
                    <Coins size={13} /> Price
                  </button>
                </div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Layers</h3>
                  {layers.length > 1 && !projects.find(p => p.id === currentProjectId)?.isLocked && (
                    <div className="flex items-center gap-1.5">
                      {selectedLayerIds.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => setSelectedLayerId(selectedLayerId)}
                          className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
                          title="Exit multi-select"
                        >
                          Clear ({selectedLayerIds.length})
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const visibleIds = layers.filter(l => l.visible !== false).map(l => l.id);
                            if (visibleIds.length > 0) {
                              isMultiSelectChangeRef.current = true;
                              setSelectedLayerIds(visibleIds);
                              setSelectedLayerId(visibleIds[0]);
                            }
                          }}
                          className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-slate-200 border border-slate-700/70 transition-colors"
                          title="Select all layers to align or distribute"
                        >
                          Select All
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  {layers.length === 0 ? (
                    <p className="text-sm text-slate-600 italic text-center py-4">No layers yet</p>
                  ) : (
                    <AnimatePresence mode="popLayout">
                      {layers.map((layer, layerIndex) => {
                        const isProjectLocked = Boolean(projects.find(p => p.id === currentProjectId)?.isLocked);
                        const isInSelection = selectedLayerIds.includes(layer.id) || selectedLayerId === layer.id;
                        return (
                        <motion.div
                          layout
                          initial={{ opacity: 0, x: -20 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, scale: 0.95 }}
                          key={layer.id}
                          onClick={(e) => {
                            if (e.shiftKey && !isProjectLocked) {
                              toggleLayerInSelection(layer.id);
                            } else {
                              setSelectedLayerId(layer.id);
                            }
                            if (window.innerWidth < 768 && !e.shiftKey) setShowSidebar(false);
                          }}
                          className={cn(
                            "group flex flex-col p-3 rounded-xl cursor-pointer transition-all border gap-2",
                            layer.visible === false && "opacity-60",
                            selectedLayerId === layer.id
                              ? "bg-blue-600/15 border-blue-500/60 text-blue-300 ring-1 ring-blue-500/30"
                              : isInSelection
                              ? "bg-sky-600/10 border-sky-500/40 text-sky-300"
                              : "bg-slate-800/50 border-transparent hover:bg-slate-800 text-slate-400"
                          )}
                        >
                          <div className="space-y-2">
                            {/* Actions & Header */}
                            <div className="flex items-center justify-between gap-2 overflow-hidden border-b border-slate-700/30 pb-2 mb-1">
                              <div className="flex items-center gap-2 overflow-hidden flex-1">
                                {!isProjectLocked && (
                                  <button
                                    type="button"
                                    tabIndex={-1}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleLayerInSelection(layer.id);
                                    }}
                                    className={cn(
                                      "w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-all",
                                      isInSelection
                                        ? "bg-blue-600 border-blue-400 text-white"
                                        : "bg-slate-900/80 border-slate-600/80 opacity-40 group-hover:opacity-100 hover:border-blue-400"
                                    )}
                                    title="Multi-select layer for Align / Distribute"
                                  >
                                    {isInSelection && <Check size={10} />}
                                  </button>
                                )}
                                <Type size={12} className="shrink-0 opacity-50" />
                                <span 
                                  className="text-base font-normal tracking-wider truncate text-inherit flex items-center gap-1.5"
                                  style={{ fontFamily: `"${layer.fontFamily}", sans-serif` }}
                                >
                                  {layer.name}
                                  {layer.visible === false && (
                                    <span className="text-[9px] bg-slate-700/60 text-slate-400 border border-slate-600/50 px-1.5 py-0.5 rounded font-sans uppercase font-bold tracking-tight flex items-center gap-0.5 shrink-0" title="Layer is hidden">
                                      <EyeOff size={9} /> Hidden
                                    </span>
                                  )}
                                  {layer.resetAfterCopy && (
                                    <span className="text-[9px] bg-amber-500/15 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-sans uppercase font-bold tracking-tight shrink-0" title="Resets content after copy">
                                      Reset
                                    </span>
                                  )}
                                  {layer.isListLabel ? (
                                    <span className="text-[9px] bg-purple-500/20 text-purple-300 border border-purple-500/30 px-1.5 py-0.5 rounded font-sans uppercase font-bold tracking-tight">Option Label</span>
                                  ) : layer.isNumberLabel ? (
                                    <span className="text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded font-sans uppercase font-bold tracking-tight">
                                      Price Label {layer.numberFontMode === 'unicode' ? '(Unicode)' : '(FM)'}
                                    </span>
                                  ) : (layer.type === 'number' || isPriceLayer(layer)) ? (
                                    <span className="text-[9px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-1.5 py-0.5 rounded font-sans uppercase font-bold tracking-tight flex items-center gap-1">
                                      <Coins size={10} className="shrink-0" /> Price {layer.hasNumberLabel && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Label active" />}
                                    </span>
                                  ) : layer.type === 'label' ? (
                                    <span className="text-[9px] bg-indigo-500/10 text-indigo-400 px-1.5 py-0.5 rounded font-sans uppercase font-bold tracking-tight">Label</span>
                                  ) : layer.type === 'date' ? (
                                    <span className="text-[9px] bg-emerald-500/10 text-emerald-400 px-1.5 py-0.5 rounded font-sans uppercase font-bold tracking-tight">Date</span>
                                  ) : layer.type === 'list' ? (
                                    <span className="text-[9px] bg-violet-500/10 text-violet-400 px-1.5 py-0.5 rounded font-sans uppercase font-bold tracking-tight flex items-center gap-1">
                                      List {layer.hasOptionLabel && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Option label active" />}
                                    </span>
                                  ) : layer.hasSuffixList ? (
                                    <span className="text-[9px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded uppercase font-bold tracking-tight flex items-center gap-1">
                                      +Suffix{layer.selectedSuffix ? (
                                        <span 
                                          style={{ fontFamily: `"${layer.suffixFontFamily || layer.fontFamily}", sans-serif` }}
                                          className="text-amber-200 normal-case"
                                        >
                                          : {layer.selectedSuffix}
                                        </span>
                                      ) : ""}
                                    </span>
                                  ) : null}
                                </span>
                              </div>
                              
                              <div className="flex items-center gap-1 shrink-0">
                                {layer.type === 'date' && (
                                  <div className="relative group/date">
                                    <button
                                      tabIndex={-1}
                                      className="p-1 hover:text-blue-400 transition-all flex items-center justify-center"
                                      title="Pick Date"
                                    >
                                      <Calendar size={14} />
                                    </button>
                                    <input
                                      type="date"
                                      tabIndex={-1}
                                      className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                                      onClick={(e) => e.stopPropagation()}
                                      onFocus={() => setSelectedLayerId(layer.id)}
                                      onChange={(e) => {
                                        if (e.target.value) {
                                          updateLayer(layer.id, { text: e.target.value });
                                        }
                                      }}
                                    />
                                  </div>
                                )}
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (openLayerKebabId === layer.id) {
                                      setOpenLayerKebabId(null);
                                      setLayerKebabPos(null);
                                      return;
                                    }
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const menuWidth = 192;
                                    const margin = 10;
                                    const idealLeft = rect.right - menuWidth >= margin
                                      ? rect.right - menuWidth
                                      : Math.max(margin, rect.left - 36);
                                    const clampedLeft = Math.max(margin, Math.min(idealLeft, window.innerWidth - menuWidth - margin));
                                    const approxMenuHeight = 235;
                                    const openUpward = rect.bottom + approxMenuHeight > window.innerHeight - margin && rect.top > approxMenuHeight;
                                    setLayerKebabPos(
                                      openUpward
                                        ? { left: clampedLeft, bottom: Math.max(margin, window.innerHeight - rect.top + 4) }
                                        : { left: clampedLeft, top: Math.max(margin, rect.bottom + 4) }
                                    );
                                    setOpenLayerKebabId(layer.id);
                                  }}
                                  className={cn(
                                    "p-1 rounded-md transition-all flex items-center justify-center border",
                                    openLayerKebabId === layer.id
                                      ? "bg-slate-800 text-white border-blue-500/60 ring-1 ring-blue-500/40"
                                      : "bg-slate-800/60 hover:bg-slate-700/80 text-slate-400 hover:text-white border-slate-700/50"
                                  )}
                                  title="Layer Actions"
                                  aria-expanded={openLayerKebabId === layer.id}
                                  aria-haspopup="menu"
                                >
                                  <MoreVertical size={14} />
                                </button>
                              </div>
                            </div>
 
                            <div className="w-full">
                              {layer.isNumberLabel ? (() => {
                                const parentNum = layers.find(l => l.id === layer.linkedNumberId);
                                const mode = layer.numberFontMode || parentNum?.numberFontMode || 'fm';
                                const labelSuffix = parentNum?.numberLabelSuffix ?? layer.numberLabelSuffix ?? '';
                                const displayVal = convertNumberToSinhala(parentNum?.text || "0", mode, labelSuffix) || layer.text;
                                return (
                                  <div className="space-y-1 w-full">
                                    <div className="flex gap-1.5 items-center w-full">
                                      <input
                                        type="text"
                                        value={layer.text || displayVal}
                                        placeholder="Sinhala number words..."
                                        onChange={(e) => updateLayer(layer.id, { text: e.target.value })}
                                        onFocus={() => setSelectedLayerId(layer.id)}
                                        onClick={(e) => e.stopPropagation()}
                                        className="bg-slate-900 border border-emerald-900/60 focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-sm flex-1 min-w-0 outline-none text-emerald-200 focus:ring-1 focus:ring-emerald-500/20"
                                        style={{ 
                                          fontFamily: `"${layer.fontFamily}", sans-serif`,
                                          fontWeight: layer.isBold ? 'bold' : 'normal',
                                          fontStyle: layer.isItalic ? 'italic' : 'normal'
                                        }}
                                      />
                                      <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-800/60 px-2 py-1 rounded font-mono shrink-0">
                                        {mode.toUpperCase()}
                                      </span>
                                    </div>
                                    <div className="text-[10px] text-slate-500 flex items-center justify-between px-0.5">
                                      <span>Syncs with {parentNum?.name || "Price"} ({parentNum?.text || "—"})</span>
                                      {mode === 'fm' && (
                                        <span className="text-emerald-400/80 font-sans truncate max-w-[140px]" title="Unicode preview">
                                          {numberToSinhalaWords(parentNum?.text || "0", labelSuffix)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })() : (layer.type === 'number' || isPriceLayer(layer)) ? (() => {
                                const mode = layer.numberFontMode || 'fm';
                                const labelSuffix = layer.numberLabelSuffix || '';
                                const convertedPreview = convertNumberToSinhala(layer.text, mode, labelSuffix);
                                const unicodePreview = numberToSinhalaWords(layer.text, labelSuffix);
                                const linkedLabel = layers.find(l => l.linkedNumberId === layer.id);

                                return (
                                  <div className="space-y-1.5 w-full">
                                    <div className="flex gap-1.5 items-center w-full">
                                      <div className="relative flex-1 min-w-0">
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          pattern="[0-9]*"
                                          enterKeyHint="done"
                                          autoComplete="off"
                                          autoCorrect="off"
                                          autoCapitalize="off"
                                          spellCheck={false}
                                          value={layer.text}
                                          placeholder="Type price (e.g. 1000)..."
                                          onChange={(e) => handleNumberInputChange(layer.id, e.target.value)}
                                          onFocus={() => setSelectedLayerId(layer.id)}
                                          onClick={(e) => e.stopPropagation()}
                                          className="bg-slate-900 border border-slate-700/50 rounded-lg pl-6 pr-2.5 py-1.5 text-sm w-full outline-none text-emerald-300 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/20 font-mono tracking-wider font-semibold"
                                        />
                                        <Coins size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-500 select-none pointer-events-none" />
                                      </div>
                                      <select
                                        value={(layer.options || ["500", "1000", "1500", "2000", "2500", "5000", "10000"]).includes(layer.text) ? layer.text : ""}
                                        onChange={(e) => {
                                          e.stopPropagation();
                                          if (e.target.value) {
                                            handleNumberInputChange(layer.id, e.target.value);
                                          }
                                        }}
                                        onFocus={() => setSelectedLayerId(layer.id)}
                                        onClick={(e) => e.stopPropagation()}
                                        className="bg-slate-900 border border-emerald-900/80 hover:border-emerald-700 text-emerald-300 rounded-lg px-1.5 py-1.5 text-xs outline-none cursor-pointer shrink-0 max-w-[95px] font-mono"
                                        title="Select pre-entered price"
                                      >
                                        <option value="" className="bg-slate-900 text-slate-400 font-sans">Prices ▼</option>
                                        {(layer.options && layer.options.length > 0 
                                          ? layer.options 
                                          : ["500", "1000", "1500", "2000", "2500", "5000", "10000"]
                                        ).map((priceOpt, i) => (
                                          <option key={i} value={priceOpt} className="bg-slate-900 text-white font-mono">
                                            {priceOpt}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] bg-slate-900/60 px-2 py-1 rounded border border-slate-800">
                                      <span className="text-slate-400 flex items-center gap-1">
                                        <span className="text-[10px] text-slate-500 font-mono">Image:</span>
                                        <span className="text-emerald-300 font-mono font-medium">
                                          {formatNumberForCanvas(layer.text, layer.numberSuffix, layer.fontFamily, (linkedLabel?.numberFontMode || layer.numberFontMode)) || "—"}
                                        </span>
                                      </span>
                                      {convertedPreview && (
                                        <span className="text-slate-400 flex items-center gap-1">
                                          <span className="text-[10px] text-emerald-400 font-mono">[{mode.toUpperCase()}]:</span>
                                          <span 
                                            style={{ fontFamily: mode === 'fm' ? `"${linkedLabel?.fontFamily || fonts[0]?.name || 'sans-serif'}"` : 'sans-serif' }}
                                            className="text-emerald-300 font-medium"
                                          >
                                            {convertedPreview}
                                          </span>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })() : layer.isListLabel ? (() => {
                                const parentList = layers.find(l => l.id === layer.linkedListId);
                                return (
                                  <div className="flex gap-1.5 items-center w-full">
                                    <input
                                      type="text"
                                      value={layer.text}
                                      placeholder="Type label text..."
                                      onChange={(e) => handleListLabelInputChange(layer.id, e.target.value)}
                                      onFocus={() => setSelectedLayerId(layer.id)}
                                      onClick={(e) => e.stopPropagation()}
                                      className="bg-slate-900 border border-purple-900/60 focus:border-purple-500 rounded-lg px-2.5 py-1.5 text-sm flex-1 min-w-0 outline-none text-purple-200 focus:ring-1 focus:ring-purple-500/20"
                                      style={{ 
                                        fontFamily: `"${layer.fontFamily}", sans-serif`,
                                        fontWeight: layer.isBold ? 'bold' : 'normal',
                                        fontStyle: layer.isItalic ? 'italic' : 'normal'
                                      }}
                                    />
                                    {parentList?.options && parentList.options.length > 0 && (
                                      <select
                                        value={parentList.text}
                                        onChange={(e) => {
                                          e.stopPropagation();
                                          if (e.target.value) handleListSelectChange(parentList.id, e.target.value);
                                        }}
                                        onFocus={() => setSelectedLayerId(layer.id)}
                                        onClick={(e) => e.stopPropagation()}
                                        className="bg-slate-900 border border-purple-900/80 hover:border-purple-700 text-purple-300 rounded-lg px-2 py-1.5 text-xs outline-none cursor-pointer shrink-0 max-w-[110px]"
                                        style={{ 
                                          fontFamily: `"${layer.fontFamily}", sans-serif`,
                                          fontWeight: layer.isBold ? 'bold' : 'normal',
                                          fontStyle: layer.isItalic ? 'italic' : 'normal'
                                        }}
                                        title="Pick list option to sync label"
                                      >
                                        <option value="" disabled className="bg-slate-900 text-slate-400 font-sans">Options ▼</option>
                                        {parentList.options.map((opt, i) => (
                                          <option key={i} value={opt} className="bg-slate-900 text-white" style={{ fontFamily: `"${layer.fontFamily}", sans-serif` }}>
                                            {parentList.optionLabels?.[i] || opt}
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                  </div>
                                );
                              })() : layer.type === 'list' ? (
                                <div className="flex gap-1.5 items-center w-full">
                                  <input
                                    type="text"
                                    value={layer.text}
                                    placeholder="Type or select..."
                                    onChange={(e) => handleListInputChange(layer.id, e.target.value)}
                                    onFocus={() => setSelectedLayerId(layer.id)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="bg-slate-900 border border-slate-700/50 rounded-lg px-2.5 py-1.5 text-sm flex-1 min-w-0 outline-none text-inherit focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20"
                                    style={{ 
                                      fontFamily: `"${layer.fontFamily}", sans-serif`,
                                      fontWeight: layer.isBold ? 'bold' : 'normal',
                                      fontStyle: layer.isItalic ? 'italic' : 'normal'
                                    }}
                                  />
                                  <select
                                    value={layer.options?.includes(layer.text) ? layer.text : ""}
                                    onChange={(e) => {
                                      e.stopPropagation();
                                      if (e.target.value !== undefined) {
                                        handleListSelectChange(layer.id, e.target.value);
                                      }
                                    }}
                                    onFocus={() => setSelectedLayerId(layer.id)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="bg-slate-900 border border-slate-700 hover:border-slate-600 rounded-lg px-2 py-1.5 text-xs outline-none cursor-pointer shrink-0 max-w-[110px] text-slate-300"
                                    style={{ 
                                      fontFamily: `"${layer.fontFamily}", sans-serif`,
                                      fontWeight: layer.isBold ? 'bold' : 'normal',
                                      fontStyle: layer.isItalic ? 'italic' : 'normal'
                                    }}
                                    title="Select option from list"
                                  >
                                    <option value="" className="bg-slate-900 text-slate-400 font-sans">Options ▼</option>
                                    {layer.options?.map((opt, i) => {
                                      const optLabel = layer.optionLabels?.[i];
                                      return (
                                        <option 
                                          key={i} 
                                          value={opt} 
                                          className="bg-slate-900 text-white"
                                          style={{ fontFamily: `"${layer.fontFamily}", sans-serif` }}
                                        >
                                          {opt} {layer.hasOptionLabel && optLabel ? `(${optLabel})` : ""}
                                        </option>
                                      );
                                    })}
                                  </select>
                                </div>
                              ) : layer.hasSuffixList ? (
                                <div className="space-y-1 w-full">
                                  <div className="flex gap-1.5 items-center w-full">
                                    <input
                                      type="text"
                                      inputMode={isPriceLayer(layer) ? "decimal" : undefined}
                                      pattern={isPriceLayer(layer) ? "[0-9]*" : undefined}
                                      value={layer.text}
                                      onChange={(e) => updateLayer(layer.id, { text: e.target.value })}
                                      onFocus={() => setSelectedLayerId(layer.id)}
                                      onClick={(e) => e.stopPropagation()}
                                      className="bg-slate-900 border border-slate-700/50 rounded-lg px-2 py-1.5 text-sm flex-1 min-w-0 outline-none text-inherit focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20"
                                      style={{ fontFamily: `"${layer.fontFamily}", sans-serif` }}
                                    />
                                    <select
                                      value={layer.selectedSuffix || ""}
                                      onChange={(e) => {
                                        e.stopPropagation();
                                        updateLayer(layer.id, { selectedSuffix: e.target.value });
                                      }}
                                      onFocus={() => setSelectedLayerId(layer.id)}
                                      onClick={(e) => e.stopPropagation()}
                                      className="bg-slate-900 border border-amber-500/60 hover:border-amber-400 text-amber-300 rounded-lg px-2 py-1.5 text-xs outline-none cursor-pointer shrink-0 max-w-[110px]"
                                      style={{ 
                                        fontFamily: `"${layer.suffixFontFamily || layer.fontFamily}", sans-serif`,
                                        fontWeight: layer.isBold ? 'bold' : 'normal',
                                        fontStyle: layer.isItalic ? 'italic' : 'normal'
                                      }}
                                      title="Selected Suffix"
                                    >
                                      <option value="" className="bg-slate-900 text-slate-400 font-sans">(None)</option>
                                      {layer.suffixList?.map((suf, i) => (
                                        <option 
                                          key={i} 
                                          value={suf} 
                                          className="bg-slate-900 text-white"
                                          style={{ fontFamily: `"${layer.suffixFontFamily || layer.fontFamily}", sans-serif` }}
                                        >
                                          {suf}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  {layer.showSuffixLine && layer.selectedSuffix && (
                                    <div className="flex items-center gap-1 text-[10px] text-sky-400 pl-0.5">
                                      <Minus size={11} className="stroke-[2.5]" />
                                      <span>Line ({Math.round(getSuffixLineConfig(layer, layer.selectedSuffix, layer.suffixList?.indexOf(layer.selectedSuffix)).x1)}%, {Math.round(getSuffixLineConfig(layer, layer.selectedSuffix, layer.suffixList?.indexOf(layer.selectedSuffix)).y1)}%)</span>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <input
                                  type="text"
                                  inputMode={isPriceLayer(layer) ? "decimal" : undefined}
                                  pattern={isPriceLayer(layer) ? "[0-9]*" : undefined}
                                  value={layer.text}
                                  onChange={(e) => updateLayer(layer.id, { text: e.target.value })}
                                  onFocus={() => setSelectedLayerId(layer.id)}
                                  onClick={(e) => e.stopPropagation()}
                                  className="bg-slate-900 border border-slate-700/50 rounded-lg px-2 py-1.5 text-sm w-full outline-none text-inherit focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20"
                                  style={{ fontFamily: `"${layer.fontFamily}", sans-serif` }}
                                />
                              )}
                            </div>
                          </div>
                        </motion.div>
                        );
                      })}
                    </AnimatePresence>
                  )}
                </div>

                {/* Quick Actions after Layers */}
                <div className="grid grid-cols-2 gap-2 mt-4">
                  <button
                    onClick={restorePreviousState}
                    disabled={!image}
                    className="bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-2.5 rounded-xl flex items-center justify-center gap-2 transition-all text-xs border border-slate-600 shadow-lg"
                  >
                    <Undo2 size={16} /> Go Back
                  </button>
                  <button
                    onClick={copyImageToClipboard}
                    disabled={!image}
                    className="bg-teal-600 hover:bg-teal-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition-all text-xs shadow-lg relative group"
                    title="Copy image to clipboard & count as creation (Shortcut: Ctrl+C)"
                  >
                    <Copy size={15} /> 
                    <span>Copy</span>
                    {(() => {
                      const cur = projects.find(p => p.id === currentProjectId);
                      if (cur && (cur.copiesCount || 0) > 0) {
                        return (
                          <span className="text-[10px] bg-teal-900/90 text-teal-200 border border-teal-400/30 px-1.5 py-0.5 rounded-full font-mono ml-0.5" title={`${cur.copiesCount} copies recorded`}>
                            {cur.copiesCount}
                          </span>
                        );
                      }
                      return null;
                    })()}
                  </button>
                </div>

                {/* Reset on Copy status indicator */}
                <div className="mt-2.5">
                  {layers.some(l => l.resetAfterCopy) ? (
                    <div className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-800/40 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <RefreshCw size={11} className="text-amber-400 shrink-0" />
                        <span><strong>{layers.filter(l => l.resetAfterCopy).length}</strong> layer(s) will reset on copy</span>
                      </span>
                      <span className="text-[10px] text-amber-400/70 font-mono">
                        {layers.filter(l => !l.resetAfterCopy).length} stay unchanged
                      </span>
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400 bg-slate-900/50 border border-slate-800/80 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-slate-500 shrink-0" />
                      <span>All layers stay unchanged after copy</span>
                    </div>
                  )}
                </div>
              </div>

              {selectedLayer && !projects.find(p => p.id === currentProjectId)?.isLocked && (
                <div className="pt-4 border-t border-slate-800 space-y-4">
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Properties</h3>
                <div className="space-y-4">
                  {!projects.find(p => p.id === currentProjectId)?.isLocked && (
                    <div>
                      <label className="text-xs text-slate-500 block mb-1.5">Layer Name</label>
                      <input
                        type="text"
                        value={selectedLayer.name}
                        onChange={(e) => updateLayer(selectedLayer.id, { name: e.target.value })}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-blue-500"
                        style={{ fontFamily: `"${selectedLayer.fontFamily}", sans-serif` }}
                      />
                    </div>
                  )}

                  {/* Reset After Copy Setting for Selected Layer */}
                  <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-700/60 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={cn(
                          "w-6 h-6 rounded-md flex items-center justify-center transition-colors shrink-0",
                          selectedLayer.resetAfterCopy 
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40" 
                            : "bg-slate-800 text-slate-400 border border-slate-700"
                        )}>
                          <RefreshCw size={12} className={selectedLayer.resetAfterCopy ? "text-amber-400" : "text-slate-400"} />
                        </div>
                        <div>
                          <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                            Reset after copy
                            {selectedLayer.resetAfterCopy ? (
                              <span className="text-[9px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1 py-0.5 rounded font-medium">
                                Active
                              </span>
                            ) : (
                              <span className="text-[9px] bg-slate-800 text-slate-400 border border-slate-700 px-1 py-0.5 rounded font-normal">
                                Off
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!selectedLayer.resetAfterCopy}
                          onChange={(e) => updateLayer(selectedLayer.id, { resetAfterCopy: e.target.checked })}
                          className="sr-only peer"
                        />
                        <div className="w-9 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-600"></div>
                      </label>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-tight">
                      {selectedLayer.resetAfterCopy
                        ? "Content will be cleared after clicking Copy. Untick to stay unchanged."
                        : "Content stays unchanged after clicking Copy. Tick to reset after copy."}
                    </p>
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 block mb-1.5">{projects.find(p => p.id === currentProjectId)?.isLocked ? "Editing Content" : "Text Content"}</label>
                    {selectedLayer.isListLabel ? (() => {
                      const parent = layers.find(l => l.id === selectedLayer.linkedListId);
                      return (
                        <div className="bg-purple-950/20 border border-purple-800/40 rounded-xl p-3 text-xs space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-purple-300 flex items-center gap-1.5">
                              <Tag size={14} /> Option Label
                            </span>
                            {parent && (
                              <button
                                type="button"
                                onClick={() => setSelectedLayerId(parent.id)}
                                className="text-[11px] bg-purple-600/80 hover:bg-purple-600 text-white px-2 py-0.5 rounded transition-all font-medium"
                              >
                                Go to List Layer
                              </button>
                            )}
                          </div>

                          <div>
                            <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Type Label Text</label>
                            <input
                              type="text"
                              value={selectedLayer.text}
                              onChange={(e) => handleListLabelInputChange(selectedLayer.id, e.target.value)}
                              placeholder="Type label text..."
                              className="w-full bg-slate-900 border border-purple-800/60 focus:border-purple-500 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-purple-500/30 text-purple-200"
                              style={{ 
                                fontFamily: `"${selectedLayer.fontFamily}", sans-serif`,
                                fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                                fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                              }}
                            />
                          </div>

                          {parent?.options && parent.options.length > 0 && (
                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-purple-900/30">
                              <span className="text-[11px] text-slate-400">Sync with Option:</span>
                              <select
                                value={parent.text}
                                onChange={(e) => handleListSelectChange(parent.id, e.target.value)}
                                className="bg-slate-900 border border-purple-800/80 text-purple-300 rounded px-2 py-1 text-xs outline-none cursor-pointer max-w-[160px]"
                                style={{ 
                                  fontFamily: `"${selectedLayer.fontFamily}", sans-serif`,
                                  fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                                  fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                                }}
                              >
                                <option value="" disabled className="bg-slate-900 text-slate-400 font-sans">Options ▼</option>
                                {parent.options.map((opt, i) => (
                                  <option key={i} value={opt} className="bg-slate-900 text-white" style={{ fontFamily: `"${selectedLayer.fontFamily}", sans-serif` }}>
                                    {parent.optionLabels?.[i] || opt}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })() : selectedLayer.isNumberLabel ? (() => {
                      const parentNum = layers.find(l => l.id === selectedLayer.linkedNumberId);
                      const mode = selectedLayer.numberFontMode || parentNum?.numberFontMode || 'fm';
                      const labelSuffix = parentNum?.numberLabelSuffix ?? selectedLayer.numberLabelSuffix ?? '';
                      const unicodeWords = numberToSinhalaWords(parentNum?.text || "0", labelSuffix);
                      return (
                        <div className="space-y-2.5 bg-slate-900/50 p-3 rounded-xl border border-emerald-800/40">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                              <Tag size={13} />
                              Linked Price Label
                            </span>
                            <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded border border-slate-700 text-[10px]">
                              <button
                                type="button"
                                onClick={() => parentNum && handleNumberFontModeChange(parentNum.id, 'fm')}
                                className={cn(
                                  "px-2 py-0.5 rounded font-medium transition-colors",
                                  mode === 'fm' ? "bg-emerald-600 text-white font-bold" : "text-slate-400 hover:text-white"
                                )}
                              >
                                FM Font
                              </button>
                              <button
                                type="button"
                                onClick={() => parentNum && handleNumberFontModeChange(parentNum.id, 'unicode')}
                                className={cn(
                                  "px-2 py-0.5 rounded font-medium transition-colors",
                                  mode === 'unicode' ? "bg-emerald-600 text-white font-bold" : "text-slate-400 hover:text-white"
                                )}
                              >
                                Unicode
                              </button>
                            </div>
                          </div>

                          <div>
                            <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                              Sinhala Text {mode === 'fm' ? '(FM Font Encoded)' : '(Unicode Sinhala)'}
                            </label>
                            <input
                              type="text"
                              value={selectedLayer.text}
                              onChange={(e) => updateLayer(selectedLayer.id, { text: e.target.value })}
                              placeholder="Converted Sinhala text..."
                              className="w-full bg-slate-800 border border-emerald-700/60 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-emerald-500 text-emerald-200"
                              style={{ 
                                fontFamily: `"${selectedLayer.fontFamily}", sans-serif`,
                                fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                                fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                              }}
                            />
                          </div>

                          {parentNum && (
                            <div className="flex items-center justify-between text-xs bg-slate-800/80 p-2 rounded-lg border border-slate-700">
                              <span className="text-slate-400">
                                Parent: <strong className="text-white">{parentNum.name}</strong> ({parentNum.text})
                              </span>
                              <button
                                type="button"
                                onClick={() => setSelectedLayerId(parentNum.id)}
                                className="text-emerald-400 hover:text-emerald-300 font-medium text-[11px] underline"
                              >
                                Edit Price
                              </button>
                            </div>
                          )}

                          {parentNum && (
                            <div className="flex items-center justify-between gap-2 bg-slate-800/60 px-2.5 py-2 rounded-lg border border-slate-700/70">
                              <span className="text-[11px] font-semibold text-slate-300">Word Ending</span>
                              <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded border border-slate-700 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => handleNumberLabelSuffixChange(parentNum.id, '')}
                                  className={cn(
                                    "px-2.5 py-0.5 rounded font-medium transition-colors",
                                    !labelSuffix ? "bg-emerald-600 text-white font-bold" : "text-slate-400 hover:text-white"
                                  )}
                                  title="Standard ending (e.g. 5000 → පන්දහස)"
                                >
                                  පන්දහස
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleNumberLabelSuffixChange(parentNum.id, 'ක')}
                                  className={cn(
                                    "px-2.5 py-0.5 rounded font-medium transition-colors",
                                    labelSuffix === 'ක' ? "bg-emerald-600 text-white font-bold" : "text-slate-400 hover:text-white"
                                  )}
                                  title="Adds 'ක' at the end (e.g. 5000 → පන්දහසක)"
                                >
                                  පන්දහසක
                                </button>
                              </div>
                            </div>
                          )}

                          {mode === 'fm' && unicodeWords && (
                            <div className="text-[11px] bg-emerald-950/40 text-emerald-300/90 p-2 rounded border border-emerald-800/30 flex items-center justify-between">
                              <span className="text-slate-400">Unicode Sinhala:</span>
                              <span className="font-medium">{unicodeWords}</span>
                            </div>
                          )}
                        </div>
                      );
                    })() : selectedLayer.type === 'number' ? (() => {
                      const mode = selectedLayer.numberFontMode || 'fm';
                      const labelSuffix = selectedLayer.numberLabelSuffix || '';
                      const convertedText = convertNumberToSinhala(selectedLayer.text, mode, labelSuffix);
                      const unicodeWords = numberToSinhalaWords(selectedLayer.text, labelSuffix);
                      const linkedLabel = layers.find(l => l.linkedNumberId === selectedLayer.id);

                      return (
                        <div className="space-y-3">
                          <div>
                            <label className="text-xs text-slate-400 font-semibold block mb-1.5 flex items-center gap-1">
                              <Coins size={13} className="text-emerald-400" />
                              Price Value
                            </label>
                            <div className="flex gap-2">
                              <input
                                type="text"
                                inputMode="decimal"
                                pattern="[0-9]*"
                                enterKeyHint="done"
                                autoComplete="off"
                                autoCorrect="off"
                                autoCapitalize="off"
                                spellCheck={false}
                                value={selectedLayer.text}
                                onChange={(e) => handleNumberInputChange(selectedLayer.id, e.target.value)}
                                placeholder="Enter price (e.g. 1000, 25000)..."
                                className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-emerald-500 font-mono tracking-wider font-semibold text-emerald-300"
                              />
                              <select
                                value={(selectedLayer.options || ["500", "1000", "1500", "2000", "2500", "5000", "10000"]).includes(selectedLayer.text) ? selectedLayer.text : ""}
                                onChange={(e) => {
                                  if (e.target.value) handleNumberInputChange(selectedLayer.id, e.target.value);
                                }}
                                className="bg-slate-800 border border-emerald-900/80 hover:border-emerald-700 text-emerald-300 rounded-lg px-2.5 py-2 text-xs outline-none cursor-pointer font-mono shrink-0 max-w-[120px]"
                                title="Pick from pre-entered prices"
                              >
                                <option value="" className="bg-slate-900 text-slate-400 font-sans">Prices ▼</option>
                                {(selectedLayer.options && selectedLayer.options.length > 0
                                  ? selectedLayer.options
                                  : ["500", "1000", "1500", "2000", "2500", "5000", "10000"]
                                ).map((priceOpt, i) => (
                                  <option key={i} value={priceOpt} className="bg-slate-900 text-white font-mono">
                                    {priceOpt}
                                  </option>
                                ))}
                              </select>
                            </div>
                            {/* Quick pick pills */}
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {(selectedLayer.options && selectedLayer.options.length > 0
                                ? selectedLayer.options
                                : ["500", "1000", "1500", "2000", "2500", "5000", "10000"]
                              ).map((priceOpt, i) => (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() => handleNumberInputChange(selectedLayer.id, priceOpt)}
                                  className={cn(
                                    "px-2 py-0.5 rounded text-[11px] font-mono transition-all border",
                                    selectedLayer.text === priceOpt
                                      ? "bg-emerald-600/30 text-emerald-300 border-emerald-500 font-bold shadow-sm"
                                      : "bg-slate-900/80 text-slate-400 border-slate-800 hover:border-slate-700 hover:text-slate-200"
                                  )}
                                >
                                  {priceOpt}
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2 px-0.5">
                              <span>Image Canvas Output:</span>
                              <span className="text-emerald-300 font-mono font-bold">
                                {formatNumberForCanvas(selectedLayer.text, selectedLayer.numberSuffix, selectedLayer.fontFamily, (linkedLabel?.numberFontMode || selectedLayer.numberFontMode)) || "—"}
                              </span>
                            </div>
                          </div>

                          {/* Suffix / Ending Control */}
                          <div className="bg-slate-900/60 p-2.5 rounded-lg border border-slate-800 space-y-2">
                            <div className="flex items-center justify-between">
                              <label className="text-[11px] font-semibold text-slate-300">Price Ending Suffix</label>
                              <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded border border-slate-700 text-xs">
                                <button
                                  type="button"
                                  onClick={() => updateLayer(selectedLayer.id, { numberSuffix: 'auto' })}
                                  className={cn(
                                    "px-2 py-0.5 rounded font-medium transition-colors text-[10px]",
                                    (!selectedLayer.numberSuffix || selectedLayer.numberSuffix === 'auto')
                                      ? "bg-emerald-600 text-white font-bold"
                                      : "text-slate-400 hover:text-white"
                                  )}
                                  title="Auto-detect based on font (/= for Unicode, $= for FM)"
                                >
                                  Auto ({isUnicodeFont(selectedLayer.fontFamily) ? '/=' : '$='})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateLayer(selectedLayer.id, { numberSuffix: '/=' })}
                                  className={cn(
                                    "px-2 py-0.5 rounded font-medium transition-colors text-[10px]",
                                    selectedLayer.numberSuffix === '/='
                                      ? "bg-emerald-600 text-white font-bold"
                                      : "text-slate-400 hover:text-white"
                                  )}
                                  title="Use /= for price suffix"
                                >
                                  /=
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateLayer(selectedLayer.id, { numberSuffix: '$=' })}
                                  className={cn(
                                    "px-2 py-0.5 rounded font-medium transition-colors text-[10px]",
                                    selectedLayer.numberSuffix === '$='
                                      ? "bg-emerald-600 text-white font-bold"
                                      : "text-slate-400 hover:text-white"
                                  )}
                                  title="Use $= (renders as /= in FM fonts)"
                                >
                                  $= (FM)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateLayer(selectedLayer.id, { numberSuffix: '/-' })}
                                  className={cn(
                                    "px-2 py-0.5 rounded font-medium transition-colors text-[10px]",
                                    selectedLayer.numberSuffix === '/-'
                                      ? "bg-emerald-600 text-white font-bold"
                                      : "text-slate-400 hover:text-white"
                                  )}
                                  title="Use /-"
                                >
                                  /-
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Font Mode: FM Font or Unicode */}
                          <div className="bg-slate-900/60 p-2.5 rounded-lg border border-slate-800 space-y-2">
                            <div className="flex items-center justify-between">
                              <label className="text-[11px] font-semibold text-slate-300">Sinhala Font Mode</label>
                              <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded border border-slate-700 text-xs">
                                <button
                                  type="button"
                                  onClick={() => handleNumberFontModeChange(selectedLayer.id, 'fm')}
                                  className={cn(
                                    "px-2.5 py-0.5 rounded font-medium transition-colors text-[11px]",
                                    mode === 'fm' ? "bg-emerald-600 text-white font-bold" : "text-slate-400 hover:text-white"
                                  )}
                                >
                                  FM Font (1000 → oyi)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleNumberFontModeChange(selectedLayer.id, 'unicode')}
                                  className={cn(
                                    "px-2.5 py-0.5 rounded font-medium transition-colors text-[11px]",
                                    mode === 'unicode' ? "bg-emerald-600 text-white font-bold" : "text-slate-400 hover:text-white"
                                  )}
                                >
                                  Unicode (දහස)
                                </button>
                              </div>
                            </div>

                            {/* Real-time Preview */}
                            <div className="bg-slate-950/80 p-2 rounded border border-emerald-900/40 text-xs flex items-center justify-between">
                              <div className="text-slate-400 text-[11px]">
                                Automatic Sinhala name:
                              </div>
                              <div className="text-right">
                                <div 
                                  className="text-emerald-300 font-medium"
                                  style={{ fontFamily: mode === 'fm' ? `"${linkedLabel?.fontFamily || fonts[0]?.name || 'sans-serif'}"` : 'sans-serif' }}
                                >
                                  {convertedText || "—"}
                                </div>
                                {mode === 'fm' && unicodeWords && (
                                  <div className="text-[10px] text-slate-500 font-sans">
                                    {unicodeWords}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })() : selectedLayer.type === 'list' ? (
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={selectedLayer.text}
                            onChange={(e) => handleListInputChange(selectedLayer.id, e.target.value)}
                            placeholder="Type or select value..."
                            className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-blue-500"
                            style={{ 
                              fontFamily: `"${selectedLayer.fontFamily}", sans-serif`,
                              fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                              fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                            }}
                          />
                          <select
                            value={selectedLayer.options?.includes(selectedLayer.text) ? selectedLayer.text : ""}
                            onChange={(e) => {
                              if (e.target.value) handleListSelectChange(selectedLayer.id, e.target.value);
                            }}
                            className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-2 text-xs outline-none cursor-pointer text-slate-300 max-w-[130px]"
                            style={{ 
                              fontFamily: `"${selectedLayer.fontFamily}", sans-serif`,
                              fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                              fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                            }}
                            title="Select from options"
                          >
                            <option value="" className="bg-slate-900 text-slate-400 font-sans">Options ▼</option>
                            {selectedLayer.options?.map((opt, i) => {
                              const optLabel = selectedLayer.optionLabels?.[i];
                              return (
                                <option key={i} value={opt} className="bg-slate-900 text-white" style={{ fontFamily: `"${selectedLayer.fontFamily}", sans-serif` }}>
                                  {opt} {selectedLayer.hasOptionLabel && optLabel ? `(${optLabel})` : ""}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                        {selectedLayer.hasOptionLabel && (
                          <div className="text-[11px] text-slate-400 flex items-center justify-between px-0.5">
                            <span>Type freely or pick from options</span>
                            <span className="text-purple-300 font-mono text-[10px]">
                              Label: {layers.find(l => l.linkedListId === selectedLayer.id)?.text || "—"}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <textarea
                          value={selectedLayer.text}
                          onChange={(e) => updateLayer(selectedLayer.id, { text: e.target.value })}
                          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-blue-500 resize-none h-20"
                          style={{ 
                            fontFamily: `"${selectedLayer.fontFamily}", sans-serif`,
                            fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                            fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                          }}
                        />
                        {selectedLayer.hasSuffixList && (
                          <div className="flex items-center justify-between gap-2 bg-slate-900/80 p-2 rounded-lg border border-amber-500/30">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[11px] font-semibold text-amber-300 shrink-0 font-sans">Active Suffix:</span>
                              <select
                                value={selectedLayer.selectedSuffix || ""}
                                onChange={(e) => updateLayer(selectedLayer.id, { selectedSuffix: e.target.value })}
                                className="bg-slate-800 border border-amber-600/50 rounded px-2 py-1 text-xs text-white outline-none cursor-pointer max-w-[120px]"
                                style={{ 
                                  fontFamily: `"${selectedLayer.suffixFontFamily || selectedLayer.fontFamily}", sans-serif`,
                                  fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                                  fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                                }}
                              >
                                <option value="" className="bg-slate-900 text-slate-400 font-sans">(No suffix)</option>
                                {selectedLayer.suffixList?.map((suf, i) => (
                                  <option 
                                    key={i} 
                                    value={suf}
                                    className="bg-slate-900 text-white"
                                    style={{ fontFamily: `"${selectedLayer.suffixFontFamily || selectedLayer.fontFamily}", sans-serif` }}
                                  >
                                    {suf}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div 
                              className="text-xs text-amber-200 bg-slate-800/90 px-2 py-1 rounded truncate border border-slate-700/40" 
                              title="Full text preview"
                              style={{ 
                                fontFamily: `"${selectedLayer.fontFamily}", sans-serif`,
                                fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                                fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                              }}
                            >
                              <span>{selectedLayer.text}</span>
                              {selectedLayer.selectedSuffix && (
                                <span 
                                  className="text-amber-300"
                                  style={{ fontFamily: `"${selectedLayer.suffixFontFamily || selectedLayer.fontFamily}", sans-serif` }}
                                >
                                  {selectedLayer.selectedSuffix}
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  {selectedLayer.type === 'list' && !projects.find(p => p.id === currentProjectId)?.isLocked && (
                    <div className="space-y-3 bg-slate-900/30 p-3 rounded-xl border border-slate-800/50">
                      {/* Option Label Toggle */}
                      <div className="flex items-center justify-between bg-slate-800/80 p-2.5 rounded-lg border border-slate-700/60">
                        <div className="flex items-center gap-2">
                          <Tag size={15} className={selectedLayer.hasOptionLabel ? "text-purple-400" : "text-slate-400"} />
                          <div>
                            <div className="text-xs font-semibold text-slate-200">Option Labels & Placeholder</div>
                            <div className="text-[10px] text-slate-400">Add label for each option & show separate placeholder on image</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleListOptionLabel(selectedLayer.id)}
                          className={cn(
                            "relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none",
                            selectedLayer.hasOptionLabel ? "bg-purple-600" : "bg-slate-700"
                          )}
                          title={selectedLayer.hasOptionLabel ? "Disable option labels" : "Enable option labels"}
                        >
                          <span
                            className={cn(
                              "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                              selectedLayer.hasOptionLabel ? "translate-x-5" : "translate-x-0"
                            )}
                          />
                        </button>
                      </div>

                      {/* Jump to Label Placeholder if enabled */}
                      {selectedLayer.hasOptionLabel && (
                        <div className="flex items-center justify-between text-xs bg-purple-950/30 border border-purple-800/40 px-2.5 py-1.5 rounded-lg">
                          <span className="text-[11px] text-purple-300 flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            Label placeholder is active on image
                          </span>
                          {(() => {
                            const linked = layers.find(l => l.linkedListId === selectedLayer.id);
                            if (!linked) return null;
                            return (
                              <button
                                type="button"
                                onClick={() => setSelectedLayerId(linked.id)}
                                className="text-[10px] text-purple-200 hover:text-white bg-purple-700/50 hover:bg-purple-600 px-2 py-0.5 rounded transition-all font-medium flex items-center gap-1 border border-purple-600/40"
                              >
                                <Move size={11} /> Move / Style Label
                              </button>
                            );
                          })()}
                        </div>
                      )}

                      {/* Dropdown Options List Editor */}
                      {(() => {
                        const linkedLabel = layers.find(l => l.linkedListId === selectedLayer.id);
                        const labelFont = linkedLabel?.fontFamily || selectedLayer.fontFamily;

                        return (
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="text-xs text-slate-400 font-semibold">
                                Dropdown Options {selectedLayer.hasOptionLabel && <span className="text-purple-400 font-normal">& Labels</span>}
                              </label>
                              <span className="text-[10px] text-slate-500">
                                {selectedLayer.options?.length || 0} items
                              </span>
                            </div>

                            {/* Font Selectors for Option Value & Option Label */}
                            <div className="grid grid-cols-2 gap-2 p-2 mb-2.5 bg-slate-900/60 rounded-lg border border-slate-800">
                              <div>
                                <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1 truncate">
                                  Value Font
                                </label>
                                <select
                                  value={selectedLayer.fontFamily}
                                  onChange={(e) => updateLayer(selectedLayer.id, { fontFamily: e.target.value })}
                                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs text-white outline-none cursor-pointer"
                                  style={{ fontFamily: `"${selectedLayer.fontFamily}", sans-serif` }}
                                  title="Font for Option Values"
                                >
                                  <option value="sans-serif" className="bg-slate-900 text-white font-sans">System Sans</option>
                                  {fonts.map((f, idx) => (
                                    <option key={idx} value={f.name} className="bg-slate-900 text-white" style={{ fontFamily: `"${f.name}", sans-serif` }}>
                                      {formatFontDisplayName(f.name)}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label className="text-[10px] uppercase font-bold text-purple-300 block mb-1 truncate">
                                  {selectedLayer.hasOptionLabel ? "Label Font" : "Label Font (Disabled)"}
                                </label>
                                {selectedLayer.hasOptionLabel ? (
                                  <select
                                    value={labelFont}
                                    onChange={(e) => {
                                      const newFont = e.target.value;
                                      if (linkedLabel) {
                                        updateLayer(linkedLabel.id, { fontFamily: newFont });
                                      }
                                    }}
                                    className="w-full bg-slate-800 border border-purple-800/60 rounded px-2 py-1 text-xs text-purple-200 outline-none cursor-pointer"
                                    style={{ fontFamily: `"${labelFont}", sans-serif` }}
                                    title="Font for Option Labels"
                                  >
                                    <option value="sans-serif" className="bg-slate-900 text-white font-sans">System Sans</option>
                                    {fonts.map((f, idx) => (
                                      <option key={idx} value={f.name} className="bg-slate-900 text-white" style={{ fontFamily: `"${f.name}", sans-serif` }}>
                                        {formatFontDisplayName(f.name)}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <div className="text-[10px] text-slate-500 py-1 italic">
                                    Enable labels above
                                  </div>
                                )}
                              </div>
                            </div>

                            {selectedLayer.hasOptionLabel && (
                              <div className="grid grid-cols-[1fr_1fr_28px] gap-2 px-1 mb-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                <span>Option Value</span>
                                <span>Option Label</span>
                                <span />
                              </div>
                            )}

                            <div className="space-y-2 max-h-48 overflow-y-auto pr-1 custom-scrollbar">
                              {selectedLayer.options?.map((opt, i) => (
                                <div key={i} className={cn("gap-2 items-center", selectedLayer.hasOptionLabel ? "grid grid-cols-[1fr_1fr_28px]" : "flex")}>
                                  <input 
                                    type="text" 
                                    value={opt}
                                    placeholder="Value (e.g. 10)"
                                    onChange={(e) => updateListOption(selectedLayer.id, i, 'value', e.target.value)}
                                    className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 w-full"
                                    style={{ 
                                      fontFamily: `"${selectedLayer.fontFamily}", sans-serif`,
                                      fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                                      fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                                    }}
                                  />
                                  {selectedLayer.hasOptionLabel && (
                                    <input 
                                      type="text" 
                                      value={selectedLayer.optionLabels?.[i] ?? ""}
                                      placeholder="Label (e.g. Ten)"
                                      onChange={(e) => updateListOption(selectedLayer.id, i, 'label', e.target.value)}
                                      className="bg-slate-800 border border-purple-900/60 focus:border-purple-500 rounded-lg px-2.5 py-1.5 text-xs outline-none w-full text-purple-200"
                                      style={{ 
                                        fontFamily: `"${labelFont}", sans-serif`,
                                        fontWeight: linkedLabel?.isBold ? 'bold' : 'normal',
                                        fontStyle: linkedLabel?.isItalic ? 'italic' : 'normal'
                                      }}
                                    />
                                  )}
                                  <button 
                                    type="button"
                                    onClick={() => removeOptionFromList(selectedLayer.id, i)}
                                    className="p-1 text-slate-500 hover:text-red-400 transition-colors shrink-0 flex items-center justify-center"
                                    title="Delete Option"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              ))}
                            </div>

                            <button 
                              type="button"
                              onClick={() => addOptionToList(selectedLayer.id)}
                              className="w-full py-1.5 border border-dashed border-slate-700 rounded-lg text-[10px] uppercase tracking-wider font-bold text-slate-500 hover:text-slate-300 hover:border-slate-500 transition-all flex items-center justify-center gap-1 mt-2"
                            >
                              <Plus size={12} /> Add New Item
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* Number Layer Option Label Section */}
                  {selectedLayer.type === 'number' && !projects.find(p => p.id === currentProjectId)?.isLocked && (() => {
                    const linkedLabel = layers.find(l => l.linkedNumberId === selectedLayer.id);
                    const mode = selectedLayer.numberFontMode || 'fm';
                    const labelSuffix = selectedLayer.numberLabelSuffix || '';
                    const convertedVal = convertNumberToSinhala(selectedLayer.text, mode, labelSuffix);
                    const unicodeLabelVal = numberToSinhalaWords(selectedLayer.text, labelSuffix);

                    return (
                      <div className="space-y-3 bg-slate-900/30 p-3 rounded-xl border border-slate-800/50">
                        {/* Option Label Toggle */}
                        <div className="flex items-center justify-between bg-slate-800/80 p-2.5 rounded-lg border border-slate-700/60">
                          <div className="flex items-center gap-2">
                            <Tag size={15} className={selectedLayer.hasNumberLabel ? "text-emerald-400" : "text-slate-400"} />
                            <div>
                              <div className="text-xs font-semibold text-slate-200">Option Label (Sinhala Words)</div>
                              <div className="text-[10px] text-slate-400">Creates another field on the image typing Sinhala words automatically</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleNumberOptionLabel(selectedLayer.id)}
                            className={cn(
                              "relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none",
                              selectedLayer.hasNumberLabel ? "bg-emerald-600" : "bg-slate-700"
                            )}
                            title={selectedLayer.hasNumberLabel ? "Disable option label" : "Enable option label"}
                          >
                            <span
                              className={cn(
                                "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                                selectedLayer.hasNumberLabel ? "translate-x-5" : "translate-x-0"
                              )}
                            />
                          </button>
                        </div>

                        {/* If Option Label is Enabled */}
                        {selectedLayer.hasNumberLabel && linkedLabel && (
                          <div className="space-y-2.5 bg-emerald-950/20 border border-emerald-800/40 p-2.5 rounded-lg">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-[11px] text-emerald-300 flex items-center gap-1.5 font-medium">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                Linked Label Active on Image
                              </span>
                              <button
                                type="button"
                                onClick={() => setSelectedLayerId(linkedLabel.id)}
                                className="text-emerald-400 hover:text-emerald-300 text-[11px] underline font-medium"
                              >
                                Edit Label Layer →
                              </button>
                            </div>

                            {/* Label Font Picker */}
                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-emerald-400 block">
                                Label Font Family ({mode === 'fm' ? 'FM Font Recommended' : 'Unicode Recommended'})
                              </label>
                              <select
                                value={linkedLabel.fontFamily}
                                onChange={(e) => {
                                  const newFont = e.target.value;
                                  const isUni = isUnicodeFont(newFont);
                                  const newMode = isUni ? 'unicode' : 'fm';
                                  updateLayer(linkedLabel.id, { fontFamily: newFont, numberFontMode: newMode });
                                  updateLayer(selectedLayer.id, { 
                                    numberFontMode: newMode,
                                    numberSuffix: newMode === 'unicode' ? '/=' : selectedLayer.numberSuffix 
                                  });
                                }}
                                className="w-full bg-slate-800 border border-emerald-800/60 rounded px-2 py-1 text-xs text-emerald-200 outline-none cursor-pointer"
                                style={{ fontFamily: `"${linkedLabel.fontFamily}", sans-serif` }}
                              >
                                <option value="sans-serif" className="bg-slate-900 text-white font-sans">System Sans (Unicode)</option>
                                {fonts.map((f, idx) => (
                                  <option key={idx} value={f.name} className="bg-slate-900 text-white" style={{ fontFamily: `"${f.name}", sans-serif` }}>
                                    {formatFontDisplayName(f.name)}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {/* Word Ending Option */}
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <label className="text-[10px] uppercase font-bold text-emerald-400">
                                Word Ending
                              </label>
                              <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded border border-emerald-800/60 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => handleNumberLabelSuffixChange(selectedLayer.id, '')}
                                  className={cn(
                                    "px-2.5 py-0.5 rounded font-medium transition-colors",
                                    !labelSuffix ? "bg-emerald-600 text-white font-bold" : "text-slate-400 hover:text-white"
                                  )}
                                  title="Standard ending (e.g. 5000 → පන්දහස)"
                                >
                                  පන්දහස
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleNumberLabelSuffixChange(selectedLayer.id, 'ක')}
                                  className={cn(
                                    "px-2.5 py-0.5 rounded font-medium transition-colors",
                                    labelSuffix === 'ක' ? "bg-emerald-600 text-white font-bold" : "text-slate-400 hover:text-white"
                                  )}
                                  title="Adds 'ක' at the end (e.g. 5000 → පන්දහසක)"
                                >
                                  පන්දහසක
                                </button>
                              </div>
                            </div>

                            {/* Live Value Preview */}
                            <div className="text-[11px] text-slate-400 flex items-center justify-between pt-1 border-t border-emerald-900/40">
                              <span>Output on Canvas:</span>
                              <div className="text-right">
                                <div 
                                  className="text-white font-medium"
                                  style={{ fontFamily: `"${linkedLabel.fontFamily}", sans-serif` }}
                                >
                                  {convertedVal}
                                </div>
                                {mode === 'fm' && unicodeLabelVal && (
                                  <div className="text-[10px] text-slate-400 font-sans">
                                    {unicodeLabelVal}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Pre-entered Prices Management Section for Price Layer */}
                  {selectedLayer.type === 'number' && !projects.find(p => p.id === currentProjectId)?.isLocked && (
                    <div className="space-y-3 bg-slate-900/30 p-3 rounded-xl border border-slate-800/50">
                      <div className="flex items-center justify-between bg-slate-800/80 p-2.5 rounded-lg border border-slate-700/60">
                        <div className="flex items-center gap-2">
                          <ListOrdered size={15} className="text-emerald-400" />
                          <div>
                            <div className="text-xs font-semibold text-slate-200">Pre-entered Prices</div>
                            <div className="text-[10px] text-slate-400">Configure prices available in the dropdown selector</div>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-800/50 px-2 py-0.5 rounded">
                          {(selectedLayer.options || ["500", "1000", "1500", "2000", "2500", "5000", "10000"]).length} presets
                        </span>
                      </div>

                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {(selectedLayer.options && selectedLayer.options.length > 0
                          ? selectedLayer.options
                          : ["500", "1000", "1500", "2000", "2500", "5000", "10000"]
                        ).map((priceOpt, idx) => (
                          <div key={idx} className="flex items-center gap-2 bg-slate-800/40 p-1.5 rounded-lg border border-slate-700/40">
                            <span className="text-[10px] text-slate-500 font-mono w-5 text-center shrink-0">#{idx + 1}</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              pattern="[0-9]*"
                              value={priceOpt}
                              onChange={(e) => updatePriceOption(selectedLayer.id, idx, e.target.value)}
                              placeholder="Price..."
                              className="flex-1 bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs text-white font-mono outline-none focus:border-emerald-500"
                            />
                            <button
                              type="button"
                              onClick={() => handleNumberInputChange(selectedLayer.id, priceOpt)}
                              className={cn(
                                "px-2 py-1 rounded text-[10px] font-medium transition-all shrink-0",
                                selectedLayer.text === priceOpt
                                  ? "bg-emerald-600 text-white font-bold"
                                  : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                              )}
                              title="Set as current price"
                            >
                              {selectedLayer.text === priceOpt ? "Active" : "Apply"}
                            </button>
                            <button
                              type="button"
                              onClick={() => removePriceOption(selectedLayer.id, idx)}
                              className="p-1 text-slate-500 hover:text-red-400 rounded transition-colors shrink-0"
                              title="Delete preset"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}

                        <button
                          type="button"
                          onClick={() => addPriceOption(selectedLayer.id)}
                          className="w-full py-1.5 border border-dashed border-slate-700 rounded-lg text-[10px] uppercase tracking-wider font-bold text-slate-500 hover:text-slate-300 hover:border-slate-500 transition-all flex items-center justify-center gap-1 mt-2"
                        >
                          <Plus size={12} /> Add Price Preset
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Suffix List Section for Text Layers */}
                  {(selectedLayer.type === 'text' || !selectedLayer.type) && !selectedLayer.isListLabel && !projects.find(p => p.id === currentProjectId)?.isLocked && (
                    <div className="space-y-3 bg-slate-900/30 p-3 rounded-xl border border-slate-800/50">
                      {/* Suffix Toggle Header */}
                      <div className="flex items-center justify-between bg-slate-800/80 p-2.5 rounded-lg border border-slate-700/60">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-md bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 font-mono text-xs font-bold">
                            +S
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-slate-200">Suffix List</div>
                            <div className="text-[10px] text-slate-400">Append selected suffix after text on the same line</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSuffixList(selectedLayer.id)}
                          className={cn(
                            "relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none",
                            selectedLayer.hasSuffixList ? "bg-amber-600" : "bg-slate-700"
                          )}
                          title={selectedLayer.hasSuffixList ? "Disable suffix list" : "Enable suffix list"}
                        >
                          <span
                            className={cn(
                              "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                              selectedLayer.hasSuffixList ? "translate-x-5" : "translate-x-0"
                            )}
                          />
                        </button>
                      </div>

                      {/* Suffix Configuration if Enabled */}
                      {selectedLayer.hasSuffixList && (
                        <div className="space-y-3 pt-1">
                          {/* Active Suffix Picker & Quick Chips */}
                          <div className="bg-slate-800/50 p-2.5 rounded-lg border border-slate-700/40 space-y-2">
                            <div className="flex items-center justify-between">
                              <label className="text-[11px] font-semibold text-slate-300 font-sans">Active Suffix on Image</label>
                              <span 
                                className="text-xs text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/40"
                                style={{
                                  fontFamily: `"${selectedLayer.fontFamily}", sans-serif`,
                                  fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                                  fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                                }}
                              >
                                <span>{selectedLayer.text}</span>
                                {selectedLayer.selectedSuffix && (
                                  <span style={{ fontFamily: `"${selectedLayer.suffixFontFamily || selectedLayer.fontFamily}", sans-serif` }}>
                                    {selectedLayer.selectedSuffix}
                                  </span>
                                )}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => updateLayer(selectedLayer.id, { selectedSuffix: "" })}
                                className={cn(
                                  "px-2 py-1 rounded text-xs transition-all border font-sans",
                                  !selectedLayer.selectedSuffix
                                    ? "bg-amber-600 text-white border-amber-500 shadow-sm font-bold"
                                    : "bg-slate-800 text-slate-400 border-slate-700 hover:border-slate-600 hover:text-slate-200"
                                )}
                              >
                                (None)
                              </button>
                              {selectedLayer.suffixList?.map((suf, i) => (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() => updateLayer(selectedLayer.id, { selectedSuffix: suf })}
                                  className={cn(
                                    "px-2.5 py-1 rounded text-xs transition-all border",
                                    selectedLayer.selectedSuffix === suf
                                      ? "bg-amber-600 text-white border-amber-500 shadow-sm font-bold"
                                      : "bg-slate-800 text-slate-300 border-slate-700 hover:border-amber-600/50 hover:text-amber-300"
                                  )}
                                  style={{
                                    fontFamily: `"${selectedLayer.suffixFontFamily || selectedLayer.fontFamily}", sans-serif`,
                                    fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                                    fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                                  }}
                                >
                                  {suf}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Suffix Items List Editor */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <label className="text-xs text-slate-400 font-semibold font-sans">
                                Suffix Options ({selectedLayer.suffixList?.length || 0})
                              </label>
                              <button
                                type="button"
                                onClick={() => addSuffixOption(selectedLayer.id)}
                                className="text-[10px] text-amber-400 hover:text-amber-300 flex items-center gap-1 font-semibold"
                              >
                                <Plus size={11} /> Add Suffix
                              </button>
                            </div>

                            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
                              {selectedLayer.suffixList?.map((suf, i) => {
                                const isSelected = selectedLayer.selectedSuffix === suf;
                                return (
                                  <div key={i} className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => updateLayer(selectedLayer.id, { selectedSuffix: suf })}
                                      className={cn(
                                        "w-5 h-5 rounded-full flex items-center justify-center text-[10px] shrink-0 border transition-all",
                                        isSelected
                                          ? "bg-amber-600 border-amber-500 text-white"
                                          : "border-slate-700 text-slate-500 hover:border-slate-500"
                                      )}
                                      title={isSelected ? "Currently selected" : "Click to select this suffix"}
                                    >
                                      ✓
                                    </button>
                                    <input
                                      type="text"
                                      value={suf}
                                      onChange={(e) => updateSuffixOption(selectedLayer.id, i, e.target.value)}
                                      className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1 text-xs outline-none focus:border-amber-500 w-full text-white"
                                      style={{
                                        fontFamily: `"${selectedLayer.suffixFontFamily || selectedLayer.fontFamily}", sans-serif`,
                                        fontWeight: selectedLayer.isBold ? 'bold' : 'normal',
                                        fontStyle: selectedLayer.isItalic ? 'italic' : 'normal'
                                      }}
                                      placeholder="e.g. /-"
                                    />
                                    {selectedLayer.showSuffixLine && (
                                      <button
                                        type="button"
                                        onClick={() => updateLayer(selectedLayer.id, { selectedSuffix: suf })}
                                        className={cn(
                                          "text-[10px] px-1.5 py-0.5 rounded border shrink-0 font-mono transition-colors",
                                          isSelected
                                            ? "bg-sky-500/20 text-sky-300 border-sky-500/50 font-bold"
                                            : "bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200"
                                        )}
                                        title={`Line coordinates: (${Math.round(getSuffixLineConfig(selectedLayer, suf, i).x1)}%, ${Math.round(getSuffixLineConfig(selectedLayer, suf, i).y1)}%)`}
                                      >
                                        Line
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => removeSuffixOption(selectedLayer.id, i)}
                                      className="p-1 text-slate-500 hover:text-red-400 transition-colors shrink-0"
                                      title="Delete suffix"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Suffix Appearance (Gap, Font Size, Color) */}
                          <div className="pt-2 border-t border-slate-800/80 space-y-2">
                            <div className="flex items-center justify-between text-xs">
                              <label className="text-[11px] font-semibold text-slate-400">Suffix Spacing (Gap)</label>
                              <span className="text-[11px] font-mono text-amber-300">{selectedLayer.suffixGap ?? 4}px</span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="40"
                              value={selectedLayer.suffixGap ?? 4}
                              onChange={(e) => updateLayer(selectedLayer.id, { suffixGap: parseInt(e.target.value) || 0 })}
                              className="w-full accent-amber-500"
                            />

                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <div>
                                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Suffix Font Size</label>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min="8"
                                    max="300"
                                    value={selectedLayer.suffixFontSize || selectedLayer.fontSize}
                                    onChange={(e) => updateLayer(selectedLayer.id, { suffixFontSize: parseInt(e.target.value) || selectedLayer.fontSize })}
                                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs outline-none focus:border-amber-500"
                                  />
                                  {selectedLayer.suffixFontSize && selectedLayer.suffixFontSize !== selectedLayer.fontSize && (
                                    <button
                                      type="button"
                                      onClick={() => updateLayer(selectedLayer.id, { suffixFontSize: undefined })}
                                      className="text-[10px] text-slate-500 hover:text-slate-300 shrink-0"
                                      title="Reset to main font size"
                                    >
                                      Reset
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div>
                                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Suffix Color</label>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="color"
                                    value={selectedLayer.suffixColor || selectedLayer.color}
                                    onChange={(e) => updateLayer(selectedLayer.id, { suffixColor: e.target.value })}
                                    className="w-7 h-7 rounded border border-slate-700 bg-transparent cursor-pointer shrink-0"
                                  />
                                  <span className="text-[10px] font-mono text-slate-400 truncate">{selectedLayer.suffixColor || selectedLayer.color}</span>
                                  {selectedLayer.suffixColor && selectedLayer.suffixColor !== selectedLayer.color && (
                                    <button
                                      type="button"
                                      onClick={() => updateLayer(selectedLayer.id, { suffixColor: undefined })}
                                      className="text-[10px] text-slate-500 hover:text-slate-300 shrink-0"
                                      title="Reset to main text color"
                                    >
                                      Reset
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="pt-1">
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[10px] uppercase font-bold text-slate-500 block">Suffix Font Override</label>
                                {selectedLayer.suffixFontFamily && selectedLayer.suffixFontFamily !== selectedLayer.fontFamily && (
                                  <button
                                    type="button"
                                    onClick={() => updateLayer(selectedLayer.id, { suffixFontFamily: undefined })}
                                    className="text-[10px] text-slate-500 hover:text-slate-300"
                                    title="Reset to inherit layer font"
                                  >
                                    Reset to Layer Font ({selectedLayer.fontFamily})
                                  </button>
                                )}
                              </div>
                              <select
                                value={selectedLayer.suffixFontFamily || ""}
                                onChange={(e) => updateLayer(selectedLayer.id, { suffixFontFamily: e.target.value || undefined })}
                                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200 outline-none focus:border-amber-500 cursor-pointer"
                                style={{ fontFamily: `"${selectedLayer.suffixFontFamily || selectedLayer.fontFamily}", sans-serif` }}
                              >
                                <option value="" className="bg-slate-900 text-slate-400 font-sans">
                                  Default: Inherit from layer ({selectedLayer.fontFamily})
                                </option>
                                <option value="sans-serif" className="bg-slate-900 text-white font-sans">System Sans</option>
                                {fonts.map((f, i) => (
                                  <option 
                                    key={i} 
                                    value={f.name}
                                    className="bg-slate-900 text-white"
                                    style={{ fontFamily: `"${f.name}", sans-serif` }}
                                  >
                                    {f.name}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {/* Show Line Toggle & Per-Option Position Editor */}
                            <div className="pt-2 border-t border-slate-800/80 space-y-2.5">
                              <div className="flex items-center justify-between bg-slate-800/80 p-2.5 rounded-lg border border-slate-700/60">
                                <div className="flex items-center gap-2">
                                  <div className="w-6 h-6 rounded-md bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
                                    <Minus size={14} className="stroke-[2.5]" />
                                  </div>
                                  <div>
                                    <div className="text-xs font-semibold text-slate-200">Show Line</div>
                                    <div className="text-[10px] text-slate-400">Draw line at custom location for each suffix option</div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => updateLayer(selectedLayer.id, { showSuffixLine: !selectedLayer.showSuffixLine })}
                                  className={cn(
                                    "relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none",
                                    selectedLayer.showSuffixLine ? "bg-sky-600" : "bg-slate-700"
                                  )}
                                  title={selectedLayer.showSuffixLine ? "Disable line" : "Enable line"}
                                >
                                  <span
                                    className={cn(
                                      "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                                      selectedLayer.showSuffixLine ? "translate-x-5" : "translate-x-0"
                                    )}
                                  />
                                </button>
                              </div>

                              {selectedLayer.showSuffixLine && (
                                <div className="bg-slate-800/60 p-3 rounded-xl border border-sky-500/30 space-y-3">
                                  {/* Suffix Option Selector for Line Position */}
                                  <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                      <label className="text-[11px] font-semibold text-slate-300">
                                        Suffix Option ({selectedLayer.suffixList?.length || 0})
                                      </label>
                                      <span className="text-[10px] text-sky-400 font-medium">
                                        Location defined per option
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {selectedLayer.suffixList?.map((suf, i) => {
                                        const isSelected = selectedLayer.selectedSuffix === suf;
                                        const cfg = getSuffixLineConfig(selectedLayer, suf, i);
                                        return (
                                          <button
                                            key={i}
                                            type="button"
                                            onClick={() => updateLayer(selectedLayer.id, { selectedSuffix: suf })}
                                            className={cn(
                                              "px-2.5 py-1 rounded text-xs transition-all border flex items-center gap-1.5",
                                              isSelected
                                                ? "bg-sky-600 text-white border-sky-400 shadow-sm font-bold ring-1 ring-sky-400/40"
                                                : "bg-slate-800 text-slate-300 border-slate-700 hover:border-sky-500/50 hover:text-sky-300"
                                            )}
                                            style={{ fontFamily: `"${selectedLayer.suffixFontFamily || selectedLayer.fontFamily}", sans-serif` }}
                                            title={`Configure line location for "${suf}"`}
                                          >
                                            <span>{suf}</span>
                                            <span className="text-[9px] font-mono opacity-75">
                                              ({Math.round(cfg.x1)}%,{Math.round(cfg.y1)}%)
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>

                                  {/* Line Coordinates Editor */}
                                  {selectedLayer.selectedSuffix ? (() => {
                                    const suf = selectedLayer.selectedSuffix;
                                    const cfg = getSuffixLineConfig(selectedLayer, suf, selectedLayer.suffixList?.indexOf(suf));

                                    return (
                                      <div className="space-y-2.5 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                                        <div className="flex items-center justify-between text-xs">
                                          <span className="font-semibold text-sky-300 flex items-center gap-1.5">
                                            <span>Line position for:</span>
                                            <span className="px-1.5 py-0.5 bg-sky-950 border border-sky-800 rounded font-bold" style={{ fontFamily: `"${selectedLayer.suffixFontFamily || selectedLayer.fontFamily}", sans-serif` }}>
                                              {suf}
                                            </span>
                                          </span>
                                          <span className="text-[10px] text-slate-400 font-mono">
                                            ({cfg.x1}%, {cfg.y1}%) → ({cfg.x2}%, {cfg.y2}%)
                                          </span>
                                        </div>

                                        {/* Start Point X1, Y1 */}
                                        <div className="grid grid-cols-2 gap-2">
                                          <div>
                                            <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                                              <span>Start X1</span>
                                              <span className="font-mono text-sky-300">{cfg.x1}%</span>
                                            </div>
                                            <input
                                              type="range"
                                              min="0"
                                              max="100"
                                              step="0.5"
                                              value={cfg.x1}
                                              onChange={(e) => updateSuffixLineConfig(selectedLayer.id, suf, { x1: parseFloat(e.target.value) || 0 })}
                                              className="w-full accent-sky-500 h-1.5 bg-slate-700 rounded-lg cursor-pointer"
                                            />
                                          </div>
                                          <div>
                                            <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                                              <span>Start Y1</span>
                                              <span className="font-mono text-sky-300">{cfg.y1}%</span>
                                            </div>
                                            <input
                                              type="range"
                                              min="0"
                                              max="100"
                                              step="0.5"
                                              value={cfg.y1}
                                              onChange={(e) => updateSuffixLineConfig(selectedLayer.id, suf, { y1: parseFloat(e.target.value) || 0 })}
                                              className="w-full accent-sky-500 h-1.5 bg-slate-700 rounded-lg cursor-pointer"
                                            />
                                          </div>
                                        </div>

                                        {/* End Point X2, Y2 */}
                                        <div className="grid grid-cols-2 gap-2">
                                          <div>
                                            <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                                              <span>End X2</span>
                                              <span className="font-mono text-sky-300">{cfg.x2}%</span>
                                            </div>
                                            <input
                                              type="range"
                                              min="0"
                                              max="100"
                                              step="0.5"
                                              value={cfg.x2}
                                              onChange={(e) => updateSuffixLineConfig(selectedLayer.id, suf, { x2: parseFloat(e.target.value) || 0 })}
                                              className="w-full accent-sky-500 h-1.5 bg-slate-700 rounded-lg cursor-pointer"
                                            />
                                          </div>
                                          <div>
                                            <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                                              <span>End Y2</span>
                                              <span className="font-mono text-sky-300">{cfg.y2}%</span>
                                            </div>
                                            <input
                                              type="range"
                                              min="0"
                                              max="100"
                                              step="0.5"
                                              value={cfg.y2}
                                              onChange={(e) => updateSuffixLineConfig(selectedLayer.id, suf, { y2: parseFloat(e.target.value) || 0 })}
                                              className="w-full accent-sky-500 h-1.5 bg-slate-700 rounded-lg cursor-pointer"
                                            />
                                          </div>
                                        </div>

                                        {/* Quick Positioning Helpers */}
                                        <div className="pt-1 flex flex-wrap gap-1.5 text-[10px]">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              updateSuffixLineConfig(selectedLayer.id, suf, { y2: cfg.y1 });
                                            }}
                                            className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-2 py-1 rounded border border-slate-700"
                                            title="Make line perfectly horizontal"
                                          >
                                            Horizontal (Level)
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              updateSuffixLineConfig(selectedLayer.id, suf, {
                                                x1: Math.round(Math.max(2, selectedLayer.x - 2)),
                                                y1: Math.round(Math.max(2, selectedLayer.y + 4)),
                                                x2: Math.round(Math.min(98, selectedLayer.x + 18)),
                                                y2: Math.round(Math.max(2, selectedLayer.y + 4)),
                                              });
                                            }}
                                            className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-2 py-1 rounded border border-slate-700"
                                            title="Position line near the text layer"
                                          >
                                            Place near Text
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const newLines: Record<string, SuffixLineConfig> = { ...(selectedLayer.suffixLines || {}) };
                                              selectedLayer.suffixList?.forEach(s => {
                                                newLines[s] = { ...cfg };
                                              });
                                              updateLayer(selectedLayer.id, { suffixLines: newLines });
                                              setNotification({ message: "Copied line position to all suffix options", type: 'success' });
                                            }}
                                            className="bg-slate-800 hover:bg-slate-700 text-sky-400 px-2 py-1 rounded border border-slate-700 ml-auto"
                                            title="Copy this line position to all suffix options"
                                          >
                                            Copy to All
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })() : (
                                    <div className="text-xs text-amber-400 bg-amber-950/40 p-2 rounded border border-amber-800/40">
                                      Please select a suffix option above to configure its line location.
                                    </div>
                                  )}

                                  {/* Line Styling (Color & Width) */}
                                  <div className="pt-2 border-t border-slate-700/60 grid grid-cols-2 gap-2">
                                    <div>
                                      <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Line Thickness</label>
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="range"
                                          min="1"
                                          max="20"
                                          value={selectedLayer.suffixLineWidth || 3}
                                          onChange={(e) => updateLayer(selectedLayer.id, { suffixLineWidth: parseInt(e.target.value) || 1 })}
                                          className="w-full accent-sky-500 h-1.5 bg-slate-700 rounded-lg cursor-pointer"
                                        />
                                        <span className="text-xs font-mono text-sky-300 shrink-0 w-8 text-right">
                                          {selectedLayer.suffixLineWidth || 3}px
                                        </span>
                                      </div>
                                    </div>
                                    <div>
                                      <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Line Color</label>
                                      <div className="flex items-center gap-1.5">
                                        <input
                                          type="color"
                                          value={selectedLayer.suffixLineColor || selectedLayer.color}
                                          onChange={(e) => updateLayer(selectedLayer.id, { suffixLineColor: e.target.value })}
                                          className="w-7 h-7 rounded border border-slate-700 bg-transparent cursor-pointer shrink-0"
                                        />
                                        <span className="text-[10px] font-mono text-slate-300 truncate">
                                          {selectedLayer.suffixLineColor || selectedLayer.color}
                                        </span>
                                        {selectedLayer.suffixLineColor && selectedLayer.suffixLineColor !== selectedLayer.color && (
                                          <button
                                            type="button"
                                            onClick={() => updateLayer(selectedLayer.id, { suffixLineColor: undefined })}
                                            className="text-[10px] text-slate-500 hover:text-slate-300 shrink-0"
                                            title="Reset to text color"
                                          >
                                            Reset
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="text-[10px] text-slate-400 flex items-center gap-1.5 bg-slate-900/40 p-2 rounded border border-slate-800">
                                    <Move size={12} className="text-sky-400 shrink-0" />
                                    <span>Drag the line or its blue circular endpoints directly on the image to position!</span>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {selectedLayer.type === 'date' && (
                    <div className="space-y-4 bg-slate-900/30 p-3 rounded-xl border border-slate-800/50">
                      <div>
                        <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-2">
                          Show Date Parts
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { key: 'showDateYear' as const, label: 'Year', checked: selectedLayer.showDateYear !== false },
                            { key: 'showDateMonth' as const, label: 'Month', checked: selectedLayer.showDateMonth !== false },
                            { key: 'showDateDay' as const, label: 'Day', checked: selectedLayer.showDateDay !== false },
                          ].map((part) => (
                            <label
                              key={part.key}
                              className={cn(
                                "flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer select-none transition-colors",
                                part.checked
                                  ? "bg-teal-600/20 border-teal-500/60 text-teal-200"
                                  : "bg-slate-800/70 border-slate-700 text-slate-400 hover:border-slate-600"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={part.checked}
                                onChange={(e) => updateLayer(selectedLayer.id, { [part.key]: e.target.checked })}
                                className="accent-teal-500 h-3.5 w-3.5 rounded cursor-pointer"
                              />
                              <span>{part.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      {!projects.find(p => p.id === currentProjectId)?.isLocked && (
                        <div>
                          <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1.5">
                            Suffix Text (Fixed)
                          </label>
                          <input
                            type="text"
                            value={selectedLayer.dateSuffix || ""}
                            placeholder="e.g. වන දින"
                            onChange={(e) => updateLayer(selectedLayer.id, { dateSuffix: e.target.value })}
                            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm outline-none focus:ring-1 focus:ring-blue-500"
                            style={{ fontFamily: `"${selectedLayer.fontFamily}", sans-serif` }}
                          />
                          <p className="text-[10px] text-slate-500 mt-1">
                            Shown after the date using the same font &amp; style.
                          </p>
                        </div>
                      )}

                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-400">Sinhala Month</label>
                        <button
                          onClick={() => updateLayer(selectedLayer.id, { useSinhalaMonth: !selectedLayer.useSinhalaMonth })}
                          className={cn(
                            "relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                            selectedLayer.useSinhalaMonth ? "bg-teal-600" : "bg-slate-700"
                          )}
                        >
                          <span
                            className={cn(
                              "pointer-events-none block h-4 w-4 rounded-full bg-white shadow-lg ring-0 transition-transform",
                              selectedLayer.useSinhalaMonth ? "translate-x-5" : "translate-x-1"
                            )}
                          />
                        </button>
                      </div>

                      {selectedLayer.useSinhalaMonth && !projects.find(p => p.id === currentProjectId)?.isLocked && (
                        <div className="space-y-4">
                          <div>
                            <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1.5">Month Font Size</label>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min="1"
                                max="1000"
                                value={selectedLayer.sinhalaMonthFontSize || selectedLayer.fontSize}
                                onChange={(e) => updateLayer(selectedLayer.id, { sinhalaMonthFontSize: parseInt(e.target.value) || 0 })}
                                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm outline-none focus:ring-1 focus:ring-blue-500"
                              />
                              <div className="flex gap-1">
                                <button 
                                  onClick={() => updateLayer(selectedLayer.id, { sinhalaMonthFontSize: (selectedLayer.sinhalaMonthFontSize || selectedLayer.fontSize) + 1 })}
                                  className="bg-slate-800 hover:bg-slate-700 p-2 rounded-lg border border-slate-700 transition-colors"
                                >
                                  <Plus size={14} />
                                </button>
                                <button 
                                  onClick={() => updateLayer(selectedLayer.id, { sinhalaMonthFontSize: Math.max(1, (selectedLayer.sinhalaMonthFontSize || selectedLayer.fontSize) - 1) })}
                                  className="bg-slate-800 hover:bg-slate-700 p-2 rounded-lg border border-slate-700 transition-colors"
                                >
                                  <Minus size={14} />
                                </button>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center justify-between">
                            <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block">Month Names (1-12)</label>
                            <button 
                              onClick={() => {
                                updateLayer(selectedLayer.id, { 
                                  sinhalaMonths: ["ckjdß", "fmnrjdß", "ud¾;=", "wfma%,a", "uehs", "cQks", "cQ,s", "wf.daia;=", "iema;eïn¾", "Tlaf;dan¾", "fkdjeïn¾", "foieïn¾"] 
                                });
                              }}
                              className="text-[9px] text-blue-400 hover:text-blue-300 transition-colors uppercase font-bold tracking-tighter"
                            >
                              Reset to Default
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                            {selectedLayer.sinhalaMonths?.map((month, idx) => (
                              <div key={idx} className="flex flex-col gap-1">
                                <span className="text-[9px] text-slate-600 font-mono">{(idx + 1).toString().padStart(2, '0')}</span>
                                <input
                                  type="text"
                                  value={month}
                                  onChange={(e) => {
                                    const newMonths = [...(selectedLayer.sinhalaMonths || [])];
                                    newMonths[idx] = e.target.value;
                                    updateLayer(selectedLayer.id, { sinhalaMonths: newMonths });
                                  }}
                                  className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-[11px] outline-none focus:border-teal-500"
                                  style={{ fontFamily: `"${selectedLayer.fontFamily}", sans-serif` }}
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  {!projects.find(p => p.id === currentProjectId)?.isLocked && (
                    <>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs text-slate-500 block">Font Family</label>
                    </div>
                    
                    <div className="relative">
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          const dropdown = document.getElementById('font-dropdown');
                          if (dropdown) dropdown.classList.toggle('hidden');
                        }}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-left flex justify-between items-center hover:border-slate-600 transition-all outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        <span className="truncate">{selectedLayer.fontFamily}</span>
                        <Plus size={14} className="rotate-45 opacity-50" />
                      </button>
                      
                      <div 
                        id="font-dropdown"
                        className="hidden absolute z-[100] w-full mt-1 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl max-h-72 overflow-y-auto"
                      >
                        {/* Search and Tab filter */}
                        <div className="p-2 border-b border-slate-800 sticky top-0 bg-slate-900 z-10 space-y-1.5" onClick={(e) => e.stopPropagation()}>
                          <input 
                            type="text" 
                            placeholder="Search fonts (UN, Apex, Basuru...)"
                            value={fontDropdownSearch}
                            onChange={(e) => setFontDropdownSearch(e.target.value)}
                            className="w-full bg-slate-800 border border-slate-700 rounded px-2.5 py-1 text-xs text-white placeholder-slate-500 outline-none focus:border-blue-500"
                          />
                          {user?.selectedFonts && user.selectedFonts.length > 0 && (
                            <div className="flex gap-1">
                              <button
                                type="button"
                                onClick={() => setFontDropdownTab('all')}
                                className={cn(
                                  "flex-1 py-1 text-[10px] rounded font-medium transition-colors",
                                  fontDropdownTab === 'all' ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-400 hover:text-white"
                                )}
                              >
                                All ({fonts.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setFontDropdownTab('selected')}
                                className={cn(
                                  "flex-1 py-1 text-[10px] rounded font-medium transition-colors",
                                  fontDropdownTab === 'selected' ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-400 hover:text-white"
                                )}
                              >
                                My Fonts ({user.selectedFonts.length})
                              </button>
                            </div>
                          )}
                        </div>

                        {!fontDropdownSearch && (
                          <div 
                            className="px-3 py-2.5 hover:bg-blue-600/20 cursor-pointer border-b border-slate-800/50 transition-colors"
                            onClick={() => {
                              updateLayer(selectedLayer.id, { fontFamily: 'sans-serif' });
                              document.getElementById('font-dropdown')?.classList.add('hidden');
                              setFontDropdownSearch("");
                            }}
                          >
                            <span className="font-sans text-xs text-slate-400 block mb-1 uppercase tracking-tighter">System Sans</span>
                            <span className="font-sans text-base text-slate-300">The quick brown fox</span>
                          </div>
                        )}
                        {(() => {
                          const userSelected = (user?.selectedFonts && user.selectedFonts.length > 0)
                            ? Array.from(
                                new Map(
                                  (user.selectedFonts
                                    .map(name => fonts.find(f => f.name === name) || fonts.find(f => normalizeFontLookup(f.name) === normalizeFontLookup(name)))
                                    .filter(Boolean) as Font[])
                                    .map(f => [f.name, f])
                                ).values()
                              )
                            : fonts;
                          const baseFonts = (fontDropdownTab === 'selected' && userSelected.length > 0) ? userSelected : fonts;
                          const query = fontDropdownSearch.trim().toLowerCase();
                          const finalFonts = query 
                            ? fonts.filter(f => 
                                f.name.toLowerCase().includes(query) || 
                                formatFontDisplayName(f.name).toLowerCase().includes(query) ||
                                normalizeFontLookup(f.name).includes(normalizeFontLookup(query))
                              )
                            : baseFonts;

                          if (finalFonts.length === 0) {
                            return (
                              <div className="px-3 py-4 text-center text-xs text-slate-500 italic">
                                No fonts found matching "{fontDropdownSearch}"
                              </div>
                            );
                          }

                          return finalFonts.map((f, index) => {
                            const isUN = /^UN[-_\s]/i.test(f.name);
                            return (
                              <div 
                                key={`${f.name}-${index}`}
                                className="px-3 py-2.5 hover:bg-blue-600/20 cursor-pointer border-b border-slate-800/50 transition-colors group/font"
                                onClick={() => {
                                  updateLayer(selectedLayer.id, { fontFamily: f.name });
                                  document.getElementById('font-dropdown')?.classList.add('hidden');
                                  setFontDropdownSearch("");
                                }}
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {isUN && (
                                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
                                        UN
                                      </span>
                                    )}
                                    <span className="font-sans text-xs text-slate-400 block uppercase tracking-tighter truncate">
                                      {formatFontDisplayName(f.name)}
                                    </span>
                                  </div>
                                  <span className="text-[10px] text-slate-600 font-mono shrink-0">
                                    {f.rawName ? f.rawName.split('.').pop()?.toUpperCase() : 'WOFF'}
                                  </span>
                                </div>
                                <span style={{ fontFamily: `"${f.name}", sans-serif` }} className="text-lg block truncate">
                                  The quick brown fox
                                </span>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    {isFontLoading && (
                      <div className="mt-2 flex items-center gap-2 text-[10px] text-blue-400">
                        <div className="w-2 h-2 border border-blue-400 border-t-transparent rounded-full animate-spin"></div>
                        <span>Uploading font...</span>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-500 block mb-1.5">Size</label>
                      <input
                        type="number"
                        value={selectedLayer.fontSize}
                        onChange={(e) => updateLayer(selectedLayer.id, { fontSize: parseInt(e.target.value) })}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 block mb-1.5">Color</label>
                      <input
                        type="color"
                        value={selectedLayer.color}
                        onChange={(e) => updateLayer(selectedLayer.id, { color: e.target.value })}
                        className="w-full h-9 bg-slate-800 border border-slate-700 rounded-lg px-1 py-1 outline-none cursor-pointer"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-slate-500 block mb-1.5">Font Style</label>
                    <div className="flex bg-slate-800 border border-slate-700 rounded-lg p-1 gap-1">
                      <button
                        onClick={() => updateLayer(selectedLayer.id, { isBold: !selectedLayer.isBold })}
                        className={cn(
                          "flex-1 py-1.5 rounded-md flex items-center justify-center transition-all",
                          selectedLayer.isBold 
                            ? "bg-blue-600 text-white shadow-lg shadow-blue-900/20" 
                            : "text-slate-400 hover:text-slate-200 hover:bg-slate-700"
                        )}
                        title="Bold"
                      >
                        <Bold size={16} />
                      </button>
                      <button
                        onClick={() => updateLayer(selectedLayer.id, { isItalic: !selectedLayer.isItalic })}
                        className={cn(
                          "flex-1 py-1.5 rounded-md flex items-center justify-center transition-all",
                          selectedLayer.isItalic 
                            ? "bg-blue-600 text-white shadow-lg shadow-blue-900/20" 
                            : "text-slate-400 hover:text-slate-200 hover:bg-slate-700"
                        )}
                        title="Italic"
                      >
                        <Italic size={16} />
                      </button>
                      <button
                        onClick={() => updateLayer(selectedLayer.id, { isUnderline: !selectedLayer.isUnderline })}
                        className={cn(
                          "flex-1 py-1.5 rounded-md flex items-center justify-center transition-all",
                          selectedLayer.isUnderline 
                            ? "bg-blue-600 text-white shadow-lg shadow-blue-900/20" 
                            : "text-slate-400 hover:text-slate-200 hover:bg-slate-700"
                        )}
                        title="Underline"
                      >
                        <Underline size={16} />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-slate-500 block mb-1.5">Alignment</label>
                    <div className="flex bg-slate-800 border border-slate-700 rounded-lg p-1 gap-1">
                      {(['left', 'center', 'right'] as const).map((align) => (
                        <button
                          key={align}
                          onClick={() => updateLayer(selectedLayer.id, { textAlign: align })}
                          className={cn(
                            "flex-1 py-1.5 rounded-md flex items-center justify-center transition-all",
                            selectedLayer.textAlign === align 
                              ? "bg-blue-600 text-white shadow-lg shadow-blue-900/20" 
                              : "text-slate-400 hover:text-slate-200 hover:bg-slate-700"
                          )}
                        >
                          {align === 'left' && <AlignLeft size={16} />}
                          {align === 'center' && <AlignCenter size={16} />}
                          {align === 'right' && <AlignRight size={16} />}
                        </button>
                      ))}
                    </div>

                    {selectedLayer.textAlign === 'center' && (() => {
                      const hasAutoFitBox = (selectedLayer.maxWidthPercent || 0) > 0;
                      const currentCenterVal = hasAutoFitBox
                        ? (selectedLayer.centerAlignPos !== undefined ? selectedLayer.centerAlignPos : 50)
                        : selectedLayer.x;
                      const isCustom = Math.abs(currentCenterVal - 50) > 0.01;
                      return (
                        <div className="mt-2.5 bg-slate-800/60 border border-slate-700/70 rounded-lg p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[11px] text-slate-300 font-medium">
                              {hasAutoFitBox ? "Center Place (in Box)" : "Center Place (X %)"}
                            </label>
                            <div className="flex items-center gap-1.5">
                              <span
                                className={cn(
                                  "text-[10px] font-mono",
                                  isCustom ? "text-amber-300" : "text-cyan-300"
                                )}
                              >
                                {Math.round(currentCenterVal * 10) / 10}%
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateLayer(
                                    selectedLayer.id,
                                    hasAutoFitBox ? { centerAlignPos: 50 } : { x: 50 }
                                  )
                                }
                                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-700 border border-slate-700 text-[10px] text-cyan-300 transition-colors"
                                title="Reset center place to 50%"
                              >
                                Mid
                              </button>
                            </div>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="100"
                            step={hasAutoFitBox ? "0.5" : "0.25"}
                            value={Math.max(0, Math.min(100, currentCenterVal))}
                            onChange={(e) => {
                              const nextVal = parseFloat(e.target.value);
                              updateLayer(
                                selectedLayer.id,
                                hasAutoFitBox ? { centerAlignPos: nextVal } : { x: nextVal }
                              );
                            }}
                            className={cn(
                              "w-full",
                              isCustom ? "accent-amber-500" : "accent-cyan-500"
                            )}
                          />
                          <div className="flex items-center justify-between text-[9px] text-slate-500">
                            <span>{hasAutoFitBox ? "Box Left" : "Left (0%)"}</span>
                            <span>Center (50%)</span>
                            <span>{hasAutoFitBox ? "Box Right" : "Right (100%)"}</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Position & Quick Align (X / Y) */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-800/50">
                    <div className="flex items-center justify-between">
                      <label className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
                        <Crosshair size={12} className="text-rose-400" />
                        Position &amp; Arrange
                      </label>
                      <button
                        type="button"
                        onClick={() => setSnapEnabled(s => !s)}
                        className={cn(
                          "px-2 py-0.5 rounded text-[10px] font-semibold border flex items-center gap-1 transition-colors",
                          snapEnabled
                            ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                            : "bg-slate-800 border-slate-700 text-slate-400"
                        )}
                        title="Toggle magnetic snap guides while dragging"
                      >
                        <Magnet size={10} />
                        Snap {snapEnabled ? "On" : "Off"}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-500 block mb-1">X Position (%)</label>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.25"
                            value={Math.round(selectedLayer.x * 100) / 100}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              if (!isNaN(val)) updateLayer(selectedLayer.id, { x: val });
                            }}
                            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono text-white outline-none focus:border-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => updateLayer(selectedLayer.id, { x: 50 })}
                            className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-cyan-300 shrink-0"
                            title="Center Horizontally (50%)"
                          >
                            Mid
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500 block mb-1">Y Position (%)</label>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.25"
                            value={Math.round(selectedLayer.y * 100) / 100}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              if (!isNaN(val)) updateLayer(selectedLayer.id, { y: val });
                            }}
                            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono text-white outline-none focus:border-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => updateLayer(selectedLayer.id, { y: 50 })}
                            className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-cyan-300 shrink-0"
                            title="Center Vertically (50%)"
                          >
                            Mid
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Nudge Arrows */}
                    <div className="flex items-center justify-between gap-2 bg-slate-800/50 border border-slate-700/60 rounded-lg px-2 py-1.5">
                      <span className="text-[10px] text-slate-400">Nudge (0.25%)</span>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => nudgeSelectedLayers(-0.25, 0)} className="p-1 rounded bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700" title="Nudge Left"><ArrowLeft size={12} /></button>
                        <button type="button" onClick={() => nudgeSelectedLayers(0, -0.25)} className="p-1 rounded bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700" title="Nudge Up"><ArrowUp size={12} /></button>
                        <button type="button" onClick={() => nudgeSelectedLayers(0, 0.25)} className="p-1 rounded bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700" title="Nudge Down"><ArrowDown size={12} /></button>
                        <button type="button" onClick={() => nudgeSelectedLayers(0.25, 0)} className="p-1 rounded bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700" title="Nudge Right"><ArrowRight size={12} /></button>
                      </div>
                    </div>

                    {/* Match Row / Column with another layer */}
                    {layers.length > 1 && (
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) matchSelectedLayerAxis('y', e.target.value);
                          }}
                          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-200 outline-none cursor-pointer"
                          title="Put this layer on the exact same horizontal row (Y) as another layer"
                        >
                          <option value="">Same Row (Y) as...</option>
                          <option value="__canvas_center__">Canvas Center (50%)</option>
                          {layers
                            .filter(l => l.id !== selectedLayer.id)
                            .map(l => (
                              <option key={l.id} value={l.id}>
                                {l.name || "Layer"} ({Math.round(l.y * 10) / 10}%)
                              </option>
                            ))}
                        </select>
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) matchSelectedLayerAxis('x', e.target.value);
                          }}
                          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-200 outline-none cursor-pointer"
                          title="Put this layer in the exact same vertical column (X) as another layer"
                        >
                          <option value="">Same Col (X) as...</option>
                          <option value="__canvas_center__">Canvas Center (50%)</option>
                          {layers
                            .filter(l => l.id !== selectedLayer.id)
                            .map(l => (
                              <option key={l.id} value={l.id}>
                                {l.name || "Layer"} ({Math.round(l.x * 10) / 10}%)
                              </option>
                            ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {selectedLayer.type !== 'date' && selectedLayer.type !== 'number' && !selectedLayer.isNumberLabel && (
                  <div className="space-y-3 pt-2 border-t border-slate-800/50">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="text-xs text-slate-400 font-medium block">Auto-Fit Width (Long Text)</label>
                        <span className="text-[10px] text-slate-500">Shrink or wrap inside blank space</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => updateLayer(selectedLayer.id, {
                          maxWidthPercent: (selectedLayer.maxWidthPercent || 0) > 0 ? 0 : 60,
                          overflowMode: selectedLayer.overflowMode || 'shrink',
                        })}
                        className={cn(
                          "w-10 h-5 rounded-full transition-colors relative shrink-0",
                          (selectedLayer.maxWidthPercent || 0) > 0 ? "bg-cyan-600" : "bg-slate-700"
                        )}
                      >
                        <span
                          className={cn(
                            "absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all",
                            (selectedLayer.maxWidthPercent || 0) > 0 ? "left-[22px]" : "left-0.5"
                          )}
                        />
                      </button>
                    </div>

                    {(selectedLayer.maxWidthPercent || 0) > 0 && (
                      <div className="space-y-3 bg-slate-800/50 border border-slate-700/70 rounded-lg p-2.5">
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1.5">Overflow Behavior</label>
                          <div className="grid grid-cols-2 gap-1 bg-slate-900/70 p-1 rounded-lg border border-slate-700/60">
                            <button
                              type="button"
                              onClick={() => updateLayer(selectedLayer.id, { overflowMode: 'shrink' })}
                              className={cn(
                                "py-1.5 px-2 rounded-md text-xs font-medium transition-all",
                                (selectedLayer.overflowMode || 'shrink') === 'shrink'
                                  ? "bg-cyan-600 text-white shadow"
                                  : "text-slate-400 hover:text-slate-200"
                              )}
                            >
                              Shrink Font
                            </button>
                            <button
                              type="button"
                              onClick={() => updateLayer(selectedLayer.id, {
                                overflowMode: 'wrap',
                                wrapLineHeight: selectedLayer.wrapLineHeight ?? 1.35,
                                wrapLine2OffsetX: selectedLayer.wrapLine2OffsetX ?? 0,
                              })}
                              className={cn(
                                "py-1.5 px-2 rounded-md text-xs font-medium transition-all",
                                selectedLayer.overflowMode === 'wrap'
                                  ? "bg-cyan-600 text-white shadow"
                                  : "text-slate-400 hover:text-slate-200"
                              )}
                            >
                              Wrap Lines
                            </button>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] text-slate-400">
                              {selectedLayer.overflowMode === 'wrap' ? 'Line 1 Max Width' : 'Max Width'}
                            </label>
                            <span className="text-[10px] font-mono text-cyan-300">{selectedLayer.maxWidthPercent}%</span>
                          </div>
                          <input
                            type="range"
                            min="15"
                            max="95"
                            step="1"
                            value={selectedLayer.maxWidthPercent || 60}
                            onChange={(e) => updateLayer(selectedLayer.id, { maxWidthPercent: parseInt(e.target.value, 10) })}
                            className="w-full accent-cyan-500"
                          />
                        </div>

                        {selectedLayer.overflowMode === 'wrap' && (
                          <>
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[11px] text-slate-400">Line Gap</label>
                                <span className="text-[10px] font-mono text-cyan-300">{(selectedLayer.wrapLineHeight ?? 1.35).toFixed(2)}x</span>
                              </div>
                              <input
                                type="range"
                                min="1.0"
                                max="3.5"
                                step="0.05"
                                value={selectedLayer.wrapLineHeight ?? 1.35}
                                onChange={(e) => updateLayer(selectedLayer.id, { wrapLineHeight: parseFloat(e.target.value) })}
                                className="w-full accent-cyan-500"
                              />
                            </div>

                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[11px] text-slate-400">Line 2 Shift X</label>
                                <span className="text-[10px] font-mono text-cyan-300">
                                  {(selectedLayer.wrapLine2OffsetX ?? 0) > 0 ? '+' : ''}{selectedLayer.wrapLine2OffsetX ?? 0}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min="-40"
                                max="40"
                                step="0.5"
                                value={selectedLayer.wrapLine2OffsetX ?? 0}
                                onChange={(e) => updateLayer(selectedLayer.id, { wrapLine2OffsetX: parseFloat(e.target.value) })}
                                className="w-full accent-cyan-500"
                              />
                            </div>

                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[11px] text-slate-400">Line 2+ Max Width</label>
                                <span className="text-[10px] font-mono text-cyan-300">
                                  {(selectedLayer.wrapLine2MaxWidthPercent && selectedLayer.wrapLine2MaxWidthPercent > 0)
                                    ? selectedLayer.wrapLine2MaxWidthPercent
                                    : (selectedLayer.maxWidthPercent || 60)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min="15"
                                max="95"
                                step="1"
                                value={
                                  (selectedLayer.wrapLine2MaxWidthPercent && selectedLayer.wrapLine2MaxWidthPercent > 0)
                                    ? selectedLayer.wrapLine2MaxWidthPercent
                                    : (selectedLayer.maxWidthPercent || 60)
                                }
                                onChange={(e) => updateLayer(selectedLayer.id, { wrapLine2MaxWidthPercent: parseInt(e.target.value, 10) })}
                                className="w-full accent-cyan-500"
                              />
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  )}

                  <div className="space-y-3 pt-2 border-t border-slate-800/50">
                    <div className="flex items-center justify-between">
                      <label className="text-xs text-slate-500">Stroke Width</label>
                      <span className="text-[10px] text-slate-400">{selectedLayer.strokeWidth}px</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="20"
                      value={selectedLayer.strokeWidth}
                      onChange={(e) => updateLayer(selectedLayer.id, { strokeWidth: parseInt(e.target.value) })}
                      className="w-full"
                    />
                    <div className="flex items-center justify-between">
                      <label className="text-xs text-slate-500">Stroke Color</label>
                      <input
                        type="color"
                        value={selectedLayer.strokeColor}
                        onChange={(e) => updateLayer(selectedLayer.id, { strokeColor: e.target.value })}
                        className="w-8 h-8 bg-slate-800 border border-slate-700 rounded-lg px-1 py-1 outline-none cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-slate-800/50">
                    <div className="flex items-center justify-between">
                      <label className="text-xs text-slate-500">Shadow Blur</label>
                      <span className="text-[10px] text-slate-400">{selectedLayer.shadowBlur}px</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="50"
                      value={selectedLayer.shadowBlur}
                      onChange={(e) => updateLayer(selectedLayer.id, { shadowBlur: parseInt(e.target.value) })}
                      className="w-full"
                    />
                    <div className="flex items-center justify-between">
                      <label className="text-xs text-slate-500">Shadow Color</label>
                      <input
                        type="color"
                        value={selectedLayer.shadowColor}
                        onChange={(e) => updateLayer(selectedLayer.id, { shadowColor: e.target.value })}
                        className="w-8 h-8 bg-slate-800 border border-slate-700 rounded-lg px-1 py-1 outline-none cursor-pointer"
                      />
                    </div>
                  </div>
                  </>
                  )}
                  <div className="grid grid-cols-2 gap-2 mt-6">
                    <button
                      onClick={() => duplicateLayer(selectedLayer.id)}
                      disabled={projects.find(p => p.id === currentProjectId)?.isLocked}
                      className="w-full py-2.5 bg-blue-600/10 hover:bg-blue-600 border border-blue-600/20 text-blue-400 hover:text-white rounded-xl transition-all flex items-center justify-center gap-2 font-bold text-sm disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      <Copy size={14} /> Duplicate
                    </button>
                    <button
                      onClick={() => deleteLayer(selectedLayer.id)}
                      disabled={projects.find(p => p.id === currentProjectId)?.isLocked}
                      className="w-full py-2.5 bg-red-600/10 hover:bg-red-600 border border-red-600/20 text-red-500 hover:text-white rounded-xl transition-all flex items-center justify-center gap-2 font-bold text-sm disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>

        {/* Main Editor Area */}
        <main
          ref={mainContainerRef}
          className="flex-1 bg-slate-950 relative overflow-hidden flex flex-col transition-all duration-300"
        >
          {/* Mobile Sidebar Overlay */}
          <AnimatePresence>
            {showSidebar && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowSidebar(false)}
                className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[55] md:hidden"
              />
            )}
          </AnimatePresence>
          {/* Mobile Quick Actions */}
          {!isPreviewMode && image && (
            <div className="md:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 bg-slate-900/95 backdrop-blur-md border border-slate-800 px-2.5 py-1.5 rounded-2xl shadow-2xl max-w-[calc(100vw-16px)]">
              <button 
                onClick={addLayer}
                className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold shrink-0"
              >
                <Plus size={15} /> Text
              </button>
              <button 
                onClick={addLabelLayer}
                className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold shrink-0"
              >
                <Plus size={15} /> Label
              </button>
              <button 
                onClick={addDateLayer}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 text-slate-200 rounded-xl text-xs font-bold shrink-0"
              >
                <Calendar size={15} /> Date
              </button>
              <div className="w-px h-6 bg-slate-800 mx-0.5 shrink-0" />
              <button 
                onClick={shareImage}
                className="p-2 text-blue-400 shrink-0"
                title="Share Image"
              >
                <Share2 size={18} />
              </button>
              <button 
                onClick={() => setShowSidebar(true)}
                className="p-2 text-slate-300 shrink-0"
                title="Open Layers & Settings"
              >
                <Settings size={18} />
              </button>
            </div>
          )}
          {!image ? (
            <div className="flex-1 min-h-0 w-full overflow-auto flex items-center justify-center p-4 sm:p-8">
              <div
                {...getMainRootProps()}
                className={cn(
                  "w-full max-w-2xl aspect-video border-2 border-dashed rounded-3xl flex flex-col items-center justify-center transition-all cursor-pointer",
                  isMainDragActive ? "border-blue-500 bg-blue-500/5" : "border-slate-800 hover:border-slate-700 bg-slate-900/50"
                )}
              >
                <input {...getMainInputProps()} />
                <div className="w-16 h-16 bg-slate-800 rounded-2xl flex items-center justify-center mb-4">
                  <Upload className="text-slate-400" />
                </div>
                <h2 className="text-xl font-semibold text-white mb-2">Upload your image</h2>
                <p className="text-slate-500 text-sm">Drag and drop or click to browse</p>
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden">
              {/* Pinned Arrangement & Alignment Toolbar (stays fixed above canvas scroll area) */}
              {!isPreviewMode && !projects.find(p => p.id === currentProjectId)?.isLocked && layers.length > 0 && (
                <div className="shrink-0 z-30 w-full flex justify-center px-2 pt-2 pb-1 bg-slate-950/90 border-b border-slate-800/50">
                  <div className="bg-slate-900/95 backdrop-blur-md border border-slate-700/90 rounded-xl shadow-2xl px-2 py-1.5 flex flex-wrap items-center justify-center gap-1.5 text-xs max-w-full">
                    {/* Snap Toggle */}
                    <button
                      type="button"
                      onClick={() => setSnapEnabled(s => !s)}
                      className={cn(
                        "flex items-center gap-1 px-2 py-1 rounded-lg border font-semibold transition-colors",
                        snapEnabled
                          ? "bg-rose-500/20 border-rose-500/40 text-rose-200"
                          : "bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200"
                      )}
                      title="Magnetic snap guides when dragging (Hold Alt to temporarily disable, Shift to lock H/V axis)"
                    >
                      <Magnet size={13} className={snapEnabled ? "text-rose-400" : "text-slate-400"} />
                      <span className="hidden sm:inline">Snap</span>
                    </button>

                    {selectedLayerIds.length >= 2 ? (
                      <>
                        <div className="w-px h-5 bg-slate-700/80" />
                        <span className="text-[11px] font-bold text-blue-300 px-1.5 py-0.5 rounded bg-blue-500/15 border border-blue-500/30">
                          {selectedLayerIds.length} selected
                        </span>

                        {/* Horizontal Alignments (Vertical columns) */}
                        <div className="flex items-center gap-0.5 bg-slate-800/80 p-0.5 rounded-lg border border-slate-700/70">
                          <button type="button" onClick={() => alignSelectedLayers('left')} className="p-1.5 rounded hover:bg-slate-700 text-slate-200" title="Align Left Edges"><AlignStartVertical size={14} /></button>
                          <button type="button" onClick={() => alignSelectedLayers('centerX')} className="p-1.5 rounded hover:bg-slate-700 text-slate-200" title="Align Centers Vertically"><AlignCenterVertical size={14} /></button>
                          <button type="button" onClick={() => alignSelectedLayers('right')} className="p-1.5 rounded hover:bg-slate-700 text-slate-200" title="Align Right Edges"><AlignEndVertical size={14} /></button>
                        </div>

                        {/* Vertical Alignments (Horizontal rows) */}
                        <div className="flex items-center gap-0.5 bg-slate-800/80 p-0.5 rounded-lg border border-slate-700/70">
                          <button type="button" onClick={() => alignSelectedLayers('top')} className="p-1.5 rounded hover:bg-slate-700 text-slate-200" title="Align Top Edges"><AlignStartHorizontal size={14} /></button>
                          <button type="button" onClick={() => alignSelectedLayers('middleY')} className="p-1.5 rounded hover:bg-slate-700 text-emerald-300" title="Align Same Row (Middle Y)"><AlignCenterHorizontal size={14} /></button>
                          <button type="button" onClick={() => alignSelectedLayers('bottom')} className="p-1.5 rounded hover:bg-slate-700 text-slate-200" title="Align Bottom Edges"><AlignEndHorizontal size={14} /></button>
                        </div>

                        {/* Distribute Evenly (3+ selected) */}
                        <div className="flex items-center gap-0.5 bg-slate-800/80 p-0.5 rounded-lg border border-slate-700/70">
                          <button
                            type="button"
                            disabled={selectedLayerIds.length < 3}
                            onClick={() => distributeSelectedLayers('horizontal')}
                            className="p-1.5 rounded hover:bg-slate-700 text-amber-300 disabled:opacity-35 disabled:cursor-not-allowed"
                            title="Space Evenly Horizontally (3+ layers)"
                          >
                            <AlignHorizontalSpaceBetween size={14} />
                          </button>
                          <button
                            type="button"
                            disabled={selectedLayerIds.length < 3}
                            onClick={() => distributeSelectedLayers('vertical')}
                            className="p-1.5 rounded hover:bg-slate-700 text-amber-300 disabled:opacity-35 disabled:cursor-not-allowed"
                            title="Space Evenly Vertically (3+ layers)"
                          >
                            <AlignVerticalSpaceBetween size={14} />
                          </button>
                        </div>

                        {/* Group Nudge */}
                        <div className="hidden md:flex items-center gap-0.5 bg-slate-800/80 p-0.5 rounded-lg border border-slate-700/70">
                          <button type="button" onClick={() => nudgeSelectedLayers(-0.25, 0)} className="p-1 rounded hover:bg-slate-700 text-slate-300" title="Nudge Left"><ArrowLeft size={12} /></button>
                          <button type="button" onClick={() => nudgeSelectedLayers(0, -0.25)} className="p-1 rounded hover:bg-slate-700 text-slate-300" title="Nudge Up"><ArrowUp size={12} /></button>
                          <button type="button" onClick={() => nudgeSelectedLayers(0, 0.25)} className="p-1 rounded hover:bg-slate-700 text-slate-300" title="Nudge Down"><ArrowDown size={12} /></button>
                          <button type="button" onClick={() => nudgeSelectedLayers(0.25, 0)} className="p-1 rounded hover:bg-slate-700 text-slate-300" title="Nudge Right"><ArrowRight size={12} /></button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setSelectedLayerId(null)}
                          className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
                          title="Clear Selection"
                        >
                          <X size={13} />
                        </button>
                      </>
                    ) : selectedLayer ? (
                      <>
                        <div className="w-px h-5 bg-slate-700/80" />
                        <span className="text-[11px] font-semibold text-slate-200 max-w-[110px] truncate px-1" style={{ fontFamily: `"${selectedLayer.fontFamily}", sans-serif` }}>
                          {selectedLayer.name}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700/80 text-rose-300 shrink-0">
                          X {(Math.round(selectedLayer.x * 10) / 10).toFixed(1)}% · Y {(Math.round(selectedLayer.y * 10) / 10).toFixed(1)}%
                        </span>

                        {layers.length > 1 && (
                          <div className="flex items-center gap-1">
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value) matchSelectedLayerAxis('y', e.target.value);
                              }}
                              className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-emerald-300 outline-none cursor-pointer max-w-[130px]"
                              title="Align horizontally on the same row (Y) as another layer"
                            >
                              <option value="">Same Row (Y)...</option>
                              <option value="__canvas_center__">Canvas Center Y</option>
                              {layers
                                .filter(l => l.id !== selectedLayer.id)
                                .map(l => (
                                  <option key={l.id} value={l.id}>
                                    {l.name || "Layer"}
                                  </option>
                                ))}
                            </select>

                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value) matchSelectedLayerAxis('x', e.target.value);
                              }}
                              className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-sky-300 outline-none cursor-pointer max-w-[130px]"
                              title="Align vertically in the same column (X) as another layer"
                            >
                              <option value="">Same Col (X)...</option>
                              <option value="__canvas_center__">Canvas Center X</option>
                              {layers
                                .filter(l => l.id !== selectedLayer.id)
                                .map(l => (
                                  <option key={l.id} value={l.id}>
                                    {l.name || "Layer"}
                                  </option>
                                ))}
                            </select>
                          </div>
                        )}

                        <div className="hidden sm:flex items-center gap-0.5 bg-slate-800/80 p-0.5 rounded-lg border border-slate-700/70">
                          <button type="button" onClick={() => updateLayer(selectedLayer.id, { x: 50 })} className="px-1.5 py-1 rounded hover:bg-slate-700 text-cyan-300 text-[10px] font-semibold" title="Center Horizontally">Center X</button>
                          <button type="button" onClick={() => updateLayer(selectedLayer.id, { y: 50 })} className="px-1.5 py-1 rounded hover:bg-slate-700 text-cyan-300 text-[10px] font-semibold" title="Center Vertically">Center Y</button>
                        </div>

                        <div className="flex items-center gap-0.5 bg-slate-800/80 p-0.5 rounded-lg border border-slate-700/70">
                          <button type="button" onClick={() => nudgeSelectedLayers(-0.25, 0)} className="p-1 rounded hover:bg-slate-700 text-slate-200" title="Nudge Left (or Arrow Left)"><ArrowLeft size={12} /></button>
                          <button type="button" onClick={() => nudgeSelectedLayers(0, -0.25)} className="p-1 rounded hover:bg-slate-700 text-slate-200" title="Nudge Up (or Arrow Up)"><ArrowUp size={12} /></button>
                          <button type="button" onClick={() => nudgeSelectedLayers(0, 0.25)} className="p-1 rounded hover:bg-slate-700 text-slate-200" title="Nudge Down (or Arrow Down)"><ArrowDown size={12} /></button>
                          <button type="button" onClick={() => nudgeSelectedLayers(0.25, 0)} className="p-1 rounded hover:bg-slate-700 text-slate-200" title="Nudge Right (or Arrow Right)"><ArrowRight size={12} /></button>
                        </div>

                        <span className="hidden lg:inline text-[10px] text-slate-400 pl-1">
                          Shift+Click / Drag box to multi-select
                        </span>
                      </>
                    ) : (
                      <span className="text-[11px] text-slate-400 px-1">
                        Drag layer to snap • Hold Shift to lock H/V • Drag empty area to select multiple
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div
                ref={canvasScrollRef}
                onScroll={() => {
                  if (activeGuidesRef.current.vertical.length > 0 || activeGuidesRef.current.horizontal.length > 0) {
                    drawCanvas();
                  }
                }}
                className="flex-1 min-h-0 overflow-auto custom-scrollbar"
              >
                <div className={cn("min-h-full min-w-full flex", isPreviewMode ? "p-2 sm:p-4" : "p-2 pb-28 sm:p-8 sm:pt-4")}>
                  <div 
                    className="relative group m-auto" 
                    style={{ 
                      width: canvasSize.width * zoom, 
                      height: canvasSize.height * zoom,
                      transition: 'width 0.1s ease-out, height 0.1s ease-out' 
                    }}
                  >
                    <div 
                      className="absolute inset-0 origin-top-left"
                      style={{ transform: `scale(${zoom})`, transition: 'transform 0.1s ease-out' }}
                    >
                      <div className="rounded-xl overflow-visible shadow-2xl border border-slate-800 bg-slate-900">
                        <canvas 
                          ref={canvasRef} 
                          className="block cursor-default"
                          onMouseDown={handleCanvasMouseDown}
                          onMouseMove={handleCanvasMouseMove}
                          onMouseUp={handleCanvasMouseUp}
                          onMouseLeave={handleCanvasMouseUp}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            const x = Math.min(e.clientX, window.innerWidth - 240);
                            const y = Math.min(e.clientY, window.innerHeight - 250);
                            setCanvasContextMenu({ x, y });
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Floating Mobile Zoom Controls (hidden on desktop md:) */}
          {image && (
            <div
              className={cn(
                "md:hidden fixed right-3 z-50 bg-slate-900/95 backdrop-blur-md border border-slate-700/90 rounded-full px-2.5 py-1.5 flex items-center gap-1.5 shadow-2xl",
                isPreviewMode ? "bottom-4" : "bottom-[76px]"
              )}
            >
              <button
                type="button"
                onClick={() => setZoom(Math.max(0.05, Number((zoom - 0.1).toFixed(2))))}
                className="p-1.5 hover:text-blue-400 text-slate-200 active:scale-95 transition-transform"
                title="Zoom Out"
                aria-label="Zoom Out"
              >
                <Minus size={14} />
              </button>
              <button
                type="button"
                onClick={() => fitImageToScreen()}
                className="text-[11px] font-mono font-semibold text-slate-100 hover:text-blue-400 px-1.5 py-0.5 rounded bg-slate-800/80"
                title="Fit to Screen"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom(Math.min(3, Number((zoom + 0.1).toFixed(2))))}
                className="p-1.5 hover:text-blue-400 text-slate-200 active:scale-95 transition-transform"
                title="Zoom In"
                aria-label="Zoom In"
              >
                <Plus size={14} />
              </button>
            </div>
          )}
        </main>
      </div>

      {/* Custom Context Menu on Canvas Right Click */}
      {canvasContextMenu && (
        <div 
          className="fixed inset-0 z-[100]" 
          onClick={() => setCanvasContextMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setCanvasContextMenu(null);
          }}
        >
          <div 
            style={{ top: canvasContextMenu.y, left: canvasContextMenu.x }}
            className="absolute bg-slate-900/95 backdrop-blur-md border border-slate-700/80 rounded-xl shadow-2xl p-1.5 w-56 animate-in fade-in zoom-in-95 duration-100 flex flex-col gap-0.5 text-xs z-[101]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-2.5 py-1.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
              Image Actions
            </div>
            <button
              onClick={() => {
                setCanvasContextMenu(null);
                copyImageToClipboard();
              }}
              className="flex items-center justify-between px-2.5 py-2 text-slate-200 hover:text-white hover:bg-blue-600/20 rounded-lg transition-colors group text-left"
            >
              <div className="flex items-center gap-2">
                <Copy size={14} className="text-teal-400 group-hover:text-teal-300" />
                <span className="font-medium">Copy Image</span>
              </div>
              <span className="text-[10px] text-slate-500 font-mono">Ctrl+C</span>
            </button>

            <button
              onClick={() => {
                setCanvasContextMenu(null);
                downloadImage();
              }}
              className="flex items-center gap-2 px-2.5 py-2 text-slate-200 hover:text-white hover:bg-blue-600/20 rounded-lg transition-colors group text-left"
            >
              <Download size={14} className="text-blue-400 group-hover:text-blue-300" />
              <span className="font-medium">Download Image</span>
            </button>

            <button
              onClick={() => {
                setCanvasContextMenu(null);
                shareImage();
              }}
              className="flex items-center gap-2 px-2.5 py-2 text-slate-200 hover:text-white hover:bg-blue-600/20 rounded-lg transition-colors group text-left"
            >
              <Share2 size={14} className="text-indigo-400 group-hover:text-indigo-300" />
              <span className="font-medium">Share Image</span>
            </button>

            {currentProjectId && (
              <>
                <button
                  onClick={() => {
                    setCanvasContextMenu(null);
                    triggerChangeProjectImage(currentProjectId);
                  }}
                  className="flex items-center gap-2 px-2.5 py-2 text-slate-200 hover:text-white hover:bg-sky-600/20 rounded-lg transition-colors group text-left"
                >
                  <ImageIcon size={14} className="text-sky-400 group-hover:text-sky-300" />
                  <span className="font-medium">Change Project Image</span>
                </button>
                <button
                  onClick={() => {
                    setCanvasContextMenu(null);
                    setShowDataListModal(true);
                  }}
                  className="flex items-center gap-2 px-2.5 py-2 text-slate-200 hover:text-white hover:bg-emerald-600/20 rounded-lg transition-colors group text-left"
                >
                  <Database size={14} className="text-emerald-400 group-hover:text-emerald-300" />
                  <span className="font-medium">Saved Data List</span>
                </button>
              </>
            )}

            {currentProjectId && (
              <>
                <div className="my-1 border-t border-slate-800" />
                <button
                  onClick={() => {
                    const cur = projects.find(p => p.id === currentProjectId);
                    setCanvasContextMenu(null);
                    if (cur) setSelectedStatsProject(cur);
                  }}
                  className="flex items-center justify-between px-2.5 py-2 text-amber-300 hover:bg-amber-500/10 rounded-lg transition-colors group text-left"
                >
                  <div className="flex items-center gap-2">
                    <Sparkles size={14} className="text-amber-400" />
                    <span className="font-medium">Creation Stats</span>
                  </div>
                  {(() => {
                    const cur = projects.find(p => p.id === currentProjectId);
                    return cur ? (
                      <span className="text-[10px] font-bold bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded-full font-mono">
                        {cur.creationsCount || 0}
                      </span>
                    ) : null;
                  })()}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Project Saved Data List Modal */}
      {showDataListModal && currentProjectId && (
        <ProjectDataListModal
          isOpen={showDataListModal}
          onClose={() => setShowDataListModal(false)}
          project={projects.find(p => p.id === currentProjectId) || {
            id: currentProjectId,
            username: user?.username || 'user',
            imageUrl: image || '',
            layers: layers,
            name: 'Card Project',
            createdAt: new Date().toISOString()
          }}
          image={image || (projects.find(p => p.id === currentProjectId)?.imageUrl ?? '')}
          fonts={fonts}
          user={user}
          onApplyRowToCanvas={(rowValues) => {
            setLayers(prev => {
              const updated = prev.map(l => {
                const nextLayer = { ...l };
                if (rowValues[l.id] !== undefined) {
                  nextLayer.text = rowValues[l.id];
                }
                if (rowValues[`${l.id}__suffix`] !== undefined) {
                  nextLayer.selectedSuffix = rowValues[`${l.id}__suffix`];
                }
                return nextLayer;
              });
              // Recompute linked Sinhala number words if empty
              return updated.map(l => {
                if (l.isNumberLabel && l.linkedNumberId && !rowValues[l.id]) {
                  const parent = updated.find(p => p.id === l.linkedNumberId);
                  if (parent) {
                    const mode = parent.numberFontMode || l.numberFontMode || 'fm';
                    const labelSuffix = parent.numberLabelSuffix ?? l.numberLabelSuffix ?? '';
                    return { ...l, text: convertNumberToSinhala(parent.text, mode, labelSuffix) || "" };
                  }
                }
                return l;
              });
            });
            setNotification({ message: "Record loaded onto card canvas!", type: "success" });
          }}
          onRecordCreationEvents={async (count: number, type?: 'copy' | 'download' | 'share') => {
            if (currentProjectId) {
              await recordCreationEvent(currentProjectId, type || 'download', count);
            }
          }}
          onNotification={setNotification}
          onDefaultImageUpdated={(projId, newImageUrl) => {
            if (currentProjectId === projId) {
              setImage(newImageUrl);
            }
            setProjects(prev => prev.map(p => (p.id === projId ? { ...p, imageUrl: newImageUrl } : p)));
          }}
        />
      )}

      {/* Sinhala User Guide Modal */}
      <SinhalaUserGuideModal
        isOpen={showUserGuideModal}
        onClose={() => setShowUserGuideModal(false)}
      />
    </div>
  );
}
