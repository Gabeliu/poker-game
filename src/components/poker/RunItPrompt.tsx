"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { TurnTimer } from "./TurnTimer";
import { PlayerAvatar } from "./PlayerAvatar";
import type { PublicPlayer, RunItChoice, RunItDecision } from "@/lib/types";
import { useRoomStore } from "@/hooks/useRoomStore";
import { audioManager } from "@/audio/AudioManager";

interface RunItPromptProps {
  decision: RunItDecision;
  players: PublicPlayer[];
  myPlayerId: string | null;
  onChoose: (choice: RunItChoice) => Promise<{ ok: true } | { ok: false; error: string }>;
}

/** Must match RUN_IT_DECISION_SECONDS in handEngine.ts — the length of the
 * bar; how much of it is left comes from the decision's own deadline. This
 * is display pacing only: the server is the sole authority on the deadline. */
const RUN_IT_DECISION_SECONDS = 10;

/** Shown to the two all-in players (and, read-only, everyone else) while a
 * run-it-once/twice decision is pending. Inserted above the normal
 * isMyTurn branch in ActionDock — an all-in player is never
 * `activePlayerId`, so without this they'd otherwise fall straight into
 * the generic "waiting for..." text instead of getting a say.
 *
 * Once is the default: it's what the clock runs out to, and either player
 * picking it settles it. Twice needs both, so when one asks for it the
 * other is told, with the asker's face on the button they'd press to agree. */
export function RunItPrompt({ decision, players, myPlayerId, onChoose }: RunItPromptProps) {
  const playerFor = (id: string) => players.find((p) => p.id === id);
  const nameFor = (id: string) => playerFor(id)?.displayName ?? "Player";
  const [firstId, secondId] = decision.eligiblePlayerIds;
  const amEligible = myPlayerId != null && decision.eligiblePlayerIds.includes(myPlayerId);
  const myChoice = myPlayerId ? decision.choices[myPlayerId] : undefined;
  const clockOffset = useRoomStore((s) => s.clockOffset);
  // Whoever has asked for twice (it only ever waits on the other one).
  const askerId = decision.eligiblePlayerIds.find((id) => decision.choices[id] === "twice" && id !== myPlayerId);
  const asker = askerId ? playerFor(askerId) : undefined;
  // The one still choosing hears the ask arrive, once.
  const heard = useRef<string | null>(null);
  const askCue = amEligible && !myChoice && askerId ? `${decision.deadline}|${askerId}` : null;
  useEffect(() => {
    if (!askCue || heard.current === askCue) return;
    heard.current = askCue;
    audioManager.play("runit-ask");
  }, [askCue]);
  const askerFace = asker && (
    <PlayerAvatar name={asker.displayName} size="xs" character={asker.character} className="runit-asker-face" />
  );
  // Your own pick is heard the instant it's sent, like a bet (PokerActions).
  const choose = (choice: RunItChoice) => {
    audioManager.play("runit-lock");
    void onChoose(choice);
  };
  const timer = (
    <TurnTimer
      key={decision.deadline}
      durationSeconds={RUN_IT_DECISION_SECONDS}
      endsAt={decision.deadline - clockOffset}
      variant="bar"
      className="w-full max-w-xs"
    />
  );

  if (!amEligible) {
    return (
      <div className="runit-prompt flex flex-col items-center gap-2 text-center" data-testid="runit-decision-pending">
        {asker ? (
          <div className="runit-ask-line text-sm text-[var(--text-secondary)]" data-testid="runit-asked">
            {askerFace}
            <span>
              <b className="text-[var(--text-primary)]">{asker.displayName}</b> wants to run it twice &mdash; waiting on{" "}
              {nameFor(decision.eligiblePlayerIds.find((id) => id !== askerId)!)}&hellip;
            </span>
          </div>
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">
            {nameFor(firstId)} and {nameFor(secondId)} are deciding whether to run it twice&hellip;
          </p>
        )}
        {timer}
      </div>
    );
  }

  if (myChoice) {
    const otherId = decision.eligiblePlayerIds.find((id) => id !== myPlayerId)!;
    return (
      <div className="runit-prompt flex flex-col items-center gap-2 text-center" data-testid="runit-decision-waiting">
        <p className="text-sm text-[var(--text-secondary)]">
          You chose to run it <span className="font-semibold text-[var(--text-primary)]">{myChoice}</span> —
          waiting on {nameFor(otherId)}&hellip;
        </p>
        {myChoice === "twice" && (
          <p className="text-xs text-[var(--text-secondary)] opacity-80">It runs once unless they agree.</p>
        )}
        {timer}
      </div>
    );
  }

  return (
    <div className="runit-prompt flex flex-col items-center gap-2.5" data-testid="runit-decision-prompt" data-asked={asker ? "twice" : undefined}>
      {asker ? (
        <div className="runit-ask-line text-sm font-semibold text-[var(--text-primary)]" data-testid="runit-asked">
          {askerFace}
          <span>{asker.displayName} wants to run it twice</span>
        </div>
      ) : (
        <p className="text-sm font-semibold text-[var(--text-primary)]">Run it once, or run it twice?</p>
      )}
      {timer}
      <div className="flex gap-3">
        <Button
          size="lg"
          variant="outline"
          data-testid="runit-once"
          onClick={() => choose("once")}
          className="poker-action poker-action-neutral runit-choice px-6"
        >
          Run it once
          <small className="runit-default">Default</small>
        </Button>
        <Button
          size="lg"
          data-testid="runit-twice"
          data-asked-by={askerId}
          onClick={() => choose("twice")}
          className="poker-action poker-action-positive runit-choice px-6"
          aria-label={asker ? `Run it twice, as ${asker.displayName} asked` : undefined}
        >
          {askerFace}
          Run it twice
        </Button>
      </div>
      <p className="runit-hint text-xs text-[var(--text-secondary)] opacity-80">
        {asker ? "Agree and it runs twice; anything else runs it once." : "Runs once unless you both pick twice."}
      </p>
    </div>
  );
}
