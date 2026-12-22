"use client";

import { useCallback, useEffect, useState } from "react";
import type { AiActivity, Place, PlayingNow, PlayLogView, PlayerRecord } from "@/server/services/playLog";
import { BOT_DIFFICULTIES } from "@/lib/bots";
import { translateMessage } from "@/lib/i18n/messages";
import { characterById } from "@/lib/characters";
import { formatSignedChips } from "@/lib/format";
import { isPrivateIp, networkOf } from "@/lib/network";
import { vipOf } from "@/lib/vip";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";
import { HTML_LANG, type Lang } from "@/lib/i18n/lang";
import type { Dict } from "@/lib/i18n";

const KEY_STORE = "felt:owner-key";
const API = "/owner/api/players";

type Load =
  | { state: "idle" }
  | { state: "loading" }
  /** `message` is the server's (English) words, if it sent any; status 0: unreachable. */
  | { state: "error"; message: string; status: number; needsKey: boolean }
  | { state: "ready"; data: PlayLogView; at: number };

function ago(at: number, now: number, words: Dict["owner"], lang: Lang): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return words.justNow;
  const m = Math.round(s / 60);
  if (m < 60) return words.minAgo(m);
  const h = Math.round(m / 60);
  if (h < 24) return words.hAgo(h);
  const d = Math.round(h / 24);
  return d < 30 ? words.dAgo(d) : new Date(at).toLocaleDateString(HTML_LANG[lang]);
}

const when = (at: number, lang: Lang) =>
  at ? new Date(at).toLocaleString(HTML_LANG[lang], { dateStyle: "medium", timeStyle: "short" }) : "–";

/** Intl's name for something, or `code` as it is when it has none. */
function named(type: "region" | "language", code: string, lang: Lang): string {
  try {
    return new Intl.DisplayNames(HTML_LANG[lang], { type }).of(code) ?? code;
  } catch {
    return code;
  }
}

function clockName(timeZone: string, words: Dict["owner"], lang: Lang): string {
  const city = timeZone.split("/").pop()!.replace(/_/g, " ");
  try {
    const zone = new Intl.DateTimeFormat(HTML_LANG[lang], { timeZone, timeZoneName: "longGeneric" })
      .formatToParts(0).find((p) => p.type === "timeZoneName")?.value;
    return words.cityTime({ city, zone: zone ?? city });
  } catch {
    return words.cityTime({ city, zone: city });
  }
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Who else has played over each player's internet connections. */
function sharers(players: PlayerRecord[]): (p: PlayerRecord) => string[] {
  const byNetwork = new Map<string, Set<string>>();
  for (const p of players) {
    for (const net of p.places.map((place) => networkOf(place.ip)).filter(Boolean)) byNetwork.set(net, (byNetwork.get(net) ?? new Set()).add(p.name));
  }
  return (p) => [...new Set(p.places.flatMap((place) => [...(byNetwork.get(networkOf(place.ip)) ?? [])]))].filter((name) => name !== p.name);
}

export function OwnerBoard() {
  const t = useT();
  const { lang } = useLang();
  const [key, setKey] = useState("");
  const [load, setLoad] = useState<Load>({ state: "idle" });
  const [now, setNow] = useState(0);

  const fetchLog = useCallback(async (k: string) => {
    setLoad({ state: "loading" });
    try {
      const res = await fetch(API, { headers: { "x-owner-key": k }, cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) localStorage.removeItem(KEY_STORE);
        setLoad({ state: "error", message: body.error ?? "", status: res.status, needsKey: res.status === 401 });
        return;
      }
      if (k) localStorage.setItem(KEY_STORE, k);
      setNow(Date.now());
      setLoad({ state: "ready", data: body as PlayLogView, at: Date.now() });
    } catch {
      setLoad({ state: "error", message: "", status: 0, needsKey: false });
    }
  }, []);

  // A key saved on this device opens the page straight away.
  useEffect(() => {
    const saved = localStorage.getItem(KEY_STORE) ?? "";
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKey(saved);
    void fetchLog(saved);
  }, [fetchLog]);

  const ready = load.state === "ready" ? load.data : null;
  const askKey = load.state === "error" && load.needsKey;
  const sharedWith = sharers(ready?.players ?? []);

  return (
    <main className="owner-page">
      <header className="owner-head">
        <p className="owner-eyebrow">{t.owner.eyebrow}</p>
        <h1>{t.owner.title}</h1>
        {ready && (
          <p className="owner-sub">
            {t.owner.summary(ready.players.length, ready.players.filter((p) => now - p.lastSeen < 7 * 864e5).length, ready.now.length)}
            <button type="button" className="owner-refresh" onClick={() => void fetchLog(key)}>{t.owner.refresh}</button>
          </p>
        )}
      </header>

      {(askKey || (load.state === "error" && !ready && !load.needsKey) || load.state === "idle") && (
        <form
          className="owner-key"
          onSubmit={(e) => {
            e.preventDefault();
            void fetchLog(key.trim());
          }}
        >
          <label htmlFor="owner-key">{t.owner.key}</label>
          <div>
            <input id="owner-key" type="password" autoComplete="current-password" value={key} onChange={(e) => setKey(e.target.value)} />
            <button type="submit">{t.owner.open}</button>
          </div>
          {load.state === "error" && (
            <p className="owner-error" role="alert">
              {load.status === 0
                ? t.owner.unreachable
                : load.message ? translateMessage(load.message, lang) : t.owner.error(load.status)}
            </p>
          )}
        </form>
      )}

      {load.state === "loading" && <p className="owner-note">{t.common.loading}</p>}

      {ready && ready.storage === "memory" && (
        <p className="owner-warn">{t.owner.memoryWarning}</p>
      )}

      {ready && (
        <div className="owner-grid">
          <section className="owner-card">
            <h2>{t.owner.players}</h2>
            {ready.players.length === 0 ? (
              <p className="owner-note">{t.owner.none}</p>
            ) : (
              <div className="owner-scroll">
                <table className="owner-table">
                  <thead>
                    <tr>
                      <th>{t.owner.cols.name}</th>
                      <th>{t.owner.cols.where}</th>
                      <th>{t.owner.cols.device}</th>
                      <th>{t.owner.cols.last}</th>
                      <th>{t.owner.cols.time}</th>
                      <th className="num">{t.owner.cols.tables}</th>
                      <th className="num">{t.owner.cols.hands}</th>
                      <th className="num">{t.owner.cols.net}</th>
                      <th>{t.owner.cols.lastTable}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ready.players.map((p) => (
                      <PlayerRow key={p.name + p.firstSeen} p={p} now={now} playing={ready.now.filter((n) => sameName(n.name, p.name))} sharedWith={sharedWith(p)} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="owner-card">
            <h2>{t.owner.recently}</h2>
            {ready.recent.length === 0 ? (
              <p className="owner-note">{t.owner.noTables}</p>
            ) : (
              <ul className="owner-feed">
                {ready.recent.map((a, i) => (
                  <li key={`${a.at}-${i}`}>
                    <b data-vip={vipOf(a.name) ?? undefined}>{a.name}</b> {t.owner[a.what]} <span>{a.table}</span>
                    <time dateTime={new Date(a.at).toISOString()} title={when(a.at, lang)}>{ago(a.at, now, t.owner, lang)}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {ready.ai && <AiCard ai={ready.ai} />}
        </div>
      )}
      <p className="owner-foot">{t.owner.privacy}</p>
    </main>
  );
}

/** AI players' activity, on its own: none of it is in the people's numbers. */
function AiCard({ ai }: { ai: AiActivity }) {
  const t = useT();
  const { lang } = useLang();
  const total = BOT_DIFFICULTIES.reduce(
    (s, d) => ({
      seated: s.seated + ai.levels[d].seated, hands: s.hands + ai.levels[d].hands, net: s.net + ai.levels[d].net,
      rebuys: s.rebuys + ai.levels[d].rebuys, busted: s.busted + ai.levels[d].busted,
    }),
    { seated: 0, hands: 0, net: 0, rebuys: 0, busted: 0 }
  );
  const rows = [...BOT_DIFFICULTIES.map((d) => ({ key: d, label: t.bots.levels[d], s: ai.levels[d] })), { key: "all", label: t.owner.ai.total, s: total }];
  const signed = (n: number) => <span className={n > 0 ? "up" : n < 0 ? "down" : undefined}>{formatSignedChips(n)}</span>;
  return (
    <section className="owner-card owner-ai" data-testid="owner-ai">
      <h2>{t.owner.ai.title}</h2>
      <p className="owner-ai-now"><span className={ai.now.players ? "owner-live" : undefined}>{t.owner.ai.now(ai.now.tables, ai.now.players)}</span></p>
      {total.seated === 0 ? (
        <p className="owner-note">{t.owner.ai.none}</p>
      ) : (
        <>
          <div className="owner-scroll">
            <table className="owner-ai-table">
              <thead>
                <tr>
                  <th>{t.owner.ai.cols.level}</th>
                  <th className="num">{t.owner.ai.cols.seated}</th>
                  <th className="num">{t.owner.ai.cols.hands}</th>
                  <th className="num">{t.owner.ai.cols.net}</th>
                  <th className="num">{t.owner.ai.cols.rebuys}</th>
                  <th className="num">{t.owner.ai.cols.busted}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ key, label, s }) => (
                  <tr key={key} data-level={key}>
                    <td>{label}</td>
                    <td className="num">{s.seated}</td>
                    <td className="num">{s.hands}</td>
                    <td className="num">{signed(s.net)}</td>
                    <td className="num">{s.rebuys}</td>
                    <td className="num">{s.busted}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="owner-ai-lines">
            <li>{t.owner.ai.tables(ai.tables)}</li>
            <li>{t.owner.ai.hands(ai.hands)}</li>
            <li>{t.owner.ai.peopleNet(formatSignedChips(ai.peopleNet))}</li>
            {ai.since > 0 && <li>{t.owner.ai.since(when(ai.since, lang))}</li>}
          </ul>
        </>
      )}
      <p className="owner-ai-note">{t.owner.ai.note}</p>
    </section>
  );
}

const SHOWN_NAMES = 3;

function PlayerRow({ p, now, playing, sharedWith }: { p: PlayerRecord; now: number; playing: PlayingNow[]; sharedWith: string[] }) {
  const t = useT();
  const { lang } = useLang();
  const regular = characterById(p.character);
  const [latest, ...others] = p.places;
  // Time at a table still open isn't on their record until the hand ends.
  const seconds = p.seconds + playing.reduce((sum, n) => sum + n.seconds, 0);
  const minutes = Math.floor(seconds / 60);
  return (
    <tr>
      <td>
        <span className="owner-name">
          {regular && <i style={{ background: regular.color }} title={regular.name} aria-hidden />}
          <b data-vip={vipOf(p.name) ?? undefined}>{p.name}</b>
        </span>
        {playing.length > 0 && <small className="owner-live">{t.owner.playingNow}</small>}
        {sharedWith.length > 0 && (
          <small className="owner-shared">{t.owner.sameConnection(sharedWith.slice(0, SHOWN_NAMES), Math.max(0, sharedWith.length - SHOWN_NAMES))}</small>
        )}
      </td>
      <td data-label={t.owner.cols.where}>
        {latest ? <Where place={latest} /> : "–"}
        {others.length > 0 && (
          <details className="owner-places">
            <summary>{t.owner.otherPlaces(others.length)}</summary>
            {others.map((place, i) => (
              <div key={i}>
                <Where place={place} />
                <small>{[place.device, t.owner.browser(place.browser)].filter(Boolean).join(" · ")} · {ago(place.at, now, t.owner, lang)}</small>
              </div>
            ))}
          </details>
        )}
      </td>
      <td data-label={t.owner.cols.device}>
        {latest?.device || latest?.browser ? [latest.device, t.owner.browser(latest.browser)].filter(Boolean).join(" · ") : "–"}
        {latest?.language && <small>{named("language", latest.language, lang)}</small>}
      </td>
      <td data-label={t.owner.cols.last} title={when(p.lastSeen, lang)}>
        {ago(p.lastSeen, now, t.owner, lang)}
        <small>{t.owner.first(when(p.firstSeen, lang))}</small>
      </td>
      <td data-label={t.owner.cols.time}>{seconds || playing.length ? t.owner.duration(Math.floor(minutes / 60), minutes % 60) : "–"}</td>
      <td data-label={t.owner.cols.tables} className="num">{p.tables}</td>
      <td data-label={t.owner.cols.hands} className="num">{p.hands}</td>
      <td data-label={t.owner.cols.net} className={`num ${p.net > 0 ? "up" : p.net < 0 ? "down" : ""}`}>{formatSignedChips(p.net)}</td>
      <td data-label={t.owner.cols.lastTable} className="owner-table-name">{p.lastTable || "–"}</td>
    </tr>
  );
}

function Where({ place }: { place: Place }) {
  const t = useT();
  const { lang } = useLang();
  const area = [
    place.country && named("region", place.country, lang),
    place.timeZone && clockName(place.timeZone, t.owner, lang),
  ].filter(Boolean).join(" · ");
  return (
    <>
      {area}
      {place.ip && (
        <small>
          {isPrivateIp(place.ip)
            ? `${place.ip} · ${t.owner.ownNetwork}`
            : <a href={`https://ipinfo.io/${place.ip}`} target="_blank" rel="noreferrer" title={t.owner.lookUp}>{place.ip}</a>}
        </small>
      )}
      {place.from && <small>{t.owner.from(place.from)}</small>}
    </>
  );
}
