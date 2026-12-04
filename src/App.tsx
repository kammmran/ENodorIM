import { Suspense, lazy, useEffect, useState } from "react";
import { DataContext, loadData, useData, type AppData } from "./data/load";
import { attachResearchAPI } from "./data/researchApi";
import { useRoute, type Route } from "./state/router";
import { SmellScreen } from "./screens/SmellScreen";
import { ThemeToggle } from "./ui/Controls";
import { useApplyShareLink } from "./ui/ShareLink";

// Lazy-load secondary & on-demand screens so the main Molecule -> Smell finder
// loads with minimal initial JS.
const SimulationScreen = lazy(() =>
  import("./screens/SimulationScreen").then((m) => ({ default: m.SimulationScreen })),
);
const CompareAndMapScreen = lazy(() =>
  import("./screens/CompareAndMapScreen").then((m) => ({ default: m.CompareAndMapScreen })),
);
const LiteratureScreen = lazy(() =>
  import("./screens/LiteratureScreen").then((m) => ({ default: m.LiteratureScreen })),
);
const SensoryLabScreen = lazy(() =>
  import("./screens/SensoryLabScreen").then((m) => ({ default: m.SensoryLabScreen })),
);
const HowItWorks = lazy(() => import("./screens/HowItWorks").then((m) => ({ default: m.HowItWorks })));
const BenchmarkScreen = lazy(() => import("./screens/BenchmarkScreen").then((m) => ({ default: m.BenchmarkScreen })));
const MixtureScreen = lazy(() => import("./screens/MixtureScreen").then((m) => ({ default: m.MixtureScreen })));
const OdorantExplorer = lazy(() => import("./screens/OdorantExplorer").then((m) => ({ default: m.OdorantExplorer })));
const ReceptorExplorer = lazy(() => import("./screens/ReceptorExplorer").then((m) => ({ default: m.ReceptorExplorer })));

const NAV: { match: Route["page"][]; href: string; label: string }[] = [
  { match: ["start", "draw"], href: "#/", label: "Find Smell" },
  { match: ["compare"], href: "#/compare", label: "Compare & Map" },
  { match: ["mixtures"], href: "#/mixtures", label: "Mixtures" },
  { match: ["receptors", "odorants", "literature"], href: "#/receptors", label: "Database" },
  { match: ["benchmark", "lab", "how"], href: "#/benchmark", label: "Benchmarks & Lab" },
];

export function SectionTabs({ active, group }: { active: Route["page"]; group: "database" | "methods" }) {
  const data = useData();
  const items =
    group === "database"
      ? [
          { page: "receptors" as const, href: "#/receptors", label: `Receptors (${data.receptors.length})` },
          { page: "odorants" as const, href: "#/odorants", label: `Odorants (${data.odorants.length})` },
          { page: "literature" as const, href: "#/literature", label: `Literature (${data.references.length})` },
        ]
      : [
          { page: "benchmark" as const, href: "#/benchmark", label: "5-Suite Benchmarks" },
          { page: "lab" as const, href: "#/lab", label: "Sensory Lab & API" },
          { page: "how" as const, href: "#/how", label: "Methods & Citations" },
        ];
  return (
    <nav className="subnav" aria-label={group === "database" ? "Database views" : "Validation and lab views"}>
      {items.map((it) => (
        <a key={it.page} href={it.href} aria-current={active === it.page ? "page" : undefined}>
          {it.label}
        </a>
      ))}
    </nav>
  );
}

function LoadingShell({ isSimulate }: { isSimulate: boolean }) {
  return (
    <div className="loading-shell" role="status" aria-live="polite" aria-label="Loading olfactory dataset">
      {isSimulate ? (
        <>
          <div className="skel skel-topbar" />
          <div className="sim-layout">
            <div className="sim-main">
              <div className="skel skel-stage" />
            </div>
            <div className="side">
              <div className="skel skel-side" />
            </div>
          </div>
        </>
      ) : (
        <div className="smell-grid">
          <div className="skel skel-side" />
          <div className="skel skel-stage" />
        </div>
      )}
    </div>
  );
}

function Page({ route }: { route: Route }) {
  useApplyShareLink();
  return (
    <Suspense fallback={<LoadingShell isSimulate={route.page === "simulate"} />}>
      {(() => {
        switch (route.page) {
          case "simulate":
            return <SimulationScreen />;
          case "compare":
            return <CompareAndMapScreen />;
          case "draw":
            return <SmellScreen initialMode="custom" />;
          case "receptors":
            return (
              <>
                <SectionTabs active="receptors" group="database" />
                <ReceptorExplorer gene={route.gene} />
              </>
            );
          case "odorants":
            return (
              <>
                <SectionTabs active="odorants" group="database" />
                <OdorantExplorer id={route.id} />
              </>
            );
          case "literature":
            return (
              <>
                <SectionTabs active="literature" group="database" />
                <LiteratureScreen />
              </>
            );
          case "mixtures":
            return <MixtureScreen />;
          case "benchmark":
            return (
              <>
                <SectionTabs active="benchmark" group="methods" />
                <BenchmarkScreen />
              </>
            );
          case "lab":
            return (
              <>
                <SectionTabs active="lab" group="methods" />
                <SensoryLabScreen />
              </>
            );
          case "how":
            return (
              <>
                <SectionTabs active="how" group="methods" />
                <HowItWorks />
              </>
            );
          default:
            return <SmellScreen initialMode="catalog" />;
        }
      })()}
    </Suspense>
  );
}

export function App() {
  const [data, setData] = useState<AppData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const route = useRoute();
  useEffect(() => {
    loadData().then(
      (d) => {
        attachResearchAPI(d);
        setData(d);
      },
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.page]);
  return (
    <>
      <a className="sr-only" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <a className="wordmark" href="#/">
          <strong>ENodorIM</strong>
          <span>Molecule to smell</span>
        </a>
        <nav className="site-nav" aria-label="Main">
          {NAV.map((n) => (
            <a key={n.label} href={n.href} aria-current={n.match.includes(route.page) ? "page" : undefined}>
              {n.label}
            </a>
          ))}
          {route.page === "simulate" && (
            <a href="#/simulate" aria-current="page">
              Simulation
            </a>
          )}
        </nav>
        <ThemeToggle />
      </header>
      <main id="main">
        {error && (
          <div className="panel">
            <h2>Data could not be loaded</h2>
            <p className="small">
              {error}. Run <span className="mono">npm run assets</span> (or the data pipeline) and reload.
            </p>
          </div>
        )}
        {!data && !error && <LoadingShell isSimulate={route.page === "simulate"} />}
        {data && (
          <DataContext.Provider value={data}>
            <Page route={route} />
          </DataContext.Provider>
        )}
      </main>
    </>
  );
}
