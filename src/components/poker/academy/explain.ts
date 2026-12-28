import type { CoachMove, CoachStudy, Verdict } from "@/lib/academy";
import { shortChips } from "@/lib/format";
import type { Dict } from "@/lib/i18n";
import type { AcademyText } from "@/lib/i18n/academy";
import type { Spot } from "@/server/ai/solver/spot";

/**
 * A decision in words. Every sentence is picked by the numbers it's about,
 * and says them: nothing here has an opinion of its own, and nothing knows
 * how the hand came out.
 */

export const pct = (x: number): string => {
  const p = x * 100;
  // Never "100%" or "0%" for what isn't quite.
  if (x > 0 && p < 1) return "<1%";
  if (x < 1 && p > 99) return ">99%";
  return `${Math.round(p)}%`;
};
/** Big blinds, to a tenth: a loss too small to say is still one. */
export const blinds = (n: number): string => (Math.abs(n) >= 100 ? String(Math.round(n)) : Math.abs(n) > 0 && Math.abs(n) < 0.05 ? "<0.1" : n.toFixed(1).replace(/\.0$/, ""));
export const signed = (n: number): string => { const text = blinds(Math.abs(n)); return text === "0" ? "0" : `${n < 0 ? "−" : "+"}${text}`; };
export const plain = (n: number): string => (n >= 10 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, ""));

/** A move in the words on the keys. */
export function moveWords(m: Pick<CoachMove, "kind" | "to" | "allIn">, study: Pick<CoachStudy, "street" | "raises" | "toCall">, t: Dict): string {
  if (m.kind === "fold") return t.actions.fold;
  if (m.kind === "check") return t.actions.check;
  if (m.kind === "call") return t.actions.callAmount(shortChips(study.toCall));
  if (m.allIn) return t.assist.allIn(shortChips(m.to));
  return study.street === 0 || study.raises > 0 ? t.assist.raiseTo(shortChips(m.to)) : t.assist.betTo(shortChips(m.to));
}

/** What a raise costs on top of what's in already, and how often everyone
 * has to let it go for that to pay with nothing at all: exact. */
export function priceOf(m: CoachMove, study: CoachStudy, spot: Spot): { cost: number; needs: number; ofPot: number } {
  const mine = (study.street ? 0 : spot.players.find((p) => p.id === spot.me)!.blind) + spot.log.reduce((sum, x) => sum + (x.player === spot.me && x.street === study.street ? x.put : 0), 0);
  const cost = Math.max(0, m.to - mine);
  return { cost, needs: cost / (cost + study.pot), ofPot: Math.max(0, cost - study.toCall) / (study.pot + study.toCall) };
}

/** In Chinese, figures and names in our letters stand a space off from the
 * words that go on after them. */
export const spaced = (text: string): string => text.replace(/([\dA-Za-z%])(?=[\u4e00-\u9fff])/g, "$1 ");

export interface Explained {
  headline: string;
  why: string[];
  /** What was wrong with the one that was made. */
  slip: string | null;
  factors: { what: "position" | "stack" | "board" | "past" | "edge"; text: string }[];
}

/** `verdict` null: a hint, with nothing decided yet. */
export function explain(study: CoachStudy, verdict: Pick<Verdict, "chosen" | "grade" | "loss" | "leak" | "exploit"> | null, spot: Spot, nameOf: (id: string) => string, a: AcademyText, t: Dict): Explained {
  const best = study.moves[study.best], words = (m: CoachMove) => moveWords(m, study, t);
  const slip = verdict && whatWentWrong(study, verdict, spot, a, words);
  return {
    headline: spaced(verdict ? headline(study, verdict, nameOf, a, words) : a.line.best(words(best))),
    why: whyBest(study, spot, a, words).map(spaced),
    slip: slip && spaced(slip),
    factors: factorsOf(study, nameOf, a),
  };
}

function headline(study: CoachStudy, v: Pick<Verdict, "chosen" | "grade" | "loss" | "exploit">, nameOf: (id: string) => string, a: AcademyText, words: (m: CoachMove) => string): string {
  const did = study.moves[v.chosen], best = words(study.moves[study.best]), loss = blinds(v.loss / study.bigBlind);
  if (v.chosen === study.best) return a.line.best(best);
  if (v.exploit && study.exploit) return a.line.exploit(nameOf(study.exploit.rival));
  // (Top marks for a size nobody picks: betting's right, and it's worth the same.)
  if (v.grade === "excellent" || (v.grade === "good" && did.share >= 0.15)) return did.share >= 0.05 ? a.line.mixed(words(did), pct(did.share)) : a.line.sized;
  if (v.grade === "good") return a.line.fine(best);
  if (did.limp && v.grade === "acceptable") return a.line.limp(best);
  return (v.grade === "acceptable" ? a.line.close : v.grade === "mistake" ? a.line.slip : a.line.major)(best, loss);
}

/** The best raise there is, if any. */
const topRaise = (study: CoachStudy) => study.moves.filter((m) => m.kind === "raise").sort((x, y) => y.ev - x.ev)[0] as CoachMove | undefined;

function whyBest(study: CoachStudy, spot: Spot, a: AcademyText, words: (m: CoachMove) => string): string[] {
  const best = study.moves[study.best], { need, odds, street } = study, have = pct(odds.equity), out: string[] = [];
  const raise = topRaise(study), place = a.places[study.place], more = street < 3 && study.deep > 0 && study.situation !== "allIn";
  if (best.kind === "fold") {
    if (study.situation === "open" && study.usual) out.push(a.why.foldOpen(pct(study.usual.raise), place, study.behind));
    else if (need !== null && odds.equity < need) out.push(a.why.foldPrice(have, pct(need)));
    else if (need !== null && more && odds.equity > need) out.push(a.why.foldLater(have, pct(need)));
    else out.push(a.why.foldNear);
  } else if (best.kind === "call") {
    if (need !== null && odds.equity >= need) out.push(a.why.callPrice(have, pct(need)));
    else if (need !== null && more) out.push(a.why.callLater(have, pct(need)));
    if (raise && raise.ev < best.ev && raise.called !== null && raise.called < 0.45) out.push(a.why.callNotRaise(pct(raise.called)));
    else if (!street && !out.length) out.push(a.why.callBook);
  } else if (best.kind === "check") {
    if (!raise) out.push(a.why.checkFree);
    else if (odds.equity > 0.7 && (raise.called ?? 1) < 0.62) out.push(a.why.checkTrap);
    else if (raise.folds !== null && raise.called !== null && raise.called < 0.5) out.push(a.why.checkNoBet(shortChips(raise.to), pct(raise.folds), pct(raise.called)));
    else out.push(street === 3 ? a.why.checkRiver : a.why.checkFree);
  } else {
    const { needs } = priceOf(best, study, spot);
    if (study.situation === "open" && study.usual) out.push(a.why.raiseOpen(pct(study.usual.raise), place));
    else if (best.called !== null && best.called >= 0.5) out.push(a.why.raiseValue(words(best), pct(best.called)));
    else if (best.folds !== null && best.folds >= needs) out.push(a.why.raiseBluff(words(best), pct(best.folds), pct(needs)));
    else if (best.folds !== null && best.called !== null) out.push(a.why.raiseBoth(pct(best.folds), pct(best.called)));
    else if (!street) out.push(a.why.raiseBook);
  }
  // How often moves of its kind are made, whatever their size.
  const often = study.moves.reduce((sum, m) => sum + (m.kind === best.kind ? m.share : 0), 0);
  if (often < 0.7 && study.moves.some((m) => m.kind !== best.kind && m.share >= 0.2 && best.ev - m.ev <= Math.max(m.margin, best.margin, 0.015 * study.pot))) out.push(a.why.mixed);
  return out;
}

function whatWentWrong(study: CoachStudy, v: Pick<Verdict, "chosen" | "leak">, spot: Spot, a: AcademyText, words: (m: CoachMove) => string): string | null {
  if (!v.leak) return null;
  const did = study.moves[v.chosen], best = study.moves[study.best], { need, odds } = study, have = pct(odds.equity);
  if (did.limp) return a.slip.limp;
  switch (v.leak) {
    // (The call with enough on paper, or the fold without it, is put in
    // `whyBest`'s words already.)
    case "overcall": return need !== null && odds.equity < need ? a.slip.overcall(have, pct(need)) : null;
    // (First in, it isn't about the price of a call: `whyBest` has it.)
    case "overfold": return need !== null && odds.equity >= need && study.situation !== "open" ? a.slip.overfold(have, pct(need)) : null;
    case "bluff": {
      const { needs } = priceOf(did, study, spot);
      return did.folds !== null && did.folds < needs ? a.slip.bluff(pct(did.folds), pct(needs)) : null;
    }
    case "overplay": return did.called !== null && did.called < 0.5 ? a.slip.overplay : null;
    case "tooBig": return a.slip.tooBig(words(did), words(best));
    case "tooSmall": return a.slip.tooSmall(words(did), words(best));
    case "missedValue": return best.called !== null ? a.slip.missedValue(pct(best.called)) : null;
    case "missedBluff": return best.folds !== null ? a.slip.missedBluff(pct(best.folds)) : null;
  }
}

function factorsOf(study: CoachStudy, nameOf: (id: string) => string, a: AcademyText): Explained["factors"] {
  const f = a.factors, { street, place, behind, deep, spr, texture, edge, potKind } = study, out: Explained["factors"] = [];
  if (street) out.push({ what: "position", text: study.last ? f.last : f.first });
  else {
    const seat = study.players > 2 && study.situation === "open" && (place === "co" || place === "btn") ? f.lateSeat : place === "sb" ? f.small : place === "bb" ? f.big : behind > 0 ? f.behind(behind) : null;
    if (seat) out.push({ what: "position", text: seat });
  }
  const bb = plain(deep);
  if (deep <= 0) out.push({ what: "stack", text: f.noneBehind });
  else if (!street) out.push({ what: "stack", text: deep <= 16 ? f.shortPre(bb) : deep <= 45 ? f.midPre(bb) : f.deepPre(bb) });
  else {
    // Each pot-sized bet and call makes the pot three times what it was.
    const bets = Math.log(2 * spr + 1) / Math.log(3);
    out.push({ what: "stack", text: spr <= 1.2 ? f.lowSpr(plain(spr)) : spr <= 6 ? f.midSpr(plain(spr), plain(Math.round(bets * 2) / 2)) : f.highSpr(plain(spr)) });
  }
  if (texture) {
    const text = street === 3 ? (texture.suits === "monotone" ? f.riverSuits : f.riverPlain)
      : texture.suits === "monotone" ? f.monotone : texture.paired ? f.paired : texture.suits === "twoTone" ? f.twoTone : texture.linked ? f.linked : f.dry;
    out.push({ what: "board", text });
  }
  const rival = [...study.rivals].sort((x, y) => x.width - y.width)[0];
  if (street || potKind) {
    const raised = potKind === 0 ? f.limped : potKind === 1 ? f.raisedOnce : potKind === 2 ? f.raisedTwice : f.raisedMore;
    out.push({ what: "past", text: rival && rival.width < 0.6 ? `${raised} ${f.narrowed(nameOf(rival.id), pct(rival.width))}` : raised });
  }
  if (edge !== null && Math.abs(study.players - 2) < 1) out.push({ what: "edge", text: (edge >= 0.53 ? f.ahead : edge <= 0.47 ? f.behindRange : f.even)(pct(edge)) });
  return out;
}
