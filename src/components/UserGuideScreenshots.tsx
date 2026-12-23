import React from "react";
import {
  Key,
  Type,
  Users,
  Sparkles,
  BookOpen,
  LogOut,
  Lock,
  Copy,
  Image as ImageIcon,
  Edit2,
  Trash2,
  Eye,
  Calendar,
  List,
  Coins,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Database,
  Search,
  RefreshCw,
  FileUp,
  Globe,
  ShieldCheck,
  Download,
  Share2,
  MessageCircle,
  Printer,
  FileDown,
  AlertTriangle,
  CheckCircle2,
  ListOrdered,
  Tag,
  ArrowUpDown,
  Maximize2,
  Plus,
  MoreVertical,
} from "lucide-react";
import { cn } from "@/src/lib/utils";

interface ScreenshotMeta {
  title: string;
  caption: string;
}

export const SCREENSHOT_META: Record<string, ScreenshotMeta> = {
  start: {
    title: "Account Menu (ගිණුම් මෙනුව) උදාහරණය",
    caption: "ඉහළ දකුණු කෙළවරේ ගිණුම් මෙනුවෙන් මුරපද වෙනස් කිරීම, Manage Fonts සහ මෙම උපදෙස් මාලාව විවෘත කරගත හැක.",
  },
  projects: {
    title: "ප්‍රොජෙක්ට් කාඩ්පත් සහ More (⋮) මෙනුව",
    caption: "ප්‍රොජෙක්ට් එකක් Copy කිරීම, Lock/Unlock කිරීම සහ Default Image මාරු කිරීම මෙම මෙනුවෙන් සිදු කරයි.",
  },
  fonts: {
    title: "Manage Fonts සහ FM / Unicode සැසඳීම",
    caption: "FM ෆොන්ට් සඳහා FM Mode ද, Unicode ෆොන්ට් සඳහා Unicode Mode ද සැමවිටම ගැළපිය යුතුය.",
  },
  layers: {
    title: "Layers Panel (ලේයර් වර්ග ලැයිස්තුව)",
    caption: "Text, Date, List, Price සහ Suffix List ලේයර් එකම පැනලයෙන් තෝරාගෙන, සඟවා (Eye) හෝ සකස් කළ හැක.",
  },
  price: {
    title: "Price Layer සහ පන්දහස / පන්දහසක වෙනස",
    caption: "ඉක්මන් මිල බොත්තම්, Price Suffix සහ Word Ending toggle එකෙන් සිංහල වචනය වෙනස් කරන ආකාරය.",
  },
  canvas: {
    title: "Center Place Slider සහ Auto-Fit Box",
    caption: "Center Alignment තෝරා ඇති විට ඇම්බර් පාට සලකුණ (marker) slider එකෙන් දකුණට හෝ වමට ගෙනයා හැක.",
  },
  datalist: {
    title: "Saved Data List (සුරැකි දත්ත ලැයිස්තුව)",
    caption: "සෙවීම, දින පෙරහන් (5-Day / Month / All) සහ Load බොත්තමෙන් ක්ෂණිකව කාඩ්පතට දත්ත යෙදීම.",
  },
  import: {
    title: "CSV / JSON Field Matching, Multi-Tag සහ Sort By",
    caption: "තීරු ගැළපීම, `<town> පදිංචි <name>` ලෙස Multi-Tag එකතු කිරීම සහ Sort By පෙළගැස්ම.",
  },
  api: {
    title: "Load Data from API (JSON) සහ Encrypted Login",
    caption: "ආරක්ෂිත AES-256-GCM සංකේතනය සමඟ Login Cookie ලබාගෙන Live දත්ත පූරණය කරන ආකාරය.",
  },
  grouping: {
    title: "Group By කාඩ්පත් සහ Template Rules",
    caption: "එකම දිනයේ දායකයින් කිහිපදෙනෙකු එකම කාඩ්පතකට එකතු කර විකල්ප පින්තූර යෙදීම.",
  },
  export: {
    title: "සුරැකීම, WhatsApp Share සහ PDF Export",
    caption: "Copy, Download, WhatsApp Share, Print සහ කාඩ්පත් රාශියක් එකවර PDF බාගත කිරීම.",
  },
  faq: {
    title: "වැරදි vs නිවැරදි සැකසුම් (Quick Visual Guide)",
    caption: "බහුලව ඇතිවන අකුරු විකෘති වීම, Lock වීම සහ API Session කල් ඉකුත් වීමට ක්ෂණික විසඳුම්.",
  },
};

const CalloutBadge: React.FC<{ n: number; className?: string }> = ({ n, className }) => (
  <span
    className={cn(
      "inline-flex items-center justify-center w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-bold shadow-sm shrink-0",
      className
    )}
  >
    {n}
  </span>
);

const MockWindowFrame: React.FC<{
  barTitle: string;
  children: React.ReactNode;
  onZoom?: () => void;
  isZoomed?: boolean;
}> = ({ barTitle, children, onZoom, isZoomed }) => (
  <div
    className={cn(
      "rounded-xl border border-slate-700/80 bg-slate-900 overflow-hidden shadow-lg",
      !isZoomed && onZoom && "group cursor-zoom-in hover:border-emerald-500/50 transition-colors"
    )}
    onClick={!isZoomed ? onZoom : undefined}
  >
    {/* Mini title bar */}
    <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-950 border-b border-slate-800">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="w-2 h-2 rounded-full bg-rose-500/80 shrink-0" />
        <span className="w-2 h-2 rounded-full bg-amber-400/80 shrink-0" />
        <span className="w-2 h-2 rounded-full bg-emerald-400/80 shrink-0" />
        <span className="text-[10px] font-medium text-slate-400 ml-1.5 truncate">
          {barTitle}
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/70">
          Sample UI
        </span>
        {!isZoomed && onZoom && (
          <span className="text-slate-500 group-hover:text-emerald-400 transition-colors" title="විශාල කර බලන්න">
            <Maximize2 size={11} />
          </span>
        )}
      </div>
    </div>
    <div className={cn("p-3 sm:p-4 bg-[#0b1120]", isZoomed && "p-4 sm:p-6")}>{children}</div>
  </div>
);

const StartScreenshot: React.FC = () => (
  <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
    {/* Mini header + open account dropdown */}
    <div className="w-full max-w-[260px]">
      <div className="flex items-center justify-end gap-2 bg-slate-900 border border-slate-800 rounded-t-xl px-3 py-2">
        <span className="text-[10px] px-2 py-1 rounded bg-slate-800 text-slate-300 font-mono">63%</span>
        <div className="flex items-center gap-1.5 bg-slate-800 border border-blue-500/50 rounded-lg px-2 py-1">
          <span className="w-4 h-4 rounded-full bg-blue-500/20 text-blue-400 text-[9px] font-bold flex items-center justify-center">A</span>
          <span className="text-[11px] font-medium text-white">admin</span>
          <CalloutBadge n={1} />
        </div>
      </div>
      <div className="bg-slate-900 border-x border-b border-slate-700 rounded-b-xl shadow-2xl overflow-hidden text-xs">
        <div className="px-3 py-2 border-b border-slate-800 bg-slate-950/50">
          <div className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">Account</div>
          <div className="flex items-center gap-2 mt-1">
            <div className="w-6 h-6 rounded-full bg-blue-600/20 text-blue-400 text-[11px] font-bold flex items-center justify-center">A</div>
            <div>
              <div className="text-[11px] font-bold text-white leading-tight">admin</div>
              <div className="text-[9px] text-slate-500">ADMIN</div>
            </div>
          </div>
        </div>
        <div className="p-1.5 space-y-0.5 text-[11px]">
          <div className="flex items-center justify-between px-2 py-1.5 rounded-lg text-slate-300">
            <span className="flex items-center gap-2"><Key size={12} /> Change Password</span>
            <CalloutBadge n={2} />
          </div>
          <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-slate-300">
            <Type size={12} /> Manage Fonts
          </div>
          <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-slate-400">
            <Users size={12} /> Manage Users <span className="text-[9px] text-slate-500 ml-auto">Admin</span>
          </div>
          <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-slate-400">
            <Sparkles size={12} className="text-amber-400" /> Creation Metrics
          </div>
          <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 font-semibold">
            <span className="flex items-center gap-2"><BookOpen size={12} className="text-emerald-400" /> User Guide (සිංහල)</span>
            <CalloutBadge n={3} />
          </div>
        </div>
        <div className="p-1.5 border-t border-slate-800">
          <div className="flex items-center gap-2 px-2 py-1 rounded-lg text-rose-400 text-[11px]">
            <LogOut size={12} /> Sign Out
          </div>
        </div>
      </div>
    </div>

    <div className="text-[11px] text-slate-300 space-y-2 max-w-[250px]">
      <div className="flex items-start gap-2"><CalloutBadge n={1} className="mt-0.5" /><span>ඉහළ දකුණු කෙළවරේ Account Menu බොත්තම.</span></div>
      <div className="flex items-start gap-2"><CalloutBadge n={2} className="mt-0.5" /><span>මුරපදය වෙනස් කිරීමට Change Password තෝරන්න.</span></div>
      <div className="flex items-start gap-2"><CalloutBadge n={3} className="mt-0.5" /><span>ඕනෑම වේලාවක සිංහල උපදෙස් මාලාව විවෘත කරගන්න.</span></div>
    </div>
  </div>
);

const ProjectsScreenshot: React.FC = () => (
  <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
      <div className="flex items-center gap-1.5">
        <span className="px-2 py-1 rounded-md bg-blue-600 text-white text-[10px] font-semibold flex items-center gap-1">
          <Plus size={11} /> New Project
        </span>
        <CalloutBadge n={1} />
      </div>
      <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-md p-0.5 text-[10px]">
        <span className="px-2 py-0.5 rounded bg-slate-800 text-white font-medium">Recent</span>
        <span className="px-2 py-0.5 text-slate-400">Creations</span>
      </div>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
      {/* Sample project card */}
      <div className="rounded-xl border border-blue-500/50 bg-slate-900/90 p-2.5 space-y-2">
        <div className="h-20 rounded-lg bg-gradient-to-br from-amber-100 via-orange-50 to-amber-200 border border-amber-400/40 flex flex-col items-center justify-center p-2 text-center relative">
          <span className="text-[11px] font-bold text-rose-900">පුණ්‍යානුමෝදනා පත්‍රය</span>
          <span className="text-[9px] text-rose-800/80 mt-0.5">පින්වත් .........................</span>
          <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-900/80 text-amber-100 text-[8px] font-semibold">
            <Lock size={8} /> Locked
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-white truncate">විහාර සංවර්ධන කාඩ්පත</div>
            <div className="text-[9px] text-slate-400">128 creations</div>
          </div>
          <span className="p-1 rounded bg-slate-800 text-slate-300 border border-slate-700"><MoreVertical size={12} /></span>
        </div>
      </div>

      {/* More menu popup */}
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-1.5 space-y-0.5 text-[11px] shadow-xl">
        <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-blue-500/10 text-blue-300 font-medium">
          <span className="flex items-center gap-2"><Copy size={12} /> Copy / Duplicate</span>
          <CalloutBadge n={2} />
        </div>
        <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg text-amber-300">
          <span className="flex items-center gap-2"><Lock size={12} /> Lock / Unlock</span>
          <CalloutBadge n={3} />
        </div>
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-300">
          <ImageIcon size={12} /> Change Default Image
        </div>
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-300">
          <Edit2 size={12} /> Rename
        </div>
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-rose-400">
          <Trash2 size={12} /> Delete
        </div>
      </div>
    </div>
  </div>
);

const FontsScreenshot: React.FC = () => (
  <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-[10px]">
        <span className="px-2.5 py-1 rounded-md bg-slate-800 text-white font-semibold">All Fonts</span>
        <span className="px-2.5 py-1 text-slate-400">Selected (6)</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="px-2.5 py-1 rounded-lg bg-violet-600 text-white text-[10px] font-semibold flex items-center gap-1">
          <Plus size={11} /> Upload Font (.ttf/.otf)
        </span>
        <CalloutBadge n={1} />
      </div>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-emerald-300">FM Abhaya / FM Basuru</span>
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">FM Mode</span>
        </div>
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-center text-sm font-bold text-rose-900">
          පන්දහස • 50,000/=
        </div>
        <div className="text-[10px] text-emerald-300/90 flex items-center gap-1">
          <CheckCircle2 size={11} /> Legacy FM ෆොන්ට් සඳහා නිවැරදියි
        </div>
      </div>

      <div className="rounded-xl border border-sky-500/40 bg-sky-500/5 p-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-sky-300">UN-Abhaya / System Sans</span>
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-semibold">Unicode</span>
        </div>
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-center text-sm font-bold text-slate-900">
          සමාධි නිසංසලා
        </div>
        <div className="text-[10px] text-sky-300/90 flex items-center gap-1">
          <CheckCircle2 size={11} /> Unicode ෆොන්ට් සඳහා නිවැරදියි
        </div>
      </div>
    </div>
  </div>
);

const LayersScreenshot: React.FC = () => (
  <div className="space-y-1.5 max-w-md mx-auto">
    {[
      { icon: Type, color: "text-sky-400", name: "දායකයාගේ නම", tag: "TEXT", extra: "+ Suffix List", selected: true },
      { icon: Calendar, color: "text-violet-400", name: "දිනය", tag: "DATE", extra: "සිංහල මාසය" },
      { icon: List, color: "text-amber-400", name: "පූජාව", tag: "LIST", extra: "Dropdown" },
      { icon: Coins, color: "text-emerald-400", name: "මුදල", tag: "PRICE", extra: "Linked Label" },
    ].map((item, i) => {
      const Icon = item.icon;
      return (
        <div
          key={i}
          className={cn(
            "flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs",
            item.selected
              ? "bg-blue-500/15 border-blue-500/50 text-white"
              : "bg-slate-900 border-slate-800 text-slate-300"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Icon size={14} className={cn("shrink-0", item.color)} />
            <span className="font-medium truncate">{item.name}</span>
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-400 shrink-0">
              {item.tag}
            </span>
            <span className="text-[9px] text-slate-500 hidden sm:inline truncate">{item.extra}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Eye size={12} className="text-slate-400" />
            <MoreVertical size={12} className="text-slate-500" />
          </div>
        </div>
      );
    })}
  </div>
);

const PriceScreenshot: React.FC = () => (
  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
    {/* Price controls mock */}
    <div className="space-y-2.5 bg-slate-900 border border-slate-800 rounded-xl p-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-slate-300 font-semibold">Price Value</span>
        <span className="text-xs font-mono text-emerald-400 font-bold">5,000/=</span>
      </div>
      <div className="grid grid-cols-4 gap-1 text-[10px] font-mono">
        {["1000", "2500", "5000", "10000"].map((v) => (
          <span
            key={v}
            className={cn(
              "text-center py-1 rounded border",
              v === "5000"
                ? "bg-emerald-600/25 border-emerald-500 text-emerald-200 font-bold"
                : "bg-slate-950 border-slate-800 text-slate-400"
            )}
          >
            {v}
          </span>
        ))}
      </div>
      <div className="flex items-center justify-between text-[10px] bg-slate-950 border border-slate-800 rounded-lg p-1.5">
        <span className="text-slate-400 flex items-center gap-1">Suffix <CalloutBadge n={1} /></span>
        <div className="flex gap-1">
          <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-semibold">Auto</span>
          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">/=</span>
          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">/-</span>
        </div>
      </div>
      <div className="space-y-1 bg-slate-950 border border-slate-800 rounded-lg p-2">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-slate-300 font-medium flex items-center gap-1">Word Ending <CalloutBadge n={2} /></span>
          <span className="text-emerald-400 font-semibold">පන්දහසක</span>
        </div>
        <div className="grid grid-cols-2 gap-1 text-[10px]">
          <span className="py-1 text-center rounded bg-slate-900 border border-slate-800 text-slate-400">පන්දහස</span>
          <span className="py-1 text-center rounded bg-emerald-600 text-white font-semibold">පන්දහසක</span>
        </div>
      </div>
    </div>

    {/* Side-by-side output comparison */}
    <div className="space-y-2">
      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-center">
        <div className="text-[9px] uppercase tracking-wider text-amber-700 font-semibold mb-1">
          Default (සාමාන්‍ය ආකාරය)
        </div>
        <div className="text-sm font-bold text-blue-950">රුපියල් පන්දහස</div>
      </div>
      <div className="rounded-xl bg-emerald-50 border-2 border-emerald-500 p-3 text-center relative">
        <div className="text-[9px] uppercase tracking-wider text-emerald-700 font-semibold mb-1">
          'ක' Ending සමඟ
        </div>
        <div className="text-sm font-bold text-blue-950">රුපියල් පන්දහසක</div>
        <span className="block text-[10px] text-rose-900 mt-0.5">පුණ්‍යකර්මයක් සඳහා</span>
      </div>
    </div>
  </div>
);

const CanvasScreenshot: React.FC = () => (
  <div className="space-y-3">
    {/* Alignment + Center Place slider mock */}
    <div className="grid grid-cols-1 md:grid-cols-[210px_1fr] gap-3 items-center">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-slate-400">Alignment</span>
          <CalloutBadge n={1} />
        </div>
        <div className="flex bg-slate-950 border border-slate-800 rounded-lg p-0.5 gap-1">
          <span className="flex-1 py-1 rounded flex justify-center text-slate-500"><AlignLeft size={13} /></span>
          <span className="flex-1 py-1 rounded flex justify-center bg-blue-600 text-white"><AlignCenter size={13} /></span>
          <span className="flex-1 py-1 rounded flex justify-center text-slate-500"><AlignRight size={13} /></span>
        </div>
        <div className="bg-slate-950 border border-slate-700/80 rounded-lg p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-slate-200 font-medium flex items-center gap-1">Center Place <CalloutBadge n={2} /></span>
            <div className="flex items-center gap-1">
              <span className="font-mono text-amber-300 font-bold">28%</span>
              <span className="px-1 py-0.5 rounded bg-slate-800 text-cyan-300 text-[9px] border border-slate-700">Mid</span>
            </div>
          </div>
          <div className="relative h-2 rounded-full bg-slate-800">
            <div className="absolute left-0 top-0 bottom-0 w-[28%] rounded-full bg-amber-500" />
            <div className="absolute left-[28%] top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-slate-950 shadow" />
          </div>
          <div className="flex justify-between text-[8px] text-slate-500">
            <span>Box Left</span>
            <span>50%</span>
            <span>Box Right</span>
          </div>
        </div>
      </div>

      {/* Live canvas preview */}
      <div className="rounded-xl bg-[#f7f2e8] border border-amber-200 p-4 sm:p-5 text-center space-y-3 overflow-hidden">
        <div className="text-[11px] font-semibold text-stone-700">
          මුළුතැන්ගෙය සහ වැසිකිලි පද්ධතිය සහිත නව සිවුමහල් ගොඩනැගිල්ල සඳහා
        </div>
        <div className="flex items-center gap-1.5 text-xs text-stone-800 font-semibold">
          <span className="shrink-0">පින්වත්</span>
          {/* Cyan dashed Auto-Fit box */}
          <div className="relative flex-1 h-9 border-2 border-dashed border-cyan-500 rounded-sm flex items-center">
            <span className="absolute inset-x-0 bottom-1 border-b border-dotted border-stone-500" />
            {/* Amber vertical custom center marker */}
            <div className="absolute top-[-5px] bottom-[-5px] left-[28%] border-l-2 border-dashed border-amber-500">
              <span className="absolute -top-1.5 -left-[5px] w-2.5 h-2.5 bg-amber-500 rotate-45 block" />
            </div>
            {/* Text centered at 28% */}
            <span className="absolute left-[28%] -translate-x-1/2 text-[12px] sm:text-[13px] font-bold text-blue-950 whitespace-nowrap">
              සමාධි නිසංසලා
            </span>
          </div>
          <span className="shrink-0">විසින්</span>
        </div>
        <div className="text-[10px] text-amber-800 bg-amber-100 border border-amber-300/80 rounded-lg px-2.5 py-1 inline-block">
          ඇම්බර් සලකුණ = අලුත් Center ලක්ෂ්‍යය (28%)
        </div>
      </div>
    </div>
  </div>
);

const DataListScreenshot: React.FC = () => (
  <div className="space-y-2.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 flex-1 min-w-[140px] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[10px] text-slate-400">
        <Search size={11} /> Search name or town...
      </div>
      <div className="flex flex-wrap items-center gap-1 text-[10px]">
        <span className="px-2 py-1 rounded bg-teal-600 text-white font-semibold">5-Day</span>
        <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-400">Month</span>
        <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-400">All</span>
        <span className="px-2 py-1 rounded bg-sky-600/20 border border-sky-500/40 text-sky-300 flex items-center gap-1">
          <RefreshCw size={10} /> Refresh API
        </span>
        <span className="px-2 py-1 rounded bg-amber-600/20 border border-amber-500/40 text-amber-300 flex items-center gap-1">
          <FileUp size={10} /> Import
        </span>
      </div>
    </div>

    <div className="rounded-xl border border-slate-800 overflow-x-auto bg-slate-900/70">
      <table className="w-full text-left text-[10px] sm:text-[11px]">
        <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
          <tr>
            <th className="px-2.5 py-1.5">#</th>
            <th className="px-2.5 py-1.5">නම (Sample)</th>
            <th className="px-2.5 py-1.5">දිනය</th>
            <th className="px-2.5 py-1.5 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/80 text-slate-200">
          {[
            { id: "101", name: "ගල්නෑව පදිංචි කමල් පෙරේරා මහතා", date: "2026-04-14" },
            { id: "102", name: "කුරුණෑගල පදිංචි නිමාලි සිල්වා මහත්මිය", date: "2026-04-15" },
          ].map((r) => (
            <tr key={r.id}>
              <td className="px-2.5 py-2 font-mono text-slate-400">{r.id}</td>
              <td className="px-2.5 py-2">{r.name}</td>
              <td className="px-2.5 py-2 font-mono text-violet-300">{r.date}</td>
              <td className="px-2.5 py-2 text-right">
                <span className="px-2 py-0.5 rounded bg-emerald-600 text-white font-semibold text-[10px]">
                  Load
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
);

const ImportScreenshot: React.FC = () => (
  <div className="space-y-2.5">
    <div className="flex flex-wrap items-center justify-between gap-2 bg-sky-500/10 border border-sky-500/30 rounded-lg px-3 py-1.5 text-[10px] text-sky-200">
      <span className="flex items-center gap-1.5"><Tag size={11} /> Combine fields with <b>Multi-Tag</b>:</span>
      <code className="bg-slate-950 px-2 py-0.5 rounded border border-slate-700 text-emerald-300">
        &lt;town&gt; පදිංචි &lt;name&gt;
      </code>
    </div>

    <div className="space-y-1.5 text-[11px]">
      <div className="grid grid-cols-[1fr_auto_1.3fr] items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2">
        <span className="text-slate-200 font-medium">නම <span className="text-[9px] text-slate-500 ml-1">TEXT</span></span>
        <span className="text-slate-500">→</span>
        <div className="flex items-center gap-1.5">
          <span className="flex-1 bg-slate-950 border border-emerald-500/50 rounded px-2 py-1 text-[10px] font-mono text-emerald-300 truncate">
            &lt;town&gt; පදිංචි &lt;name&gt;
          </span>
          <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[9px] text-amber-300 shrink-0">Multi-Tag</span>
        </div>
      </div>

      <div className="grid grid-cols-[1fr_auto_1.3fr] items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2">
        <span className="text-slate-200 font-medium">දිනය <span className="text-[9px] text-slate-500 ml-1">DATE</span></span>
        <span className="text-slate-500">→</span>
        <span className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[10px] font-mono text-sky-300">
          date (column)
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 border border-amber-500/40 rounded-lg px-3 py-2">
        <span className="text-amber-300 font-medium flex items-center gap-1.5 text-[10px]">
          <ArrowUpDown size={12} /> Sort By Field (CSV):
          <CalloutBadge n={1} />
        </span>
        <div className="flex items-center gap-1.5 text-[10px]">
          <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-white">id</span>
          <span className="px-2 py-0.5 rounded bg-amber-600 text-white font-semibold">Ascending ↑</span>
          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400">Descending ↓</span>
        </div>
      </div>
    </div>
  </div>
);

const ApiScreenshot: React.FC = () => (
  <div className="space-y-2.5 text-[10px] sm:text-[11px]">
    <div className="flex items-center gap-1.5">
      <span className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-sky-400 font-bold">GET</span>
      <div className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-300 truncate">
        https://example.com/api/records?limit=500
      </div>
    </div>

    <div className="rounded-xl border border-amber-500/35 bg-amber-500/5 p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-amber-200 font-semibold flex items-center gap-1.5">
          <Lock size={12} className="text-amber-400" /> Login First &amp; Use Returned Cookie
        </span>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[9px] font-semibold">
          <ShieldCheck size={10} /> Encrypted in DB
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        <div className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-400 font-mono">
          Username: sample_user
        </div>
        <div className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-400 font-mono">
          Password: ••••••••
        </div>
      </div>
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-600/20 border border-amber-500/40 text-amber-300 text-[10px] font-semibold">
        <Globe size={11} /> Login &amp; Capture Cookie
      </div>
    </div>

    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-violet-300 flex items-center gap-1.5">
        <input type="checkbox" checked readOnly className="accent-violet-500" /> Use current year for dates (2026)
      </span>
      <span className="px-2.5 py-1 rounded-lg bg-sky-600 text-white font-semibold text-[10px]">
        Load Live Records (No DB Save)
      </span>
    </div>
  </div>
);

const GroupingScreenshot: React.FC = () => (
  <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr] gap-3 items-center">
    <div className="space-y-2 bg-slate-900 border border-slate-800 rounded-xl p-3 text-[10px]">
      <div className="flex items-center justify-between">
        <span className="text-fuchsia-300 font-semibold flex items-center gap-1.5">
          <ListOrdered size={12} /> Group By Field
        </span>
        <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-white">දිනය</span>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <span className="py-1 text-center rounded bg-fuchsia-600 text-white font-semibold">Columns</span>
        <span className="py-1 text-center rounded bg-slate-950 border border-slate-800 text-slate-400">Inline</span>
      </div>
      <div className="space-y-1 text-slate-300">
        <div className="flex items-center gap-1.5"><CheckCircle2 size={11} className="text-emerald-400" /> Item Numbering (1, 2, 3...)</div>
        <div className="flex items-center gap-1.5"><CheckCircle2 size={11} className="text-emerald-400" /> Group Total Calculation</div>
        <div className="flex items-center gap-1.5"><CheckCircle2 size={11} className="text-emerald-400" /> Rules: Male / Female / Multiple</div>
      </div>
    </div>

    <div className="rounded-xl bg-[#f7f2e8] border border-amber-300 p-3 text-stone-900 space-y-1.5">
      <div className="text-center text-[10px] font-bold text-rose-900 border-b border-amber-300/80 pb-1">
        2026 බක් 14 — සමූහගත කාඩ්පත
      </div>
      <div className="text-[11px] font-medium space-y-0.5 pl-1">
        <div>1. කමල් පෙරේරා මහතා — 5,000/=</div>
        <div>2. නිමාලි සිල්වා මහත්මිය — 5,000/=</div>
      </div>
      <div className="text-right text-[10px] font-bold text-emerald-800 border-t border-amber-300/80 pt-1">
        මුළු එකතුව: 10,000/=
      </div>
    </div>
  </div>
);

const ExportScreenshot: React.FC = () => (
  <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-semibold">
      <span className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white flex items-center gap-1.5">
        <Copy size={12} className="text-cyan-400" /> Copy Image
      </span>
      <span className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white flex items-center gap-1.5">
        <Download size={12} /> Download
      </span>
      <span className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white flex items-center gap-1.5">
        <Share2 size={12} className="text-sky-400" /> Share
      </span>
      <span className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white flex items-center gap-1.5">
        <MessageCircle size={12} /> WhatsApp
      </span>
      <span className="px-2.5 py-1.5 rounded-lg bg-violet-600 text-white flex items-center gap-1.5">
        <Printer size={12} /> Print
      </span>
      <span className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white flex items-center gap-1.5">
        <FileDown size={12} /> PDF
      </span>
    </div>

    <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-1.5 max-w-sm mx-auto">
      <div className="flex items-center justify-between text-[10px]">
        <span className="text-slate-300 font-medium">Generating PDF... (12 / 24)</span>
        <span className="text-rose-400 font-semibold">Cancel</span>
      </div>
      <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
        <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500" />
      </div>
    </div>
  </div>
);

const FaqScreenshot: React.FC = () => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
    <div className="rounded-xl border border-rose-500/40 bg-rose-500/5 p-3 space-y-1.5">
      <div className="flex items-center gap-1.5 text-rose-300 font-bold text-[10px] uppercase">
        <AlertTriangle size={12} /> වැරදි සැකසුම
      </div>
      <div className="rounded-lg bg-amber-50 px-2.5 py-2 text-center font-mono text-rose-900 text-xs">
        50,000&#64;000/ • mkaoyi
      </div>
      <p className="text-[10px] text-slate-300 leading-relaxed">
        FM ෆොන්ට් එකට Unicode Mode තේරූ විට හෝ සංකේත නොගැළපෙන විට අකුරු විකෘති වේ.
      </p>
    </div>

    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3 space-y-1.5">
      <div className="flex items-center gap-1.5 text-emerald-300 font-bold text-[10px] uppercase">
        <CheckCircle2 size={12} /> නිවැරදි සැකසුම
      </div>
      <div className="rounded-lg bg-amber-50 px-2.5 py-2 text-center font-bold text-blue-950 text-xs">
        50,000/= • පනස්දහසක
      </div>
      <p className="text-[10px] text-slate-300 leading-relaxed">
        FM ෆොන්ට් සඳහා FM Mode තෝරන්න. API දත්ත නොපෙන්වන්නේ නම් <b>Refresh API</b> ක්ලික් කරන්න.
      </p>
    </div>
  </div>
);

function renderScreenshotContent(sectionId: string): React.ReactNode {
  switch (sectionId) {
    case "start":
      return <StartScreenshot />;
    case "projects":
      return <ProjectsScreenshot />;
    case "fonts":
      return <FontsScreenshot />;
    case "layers":
      return <LayersScreenshot />;
    case "price":
      return <PriceScreenshot />;
    case "canvas":
      return <CanvasScreenshot />;
    case "datalist":
      return <DataListScreenshot />;
    case "import":
      return <ImportScreenshot />;
    case "api":
      return <ApiScreenshot />;
    case "grouping":
      return <GroupingScreenshot />;
    case "export":
      return <ExportScreenshot />;
    case "faq":
      return <FaqScreenshot />;
    default:
      return null;
  }
}

export const GuideScreenshot: React.FC<{
  sectionId: string;
  onZoom?: (sectionId: string) => void;
  isZoomed?: boolean;
}> = ({ sectionId, onZoom, isZoomed }) => {
  const meta = SCREENSHOT_META[sectionId];
  const content = renderScreenshotContent(sectionId);
  if (!meta || !content) return null;

  return (
    <div className="space-y-1.5">
      <MockWindowFrame
        barTitle={meta.title}
        onZoom={onZoom ? () => onZoom(sectionId) : undefined}
        isZoomed={isZoomed}
      >
        {content}
      </MockWindowFrame>
      <p className="text-[11px] text-slate-400 leading-relaxed px-1">
        <span className="text-emerald-400 font-semibold">උදාහරණ රූපය: </span>
        {meta.caption}
        {!isZoomed && onZoom && (
          <span className="text-slate-500 ml-1">(විශාල කර බැලීමට ක්ලික් කරන්න)</span>
        )}
      </p>
    </div>
  );
};
