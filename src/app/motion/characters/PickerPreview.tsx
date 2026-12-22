"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { CharacterId } from "@/lib/characters";
import { ENTITLEMENTS } from "@/lib/entitlements";

// Client-only, as at the table: the picker portals into document.body.
const CharacterPicker = dynamic(() => import("@/components/poker/CharacterPicker").then((m) => m.CharacterPicker), { ssr: false });

export function PickerPreview() {
  const [current, setCurrent] = useState<CharacterId | null>(null);
  const [open, setOpen] = useState(true);
  // ?taken=ace:Bob,shark: shows those as other players' (a bare id has no name).
  const [taken] = useState<Partial<Record<CharacterId, string>>>(() =>
    typeof window === "undefined" ? {} : Object.fromEntries(
      (new URLSearchParams(window.location.search).get("taken") ?? "").split(",").filter(Boolean).map((t) => {
        const [id, name = ""] = t.split(":");
        return [id, name];
      })
    )
  );
  // ?unlocked: as someone who has every premium character.
  const [unlocks] = useState(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("unlocked") ? ENTITLEMENTS : []));
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", background: "#0c100e" }}>
      <button type="button" onClick={() => setOpen(true)} style={{ padding: "12px 20px", background: "#c4f450", color: "#0c1113", fontWeight: 900 }}>
        Open picker{current ? ` (${current})` : ""}
      </button>
      <CharacterPicker open={open} current={current} taken={taken} unlocks={unlocks} onChoose={setCurrent} onClose={() => setOpen(false)} />
    </main>
  );
}
