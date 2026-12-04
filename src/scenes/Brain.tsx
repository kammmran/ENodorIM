import { useId } from "react";
import type { Palette } from "../ui/colors";

// Anatomical lateral view of the human brain (left hemisphere, anterior to the left)
// with gyrencephalic cortical contour, primary & secondary sulci, translucent deep
// corpus callosum landmark, cerebellum with horizontal folia, pons & medulla,
// olfactory bulb, lateral olfactory tract (LOT), and limbic olfactory targets.

export interface Region {
  id: string;
  label: string;
  shape: { cx: number; cy: number; rx: number; ry: number };
  labelAt: [number, number];
  anchor?: "start" | "middle" | "end";
}

export const OB = { cx: 192, cy: 304, rx: 30, ry: 7 };
export const LOT_TRIGONE = { x: 284, y: 310 };

export const POC: Region[] = [
  { id: "aon", label: "Anterior olfactory nucleus", shape: { cx: 284, cy: 310, rx: 11, ry: 7.5 }, labelAt: [216, 376], anchor: "end" },
  { id: "tubercle", label: "Olfactory tubercle", shape: { cx: 320, cy: 325, rx: 11, ry: 7.5 }, labelAt: [268, 404], anchor: "end" },
  { id: "piriform-frontal", label: "Piriform (frontal)", shape: { cx: 352, cy: 302, rx: 20, ry: 8.5 }, labelAt: [338, 222], anchor: "middle" },
  { id: "piriform-temporal", label: "Piriform (temporal)", shape: { cx: 392, cy: 330, rx: 21, ry: 8.5 }, labelAt: [382, 418], anchor: "middle" },
  { id: "amygdala", label: "Amygdala", shape: { cx: 434, cy: 342, rx: 13.5, ry: 10 }, labelAt: [490, 420], anchor: "middle" },
  { id: "entorhinal", label: "Entorhinal cortex", shape: { cx: 478, cy: 354, rx: 23, ry: 8 }, labelAt: [608, 416], anchor: "middle" },
];

export const DOWNSTREAM: Region[] = [
  { id: "ofc", label: "Orbitofrontal cortex", shape: { cx: 224, cy: 266, rx: 45, ry: 13.5 }, labelAt: [118, 212], anchor: "middle" },
  { id: "insula", label: "Insula", shape: { cx: 416, cy: 262, rx: 38, ry: 14.5 }, labelAt: [416, 202], anchor: "middle" },
  { id: "hippocampus", label: "Hippocampus", shape: { cx: 518, cy: 330, rx: 38, ry: 10.5 }, labelAt: [652, 266], anchor: "start" },
  { id: "amygdala-2", label: "Amygdala", shape: { cx: 434, cy: 342, rx: 13.5, ry: 10 }, labelAt: [434, 420], anchor: "middle" },
];

// Precentral gyrus (primary motor cortex) ribbon anterior to the central sulcus
export const MOTOR = {
  d: "M 404 46 C 396 90 386 142 378 198 L 398 202 C 406 146 416 94 426 48 Z",
  label: [446, 56] as [number, number],
};

// Gyrencephalic lateral cerebral hemisphere silhouette with subtle sulcal notches
const CEREBRUM_OUTLINE = [
  "M 132 224",
  "C 122 192 134 152 162 120",
  "C 192 86 240 58 298 44",
  "C 340 34 384 34 426 38",
  "C 430 41 434 41 438 38",
  "C 508 42 578 62 634 102",
  "C 678 134 708 182 708 226",
  "C 708 258 690 282 662 294",
  "C 634 306 604 308 580 314",
  "C 544 350 492 372 434 370",
  "C 380 368 332 354 302 332",
  "C 282 318 286 294 318 284",
  "C 272 290 218 286 176 272",
  "C 148 262 136 246 132 224 Z",
].join(" ");

export function BrainOutline({ pal }: { pal: Palette }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const gradId = `cerebGrad${uid}`;
  return (
    <g>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={pal.tissue} stopOpacity={0.96} />
          <stop offset="100%" stopColor={pal.surface2} stopOpacity={0.74} />
        </linearGradient>
      </defs>

      {/* Brainstem: anterior Pons belly + Medulla oblongata */}
      <path
        d="M 488 342 C 472 360 476 386 496 398 C 508 406 516 420 520 442 L 560 442 C 554 412 550 380 552 348 Z"
        fill={pal.surface2}
        stroke={pal.ink2}
        strokeWidth={1.1}
      />
      <path d="M 498 396 C 516 398 534 396 550 390" fill="none" stroke={pal.axis} strokeWidth={0.8} opacity={0.7} />

      {/* Cerebellum tucked beneath the occipital tentorium with horizontal folia */}
      <path
        d="M 548 314 C 590 296 664 300 692 332 C 712 356 690 392 642 396 C 596 400 558 380 546 346 Z"
        fill={pal.tissue}
        fillOpacity={0.88}
        stroke={pal.ink2}
        strokeWidth={1.15}
      />
      <path d="M 560 330 C 602 320 654 322 684 336" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.82} />
      <path d="M 556 346 C 602 338 656 340 688 354" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.82} />
      <path d="M 562 362 C 604 356 650 358 678 370" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.82} />
      <path d="M 576 378 C 610 374 644 376 664 384" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.82} />

      {/* Left cerebral hemisphere */}
      <path d={CEREBRUM_OUTLINE} fill={`url(#${gradId})`} stroke={pal.ink2} strokeWidth={1.35} strokeLinejoin="round" />

      {/* Translucent deep Corpus Callosum reference landmark */}
      <path
        d="M 256 196 C 264 148 352 128 456 140 C 518 148 552 174 546 196 C 540 212 508 208 488 194 C 434 164 336 162 290 198 C 272 210 254 208 256 196 Z"
        fill={pal.surface}
        fillOpacity={0.4}
        stroke={pal.axis}
        strokeWidth={0.8}
        strokeDasharray="3 2.5"
      />

      {/* Primary & secondary cortical sulci (Netter lateral hemisphere topology) */}
      {/* Lateral sulcus (Sylvian fissure) + anterior horizontal & ascending rami */}
      <path d="M 318 284 C 378 264 452 244 538 228 C 556 224 570 212 578 198" fill="none" stroke={pal.ink2} strokeWidth={1.25} opacity={0.88} />
      <path d="M 326 280 C 306 266 286 258 266 256" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.78} />
      <path d="M 342 274 C 336 250 334 232 336 214" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.78} />

      {/* Central sulcus (Rolando), precentral sulcus & postcentral sulcus */}
      <path d="M 432 40 C 420 94 406 154 396 222" fill="none" stroke={pal.ink2} strokeWidth={1.1} opacity={0.85} />
      <path d="M 388 46 C 378 96 368 148 360 208" fill="none" stroke={pal.axis} strokeWidth={0.9} opacity={0.78} />
      <path d="M 476 46 C 466 98 456 156 446 218" fill="none" stroke={pal.axis} strokeWidth={0.9} opacity={0.78} />

      {/* Superior & inferior frontal sulci + gyral twigs */}
      <path d="M 182 134 C 236 108 302 98 366 104" fill="none" stroke={pal.axis} strokeWidth={0.9} opacity={0.78} />
      <path d="M 152 192 C 212 174 280 168 348 176" fill="none" stroke={pal.axis} strokeWidth={0.9} opacity={0.78} />
      <path d="M 238 72 C 248 92 252 108 248 124" fill="none" stroke={pal.axis} strokeWidth={0.75} opacity={0.65} />
      <path d="M 310 46 C 316 68 318 86 314 100" fill="none" stroke={pal.axis} strokeWidth={0.75} opacity={0.65} />
      <path d="M 208 182 C 216 202 218 220 212 238" fill="none" stroke={pal.axis} strokeWidth={0.75} opacity={0.65} />

      {/* Superior & middle temporal sulci */}
      <path d="M 314 316 C 386 296 468 278 558 268" fill="none" stroke={pal.axis} strokeWidth={0.95} opacity={0.8} />
      <path d="M 346 344 C 414 330 486 316 556 308" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.72} />

      {/* Intraparietal, parieto-occipital & transverse occipital sulci */}
      <path d="M 480 112 C 546 116 608 138 654 176" fill="none" stroke={pal.axis} strokeWidth={0.95} opacity={0.78} />
      <path d="M 632 104 C 612 148 600 192 594 232" fill="none" stroke={pal.axis} strokeWidth={0.9} opacity={0.78} />
      <path d="M 698 228 C 660 234 626 246 598 264" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.72} />
      <path d="M 544 64 C 538 86 534 104 536 118" fill="none" stroke={pal.axis} strokeWidth={0.75} opacity={0.65} />

      {/* Olfactory bulb & Lateral Olfactory Tract (LOT) beneath orbital frontal lobe */}
      <path
        d={`M ${OB.cx - OB.rx} ${OB.cy} C ${OB.cx - OB.rx} ${OB.cy - 8} ${OB.cx + 4} ${OB.cy - 8} ${OB.cx + OB.rx} ${OB.cy - 2} L ${LOT_TRIGONE.x} ${LOT_TRIGONE.y - 2} L ${LOT_TRIGONE.x} ${LOT_TRIGONE.y + 3} L ${OB.cx + OB.rx} ${OB.cy + 4} C ${OB.cx + 4} ${OB.cy + 8.5} ${OB.cx - OB.rx} ${OB.cy + 8} ${OB.cx - OB.rx} ${OB.cy} Z`}
        fill={pal.surface}
        stroke={pal.ink}
        strokeWidth={1.3}
      />
      <text x={156} y={328} fontSize={10.5} fill={pal.ink} fontWeight={500} textAnchor="middle">
        Olfactory bulb
      </text>
    </g>
  );
}

export function RegionShape({ r, level, pal, show = true }: { r: Region; level: number; pal: Palette; show?: boolean }) {
  const on = show && level > 0.01;
  const { cx, cy, rx, ry } = r.shape;
  const [lx, ly] = r.labelAt;
  return (
    <g>
      <line x1={cx} y1={cy} x2={lx} y2={ly + (ly > cy ? -11 : 4)} stroke={on ? pal.ink2 : pal.axis} strokeWidth={0.85} />
      {on && (
        <ellipse
          cx={cx}
          cy={cy}
          rx={rx + 4.5}
          ry={ry + 4.5}
          fill={pal.ramp(level)}
          fillOpacity={0.26}
        />
      )}
      <ellipse
        cx={cx}
        cy={cy}
        rx={rx}
        ry={ry}
        fill={on ? pal.ramp(level) : pal.surface}
        stroke={on ? pal.ink : pal.axis}
        strokeWidth={on ? 1.2 : 0.95}
      />
      <text x={lx} y={ly} fontSize={10.5} textAnchor={r.anchor ?? "middle"} fill={on ? pal.ink : pal.ink2} fontWeight={on ? 600 : 400}>
        {r.label}
      </text>
    </g>
  );
}
