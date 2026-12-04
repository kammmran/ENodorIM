import { useEffect, useState } from "react";
import { DataContext, loadData, type AppData } from "./data/load";
import { useRoute, type Route } from "./state/router";
import { DrawScreen } from "./screens/DrawScreen";
import { HowItWorks } from "./screens/HowItWorks";
import { BenchmarkScreen } from "./screens/BenchmarkScreen";
import { MixtureScreen } from "./screens/MixtureScreen";
import { OdorantExplorer } from "./screens/OdorantExplorer";
import { ReceptorExplorer } from "./screens/ReceptorExplorer";
import { SimulationScreen } from "./screens/SimulationScreen";
import { StartScreen } from "./screens/StartScreen";
import { ThemeToggle } from "./ui/Controls";
import { useApplyShareLink } from "./ui/ShareLink";

const NAV: { match: Route["page"][]; href: string; label: string }[] = [
  { match: ["simulate"], href: "#/simulate", label: "Simulate" },
  { match: ["mixtures"], href: "#/mixtures", label: "Mixtures" },
  { match: ["draw"], href: "#/draw", label: "Predict" },
  { match: ["receptors", "odorants"], href: "#/receptors", label: "Database" },
  { match: ["how", "benchmark"], href: "#/how", label: "Methods" },
];

export function SectionTabs({ active, group }: { active: Route["page"]; group: "database" | "methods" }) {
  const items =
    group === "database"
      ? [
          { page: "receptors" as const, href: "#/receptors", label: "Receptors (432)" },
          { page: "odorants" as const, href: "#/odorants", label: "Odorants (24)" },
        ]
      : [
          { page: "how" as const, href: "#/how", label: "How it works" },
          { page: "benchmark" as const, href: "#/benchmark", label: "ML benchmark" },
        ];
  return (
    <nav className="subnav" aria-label={group === "database" ? "Database views" : "Documentation views"}>
      {items.map((it) => (
        <a key={it.page} href={it.href} aria-current={active === it.page ? "page" : undefined}>
          {it.label}
        </a>
      ))}
    </nav>
  );
}

function Page({ route }: { route: Route }) {
  useApplyShareLink();
  switch (route.page) {
    case "simulate":
      return <SimulationScreen />;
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
    case "draw":
      return <DrawScreen />;
    case "mixtures":
      return <MixtureScreen />;
    case "benchmark":
      return (
        <>
          <SectionTabs active="benchmark" group="methods" />
          <BenchmarkScreen />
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
      return <StartScreen />;
  }
}

export function App() {
  const [data, setData] = useState<AppData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const route = useRoute();
  useEffect(() => {
    loadData().then(setData, (e: Error) => setError(e.message));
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
          <span>From molecule to smell</span>
        </a>
        <nav className="site-nav" aria-label="Main">
          {NAV.map((n) => (
            <a key={n.label} href={n.href} aria-current={n.match.includes(route.page) ? "page" : undefined}>
              {n.label}
            </a>
          ))}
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
        {!data && !error && <p className="muted">Loading receptor data…</p>}
        {data && (
          <DataContext.Provider value={data}>
            <Page route={route} />
          </DataContext.Provider>
        )}
      </main>
    </>
  );
}
