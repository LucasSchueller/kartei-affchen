import type { ComponentType, SVGAttributes } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  CircleCheck,
  CircleX,
  ClipboardPaste,
  Camera,
  Braces,
  BookOpen,
  Ellipsis,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  Group,
  Hand,
  Image as ImageIcon,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Info,
  Layers,
  ListChecks,
  CalendarDays,
  ChartColumn,
  Maximize2,
  MousePointer2,
  Pencil,
  Pentagon,
  Play,
  Plus,
  Settings,
  SlidersHorizontal,
  Square,
  TextCursorInput,
  Trash2,
  TriangleAlert,
  Undo2,
  Ungroup,
  X,
  ZoomIn,
  ZoomOut,
  type LucideProps,
} from 'lucide-react';

/** Lucide icons (ISC licence) by the names the app uses; callers never import lucide directly. */
const ICONS = {
  grip: GripVertical,
  up: ChevronUp,
  down: ChevronDown,
  left: ChevronLeft,
  indent: IndentIncrease,
  outdent: IndentDecrease,
  plus: Plus,
  edit: Pencil,
  trash: Trash2,
  stacks: Layers,
  settings: Settings,
  undo: Undo2,
  check: Check,
  chevron: ChevronRight,
  play: Play,
  sliders: SlidersHorizontal,
  close: X,
  fileText: FileText,
  textCursor: TextCursorInput,
  braces: Braces,
  image: ImageIcon,
  imagePlus: ImagePlus,
  listChecks: ListChecks,
  calendar: CalendarDays,
  chart: ChartColumn,
  bookOpen: BookOpen,
  camera: Camera,
  clipboardPaste: ClipboardPaste,
  square: Square,
  circle: Circle,
  pentagon: Pentagon,
  pointer: MousePointer2,
  hand: Hand,
  group: Group,
  ungroup: Ungroup,
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  maximize: Maximize2,
  eye: Eye,
  eyeOff: EyeOff,
  x: X,
  circleCheck: CircleCheck,
  circleX: CircleX,
  info: Info,
  more: Ellipsis,
  alert: TriangleAlert,
} as const satisfies Record<string, ComponentType<LucideProps>>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as readonly IconName[];

export interface IconProps extends Omit<SVGAttributes<SVGSVGElement>, 'children'> {
  name: IconName;
  /** Pixels; use 16, 24 or 32 (4/8 grid). */
  size?: number;
}

/** Decorative icon (`aria-hidden`); the control around it carries the accessible name. */
export function Icon({ name, size = 24, ...rest }: IconProps) {
  const Component = ICONS[name];
  return <Component size={size} strokeWidth={2} aria-hidden="true" focusable="false" {...rest} />;
}
