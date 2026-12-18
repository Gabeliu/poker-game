"use client";

import { useCallback, useEffect, useState } from "react";
import type { PlayLogView, PlayerRecord } from "@/server/services/playLog";
import { translateMessage } from "@/lib/i18n/messages";
import { characterById } from "@/lib/characters";
import { formatSignedChips } from "@/lib/format";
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

  return (
    <main className="owner-page">
      <header className="owner-head">
        <p className="owner-eyebrow">{t.owner.eyebrow}</p>
        <h1>{t.owner.title}</h1>
        {ready && (
          <p className="owner-sub">
            {t.owner.summary(ready.players.length, ready.players.filter((p) => now - p.lastSeen < 7 * 864e5).length)}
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
                      <th>{t.owner.cols.last}</th>
                      <th>{t.owner.cols.first}</th>
                      <th className="num">{t.owner.cols.tables}</th>
                      <th className="num">{t.owner.cols.hands}</th>
                      <th className="num">{t.owner.cols.net}</th>
                      <th>{t.owner.cols.lastTable}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ready.players.map((p) => <PlayerRow key={p.name + p.firstSeen} p={p} now={now} />)}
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
        </div>
      )}
      <p className="owner-foot">{t.owner.privacy}</p>
    </main>
  );
}

function PlayerRow({ p, now }: { p: PlayerRecord; now: number }) {
  const t = useT();
  const { lang } = useLang();
  const regular = characterById(p.character);
  return (
    <tr>
      <td>
        <span className="owner-name">
          {regular && <i style={{ background: regular.color }} title={regular.name} aria-hidden />}
          <b data-vip={vipOf(p.name) ?? undefined}>{p.name}</b>
        </span>
      </td>
      <td title={when(p.lastSeen, lang)}>{ago(p.lastSeen, now, t.owner, lang)}</td>
      <td>{when(p.firstSeen, lang)}</td>
      <td className="num">{p.tables}</td>
      <td className="num">{p.hands}</td>
      <td className={`num ${p.net > 0 ? "up" : p.net < 0 ? "down" : ""}`}>{formatSignedChips(p.net)}</td>
      <td className="owner-table-name">{p.lastTable || "–"}</td>
    </tr>
  );
}
