import { useId } from "react";
import { formatPpm } from "../model/sorption";
import { ComponentKey, Label, Leader, SchematicBadge, VB, type SceneProps } from "./common";
import { allocateMarks, clamp01, cubicD, lerp, pathAt, rand, smooth, type Cubic } from "./geometry";

// Anatomical mid-sagittal section of the human head, brain & nasal cavity (facing left).

// Aerodynamic streamlines from external naris (nostril) through dorsal olfactory cleft,
// middle meatus, and inferior meatus into the nasopharynx.
const FLOW_OLF: Cubic[] = [
  [[104, 264], [140, 240], [188, 198], [254, 180]],
  [[254, 180], [304, 176], [356, 176], [402, 181]],
];
const FLOW_MID: Cubic[] = [
  [[104, 267], [152, 248], [216, 218], [298, 214]],
  [[298, 214], [386, 212], [462, 232], [492, 304]],
];
const FLOW_INF: Cubic[] = [
  [[104, 270], [164, 268], [248, 282], [344, 284]],
  [[344, 284], [428, 286], [478, 308], [494, 372]],
];
const FLOWS = [FLOW_OLF, FLOW_MID, FLOW_INF];
const N = 42;

// Mid-sagittal craniofacial profile (2.5 px/mm anatomical proportions, facing left)
const HEAD_OUTER = [
  "M 282 444 L 268 394",
  "C 232 392 184 390 160 382",
  "C 142 376 140 354 154 344",
  "C 140 338 138 324 152 319",
  "C 137 314 136 298 148 290",
  "C 151 284 151 279 147 275",
  "C 132 273 110 268 104 256",
  "C 98 245 103 232 116 218",
  "C 134 198 154 172 168 148",
  "C 173 139 173 130 168 120",
  "C 162 92 186 52 242 30",
  "C 306 8 412 6 504 22",
  "C 596 38 654 98 656 176",
  "C 658 232 624 278 586 322",
  "C 574 344 580 396 588 444 Z",
].join(" ");

// Medial sagittal cerebral hemisphere inside cranial vault
const BRAIN_SAGITTAL = [
  "M 198 124",
  "C 190 90 214 54 268 36",
  "C 336 14 434 14 516 32",
  "C 588 48 636 98 636 160",
  "C 636 196 614 218 574 222",
  "C 538 224 508 208 488 186",
  "C 464 162 436 150 398 144",
  "C 340 138 246 140 212 134",
  "C 202 132 199 128 198 124 Z",
].join(" ");

// Nasal cavity, dorsal olfactory cleft & nasopharynx lumen
const NASAL_LUMEN = [
  "M 114 258",
  "C 142 224 182 184 246 170",
  "L 408 170",
  "C 456 174 494 208 508 264",
  "C 516 306 518 370 520 442",
  "L 476 442",
  "C 474 388 470 356 452 336",
  "C 432 314 404 300 370 296",
  "L 166 292",
  "C 152 290 148 278 152 268",
  "C 140 264 126 262 114 258 Z",
].join(" ");

export function SniffScene({ p, sim, odorant, mixture, reduced, pal }: SceneProps) {
  const prog = reduced ? 1 : p;
  const sorp = sim.sorption;
  const cleftCut = sorp ? Math.max(0.14, Math.min(0.46, 0.42 * sorp.cleftRetention)) : 0.34;
  const owner = mixture ? allocateMarks(mixture.components.map((c) => c.fraction), N) : null;
  const fillOf = (k: number) => (owner && mixture ? mixture.components[owner[k]].color : pal.ink);

  const molecules = Array.from({ length: N }, (_, k) => {
    const rLane = rand(k + 91);
    const lane = rLane < cleftCut ? 0 : rLane < 0.68 ? 1 : 2;
    const delay = rand(k) * 0.55;
    const u = clamp01((prog - delay) / 0.4);
    if (u <= 0) return null;
    if (lane === 0) {
      if (u < 1) {
        const [x, y] = pathAt(FLOW_OLF, u);
        return { x, y, dissolved: false, k };
      }
      const t = smooth((prog - delay - 0.4) / 0.15);
      const [x0, y0] = pathAt(FLOW_OLF, 1);
      return {
        x: lerp(x0, 258 + rand(k + 50) * 138, t),
        y: lerp(y0, 176 + rand(k + 7) * 4, t),
        dissolved: t > 0.88,
        k,
      };
    }
    if (u >= 1) return null;
    const [x, y] = pathAt(FLOWS[lane], u);
    return { x, y, dissolved: false, k };
  });

  const inhale = Math.sin(Math.min(1, prog * 1.4) * Math.PI);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const arrowId = `arrow${uid}`;
  const headGradId = `headGrad${uid}`;
  const brainGradId = `brainGrad${uid}`;

  return (
    <svg
      className="scene"
      viewBox={`0 0 ${VB.w} ${VB.h}`}
      role="img"
      aria-label={`Mid-sagittal section of the human head, brain and nasal cavity: inhaled air carries odorant molecules through the nostril past the superior, middle and inferior turbinates to the dorsal olfactory cleft mucus beneath the cribriform plate and olfactory bulb.${
        mixture
          ? ` Mixture components: ${mixture.components.map((c) => `${c.label} ${Math.round(c.fraction * 100)}%`).join(", ")}.`
          : ""
      }`}
    >
      <defs>
        <linearGradient id={headGradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={pal.surface2} stopOpacity={0.62} />
          <stop offset="100%" stopColor={pal.surface2} stopOpacity={0.22} />
        </linearGradient>
        <linearGradient id={brainGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={pal.tissue} stopOpacity={0.96} />
          <stop offset="100%" stopColor={pal.surface2} stopOpacity={0.7} />
        </linearGradient>
        <marker id={arrowId} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6.5" markerHeight="6.5" orient="auto">
          <path d="M0 0.8 L7.5 4 L0 7.2 z" fill={pal.accent} />
        </marker>
      </defs>

      <SchematicBadge pal={pal} />

      {/* 1. Craniofacial sagittal silhouette + subtle facial landmarks (ala nasi & lip parting) */}
      <path d={HEAD_OUTER} fill={`url(#${headGradId})`} stroke={pal.ink2} strokeWidth={1.35} strokeLinejoin="round" />
      <path d="M 116 254 C 126 247 138 249 144 258" fill="none" stroke={pal.axis} strokeWidth={0.95} />
      <path d="M 152 319 C 162 319 170 320 176 322" fill="none" stroke={pal.axis} strokeWidth={0.9} />

      {/* Cranial bone inner table hint along vault */}
      <path
        d="M 184 126 C 178 90 202 52 256 32 C 322 10 426 10 514 28 C 592 44 644 100 644 170"
        fill="none"
        stroke={pal.axis}
        strokeWidth={0.75}
        opacity={0.55}
      />

      {/* 2. Mid-sagittal human brain: medial cortex, corpus callosum, fornix, thalamus, brainstem & cerebellum */}
      <path d={BRAIN_SAGITTAL} fill={`url(#${brainGradId})`} stroke={pal.ink2} strokeWidth={1.2} />

      {/* Brainstem (midbrain, anterior pontine belly, fourth ventricle, medulla oblongata) */}
      <path
        d="M 442 150 C 478 150 502 174 502 204 L 522 236 L 506 262 C 514 306 524 368 532 442 L 502 442 C 494 378 486 318 476 266 C 454 252 452 214 470 196 C 460 180 448 166 442 150 Z"
        fill={pal.surface2}
        fillOpacity={0.82}
        stroke={pal.ink2}
        strokeWidth={1.05}
      />

      {/* Cerebellum with sagittal arbor vitae white matter & folia */}
      <path
        d="M 526 226 C 558 212 612 222 628 254 C 640 280 618 314 578 316 C 546 318 524 296 520 266 Z"
        fill={pal.tissue}
        fillOpacity={0.88}
        stroke={pal.ink2}
        strokeWidth={1.1}
      />
      {/* Arbor vitae branching medullary core */}
      <path
        d="M 522 254 L 568 250 M 546 252 L 566 234 M 552 251 L 594 242 M 550 253 L 596 266 M 542 254 L 574 288 M 534 256 L 552 296"
        fill="none"
        stroke={pal.surface}
        strokeWidth={1.35}
        strokeLinecap="round"
        opacity={0.85}
      />
      <path d="M 536 238 C 566 230 600 234 618 248" fill="none" stroke={pal.axis} strokeWidth={0.75} opacity={0.75} />
      <path d="M 534 274 C 568 270 602 274 620 284" fill="none" stroke={pal.axis} strokeWidth={0.75} opacity={0.75} />
      <path d="M 540 294 C 568 292 596 294 610 302" fill="none" stroke={pal.axis} strokeWidth={0.75} opacity={0.75} />

      {/* Corpus callosum (rostrum, genu, body, splenium) + fornix + thalamus */}
      <path
        d="M 284 118 C 270 104 276 80 318 72 C 368 62 444 64 492 78 C 514 84 520 104 504 112 C 492 118 476 110 462 102 C 420 84 348 82 310 104 C 298 112 292 122 284 118 Z"
        fill={pal.surface}
        fillOpacity={0.78}
        stroke={pal.ink2}
        strokeWidth={1}
      />
      {/* Fornix & diencephalic thalamic contour */}
      <path d="M 318 116 Q 388 94 452 124" fill="none" stroke={pal.axis} strokeWidth={0.95} />
      <ellipse cx={424} cy={132} rx={24} ry={11} fill={pal.surface2} fillOpacity={0.55} stroke={pal.axis} strokeWidth={0.8} />

      {/* Medial cortical sulci: cingulate sulcus + marginal ramus, superior frontal, parieto-occipital & calcarine Y */}
      <path
        d="M 248 114 C 258 66 348 44 468 52 C 504 54 524 44 538 28"
        fill="none"
        stroke={pal.axis}
        strokeWidth={0.95}
        opacity={0.82}
      />
      <path d="M 218 88 C 248 80 276 84 296 94" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.72} />
      <path d="M 326 22 C 336 38 342 52 340 64" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.72} />
      <path d="M 426 18 C 424 36 422 48 426 58" fill="none" stroke={pal.axis} strokeWidth={0.85} opacity={0.72} />
      <path d="M 594 74 C 570 110 550 142 532 166" fill="none" stroke={pal.axis} strokeWidth={0.95} opacity={0.8} />
      <path d="M 634 158 C 598 160 564 164 532 166" fill="none" stroke={pal.axis} strokeWidth={0.95} opacity={0.8} />
      <Label x={378} y={42} text="Frontal cortex" anchor="middle" pal={pal} muted size={10} />

      {/* Frontal & sphenoid paranasal sinuses */}
      <path d="M 184 110 C 188 94 202 96 204 116 C 206 132 192 140 184 128 Z" fill={pal.surface} stroke={pal.axis} strokeWidth={0.9} />
      <path d="M 418 174 C 438 166 464 172 468 192 C 470 208 446 214 422 204 C 412 198 410 182 418 174 Z" fill={pal.surface} stroke={pal.axis} strokeWidth={0.9} />

      {/* 3. Nasal cavity & nasopharynx lumen */}
      <path d={NASAL_LUMEN} fill={pal.surface} stroke={pal.ink2} strokeWidth={1.2} />

      {/* Hard palate, soft palate/uvula & subtle oral cavity / dorsal tongue reference */}
      <path
        d="M 164 294 L 372 298 C 412 300 442 316 458 344 C 462 350 454 356 446 350 C 428 328 402 314 368 312 L 164 306 Z"
        fill={pal.surface2}
        stroke={pal.axis}
        strokeWidth={1}
      />
      <path
        d="M 174 320 C 228 310 326 312 392 332 C 424 342 442 364 446 388 L 284 388 C 242 384 196 374 174 354 Z"
        fill={pal.surface}
        fillOpacity={0.55}
        stroke={pal.axis}
        strokeWidth={0.8}
        opacity={0.65}
      />

      {/* 4. Three anatomical nasal conchae (Superior, Middle, Inferior turbinates) */}
      <path
        d="M 298 192 C 336 186 380 188 404 196 C 410 202 404 208 392 208 C 362 204 326 204 298 202 C 290 200 290 194 298 192 Z"
        fill={pal.surface2}
        stroke={pal.axis}
        strokeWidth={1.05}
      />
      <path
        d="M 234 222 C 294 212 374 214 424 224 C 432 232 426 240 412 240 C 362 236 292 238 240 240 C 226 238 224 226 234 222 Z"
        fill={pal.surface2}
        stroke={pal.axis}
        strokeWidth={1.05}
      />
      <path
        d="M 188 258 C 264 248 370 250 438 262 C 448 272 440 280 424 280 C 364 276 268 278 196 278 C 180 276 178 264 188 258 Z"
        fill={pal.surface2}
        stroke={pal.axis}
        strokeWidth={1.05}
      />

      {/* 5. Olfactory bulb & tract, cribriform plate, fila olfactoria axons & OBP2A mucus */}
      <path
        d="M 256 148 C 256 140 280 137 312 139 C 336 141 354 145 376 146 L 434 148 L 434 153 L 374 152 C 352 152 334 155 310 156 C 278 157 256 154 256 148 Z"
        fill={pal.surface}
        stroke={pal.ink}
        strokeWidth={1.3}
      />
      {Array.from({ length: 11 }, (_, i) => {
        const ax = 264 + i * 12;
        return (
          <path
            key={`axon-${i}`}
            d={`M ${ax} 172 C ${ax + (i % 2 ? 2 : -2)} 164 ${ax} 159 ${ax + (5 - i) * 1.3} 155`}
            fill="none"
            stroke={pal.accent}
            strokeWidth={0.95}
            opacity={0.68}
          />
        );
      })}
      {/* Perforated cribriform plate of ethmoid bone */}
      <line x1={248} y1={163} x2={404} y2={163} stroke={pal.ink2} strokeWidth={1.8} strokeDasharray="6 3.5" />

      {/* Olfactory neuroepithelium + mucus layer */}
      <rect x={250} y={174} width={150} height={8.5} rx={3} fill={pal.mucus} />
      <path d="M 252 172 L 398 172" stroke={pal.accent} strokeWidth={3.4} strokeLinecap="round" />

      {/* 6. Inhaled airflow streamlines */}
      {FLOWS.map((f, i) => (
        <path
          key={i}
          d={cubicD(f)}
          fill="none"
          stroke={i === 0 ? pal.accent : pal.axis}
          strokeWidth={i === 0 ? 1.3 : 1}
          strokeDasharray={i === 0 ? undefined : "4 3"}
          opacity={i === 0 ? 0.58 : 0.65}
        />
      ))}
      <path
        d="M 52 278 Q 76 273 98 266"
        fill="none"
        stroke={pal.accent}
        strokeWidth={1.6}
        markerEnd={`url(#${arrowId})`}
        opacity={0.45 + 0.55 * inhale}
      />

      {/* 7. Odorant molecules */}
      {molecules.map((m) =>
        m ? (
          <g key={m.k}>
            {m.dissolved && (
              <circle
                cx={m.x}
                cy={m.y}
                r={6.2}
                fill="none"
                stroke={mixture ? fillOf(m.k) : pal.accent}
                strokeWidth={1.1}
                opacity={0.45}
              />
            )}
            <circle
              cx={m.x}
              cy={m.y}
              r={3.3}
              fill={mixture ? fillOf(m.k) : m.dissolved ? pal.accent : pal.ink}
              stroke={pal.surface}
              strokeWidth={1.3}
            />
          </g>
        ) : null,
      )}

      {/* 8. Clean, zero-crossing anatomical callouts */}
      {/* Anterior margin callouts */}
      <Label x={148} y={92} text="Olfactory bulb" anchor="end" pal={pal} weight={600} size={10.5} />
      <Leader x1={153} y1={90} x2={262} y2={146} pal={pal} />

      <Label x={148} y={118} text="Cribriform plate" anchor="end" pal={pal} muted size={10} />
      <Leader x1={153} y1={116} x2={250} y2={162} pal={pal} />

      <Label x={144} y={146} text="Olfactory epithelium" anchor="end" pal={pal} weight={600} size={10.5} />
      <Label x={144} y={159} text="& OBP2A mucus" anchor="end" pal={pal} muted size={9.5} />
      <Leader x1={149} y1={149} x2={252} y2={175} pal={pal} />

      <Label x={84} y={244} text="Nostril" anchor="end" pal={pal} muted size={10.5} />
      <Leader x1={88} y1={242} x2={110} y2={256} pal={pal} />
      <Label x={44} y={296} text="Inhaled air" pal={pal} muted size={10} />

      {/* Internal & posterior margin callouts */}
      <Label x={268} y={305} text="Hard palate" anchor="middle" pal={pal} muted size={9.5} />

      <Label x={674} y={230} text="Nasal turbinates" pal={pal} muted size={10} />
      <Leader x1={669} y1={227} x2={428} y2={228} pal={pal} />

      <Label x={674} y={276} text="Cerebellum" pal={pal} muted size={10} />
      <Leader x1={669} y1={273} x2={628} y2={273} pal={pal} />

      <Label x={674} y={368} text="Nasopharynx" pal={pal} muted size={10} />
      <Leader x1={669} y1={365} x2={504} y2={365} pal={pal} />

      {/* 9. Bottom status / mixture key */}
      {mixture ? (
        <>
          <ComponentKey mixture={mixture} pal={pal} x={20} y={416} />
          <g transform="translate(20 436)">
            <circle cx={6} cy={-3} r={3.3} fill={pal.ink2} />
            <circle cx={6} cy={-3} r={6.2} fill="none" stroke={pal.ink2} strokeWidth={1.1} opacity={0.5} />
            <Label x={18} y={0} text="halo: dissolved in olfactory mucus" pal={pal} muted size={10} />
          </g>
        </>
      ) : (
        <g transform="translate(20 410)">
          <circle cx={6} cy={6} r={3.3} fill={pal.ink} />
          <Label x={16} y={10} text="in inhaled air" pal={pal} muted size={10} />
          <circle cx={112} cy={6} r={3.3} fill={pal.accent} />
          <Label x={122} y={10} text="dissolved in mucus" pal={pal} muted size={10} />
          {sorp && odorant.physics && (
            <Label
              x={0}
              y={28}
              text={`Air ~${formatPpm(sorp.airPpm)} · log K(air/mucus) = ${odorant.physics.log_kam.toFixed(2)}${
                sorp.obpEnrichment >= 2 ? ` (${Math.round(sorp.obpEnrichment)}× OBP2A/mucus)` : ""
              } · ${Math.round(sorp.cleftRetention * sorp.omeSurvival * 100)}% cleft delivery`}
              pal={pal}
              muted
              size={10}
            />
          )}
        </g>
      )}
    </svg>
  );
}
