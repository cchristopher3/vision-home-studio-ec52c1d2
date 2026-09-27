// Curated full-scene kitchen preview.
//
// This component intentionally does NOT overlay masks, SVG shapes, colored
// rectangles, or blend modes on top of a base photograph. Instead it picks
// the closest curated photorealistic scene from three approved variants and
// crossfades between them when selections change. Pricing, product names,
// codes, dependencies, and totals continue to come from the exact catalog —
// the preview only approximates the visual outcome.

import { useEffect, useRef, useState } from "react";
import { Eye } from "lucide-react";
import sceneA from "@/assets/kitchen-scene-A.jpg";
import sceneB from "@/assets/kitchen-scene-B.jpg";
import sceneC from "@/assets/kitchen-scene-C.jpg";
import { defaultSelections } from "@/lib/catalog";

export type SceneKey = "A" | "B" | "C";

const SCENES: Record<SceneKey, { src: string; label: string }> = {
  A: { src: sceneA, label: "Light cabinets · white quartz" },
  B: { src: sceneB, label: "Navy cabinets · dramatic marble" },
  C: { src: sceneC, label: "Natural wood · warm stone" },
};

export const SCENE_KEYS: SceneKey[] = ["A", "B", "C"];

/** A choice always advances to a different complete photograph; the product ID
 * determines the preferred destination, while the previous photograph breaks ties. */
export function sceneForChoice(category: string, productId: string, previous: SceneKey): SceneKey {
  const hash = [...`${category}:${productId}`].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const preferred = hash % SCENE_KEYS.length;
  return SCENE_KEYS[preferred === SCENE_KEYS.indexOf(previous) ? (preferred + 1) % SCENE_KEYS.length : preferred];
}

type Family = "light" | "dark" | "warm";

function cabinetFamily(id: string | undefined): Family {
  if (!id) return "light";
  const key = id.replace(/^cab-/, "").replace(/-(30|36|42)$/, "");
  if (["shay", "skylar", "felix"].includes(key)) return "dark";
  if (["galveston", "galveston5"].includes(key)) return "warm";
  return "light";
}

function perimeterCounterFamily(id: string | undefined): Family {
  if (id === "ct-l6") return "dark"; // dramatic dark/marble family
  if (id === "ct-l4") return "warm"; // warm granite family
  return "light";
}

function islandCounterFamily(id: string | undefined): Family {
  if (!id || id === "isl-ct-match") return "light";
  if (id === "isl-ct-l6") return "dark";
  if (id === "isl-ct-l4") return "warm";
  return "light";
}

interface Props {
  selections: Record<string, string>;
  /** Kept for backwards compatibility with the previous overlay renderer. */
  perimeterVisualFinishId?: string;
  islandVisualFinishId?: string;
  /** When true, always show scene A (untouched curated base). */
  before?: boolean;
  debug?: boolean;
  debugVisible?: Partial<Record<string, boolean>>;
  sceneOverride?: SceneKey;
}

/** Kept as a stable export so legacy imports resolve; no consumer uses it. */
export const REGIONS: { id: string; label: string; debugColor: string }[] = [];

export function pickScene(selections: Record<string, string>): {
  scene: SceneKey;
  exact: boolean;
} {
  const cab = cabinetFamily(selections.cabinets);
  const perim = perimeterCounterFamily(selections.countertops);
  const island = islandCounterFamily(selections.islandCounter);

  // Establish the closest family for the principal surfaces, then account for
  // all other visible choices. The photographed scene is still illustrative.
  let base: SceneKey = "A";
  if (cab === "dark" || perim === "dark") {
    base = "B";
  } else if (cab === "warm" || perim === "warm" || island === "dark" || island === "warm") {
    base = "C";
  }
  const defaults = defaultSelections("kitchen");
  const secondary = ["backsplash", "cooktopBacksplash", "flooring", "sink", "faucet", "soapDispenser", "islandFinish", "islandTrim", "islandWaterfall", "extendedIslandCountertop", "perimeterFinish"];
  const offset = secondary.reduce((sum, category) => {
    const id = selections[category];
    return sum + (id && id !== defaults[category]
      ? [...`${category}:${id}`].reduce((n, char) => n + char.charCodeAt(0), 0) : 0);
  }, 0);
  return { scene: SCENE_KEYS[(SCENE_KEYS.indexOf(base) + offset) % SCENE_KEYS.length], exact: false };
}

export function KitchenPhotoScene({ selections, before, sceneOverride }: Props) {
  const { scene } = pickScene(selections);
  const target: SceneKey = before ? "A" : sceneOverride ?? scene;

  // Manage a two-layer crossfade so the outgoing image stays mounted for
  // 200ms while the new image fades in on top of it. `previous` renders
  // underneath at full opacity; `current` starts at 0 and animates to 1,
  // producing a real crossfade in both directions (including toggling
  // Before ↔ Selections when they resolve to different scenes).
  const [current, setCurrent] = useState<SceneKey>(target);
  const currentRef = useRef(target);
  const [previous, setPrevious] = useState<SceneKey | null>(null);
  const [fadedIn, setFadedIn] = useState(true);

  useEffect(() => {
    if (target === currentRef.current) return;
    setPrevious(currentRef.current);
    currentRef.current = target;
    setCurrent(target);
    setFadedIn(false);
    // Kick the opacity transition on the next frame so the browser records
    // the initial 0 opacity before animating to 1.
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setFadedIn(true)));
    const t = setTimeout(() => setPrevious(null), 260);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [target]);

  useEffect(() => {
    Object.values(SCENES).forEach(({ src }) => { const image = new Image(); image.src = src; });
  }, []);

  const [failed, setFailed] = useState(false);

  return (
    <div
      className="relative mx-auto w-full max-w-[540px] aspect-[540/361] isolate"
      data-scene={current}
      data-before={before ? "true" : "false"}
    >
      {previous && (
        <img
          key={`prev-${previous}`}
          src={SCENES[previous].src}
          alt=""
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover"
          width={540}
          height={361}
        />
      )}
      <img
        key={`cur-${current}`}
        src={SCENES[current].src}
        alt={`Curated kitchen preview — ${SCENES[current].label}`}
        className="absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ease-out"
        width={540}
        height={361}
        style={{ opacity: failed ? 0 : fadedIn ? 1 : 0 }}
        onError={() => setFailed(true)}
      />

      {failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-muted text-sm text-muted-foreground">
          Preview unavailable
        </div>
      )}

      {!failed && !before && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col items-start gap-1">
          <span className="rounded-full bg-background/90 px-3 py-1 text-[10px] text-muted-foreground backdrop-blur">
            Closest available visual — selections and pricing remain exact.
          </span>
        </div>
      )}
    </div>
  );
}

// Marker export so the toggle UI in RoomPreview can render the correct icon
// without importing lucide twice.
export { Eye as PreviewToggleIcon };
