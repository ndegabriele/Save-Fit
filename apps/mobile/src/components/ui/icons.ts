/**
 * Save Fit's icon set: Phosphor, exported under the names the app already uses.
 * Every icon goes through <Icon>, which draws it filled; only the few in LINE_ICONS use "bold".
 */
import type { Icon as PhosphorIcon } from 'phosphor-react-native';
export type AppIcon = PhosphorIcon;

export {
  Warning as AlertTriangle,
  ArrowDown,
  ArrowsLeftRight as ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Check,
  ClockCounterClockwise as History,
  CaretLeft as ChevronLeft,
  CaretRight as ChevronRight,
  CaretDoubleRight as ChevronsRight,
  CaretDown as ChevronDown,
  FilmSlate as Clapperboard,
  Clipboard as ClipboardPaste,
  Copy,
  Barbell as Dumbbell,
  ArrowSquareOut as ExternalLink,
  Fire as Flame,
  Heart,
  House,
  Info,
  Key as KeyRound,
  Stack as Layers,
  Lightbulb,
  Megaphone,
  Link as Link2,
  ListNumbers as ListOrdered,
  ArrowsOut as Maximize2,
  Minus,
  Moon,
  Palette,
  DotsThreeOutline as MoreHorizontal,
  Pause,
  PencilSimple as Pencil,
  PersonSimple,
  Play,
  Plus,
  ArrowClockwise as RefreshCw,
  Repeat,
  ArrowCounterClockwise as RotateCcw,
  HardDrives as Server,
  SlidersHorizontal as Settings2,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkle as Sparkles,
  Timer,
  Trash as Trash2,
  Trophy,
  Vibrate,
  Microphone,
  VideoCamera as Video,
  SpeakerHigh as Volume2,
  X,
  Lightning as Zap,
  UserSound,
  MagnifyingGlass as Search,
  Scissors,
  Rows as ListView,
  SquaresFour as GridView,
  CameraRotate,
  Record,
  Stop,
  Images,
} from 'phosphor-react-native';

import { Check, Clipboard, Link, Minus, Plus, X } from 'phosphor-react-native';

/**
 * Phosphor's "fill" draws these inside a solid box, so they use "bold" (a thick stroke, no box)
 * instead (Nick, 2026-12-01). Every other icon is filled; the "…" uses DotsThreeOutline's fill.
 */
// Clipboard (Paste): filled, its clip disappears and it reads as a bag, so it's drawn as a line too.
export const LINE_ICONS = new Set<PhosphorIcon>([Check, Clipboard, Link, Minus, Plus, X]);
