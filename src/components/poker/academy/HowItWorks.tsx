"use client";

import { GRADES } from "@/lib/academy";
import { useAcademyText } from "@/lib/i18n/academy";
import { Stamp } from "./Stamp";

/** What the grades mean, where the answers come from, and how far to trust
 * them. */
export function HowItWorks() {
  const a = useAcademyText(), { how } = a;
  return (
    <div className="how-it-works" data-testid="academy-how">
      <section>
        <h2>{how.title}</h2>
        <p className="how-lead">{how.intro}</p>
        <dl className="how-grades">{GRADES.map((g) => <div key={g}><dt><Stamp grade={g} a={a} /></dt><dd>{how.lines[g]}</dd></div>)}</dl>
        <p>{how.doubt}</p>
      </section>
      <section>
        <h2>{how.from}</h2>
        <ol className="how-sources">{how.sources.map((s) => <li key={s.name}><b>{s.name}</b><p>{s.line}</p></li>)}</ol>
        <p>{how.exact}</p>
        <p className="how-limits">{how.limits}</p>
      </section>
    </div>
  );
}
