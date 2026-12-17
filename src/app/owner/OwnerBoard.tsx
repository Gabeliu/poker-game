"use client";

import { useCallback, useEffect, useState } from "react";
import type { PlayLogView, PlayerRecord } from "@/server/services/playLog";
import { characterById } from "@/lib/characters";
import { formatSignedChips } from "@/lib/format";
import { isVip } from "@/lib/vip";

const KEY_STORE = "felt:owner-key";
const API = "/owner/api/players";

type Load =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "error"; message: string; needsKey: boolean }
  | { state: "ready"; data: PlayLogView; at: number };

function ago(t: number, now: number): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} d ago` : new Date(t).toLocaleDateString();
}

const when = (t: number) => (t ? new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "–");

export function OwnerBoard() {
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
        setLoad({ state: "error", message: body.error ?? `Error ${res.status}`, needsKey: res.status === 401 });
        return;
      }
      if (k) localStorage.setItem(KEY_STORE, k);
      setNow(Date.now());
      setLoad({ state: "ready", data: body as PlayLogView, at: Date.now() });
    } catch {
      setLoad({ state: "error", message: "Couldn't reach the server.", needsKey: false });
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
        <p className="owner-eyebrow">Felt · owner only</p>
        <h1>Who&apos;s played</h1>
        {ready && (
          <p className="owner-sub">
            {ready.players.length} {ready.players.length === 1 ? "player" : "players"} ·{" "}
            {ready.players.filter((p) => now - p.lastSeen < 7 * 864e5).length} played this week
            <button type="button" className="owner-refresh" onClick={() => void fetchLog(key)}>Refresh</button>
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
          <label htmlFor="owner-key">Owner key</label>
          <div>
            <input id="owner-key" type="password" autoComplete="current-password" value={key} onChange={(e) => setKey(e.target.value)} />
            <button type="submit">Open</button>
          </div>
          {load.state === "error" && <p className="owner-error" role="alert">{load.message}</p>}
        </form>
      )}

      {load.state === "loading" && <p className="owner-note">Loading…</p>}

      {ready && ready.storage === "memory" && (
        <p className="owner-warn">
          Not saved permanently yet: this list starts over whenever the server restarts. Add the Upstash keys on the
          server to keep it.
        </p>
      )}

      {ready && (
        <div className="owner-grid">
          <section className="owner-card">
            <h2>Players</h2>
            {ready.players.length === 0 ? (
              <p className="owner-note">Nobody yet. Players show up here as soon as they open or join a table.</p>
            ) : (
              <div className="owner-scroll">
                <table className="owner-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Last played</th>
                      <th>First played</th>
                      <th className="num">Tables</th>
                      <th className="num">Hands</th>
                      <th className="num">Net</th>
                      <th>Last table</th>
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
            <h2>Recently</h2>
            {ready.recent.length === 0 ? (
              <p className="owner-note">No tables opened yet.</p>
            ) : (
              <ul className="owner-feed">
                {ready.recent.map((a, i) => (
                  <li key={`${a.at}-${i}`}>
                    <b data-vip={isVip(a.name) || undefined}>{a.name}</b> {a.what} <span>{a.table}</span>
                    <time dateTime={new Date(a.at).toISOString()} title={when(a.at)}>{ago(a.at, now)}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      <p className="owner-foot">
        Players are counted by the name they type, ignoring capitals and spaces. Nothing else about them is kept.
      </p>
    </main>
  );
}

function PlayerRow({ p, now }: { p: PlayerRecord; now: number }) {
  const regular = characterById(p.character);
  return (
    <tr>
      <td>
        <span className="owner-name">
          {regular && <i style={{ background: regular.color }} title={regular.name} aria-hidden />}
          <b data-vip={isVip(p.name) || undefined}>{p.name}</b>
        </span>
      </td>
      <td title={when(p.lastSeen)}>{ago(p.lastSeen, now)}</td>
      <td>{when(p.firstSeen)}</td>
      <td className="num">{p.tables}</td>
      <td className="num">{p.hands}</td>
      <td className={`num ${p.net > 0 ? "up" : p.net < 0 ? "down" : ""}`}>{formatSignedChips(p.net)}</td>
      <td className="owner-table-name">{p.lastTable || "–"}</td>
    </tr>
  );
}
