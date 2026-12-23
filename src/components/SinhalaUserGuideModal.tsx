import React, { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  X,
  Search,
  UserCircle,
  FolderKanban,
  Type,
  Layers,
  Coins,
  Move,
  Database,
  FileUp,
  Globe,
  ListOrdered,
  Download,
  HelpCircle,
  Lightbulb,
  Keyboard,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { cn } from "@/src/lib/utils";
import { GuideScreenshot, SCREENSHOT_META } from "./UserGuideScreenshots";

interface SinhalaUserGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface GuideStep {
  title: string;
  description: string;
}

interface GuideExample {
  label: string;
  input: string;
  output: string;
}

interface GuideFaq {
  question: string;
  answer: string;
}

interface GuideSection {
  id: string;
  title: string;
  shortTitle: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  accentClass: string;
  badgeClass: string;
  summary: string;
  keywords: string[];
  steps?: GuideStep[];
  highlights?: string[];
  examples?: GuideExample[];
  tips?: string[];
  warnings?: string[];
  shortcuts?: { keys: string; action: string }[];
  faqs?: GuideFaq[];
}

const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: "start",
    title: "1. ආරම්භය සහ ගිණුම් කළමනාකරණය",
    shortTitle: "ආරම්භය සහ ගිණුම",
    icon: UserCircle,
    accentClass: "text-sky-400",
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    summary:
      "Punyanumodana Card යෙදුමට පිවිසීම, මුරපද වෙනස් කිරීම සහ ගිණුම් මෙනුවේ (Account Menu) ඇති සියලුම පහසුකම් භාවිතා කරන ආකාරය.",
    keywords: [
      "login",
      "account",
      "password",
      "change password",
      "sign out",
      "admin",
      "users",
      "metrics",
      "ගිණුම",
      "මුරපදය",
      "පරිපාලක",
    ],
    steps: [
      {
        title: "ගිණුමට පිවිසීම (Sign In)",
        description:
          "ඔබගේ පරිශීලක නාමය (Username) සහ මුරපදය (Password) ඇතුළත් කර පද්ධතියට පිවිසෙන්න. නව පරිශීලකයෙකුට පරිපාලක (Admin) මගින් ගිණුමක් සාදාගත හැක.",
      },
      {
        title: "ගිණුම් මෙනුව (Account Menu) විවෘත කිරීම",
        description:
          "ඉහළ දකුණු කෙළවරේ ඇති ඔබගේ නම සහිත බොත්තම මත ක්ලික් කිරීමෙන් Change Password, Manage Fonts, User Guide (සිංහල) සහ Sign Out විකල්ප වෙත පිවිසිය හැක.",
      },
      {
        title: "මුරපදය වෙනස් කිරීම (Change Password)",
        description:
          "Account Menu → Change Password තෝරා, දැනට පවතින මුරපදය සහ නව මුරපදය ඇතුළත් කර යාවත්කාලීන කරන්න.",
      },
      {
        title: "පරිපාලක (Admin) පහසුකම්",
        description:
          "Admin ගිණුම් සඳහා අමතරව Manage Users (නව පරිශීලකයින් එක් කිරීම/ඉවත් කිරීම) සහ Creation Metrics (එක් එක් ප්‍රොජෙක්ට් එකෙන් සාදන ලද, පිටපත් කළ, බාගත කළ හා බෙදාගත් කාඩ්පත් ගණන බැලීම) ලබා දේ.",
      },
    ],
    tips: [
      "පොදු පරිගණකයකින් භාවිතා කර අවසන් වූ පසු Account Menu → Sign Out ක්ලික් කර ආරක්ෂිතව ඉවත් වන්න.",
    ],
  },
  {
    id: "projects",
    title: "2. ප්‍රොජෙක්ට් (Projects) සෑදීම සහ කළමනාකරණය",
    shortTitle: "ප්‍රොජෙක්ට්",
    icon: FolderKanban,
    accentClass: "text-blue-400",
    badgeClass: "bg-blue-500/15 text-blue-300 border-blue-500/30",
    summary:
      "විවිධ පුණ්‍යානුමෝදනා කාඩ්පත්, ආරාධනා පත්‍ර හෝ සහතික සඳහා වෙන වෙනම ප්‍රොජෙක්ට් සාදා, පිටපත් කර, Lock කර ආරක්ෂිතව තබාගැනීම.",
    keywords: [
      "project",
      "create",
      "upload",
      "image",
      "duplicate",
      "copy",
      "lock",
      "unlock",
      "rename",
      "delete",
      "default image",
      "ප්‍රොජෙක්ට්",
      "පිටපත්",
      "පින්තූරය",
    ],
    steps: [
      {
        title: "නව ප්‍රොජෙක්ට් එකක් සෑදීම",
        description:
          "ඉහළ තීරුවේ ඇති '+' බොත්තම හෝ Project List තුළ ඇති New Project විකල්පය තෝරා, කාඩ්පතේ පසුබිම් පින්තූරය (Background Image) උඩුගත (Upload) කරන්න.",
      },
      {
        title: "ප්‍රොජෙක්ට් පිටපත් කිරීම (Copy / Duplicate)",
        description:
          "ප්‍රොජෙක්ට් එකේ '⋮' (More) මෙනුවෙන් Copy තෝරන්න. එවිට පහත දේවල් පිටපත් කළ යුතුද යන්න තෝරාගත හැක: සුරැකි දත්ත ලැයිස්තුව (Data List), සමූහගත සැකසුම් (Group Settings) සහ Lock තත්ත්වය (Keep Lock Status).",
      },
      {
        title: "ප්‍රොජෙක්ට් එක Lock / Unlock කිරීම",
        description:
          "ලේයර් වල පිහිටීම සකස් කර අවසන් වූ පසු වැරදීමකින් ඒවා එහා මෙහා නොවීමට Lock කරන්න. නැවත පිහිටීම වෙනස් කිරීමට අවශ්‍ය නම් Unlock කරන්න.",
      },
      {
        title: "පෙරනිමි පින්තූරය (Default Image) මාරු කිරීම",
        description:
          "සකස් කළ ලේයර් නැති නොකරම පසුබිම් පින්තූරය පමණක් අලුත් එකකින් මාරු කරගත හැක.",
      },
      {
        title: "නම වෙනස් කිරීම, මැකීම සහ වර්ග කිරීම (Sort)",
        description:
          "ප්‍රොජෙක්ට් මෙනුවෙන් Rename හෝ Delete කළ හැක. ප්‍රොජෙක්ට් ලැයිස්තුව මෑතකදී භාවිතා කළ පිළිවෙලට (Recent) හෝ වැඩිපුර කාඩ් සෑදූ පිළිවෙලට (Creations) පෙළගස්වන්න.",
      },
    ],
    tips: [
      "එකම ආකෘතියේ කාඩ්පත් කිහිපයක් අවශ්‍ය නම්, මුලින් එකක් හොඳින් සකස් කර Copy කරගැනීමෙන් විශාල කාලයක් ඉතිරි කරගත හැක.",
    ],
  },
  {
    id: "fonts",
    title: "3. ෆොන්ට් කළමනාකරණය (FM සහ Unicode)",
    shortTitle: "ෆොන්ට් (FM/Uni)",
    icon: Type,
    accentClass: "text-violet-400",
    badgeClass: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    summary:
      "සිංහල කාඩ්පත් සඳහා FM (Legacy) සහ Unicode ෆොන්ට් නිවැරදිව තෝරාගැනීම, අලුත් ෆොන්ට් උඩුගත කිරීම සහ පෙරනිමි ෆොන්ට් සැකසීම.",
    keywords: [
      "font",
      "manage fonts",
      "fm",
      "unicode",
      "abhaya",
      "basuru",
      "ttf",
      "otf",
      "woff",
      "ෆොන්ට්",
      "අකුරු",
      "යුනිකෝඩ්",
    ],
    steps: [
      {
        title: "Manage Fonts විවෘත කිරීම",
        description:
          "Account Menu → Manage Fonts තෝරා, ඔබගේ පරිගණකයේ ඇති .ttf, .otf, .woff හෝ .woff2 ෆොන්ට් ගොනු උඩුගත කරන්න. ඔබ නිතර භාවිතා කරන ෆොන්ට් 'Selected' ලෙස තෝරාගත හැක.",
      },
      {
        title: "FM සහ Unicode ෆොන්ට් අතර වෙනස හඳුනාගැනීම",
        description:
          "FM Abhaya, FM Basuru, FM Derana වැනි ෆොන්ට් legacy (FM) ෆොන්ට් වේ. UN-* හෝ System Sans වැනි ෆොන්ට් Unicode ෆොන්ට් වේ.",
      },
      {
        title: "පෙරනිමි (Default) ෆොන්ට් සැකසුම්",
        description:
          "නව ලේයර් එකක් එක් කරන විට ස්වයංක්‍රීයව ලැබිය යුතු ෆොන්ට් එක, අකුරු ප්‍රමාණය (Size) සහ වර්ණය (Color) Manage Fonts තුළින් සකසා තබාගත හැක.",
      },
    ],
    highlights: [
      "FM ෆොන්ට් තෝරා ඇති විට යෙදුම ස්වයංක්‍රීයව සිංහල අකුරු FM කේත වලට හරවයි.",
      "ෆොන්ට් තේරීමේ dropdown මෙනුවේ Search හා All / Selected ටැබ් මගින් ඉක්මනින් ෆොන්ට් සොයාගත හැක.",
    ],
    warnings: [
      "ඔබ FM ෆොන්ට් එකක් තෝරා තිබියදී 'Unicode' mode එක තෝරා ඇත්නම් (හෝ අනෙක් අතට), කාඩ්පතේ අකුරු වැරදි ලෙස දිස්වේ. ෆොන්ට් වර්ගය හා Mode එක සැමවිටම ගැළපිය යුතුය.",
    ],
  },
  {
    id: "layers",
    title: "4. ලේයර් (Layers) වර්ග සහ සැකසීම",
    shortTitle: "ලේයර් වර්ග",
    icon: Layers,
    accentClass: "text-cyan-400",
    badgeClass: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
    summary:
      "කාඩ්පත මත නම්, දිනය, ලැයිස්තු තේරීම්, මුදල් සහ අමතර පසුපස වචන (Suffix) එක් කරන ලේයර් වර්ග හඳුනාගැනීම.",
    keywords: [
      "layer",
      "text",
      "date",
      "list",
      "price",
      "suffix",
      "sinhala month",
      "option label",
      "ලේයර්",
      "දිනය",
      "ලැයිස්තුව",
      "මිල",
    ],
    steps: [
      {
        title: "Text Layer (සාමාන්‍ය පෙළ)",
        description:
          "දායකයාගේ නම, ලිපිනය, පුණ්‍යකර්මයේ විස්තරය වැනි ඕනෑම පෙළක් සඳහා භාවිතා කරයි. Bold, Italic, Underline, Align සහ Max Width සැකසුම් යෙදිය හැක.",
      },
      {
        title: "Date Layer (දිනය)",
        description:
          "දිනයක් තෝරාගත් විට එය සිංහල මාස නාමය (Sinhala Month) සමඟ පෙන්වයි. වර්ෂය, මාසය, දිනය වෙන වෙනම පෙන්වීමට/සැඟවීමට (Year / Month / Day toggles), මාසයේ අකුරු ප්‍රමාණය වෙනස් කිරීමට (Month Font Size) සහ දිනය අගට එක්වන වචනය (Date Suffix — උදා: දින) සැකසීමට හැක.",
      },
      {
        title: "List Layer (තේරීම් ලැයිස්තුව)",
        description:
          "නිතර භාවිතා වන වචන (උදා: පූජාවන්, තනතුරු, මහතා/මහත්මිය) ලැයිස්තුවක් ලෙස ඇතුළත් කර dropdown එකකින් පහසුවෙන් තෝරාගත හැක. අවශ්‍ය නම් ඊට සම්බන්ධ Option Label එකක්ද සෑදිය හැක.",
      },
      {
        title: "Price / Number Layer (මුදල් / අංක)",
        description:
          "මුදල් අගයන් දහස් බෙදුම් (commas) හා අග ප්‍රත්‍ය (suffix) සමඟ පෙන්වන අතර සිංහල වචනවලින් මුදල ස්වයංක්‍රීයව ලියන Linked Label ලේයරයක්ද එක් කළ හැක.",
      },
      {
        title: "Suffix List සහ Suffix Line",
        description:
          "නමක් අගට 'මහතා', 'මහත්මිය', 'පවුලේ සැම' වැනි පසුපස වචන (Suffix) එක් කිරීමට Suffix List භාවිතා කරන්න. අවශ්‍ය නම් දෙකම එකම පේළියක (inline) හෝ Suffix Line Drawing මගින් පෙන්විය හැක.",
      },
    ],
  },
  {
    id: "price",
    title: "5. මිල ලේයරය (Price Layer) සහ සිංහල වචන",
    shortTitle: "මිල සහ සිංහල වචන",
    icon: Coins,
    accentClass: "text-emerald-400",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    summary:
      "මුදල් අගයන් පහසුවෙන් තෝරාගැනීම, Price Suffix සැකසීම සහ සිංහල වචන අගට 'ක' ප්‍රත්‍යය (පන්දහස / පන්දහසක) තෝරන ආකාරය.",
    keywords: [
      "price",
      "amount",
      "5000",
      "50000",
      "suffix",
      "option label",
      "sinhala words",
      "word ending",
      "පන්දහස",
      "පන්දහසක",
      "මිල",
      "රුපියල්",
    ],
    steps: [
      {
        title: "ඉක්මන් මිල බොත්තම් (Quick Price Presets)",
        description:
          "500, 1000, 5000, 10000, 50000 වැනි නිතර භාවිතා වන මිල ගණන් එක් ක්ලික් එකකින් තෝරාගන්න. Pre-entered Prices කොටසින් ඔබට අවශ්‍ය මිල ගණන් එකතු කිරීමට හෝ ඉවත් කිරීමට හැක.",
      },
      {
        title: "Price Ending Suffix තේරීම",
        description:
          "මුදල අගට දිස්වන සලකුණ Auto, /=, $= (FM) හෝ /- ලෙස තෝරාගත හැක. FM ෆොන්ට් සමඟ 50,000 නිවැරදිව පෙන්වීමට Image Canvas Output preview එක පරීක්ෂා කරන්න.",
      },
      {
        title: "Sinhala Font Mode (FM Font / Unicode)",
        description:
          "මුදල සිංහල වචන වලින් ලියන විට, Label ලේයරයට තෝරා ඇති ෆොන්ට් එක අනුව 'FM Font' හෝ 'Unicode' යන්න තෝරන්න.",
      },
      {
        title: "Option Label (Sinhala Words) සක්‍රිය කිරීම",
        description:
          "මෙය සක්‍රිය (ON) කළ විට කාඩ්පතේ වෙනම ලේයරයක් සෑදී මුදල් අගය ස්වයංක්‍රීයව සිංහල වචන වලින් ලියැවේ. 'Edit Label Layer →' මගින් එම වචන ලේයරයේ ෆොන්ට්, වර්ණය සහ පිහිටීම සකස් කළ හැක.",
      },
      {
        title: "Word Ending විකල්පය (පන්දහස / පන්දහසක)",
        description:
          "ඇතැම් කාඩ්පත්වල 'රුපියල් පන්දහස' ලෙසත්, ඇතැම් ඒවායේ 'රුපියල් පන්දහසක පුණ්‍යකර්මයක්' ලෙසත් අවශ්‍ය වේ. Word Ending toggle එකෙන් ඔබට එක් එක් ප්‍රොජෙක්ට් එකට අදාළව සාමාන්‍ය ආකාරය හෝ 'ක' අගය සහිත ආකාරය තෝරාගත හැක.",
      },
    ],
    examples: [
      {
        label: "සාමාන්‍ය ආකාරය (Default)",
        input: "5000",
        output: "පන්දහස",
      },
      {
        label: "ක ප්‍රත්‍යය සමඟ ('ක' Ending)",
        input: "5000",
        output: "පන්දහසක",
      },
      {
        label: "විශාල අගයන් ('ක' Ending)",
        input: "50000",
        output: "පනස්දහසක",
      },
    ],
  },
  {
    id: "canvas",
    title: "6. ස්ථානගත කිරීම, Align, Zoom සහ Snap Guides",
    shortTitle: "ස්ථානගත කිරීම",
    icon: Move,
    accentClass: "text-indigo-400",
    badgeClass: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    summary:
      "කැන්වස් එක මත ලේයර් නිවැරදිව පෙළගැස්වීම, දිගු නම් ස්වයංක්‍රීයව හැඩගැස්වීම, Zoom සහ ලේයර් Export/Import කිරීම.",
    keywords: [
      "drag",
      "align",
      "center place",
      "center slider",
      "distribute",
      "snap",
      "zoom",
      "undo",
      "max width",
      "wrap",
      "shrink",
      "preview",
      "edit",
      "hide",
      "export layers",
      "import layers",
      "පෙළගැස්වීම",
      "විශාලනය",
    ],
    steps: [
      {
        title: "Drag & Drop සහ Arrow Keys",
        description:
          "Edit ප්‍රකාරයේදී ලේයර් එකක් මවුසයෙන් හෝ ඇඟිල්ලෙන් ඇදගෙන යා හැක. සියුම් වෙනස්කම් සඳහා Arrow Keys (← ↑ → ↓) හෝ වේගයෙන් ගෙනයාමට Shift + Arrow Keys භාවිතා කරන්න.",
      },
      {
        title: "Center Alignment — Center Place Slider",
        description:
          "Center Alignment තෝරා ඇති විට පහළින්ම දිස්වන 'Center Place' slider එක මගින් මැද ලක්ෂ්‍යය (center anchor) වමට හෝ දකුණට සකස් කළ හැක. Auto-Fit Width (Box) සක්‍රිය නම් කොටුව තුළ ඇම්බර් පාට සලකුණක් සමඟ එය සජීවීව පෙන්වයි. 'Mid' බොත්තමෙන් නැවත 50% මැදට ගෙන යා හැක.",
      },
      {
        title: "Snap Guides (චුම්බක මාර්ගෝපදේශ)",
        description:
          "Snap සක්‍රියව තිබියදී ලේයරයක් කාඩ්පතේ මැදට හෝ වෙනත් ලේයරයකට සමපාත වන විට රතු/නිල් මාර්ගෝපදේශ රේඛා ස්වයංක්‍රීයව පෙන්වයි.",
      },
      {
        title: "Multi-Select සහ Alignment Tools",
        description:
          "ලේයර් කිහිපයක් එකවර තෝරාගෙන Left / Center / Right / Top / Middle / Bottom පෙළගැස්වීමට හා සමාන පරතරයකින් Distribute කිරීමට හැක.",
      },
      {
        title: "Max Width Overflow (Shrink / Wrap)",
        description:
          "දායකයාගේ නම දිගු වූ විට කාඩ්පතේ සීමාවෙන් පිටතට නොයාමට Max Width සකසන්න. එවිට අකුරු කුඩා කිරීම (Shrink) හෝ දෙවන පේළියට කැඩීම (Wrap + Line 2 Offset) තෝරාගත හැක.",
      },
      {
        title: "Undo, Hide (Eye), Zoom සහ Export/Import Layers",
        description:
          "අවසන් වෙනස අවලංගු කිරීමට Undo බොත්තමද, ලේයරයක් තාවකාලිකව සැඟවීමට ඇස (Eye) අයිකනයද, සියුම්ව බැලීමට Zoom (- / % / +) ද භාවිතා කරන්න. ලේයර් සැකසුම් වෙනත් ප්‍රොජෙක්ට් එකකට ගෙනයාමට Export / Import Layers පහසුකම ඇත.",
      },
    ],
  },
  {
    id: "datalist",
    title: "7. සුරැකි දත්ත ලැයිස්තුව (Saved Data List)",
    shortTitle: "දත්ත ලැයිස්තුව",
    icon: Database,
    accentClass: "text-teal-400",
    badgeClass: "bg-teal-500/15 text-teal-300 border-teal-500/30",
    summary:
      "දායකයින්ගේ දත්ත එකම තැනක සුරැකිව තබාගෙන සෙවීම, දින අනුව පෙරීම (Filter) සහ කාඩ්පතට ඉක්මනින් යොදාගැනීම.",
    keywords: [
      "data list",
      "saved",
      "record",
      "filter",
      "search",
      "date filter",
      "5 day",
      "month",
      "load",
      "reset after copy",
      "දත්ත",
      "ලැයිස්තුව",
      "සෙවීම",
    ],
    steps: [
      {
        title: "දත්ත ලැයිස්තුව විවෘත කිරීම",
        description:
          "ප්‍රොජෙක්ට් එකේ 'Data List' බොත්තම මත ක්ලික් කර සුරැකි දත්ත ලැයිස්තුව (Saved Data List) විවෘත කරන්න.",
      },
      {
        title: "වාර්තා (Records) එක් කිරීම, සංස්කරණය සහ මැකීම",
        description:
          "Add Record මගින් නව දායක දත්ත එකතු කරන්න. වගුවේ කොටුවක් මත ක්ලික් කර එම ස්ථානයේදීම ඉක්මන් සංස්කරණය (Quick Edit) කළ හැක.",
      },
      {
        title: "සෙවීම (Search) සහ දින පෙරහන් (Date Filters)",
        description:
          "නම/විස්තර අනුව Search කරන්න. දින ලේයරයක් ඇත්නම් ඉදිරි දින 5 (5-Day Schedule), මාසය (Month) හෝ සියල්ල (All) ලෙස පෙරා බැලිය හැක. ඔබ නිතර භාවිතා කරන පෙරහන Default Filter ලෙස සුරකින්න.",
      },
      {
        title: "කාඩ්පතට දත්ත යෙදීම (Load to Canvas)",
        description:
          "ඕනෑම පේළියක Load බොත්තම ක්ලික් කළ විට එම පුද්ගලයාගේ දත්ත සියල්ල ක්ෂණිකව කාඩ්පතට වැටේ. 'Reset After Copy' සක්‍රිය කළහොත් කාඩ්පත Copy කළ පසු පෝරමය ඊළඟ දායකයා සඳහා ස්වයංක්‍රීයව හිස් වේ.",
      },
    ],
  },
  {
    id: "import",
    title: "8. CSV / JSON ආනයනය සහ Field Matching",
    shortTitle: "CSV / JSON Import",
    icon: FileUp,
    accentClass: "text-amber-400",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    summary:
      "Excel/CSV හෝ JSON ගොනු වලින් දත්ත සිය ගණනක් එකවර ආනයනය කර, තීරු ගළපා, Multi-Tag සහ Sort By සැකසීම.",
    keywords: [
      "csv",
      "json",
      "import",
      "mapping",
      "field matching",
      "multi-tag",
      "sort by",
      "ascending",
      "descending",
      "append",
      "replace",
      "ආනයනය",
      "පෙළගැස්ම",
    ],
    steps: [
      {
        title: "CSV හෝ JSON ගොනුව උඩුගත කිරීම",
        description:
          "Data List තුළ Import CSV/JSON තෝරා ඔබගේ ගොනුව උඩුගත කරන්න. ගොනුවේ ඇති සියලුම තීරු (columns) ස්වයංක්‍රීයව හඳුනාගනී.",
      },
      {
        title: "Field Matching (තීරු ගැළපීම)",
        description:
          "එක් එක් ප්‍රොජෙක්ට් ලේයරයට අදාළ CSV/JSON තීරුව dropdown මෙනුවෙන් තෝරන්න. වෙනම නමක් පෙන්වීමට අවශ්‍ය නම් 'Record Name (Optional)' සඳහාද තීරුවක් තෝරාගත හැක.",
      },
      {
        title: "Multi-Tag (තීරු කිහිපයක් එකට එකතු කිරීම)",
        description:
          "ලේයරයක් ඉදිරියේ ඇති 'Multi-Tag' බොත්තම ක්ලික් කර තීරු කිහිපයක් සහ සිංහල වචන එකට ඈඳා පෙන්විය හැක.",
      },
      {
        title: "Sort By Field (Ascending / Descending)",
        description:
          "දත්ත පෙළගැස්වීම සඳහා CSV/JSON හි ඇති ඕනෑම තීරුවක් (එය කාඩ්පතේ ලේයරයක් නොවුණත් — උදා: id හෝ date) Sort By ලෙස තෝරාගෙන Ascending (A–Z / 1–9) හෝ Descending (Z–A / 9–1) තෝරන්න.",
      },
      {
        title: "Append හෝ Replace",
        description:
          "දැනට ඇති දත්ත වලට අලුත් දත්ත එකතු කිරීමට Append ද, පැරණි දත්ත වෙනුවට අලුත් දත්ත පමණක් තබාගැනීමට Replace ද තෝරන්න.",
      },
    ],
    examples: [
      {
        label: "Multi-Tag ආකෘතිය (Pattern)",
        input: "<town> පදිංචි <name>",
        output: "ගල්නෑව පදිංචි කමල් පෙරේරා",
      },
    ],
  },
  {
    id: "api",
    title: "9. Live API දත්ත සම්බන්ධ කිරීම",
    shortTitle: "Live API",
    icon: Globe,
    accentClass: "text-sky-400",
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    summary:
      "වෙනත් වෙබ් අඩවියක/පද්ධතියක API එකකින් නැවුම් දත්ත සජීවීව (Live) ලබාගැනීම, Login Cookie සැකසීම සහ ආරක්ෂිතව මුරපද සුරැකීම.",
    keywords: [
      "api",
      "live",
      "json",
      "get",
      "post",
      "login",
      "cookie",
      "encrypt",
      "refresh api",
      "current year",
      "array path",
      "headers",
      "සජීවී",
      "මුරපද",
    ],
    steps: [
      {
        title: "API Endpoint URL සැකසීම",
        description:
          "Data List → Load from API (JSON) විවෘත කර Method (GET / POST) සහ ඔබගේ API URL එක ඇතුළත් කරන්න. දත්ත array එක nested නම් JSON Array Path (උදා: data.items) යොදන්න.",
      },
      {
        title: "Login First & Capture Cookie (ආරක්ෂිත පිවිසුම)",
        description:
          "API එකට Login අවශ්‍ය නම් 'Login First & Use Returned Cookie' සක්‍රිය කර Login URL, Username සහ Password ඇතුළත් කර 'Login & Capture Cookie' ක්ලික් කරන්න.",
      },
      {
        title: "Encrypted Storage (ආරක්ෂිත සුරැකුම)",
        description:
          "API Login මුරපද සහ Headers දත්ත සමුදායේ (DB) සුරකින විට ඒවා AES-256-GCM ක්‍රමයෙන් සංකේතනය (Encrypt) කර ආරක්ෂිතව තබාගනී. Live Mode හිදී දත්ත පේළි DB එකේ සුරැකෙන්නේ නැතිව සෑම අවස්ථාවකම API එකෙන් නැවුම්ව ලබාගනී.",
      },
      {
        title: "Use current year for dates",
        description:
          "පැරණි දින ඇති වාර්තා වල මාසය සහ දිනය තබාගෙන වර්ෂය පමණක් වත්මන් වර්ෂයට (උදා: 2026) මාරු කිරීමට මෙම විකල්පය සක්‍රිය කරන්න.",
      },
      {
        title: "Refresh API",
        description:
          "නැවුම් දත්ත නැවත ගෙන්වාගැනීමට හෝ Login Cookie කල් ඉකුත් වූ විට Data List ඉහළ ඇති 'Refresh API' බොත්තම ක්ලික් කරන්න.",
      },
    ],
    warnings: [
      "දත්ත පළමු වරට නොපෙන්වන්නේ නම් හෝ 'Unauthorized' දෝෂයක් පෙන්වන්නේ නම් 'Refresh API' ක්ලික් කර අවශ්‍ය නම් නැවත Login වන්න.",
    ],
  },
  {
    id: "grouping",
    title: "10. සමූහගත කාඩ්පත් (Group By) සහ Template Rules",
    shortTitle: "Group By සහ නීති",
    icon: ListOrdered,
    accentClass: "text-fuchsia-400",
    badgeClass: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30",
    summary:
      "එකම දිනයේ සිටින දායකයින් කිහිපදෙනෙකු එකම කාඩ්පතකට එකතු කිරීම සහ පුද්ගල සංඛ්‍යාව/ස්ත්‍රී-පුරුෂ භාවය අනුව පසුබිම් පින්තූර මාරු කිරීම.",
    keywords: [
      "group by",
      "grouping",
      "inline",
      "columns",
      "numbering",
      "total",
      "spacing",
      "template rules",
      "alternative image",
      "male",
      "female",
      "multiple",
      "සමූහ",
      "කාඩ්පත්",
    ],
    steps: [
      {
        title: "Group By සක්‍රිය කිරීම",
        description:
          "Data List තුළ Group By සැකසුම් විවෘත කර, දත්ත එකතු කළ යුතු තීරුව (උදා: දිනය) තෝරන්න.",
      },
      {
        title: "Layout, Numbering සහ Total",
        description:
          "නම් පේළියෙන් පේළියට (Columns) හෝ එක දිගට (Inline) පෙන්වීමට තෝරාගත හැක. අවශ්‍ය නම් අංක කිරීම (Item Numbering), සමූහයේ මුළු එකතුව (Group Total) සහ පේළි අතර පරතරය (Spacing / Auto-adjust space) සකස් කරන්න.",
      },
      {
        title: "Alternative Template Images (විකල්ප පින්තූර)",
        description:
          "එක් අයෙකු (පිරිමි / කාන්තා), කිහිපදෙනෙකු (Multiple) හෝ Group Overrides වැනි නීති (Template Rules) අනුව කාඩ්පතේ පසුබිම් පින්තූරය ස්වයංක්‍රීයව මාරු වන ලෙස සකසාගත හැක.",
      },
    ],
    tips: [
      "වෙනත් දිනයකට අදාළ විශේෂ කාඩ්පතක් අවශ්‍ය නම් Group Overrides මගින් එම සමූහයට පමණක් වෙනස් පින්තූරයක් හෝ ලේයර් සැකසුමක් යොදාගත හැක.",
    ],
  },
  {
    id: "export",
    title: "11. සුරැකීම, බෙදාගැනීම සහ PDF / Print",
    shortTitle: "Export සහ Share",
    icon: Download,
    accentClass: "text-emerald-400",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    summary:
      "සෑදූ කාඩ්පත් පිටපත් කිරීම, බාගත කිරීම, WhatsApp හරහා බෙදාගැනීම සහ කාඩ්පත් රාශියක් එකවර PDF/Print ලබාගැනීම.",
    keywords: [
      "copy image",
      "download",
      "share",
      "whatsapp",
      "pdf",
      "print",
      "metrics",
      "preview",
      "බාගත",
      "බෙදාගැනීම",
      "මුද්‍රණය",
    ],
    steps: [
      {
        title: "Copy Image සහ Download",
        description:
          "කාඩ්පත කෙළින්ම WhatsApp Web / Facebook වැනි තැනකට Paste කිරීමට Copy Image භාවිතා කරන්න. උසස් තත්ත්වයේ පින්තූරයක් ලෙස උපාංගයට සුරැකීමට Download ක්ලික් කරන්න.",
      },
      {
        title: "Share සහ WhatsApp",
        description:
          "ජංගම දුරකථන හා සහාය දක්වන බ්‍රවුසර් වලදී Share Image හෝ WhatsApp බොත්තමෙන් කෙළින්ම දායකයාට කාඩ්පත යැවිය හැක.",
      },
      {
        title: "Preview, Print සහ Download PDF",
        description:
          "Data List හෝ Group View තුළ ඇති කාඩ්පත් රාශියක් එකවර පරීක්ෂා කිරීමට Preview & Print ද, සියල්ල එකම PDF ගොනුවක් ලෙස බාගත කිරීමට Download PDF (Cancel හැකියාව සහිත ප්‍රගති තීරුව සමඟ) ද භාවිතා කරන්න.",
      },
      {
        title: "Creation Metrics",
        description:
          "ඔබ කාඩ්පත් Copy, Download හෝ Share කරන සෑම අවස්ථාවක්ම ගණනය වන අතර Admin හට Creation Metrics තුළින් වාර්තා බලාගත හැක.",
      },
    ],
  },
  {
    id: "faq",
    title: "12. ඉඟි, යතුරුපුවරු කෙටිමං සහ ගැටළු විසඳීම",
    shortTitle: "ඉඟි සහ FAQ",
    icon: HelpCircle,
    accentClass: "text-rose-400",
    badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    summary:
      "වේගවත්ව වැඩ කිරීමට යතුරුපුවරු කෙටිමං (Keyboard Shortcuts) සහ බහුලව ඇතිවන ගැටළු වලට ඉක්මන් විසඳුම්.",
    keywords: [
      "faq",
      "help",
      "troubleshoot",
      "error",
      "locked",
      "shortcut",
      "keyboard",
      "mobile",
      "garbled",
      "ගැටළු",
      "විසඳුම්",
      "කෙටිමං",
    ],
    shortcuts: [
      { keys: "Arrow Keys (← ↑ → ↓)", action: "තෝරාගත් ලේයරය 1px බැගින් සියුම්ව ගෙනයන්න" },
      { keys: "Shift + Arrow Keys", action: "තෝරාගත් ලේයරය වේගයෙන් (10px බැගින්) ගෙනයන්න" },
      { keys: "Escape", action: "විවෘතව ඇති මෙනු හෝ Modal කවුළු වසන්න" },
      { keys: "Click + Shift (Layers)", action: "ලේයර් කිහිපයක් එකවර තෝරා Align කරන්න" },
    ],
    faqs: [
      {
        question: "සිංහල අකුරු කාඩ්පතේ විකෘති වී (වැරදි සංකේත ලෙස) පෙන්වන්නේ ඇයි?",
        answer:
          "තෝරා ඇති ෆොන්ට් එක සහ Font Mode එක නොගැළපීමයි. FM ෆොන්ට් (FM Abhaya / FM Basuru වැනි) සඳහා 'FM Font' mode එකද, Unicode ෆොන්ට් (UN-* වැනි) සඳහා 'Unicode' mode එකද තෝරන්න.",
      },
      {
        question: "කාඩ්පතේ ලේයරයක් ඇදගෙන යාමට (Move කිරීමට) නොහැක්කේ ඇයි?",
        answer:
          "ප්‍රොජෙක්ට් එක Lock කර තිබේදැයි හෝ ඔබ 'Preview' ප්‍රකාරයේ සිටීදැයි පරීක්ෂා කරන්න. ලේයර් වෙනස් කිරීමට 'Edit' ප්‍රකාරයට මාරු වී ප්‍රොජෙක්ට් එක Unlock කරන්න.",
      },
      {
        question: "Live API දත්ත සමහර වේලාවට Load නොවන්නේ ඇයි?",
        answer:
          "බාහිර වෙබ් අඩවියේ Login Cookie එක කල් ඉකුත් වී තිබිය හැක. Data List තුළ ඇති 'Refresh API' බොත්තම ක්ලික් කරන්න. අවශ්‍ය නම් API Setup තුළින් නැවත Login & Capture Cookie කරන්න.",
      },
      {
        question: "මිල වචන වල 'පන්දහස' වෙනුවට 'පන්දහසක' ලෙස ලියන්නේ කෙසේද?",
        answer:
          "මිල (Price) ලේයරය තෝරා Option Label (Sinhala Words) කොටසේ ඇති Word Ending toggle එකෙන් 'ක' අගය (පන්දහසක) තෝරාගන්න.",
      },
      {
        question: "ජංගම දුරකථනයෙන් (Mobile) පහසුවෙන් භාවිතා කරන්නේ කෙසේද?",
        answer:
          "වැරදීමකින් ලේයර් එහා මෙහා නොවීමට දුරකථනයෙන් වැඩ කරන විට ප්‍රොජෙක්ට් එක Lock කර 'Preview' හෝ 'Data List' මගින් කාඩ්පත් සාදා WhatsApp වෙත කෙළින්ම Share කරන්න.",
      },
    ],
  },
];

export const SinhalaUserGuideModal: React.FC<SinhalaUserGuideModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSectionId, setActiveSectionId] = useState<string>("all");
  const [zoomedScreenshotId, setZoomedScreenshotId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (zoomedScreenshotId) {
          setZoomedScreenshotId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, zoomedScreenshotId]);

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return GUIDE_SECTIONS.filter((section) => {
      if (activeSectionId !== "all" && !q && section.id !== activeSectionId) {
        return false;
      }
      if (!q) return true;
      const haystacks = [
        section.title,
        section.shortTitle,
        section.summary,
        ...section.keywords,
        ...(section.steps?.flatMap((s) => [s.title, s.description]) || []),
        ...(section.highlights || []),
        ...(section.examples?.flatMap((e) => [e.label, e.input, e.output]) || []),
        ...(section.tips || []),
        ...(section.warnings || []),
        ...(section.shortcuts?.flatMap((s) => [s.keys, s.action]) || []),
        ...(section.faqs?.flatMap((f) => [f.question, f.answer]) || []),
      ];
      return haystacks.some((text) => text.toLowerCase().includes(q));
    });
  }, [searchQuery, activeSectionId]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="සිංහල පරිශීලක උපදෙස් මාලාව"
    >
      <div
        className="w-full max-w-6xl h-[92vh] sm:h-[88vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start sm:items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-800 bg-slate-950/70 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <BookOpen size={20} className="text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white leading-snug truncate">
                පරිශීලක උපදෙස් මාලාව (User Guide)
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Punyanumodana Card — සම්පූර්ණ සිංහල මාර්ගෝපදේශය ({GUIDE_SECTIONS.length} කොටස්)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            title="වසන්න (Close)"
          >
            <X size={18} />
          </button>
        </div>

        {/* Search bar */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-800 bg-slate-900/90 shrink-0">
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="උපදෙස් සොයන්න... (උදා: FM, API, CSV, පන්දහසක, Group, PDF, Lock)"
              className="w-full pl-10 pr-9 py-2.5 text-sm bg-slate-950 border border-slate-700/80 rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70 focus:ring-1 focus:ring-emerald-500/30 transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white rounded-md hover:bg-slate-800"
                title="සෙවුම මකන්න"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Mobile horizontal tabs */}
        <div className="md:hidden flex items-center gap-1.5 px-3 py-2.5 border-b border-slate-800 bg-slate-950/50 overflow-x-auto shrink-0">
          <button
            onClick={() => {
              setActiveSectionId("all");
              setSearchQuery("");
            }}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border",
              activeSectionId === "all" && !searchQuery
                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                : "bg-slate-900 text-slate-400 border-slate-800 hover:text-white"
            )}
          >
            සියල්ල
          </button>
          {GUIDE_SECTIONS.map((section) => {
            const Icon = section.icon;
            const active = activeSectionId === section.id && !searchQuery;
            return (
              <button
                key={section.id}
                onClick={() => {
                  setActiveSectionId(section.id);
                  setSearchQuery("");
                }}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border",
                  active
                    ? "bg-slate-800 text-white border-slate-600"
                    : "bg-slate-900 text-slate-400 border-slate-800 hover:text-white"
                )}
              >
                <Icon size={13} className={section.accentClass} />
                {section.shortTitle}
              </button>
            );
          })}
        </div>

        {/* Main body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Desktop sidebar */}
          <aside className="hidden md:flex flex-col w-72 border-r border-slate-800 bg-slate-950/40 overflow-y-auto p-3 gap-1 shrink-0">
            <button
              onClick={() => {
                setActiveSectionId("all");
                setSearchQuery("");
              }}
              className={cn(
                "w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-sm transition-all border",
                activeSectionId === "all" && !searchQuery
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35 font-semibold"
                  : "text-slate-300 border-transparent hover:bg-slate-800/70 hover:text-white"
              )}
            >
              <span className="flex items-center gap-2.5">
                <BookOpen size={15} className="text-emerald-400" />
                සියලුම කොටස් (All)
              </span>
              <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-slate-800 text-slate-400 font-mono">
                {GUIDE_SECTIONS.length}
              </span>
            </button>

            <div className="my-1.5 border-t border-slate-800/80" />

            {GUIDE_SECTIONS.map((section, idx) => {
              const Icon = section.icon;
              const isActive = activeSectionId === section.id && !searchQuery;
              return (
                <button
                  key={section.id}
                  onClick={() => {
                    setActiveSectionId(section.id);
                    setSearchQuery("");
                  }}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-[13px] transition-all border",
                    isActive
                      ? "bg-slate-800 text-white border-slate-700 font-semibold"
                      : "text-slate-400 border-transparent hover:bg-slate-800/50 hover:text-slate-200"
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon size={15} className={cn("shrink-0", section.accentClass)} />
                    <span className="truncate">
                      {idx + 1}. {section.shortTitle}
                    </span>
                  </span>
                  {isActive && <ChevronRight size={14} className="text-slate-400 shrink-0" />}
                </button>
              );
            })}
          </aside>

          {/* Content area */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
            {filteredSections.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <Search size={36} className="text-slate-600 mb-3" />
                <p className="text-sm font-medium text-slate-300">
                  &ldquo;{searchQuery}&rdquo; සඳහා උපදෙස් හමු නොවීය
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  වෙනත් වචනයකින් (උදා: FM, API, CSV, Lock, මිල) සොයා බලන්න.
                </p>
                <button
                  onClick={() => setSearchQuery("")}
                  className="mt-4 px-4 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition-colors"
                >
                  සියලුම උපදෙස් පෙන්වන්න
                </button>
              </div>
            ) : (
              filteredSections.map((section) => {
                const Icon = section.icon;
                return (
                  <section
                    key={section.id}
                    className="bg-slate-950/60 border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4"
                  >
                    {/* Section heading */}
                    <div className="flex items-start gap-3">
                      <div
                        className={cn(
                          "w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5",
                          section.badgeClass
                        )}
                      >
                        <Icon size={18} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base sm:text-lg font-bold text-white leading-snug">
                          {section.title}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-400 mt-1 leading-relaxed">
                          {section.summary}
                        </p>
                      </div>
                    </div>

                    {/* Sample UI Screenshot */}
                    <GuideScreenshot
                      sectionId={section.id}
                      onZoom={(id) => setZoomedScreenshotId(id)}
                    />

                    {/* Steps */}
                    {section.steps && section.steps.length > 0 && (
                      <div className="space-y-2.5">
                        {section.steps.map((step, index) => (
                          <div
                            key={index}
                            className="flex items-start gap-3 bg-slate-900/75 border border-slate-800/70 rounded-xl p-3 sm:p-3.5"
                          >
                            <span className="w-6 h-6 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <h4 className="text-sm font-semibold text-slate-100 leading-snug">
                                {step.title}
                              </h4>
                              <p className="text-xs sm:text-[13px] text-slate-300/90 mt-1 leading-relaxed">
                                {step.description}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Highlights */}
                    {section.highlights && section.highlights.length > 0 && (
                      <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-3.5 space-y-2">
                        {section.highlights.map((item, i) => (
                          <div key={i} className="flex items-start gap-2.5 text-xs sm:text-[13px] text-slate-300 leading-relaxed">
                            <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                            <span>{item}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Practical examples */}
                    {section.examples && section.examples.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                          ප්‍රායෝගික උදාහරණ (Examples)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {section.examples.map((ex, i) => (
                            <div
                              key={i}
                              className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-col gap-1.5"
                            >
                              <span className="text-[11px] font-medium text-slate-400">
                                {ex.label}
                              </span>
                              <div className="text-xs font-mono text-sky-300 bg-slate-950 px-2.5 py-1.5 rounded-lg border border-slate-800/80 break-all">
                                {ex.input}
                              </div>
                              <div className="text-xs sm:text-sm font-semibold text-emerald-300 bg-emerald-500/10 px-2.5 py-1.5 rounded-lg border border-emerald-500/20">
                                → {ex.output}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Keyboard shortcuts */}
                    {section.shortcuts && section.shortcuts.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase tracking-wider">
                          <Keyboard size={14} className="text-indigo-400" />
                          යතුරුපුවරු කෙටිමං (Keyboard Shortcuts)
                        </div>
                        <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden bg-slate-900/60">
                          {section.shortcuts.map((sc, i) => (
                            <div
                              key={i}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 px-3.5 py-2.5"
                            >
                              <kbd className="inline-block w-fit text-[11px] font-mono text-slate-200 bg-slate-800 border border-slate-700 px-2 py-0.5 rounded-md">
                                {sc.keys}
                              </kbd>
                              <span className="text-xs sm:text-[13px] text-slate-300 leading-relaxed">
                                {sc.action}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* FAQs */}
                    {section.faqs && section.faqs.length > 0 && (
                      <div className="space-y-2.5">
                        <p className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                          බහුලව ඇසෙන ප්‍රශ්න සහ විසඳුම් (FAQ)
                        </p>
                        {section.faqs.map((faq, i) => (
                          <div
                            key={i}
                            className="bg-slate-900/75 border border-slate-800/80 rounded-xl p-3.5 space-y-1.5"
                          >
                            <h4 className="text-sm font-semibold text-white leading-snug">
                              {faq.question}
                            </h4>
                            <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed">
                              {faq.answer}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Tips */}
                    {section.tips && section.tips.length > 0 && (
                      <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl p-3.5 space-y-1.5">
                        {section.tips.map((tip, i) => (
                          <div
                            key={i}
                            className="flex items-start gap-2.5 text-xs sm:text-[13px] text-amber-200/95 leading-relaxed"
                          >
                            <Lightbulb size={15} className="text-amber-400 shrink-0 mt-0.5" />
                            <span>
                              <strong className="text-amber-300">ඉඟිය: </strong>
                              {tip}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Warnings */}
                    {section.warnings && section.warnings.length > 0 && (
                      <div className="bg-rose-500/10 border border-rose-500/25 rounded-xl p-3.5 space-y-1.5">
                        {section.warnings.map((warn, i) => (
                          <div
                            key={i}
                            className="flex items-start gap-2.5 text-xs sm:text-[13px] text-rose-200/95 leading-relaxed"
                          >
                            <AlertTriangle size={15} className="text-rose-400 shrink-0 mt-0.5" />
                            <span>
                              <strong className="text-rose-300">සැලකිලිමත් වන්න: </strong>
                              {warn}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-t border-slate-800 bg-slate-950/70 shrink-0">
          <span className="text-xs text-slate-400">
            පෙන්වන කොටස්: <span className="font-semibold text-slate-200">{filteredSections.length}</span> / {GUIDE_SECTIONS.length}
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs sm:text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors"
          >
            හරි, තේරුණා (Close)
          </button>
        </div>
      </div>

      {/* Zoomed Screenshot Lightbox */}
      {zoomedScreenshotId && SCREENSHOT_META[zoomedScreenshotId] && (
        <div
          className="fixed inset-0 z-[240] flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-6"
          onClick={(e) => {
            e.stopPropagation();
            setZoomedScreenshotId(null);
          }}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 sm:p-6 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm sm:text-base font-bold text-white">
                {SCREENSHOT_META[zoomedScreenshotId].title}
              </h3>
              <button
                type="button"
                onClick={() => setZoomedScreenshotId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                title="වසන්න"
              >
                <X size={18} />
              </button>
            </div>
            <GuideScreenshot sectionId={zoomedScreenshotId} isZoomed />
          </div>
        </div>
      )}
    </div>
  );
};
