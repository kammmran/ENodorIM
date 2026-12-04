import { useEffect, useState } from "react";
import { depict, loadRDKit } from "./rdkit";

// Instant 2D structure depiction: uses pre-rendered currentColor SVG from
// odorants.json when available (0 ms, 0 MB WASM), falling back to RDKit.js
// WebAssembly only for user-drawn / arbitrary SMILES on the Predict screen.

const preloaded = new Map<string, string>();
const cache = new Map<string, string>();

export function registerPreloadedMolecules(items: { smiles: string | null; svg?: string | null }[]): void {
  for (const it of items) {
    if (it.smiles && it.svg) preloaded.set(it.smiles, it.svg);
  }
}

export function Molecule({
  smiles,
  svg: inlineSvg,
  name,
  width = 160,
  height = 110,
}: {
  smiles: string | null;
  svg?: string | null;
  name: string;
  width?: number;
  height?: number;
}) {
  const fast = inlineSvg ?? (smiles ? preloaded.get(smiles) ?? null : null);
  const key = `${smiles}|${width}x${height}`;
  const [svg, setSvg] = useState<string | null>(() => fast ?? cache.get(key) ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const pre = inlineSvg ?? (smiles ? preloaded.get(smiles) ?? null : null);
    if (pre) {
      setSvg(pre);
      setFailed(false);
      return;
    }
    if (!smiles) return;
    const hit = cache.get(key);
    if (hit) {
      setSvg(hit);
      setFailed(false);
      return;
    }
    let live = true;
    loadRDKit()
      .then((rd) => {
        const out = depict(rd, smiles, width, height);
        if (!live) return;
        if (out) {
          cache.set(key, out);
          setSvg(out);
          setFailed(false);
        } else setFailed(true);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [key, smiles, inlineSvg, width, height]);

  const rendered = fast ?? svg;
  if (!smiles || failed) return <span className="tiny muted">structure unavailable</span>;
  return (
    <div
      role="img"
      aria-label={`2D structure of ${name}`}
      style={{ width: "100%", height: "100%" }}
      dangerouslySetInnerHTML={{ __html: rendered ?? "" }}
    />
  );
}
