"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Coins, GraduationCap, Layers, MapPin, RotateCcw, Scale, TrendingUp, X } from "lucide-react";
import { toast } from "sonner";
import { academy, shownDecisions, useAcademyStore } from "@/hooks/useAcademy";
import type { CoachMove, CoachStudy, HandClass, Verdict } from "@/lib/academy";
import { characterById } from "@/lib/characters";
import { shortChips } from "@/lib/format";
import { useAcademyText, type AcademyText } from "@/lib/i18n/academy";
import { useT } from "@/lib/i18n/LanguageProvider";
import type { ClientRoomView } from "@/lib/types";
import { cardOf } from "@/server/ai/fastEval";
import type { Spot } from "@/server/ai/solver/spot";
import { RangeGrid } from "../assist/RangeGrid";
import { DocumentFlag } from "../DocumentFlag";
import { PlayingCard } from "../PlayingCard";
import { SafeImg } from "../SafeImg";
import { blinds, explain, moveWords, pct, plain, priceOf, signed, type Explained } from "./explain";
import { Mark, Stamp } from "./Stamp";

const TABS = ["why", "moves", "odds", "hands"] as const;
type Tab = (typeof TABS)[number];
const FACTOR_ICON: Record<Explained["factors"][number]["what"], typeof Coins> = { position: MapPin, stack: Coins, board: Layers, past: TrendingUp, edge: Scale };

/** A decision taken apart, one part at a time: beside the table where
 * there's room, or in a sheet over it. */
export function CoachPanel({ room }: { room: ClientRoomView }) {
  const a = useAcademyText(), t = useT();
  const { verdicts, hint, looking } = useAcademyStore();
  const [tab, setTab] = useState<Tab>("why");
  const table = room.academy!, shown = shownDecisions(room);
  const hinted = hint?.study && hint.id === table.turn?.id ? hint : null;
  const at = shown.find((d) => d.id === looking) ?? (hinted ? undefined : shown.at(-1));
  const verdict = at ? verdicts[at.id] ?? null : null;
  const study = at ? verdict?.study : hinted?.study, spot = at?.spot ?? table.turn?.spot;
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.displayName ?? "?";
  const over = table.over;
  return (
    <section className="academy-panel" data-testid="academy-panel" aria-label={a.panel.title}>
      <h3><GraduationCap aria-hidden />{a.panel.title}</h3>
      {shown.length > 0 && (
        <ol className="academy-steps">
          {shown.map((d, i) => (
            <li key={d.id}>
              <button type="button" aria-pressed={d === at} aria-label={`${a.panel.decision(i + 1, shown.length)}: ${a.streets[streetOf(d.spot)]}`} onClick={() => useAcademyStore.setState({ looking: d.id })}>
                <Mark grade={verdicts[d.id]?.grade ?? null} /><span>{a.streets[streetOf(d.spot)]}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {!study || !spot ? (
        <p className="academy-empty">{at && verdict === null && verdicts[at.id] === null ? a.dock.unknown : at ? a.dock.judging : table.setup.feedback === "after" && !over ? a.panel.emptyAfter : a.panel.empty}</p>
      ) : (
        <>
          <Situation study={study} a={a} />
          <div className="academy-tabs" role="tablist" aria-label={a.panel.title}>
            {TABS.map((x) => <button key={x} type="button" role="tab" id={`academy-tab-${x}`} aria-selected={tab === x} aria-controls="academy-tabpanel" data-testid={`academy-tab-${x}`} onClick={() => setTab(x)}>{a.panel.tabs[x]}</button>)}
          </div>
          <div role="tabpanel" id="academy-tabpanel" aria-labelledby={`academy-tab-${tab}`} className="academy-body" key={`${at?.id ?? "hint"}${tab}`}>
            {tab === "why" && <Why study={study} verdict={verdict} said={explain(study, verdict, spot, nameOf, a, t)} nameOf={nameOf} a={a} />}
            {tab === "moves" && <Moves study={study} verdict={verdict} spot={spot} a={a} />}
            {tab === "odds" && <Odds study={study} a={a} />}
            {tab === "hands" && <Hands study={study} room={room} a={a} />}
          </div>
          <p className="academy-basis" data-basis={study.basis}>
            <b>{a.basis[study.basis].name}</b> {a.basis[study.basis].line(study.basis === "checked" ? `${Math.max(0.1, (study.accuracy ?? 0) * 100).toFixed(1)}%` : String(study.iterations))}
          </p>
          <p className="academy-small">{a.honest}</p>
          {at && (
            <button type="button" className="coach-key academy-again" data-testid="academy-again" onClick={() => void academy.retry(room.id, at.id).then((res) => { if (!res.ok) toast.error(res.error); })}>
              <RotateCcw aria-hidden />{a.panel.tryAgain}
            </button>
          )}
          {over && (
            <div className="academy-cards">
              <h4>{a.panel.cards}</h4>
              <ul>
                {Object.entries(over.cards).map(([id, cards]) => (
                  <li key={id}><span>{cards.map((c, i) => <PlayingCard key={i} card={c} size="sm" instant />)}</span>{id === room.you.playerId ? a.panel.you : nameOf(id)}</li>
                ))}
              </ul>
              <p className="academy-small">{a.panel.cardsNote}</p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
const streetOf = (spot: Spot) => (spot.board.length ? spot.board.length - 2 : 0);

/** What they had to go on, for looking back at it. */
function Situation({ study, a }: { study: CoachStudy; a: AcademyText }) {
  return (
    <div className="academy-spot">
      <span className="academy-hole">{study.hole.map((c) => <PlayingCard key={c} card={cardOf(c)} size="sm" instant />)}</span>
      {study.board.length > 0 && <span className="academy-board">{study.board.map((c) => <PlayingCard key={c} card={cardOf(c)} size="sm" instant />)}</span>}
      <p>{a.places[study.place]} · {a.situations[study.situation]} · {a.hands[study.hand]}</p>
    </div>
  );
}

function Why({ study, verdict, said, nameOf, a }: { study: CoachStudy; verdict: Verdict | null; said: Explained; nameOf: (id: string) => string; a: AcademyText }) {
  const t = useT(), did = verdict && study.moves[verdict.chosen], best = study.moves[study.best], { exploit } = study, bb = study.bigBlind;
  return (
    <>
      {verdict && did && (
        <div className="academy-verdict">
          <Stamp grade={verdict.grade} a={a} />
          <p>{verdict.loss / bb < 0.05 ? a.panel.givesNothing : a.panel.gives(blinds(verdict.loss / bb), blinds(verdict.margin / bb))}</p>
          <dl>
            <div data-kind={did.kind}><dt>{a.panel.you}</dt><dd>{moveWords(did, study, t)}</dd></div>
            {did !== best && <div data-kind={best.kind}><dt>{a.panel.better}</dt><dd>{moveWords(best, study, t)}</dd></div>}
          </dl>
        </div>
      )}
      {!verdict && <p className="academy-hinted" data-kind={best.kind}>{moveWords(best, study, t)}</p>}
      <div className="academy-why">{[...(said.slip ? [said.slip] : []), ...said.why].map((line) => <p key={line}>{line}</p>)}</div>
      <h4>{a.panel.came}</h4>
      <ul className="academy-factors">
        {said.factors.map(({ what, text }) => { const Icon = FACTOR_ICON[what]; return <li key={what}><Icon aria-hidden /><p><b>{a.factors[what]}</b> {text}</p></li>; })}
      </ul>
      <div className="academy-adjust" data-found={exploit ? "" : undefined}>
        <h4>{exploit ? a.panel.adjust(nameOf(exploit.rival)) : a.panel.adjust(study.rivals.length === 1 ? nameOf(study.rivals[0].id) : study.rivals.map((r) => nameOf(r.id)).slice(0, 2).join(" / "))}</h4>
        {exploit ? (
          <>
            <p>{(exploit.what === "fold" ? (exploit.more ? a.adjust.foldsLots : a.adjust.foldsLittle) : exploit.more ? a.adjust.raisesLots : a.adjust.raisesLittle)(nameOf(exploit.rival), pct(exploit.seen), pct(exploit.expected), exploit.times)}{" "}
              {exploit.best !== study.best && exploit.evs[exploit.best] - exploit.evs[study.best] > 0.05 * bb ? a.adjust.change(moveWords(study.moves[exploit.best], study, t), blinds((exploit.evs[exploit.best] - exploit.evs[study.best]) / bb)) : a.adjust.same}</p>
            <p className="academy-small">{a.panel.balanced}</p>
          </>
        ) : <p>{a.panel.adjustNone}</p>}
      </div>
    </>
  );
}

const ORDER = { fold: 0, check: 1, call: 1, raise: 2 } as const;
/** Every move there was: how often, and what it's worth. */
function Moves({ study, verdict, spot, a }: { study: CoachStudy; verdict: Verdict | null; spot: Spot; a: AcademyText }) {
  const t = useT(), bb = study.bigBlind, made = verdict ? study.moves[verdict.chosen] : null, best = study.moves[study.best];
  const list = [...study.moves].sort((x, y) => ORDER[x.kind] - ORDER[y.kind] || x.to - y.to), raises = list.filter((m) => m.kind === "raise" && (m.folds !== null || m.called !== null));
  const size = (m: CoachMove) => (m.allIn ? a.moves.allIn : a.moves.ofPot(pct(priceOf(m, study, spot).ofPot)));
  return (
    <>
      <table className="academy-moves">
        <thead><tr><th scope="col" /><th scope="col">{a.moves.often}</th><th scope="col">{a.moves.worth}</th></tr></thead>
        <tbody>
          {list.map((m) => (
            <tr key={`${m.kind}${m.to}`} data-kind={m.kind} data-best={m === best || undefined} data-made={m === made || undefined}>
              <th scope="row"><b>{moveWords(m, study, t)}</b>{m === best && <i>{a.panel.better}</i>}{m === made && m !== best && <i data-you="">{a.panel.you}</i>}
                <span className="academy-bar"><span style={{ width: `${m.share * 100}%` }} /></span></th>
              <td>{pct(m.share)}</td>
              <td>{m.kind === "fold" ? "0" : signed(m.ev / bb)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="academy-small">{a.moves.worthNote}</p>
      {raises.length > 0 && (
        <>
          <h4>{a.moves.sizes}</h4>
          <table className="academy-sizes">
            <thead><tr><th scope="col">{a.moves.size}</th><th scope="col">{a.moves.folds}</th><th scope="col">{a.moves.needs}</th><th scope="col">{a.moves.called}</th></tr></thead>
            <tbody>
              {raises.map((m) => <tr key={m.to} data-best={m === best || undefined}><th scope="row">{shortChips(m.to)}<small>{size(m)}</small></th><td>{m.folds === null ? "–" : pct(m.folds)}</td><td>{pct(priceOf(m, study, spot).needs)}</td><td>{m.called === null ? "–" : pct(m.called)}</td></tr>)}
            </tbody>
          </table>
          <p className="academy-small">{a.moves.sizesNote}</p>
        </>
      )}
    </>
  );
}

const Tag = ({ exact, a }: { exact: boolean; a: AcademyText }) => <span className="academy-tag" data-exact={exact || undefined}>{exact ? a.exact : a.estimate}</span>;

function Odds({ study, a }: { study: CoachStudy; a: AcademyText }) {
  const t = useT(), { odds, need, draws } = study;
  // A pair only when there's nothing yet; past that, what wins big pots.
  const ways = draws?.ways.filter((w) => w.to >= 3 || draws.now === 0 || (w.to === 2 && draws.now === 1)).filter((w) => w.river >= 0.005) ?? [];
  return (
    <>
      <h4>{a.odds.share}<Tag exact={false} a={a} /></h4>
      <p className="academy-big">{pct(odds.equity)}</p>
      <div className="academy-split" role="img" aria-label={`${a.odds.win} ${pct(odds.win)}, ${a.odds.tie} ${pct(odds.tie)}, ${a.odds.lose} ${pct(1 - odds.win - odds.tie)}`}>
        <span data-part="win" style={{ flexGrow: odds.win }} /><span data-part="tie" style={{ flexGrow: odds.tie }} /><span data-part="lose" style={{ flexGrow: Math.max(0, 1 - odds.win - odds.tie) }} />
      </div>
      <p className="academy-key"><span data-part="win">{a.odds.win} {pct(odds.win)}</span>{odds.tie >= 0.005 && <span data-part="tie">{a.odds.tie} {pct(odds.tie)}</span>}<span data-part="lose">{a.odds.lose} {pct(1 - odds.win - odds.tie)}</span></p>
      <p className="academy-small">{a.odds.shareNote} {odds.exact ? a.odds.counted : a.odds.sampled(`${Math.max(0.1, odds.error * 200).toFixed(1)}%`)}</p>

      <h4>{a.odds.price}<Tag exact a={a} /></h4>
      {need === null ? <p>{a.odds.free}</p> : (
        <dl className="academy-facts">
          <div><dt>{a.odds.priceLine(shortChips(study.toCall), shortChips(study.pot))}</dt><dd>{a.odds.ratio(plain(study.pot / study.toCall))}</dd></div>
          <div><dt>{a.odds.need}</dt><dd>{pct(need)}</dd></div>
          <div><dt>{a.odds.have}</dt><dd data-enough={odds.equity >= need || undefined}>{pct(odds.equity)}</dd></div>
        </dl>
      )}
      <dl className="academy-facts">
        <div><dt>{a.odds.behind}</dt><dd>{a.bb(plain(study.deep))}</dd></div>
        <div><dt>{a.odds.spr}</dt><dd>{plain(study.spr)}</dd></div>
      </dl>

      <h4>{a.odds.draws}<Tag exact a={a} /></h4>
      {!study.street ? <p>{a.odds.before}</p> : study.street === 3 ? <p>{a.odds.allOut}</p> : !ways.length ? <p>{a.odds.noDraws}</p> : (
        <>
          {(draws!.flush || draws!.straight) && <p>{[draws!.flush && a.odds.drawing.flush, draws!.straight && a.odds.drawing[draws!.straight]].filter(Boolean).join(" · ")}{draws!.outs > 0 && <> · {a.odds.outs(draws!.outs)}</>}</p>}
          <table className="academy-sizes">
            <thead><tr><th scope="col" /><th scope="col">{a.odds.next}</th>{study.street === 1 && <th scope="col">{a.odds.river}</th>}</tr></thead>
            <tbody>{ways.map((w) => <tr key={w.to}><th scope="row">{t.hands.categories[w.to]}</th><td>{pct(w.next)}</td>{study.street === 1 && <td>{pct(w.river)}</td>}</tr>)}</tbody>
          </table>
        </>
      )}
    </>
  );
}

const CLASSES: HandClass[] = ["two", "top", "pair", "draw", "air"];
function Hands({ study, room, a }: { study: CoachStudy; room: ClientRoomView; a: AcademyText }) {
  const [who, setWho] = useState<string | null>(null);
  const them = study.rivals.find((r) => r.id === who) ?? [...study.rivals].sort((x, y) => x.width - y.width)[0];
  if (!them) return <p>{a.range.nobody}</p>;
  const player = (id: string) => room.players.find((p) => p.id === id);
  return (
    <>
      <h4>{a.range.might(player(them.id)?.displayName ?? "?")}<Tag exact={false} a={a} /></h4>
      {study.rivals.length > 1 && (
        <div className="reasoning-who">
          {study.rivals.map((r) => {
            const p = player(r.id), head = characterById(p?.character)?.id, name = p?.displayName ?? "?";
            return <button key={r.id} type="button" aria-pressed={r === them} aria-label={name} title={name} onClick={() => setWho(r.id)}>{head ? <SafeImg src={`/characters/${head}/head.svg`} /> : name.slice(0, 1)}</button>;
          })}
        </div>
      )}
      <RangeGrid key={them.id} grid={them.grid} rest={a.range.width(them.width < 0.1 ? `${(them.width * 100).toFixed(1)}%` : pct(them.width))} />
      {them.makeup && (
        <>
          <p className="academy-makeup-title">{a.range.makeup}</p>
          <ul className="academy-makeup">
            {CLASSES.map((c, i) => (c !== "draw" || study.street < 3) && <li key={c}><span>{a.hands[c]}</span><i><b style={{ width: `${them.makeup![c] * 100}%`, opacity: 1 - i * 0.17 }} /></i><em>{pct(them.makeup![c])}</em></li>)}
          </ul>
        </>
      )}
      <p className="academy-small">{a.range.note}</p>
    </>
  );
}

/** The analysis over the table, where there's no room beside it. */
export function CoachSheet({ room }: { room: ClientRoomView }) {
  const a = useAcademyText(), open = useAcademyStore((s) => s.sheet);
  const close = () => useAcademyStore.setState({ sheet: false });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const stage = open && typeof document !== "undefined" ? document.querySelector(".table-stage") : null;
  return stage && createPortal(
    <div className="academy-sheet" data-testid="academy-sheet" role="region" aria-label={a.panel.title}>
      <DocumentFlag name="coaching" />
      <button type="button" className="academy-close" aria-label={a.panel.close} onClick={close}><X aria-hidden /></button>
      <CoachPanel room={room} />
    </div>,
    stage
  );
}
