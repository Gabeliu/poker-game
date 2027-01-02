"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Lock } from "lucide-react";
import { audioManager } from "@/audio/AudioManager";
import { DocumentFlag } from "@/components/poker/DocumentFlag";
import { LanguageToggle } from "@/components/poker/LanguageToggle";
import { LoadingExperience } from "@/components/poker/LoadingExperience";
import { RegularPickerButton } from "@/components/poker/RegularPickerButton";
import { SafeImg } from "@/components/poker/SafeImg";
import { useVipPass } from "@/components/poker/VipPassField";
import { CoatCheck } from "@/components/poker/backroom/CoatCheck";
import { Hatch } from "@/components/poker/backroom/Hatch";
import { KrakenReveal } from "@/components/poker/backroom/KrakenReveal";
import { StageFigure, stageColours, stageName, stageRole } from "@/components/poker/backroom/StageArt";
import { useRunStart } from "@/components/poker/backroom/useRunStart";
import "@/components/poker/backroom/back-room.css";
import "@/components/poker/backroom/boss.css";
import { Door } from "@/components/poker/club/TycoonEntrance";
import { useMusicMood } from "@/hooks/useAudioSettings";
import { openTable, syncTicket, useProgress } from "@/hooks/useBackRoom";
import { useMyUnlocks, useRoomStore } from "@/hooks/useRoomStore";
import { BOSS, SECOND_CASE, STAGES, hasTell, knowsTell, openStage, type Stage } from "@/lib/backRoom";
import { characterFontVars, warmCharacterFonts } from "@/lib/characterFonts";
import { hasFeature } from "@/lib/entitlements";
import { formatChips } from "@/lib/format";
import { useT } from "@/lib/i18n/LanguageProvider";
import { storeCharacter, usePresentationPrefs } from "@/lib/presentationPrefs";
import { getStoredDisplayName, getStoredToken, storeDisplayName } from "@/lib/socketClient";
import { cn } from "@/lib/utils";
import { vipOf } from "@/lib/vip";

// The sound toggle reflects a device preference read from local storage.
const SoundControl = dynamic(() => import("@/components/poker/SoundControl").then((m) => m.SoundControl), {
  ssr: false,
  loading: () => <span className="br-sound-slot" />,
});

const click = () => audioManager.play("ui-click", { gain: 0.7 });

/** The wall: nine portraits, lit as far as this device has got (all of them
 * for G-Money, whose house it is), the owner's door under them, and whoever's
 * picked out standing in front of it. */
export function BackRoomBoard() {
  const t = useT();
  const words = t.backRoom;
  const router = useRouter();
  const progress = useProgress();
  const next = openStage(progress);
  const allOpen = hasFeature("back-room", useMyUnlocks());
  const isShut = (i: number) => i > next && !allOpen;
  const [picked, setPicked] = useState<number | null>(null);
  const at = picked ?? next;
  const stage = STAGES[at];
  const locked = isShut(at);
  const { character: mine } = usePresentationPrefs();
  useMusicMood("select");

  // Seeded empty, not read from localStorage: see the title page.
  const [name, setName] = useState("");
  const vipPass = useVipPass(name, "br-pass", true);
  /** G-Money, with the passcode still to be checked. */
  const canOpen = locked && vipOf(name) === "gmoney";
  const [waiting, setWaiting] = useState<string | null>(null);
  /** Hearing what was under the floor again, over the page. */
  const [hatchOpen, setHatchOpen] = useState(false);
  const shutHatch = () => {
    setHatchOpen(false);
    // Back to the key it was opened with.
    setTimeout(() => document.querySelector<HTMLElement>(".hatch-again")?.focus({ preventScroll: true }), 0);
  };
  const run = useRunStart(), box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    useRoomStore.getState().initListeners();
    audioManager.attachUnlockListeners();
    warmCharacterFonts();
    // The next screen's code, ahead of the button that needs it.
    void import("@/components/poker/backroom/BackRoomLayer").catch(() => {});
    // Won something on another device since?
    void syncTicket();
    // (Typed before the page's code was here: it counts.)
    const first = box.current?.value || getStoredDisplayName();
    if (first) setTimeout(() => setName(first), 0);
    // A game left half way is still on for a while: offered, if it's there.
    const table = openTable();
    if (!table || !getStoredToken(table)) return;
    let here = true;
    void useRoomStore.getState().peekCharacters(table).then((there) => {
      if (here && there) setWaiting(table);
    });
    return () => { here = false; };
  }, []);

  const play = async () => {
    if ((locked && !canOpen) || run.starting || vipPass.checking) return;
    if (!(await vipPass.check()) || locked) return;
    const typed = name.trim();
    if (typed) storeDisplayName(typed);
    run.begin(at, typed || "Player");
  };

  // Nobody knows who the owner is until the door's open.
  const nameOf = (s: Stage, shut: boolean) => (s === BOSS && shut ? words.boss.owner : stageName(s.id, t));
  const label = nameOf(stage, locked);
  const best = progress.best[stage.id];

  return (
    <>
    <main inert={hatchOpen} className={cn("back-room", characterFontVars)} data-char={stage.id} data-locked={locked || undefined} style={stageColours(stage.id)} data-testid="back-room">
      <DocumentFlag name="opening" />
      {run.picker}
      <div className="br-bg" aria-hidden><i key={stage.id} /><b /></div>

      <header className="br-top">
        <button type="button" className="br-key" aria-label={words.leave} title={words.leave} onClick={() => { click(); router.push("/"); }}>
          <ArrowLeft />
        </button>
        <h1>{words.title}</h1>
        <CoatCheck />
        <nav>
          <LanguageToggle />
          <SoundControl />
        </nav>
      </header>

      <div className="br-stand" key={stage.id} aria-hidden>
        <StageFigure id={stage.id} mine={mine} look={best !== undefined && stage.id === "house" ? "head-lose" : "portrait"} />
      </div>
      <section className="br-info" aria-live="polite">
        <p className="br-game">{words.game(at + 1)}</p>
        <h2 className="br-name" data-char={stage.id}>{label}</h2>
        <p className="br-role">{stage === BOSS ? (locked ? words.boss.door : words.boss.owner) : stageRole(stage.id, t)}</p>
        <blockquote className="br-says">{words.lines[stage.id].before}</blockquote>
        <div className="br-plate">
          <small>{words.houseRule}</small>
          <strong>{words.rules[stage.rule].name}</strong>
          <p>{words.rules[stage.rule].line}</p>
          <em>{stage === BOSS
            ? words.stacksTwice(formatChips(stage.yours), formatChips(SECOND_CASE))
            : (stage.id === "house" ? words.stacksEach : words.stacks)(formatChips(stage.yours), formatChips(stage.theirs))}</em>
        </div>
        <TellLine id={stage.id} known={hasTell(stage.id) && knowsTell(progress, stage.id)} />
        {best !== undefined && <p className="br-best">{words.best(best)}</p>}
      </section>

      <section className="br-side">
        <p className="br-tagline">{progress.best[BOSS.id] !== undefined ? words.newOwner : allOpen ? words.allOpen : words.tagline}</p>
        <ol className="br-wall">
          {STAGES.map((s, i) => {
            const beaten = progress.best[s.id] !== undefined;
            const shut = isShut(i);
            const who = nameOf(s, shut);
            const door = s === BOSS;
            return (
              <li key={s.id} className={door ? "is-door" : undefined}>
                <button
                  type="button"
                  className={cn("br-tile", door && "br-door")}
                  data-testid={`stage-${s.id}`}
                  data-state={beaten ? "beaten" : shut ? "locked" : "open"}
                  data-next={(i === next && !beaten) || undefined}
                  aria-pressed={i === at}
                  aria-label={`${words.game(i + 1)}: ${who}${beaten ? ` (${words.beaten})` : shut ? ` (${words.locked})` : ""}`}
                  style={stageColours(s.id)}
                  onClick={() => { click(); setPicked(i); }}
                >
                  <span className="br-frame">
                    {(!door || !shut) && <TileArt id={s.id} beaten={beaten} />}
                    {door && <><Door side="l" /><Door side="r" /></>}
                    {door && shut && <span className="br-plaque">{words.boss.door}</span>}
                    {door && progress.seal && <SafeImg className="br-seal" src="/characters/tycoon/seal.svg" />}
                  </span>
                  <span className="br-tile-no">{i + 1}</span>
                  <span className="br-tile-name">{who}</span>
                  {beaten && <span className="br-stamp">{words.beaten}</span>}
                  {shut && <Lock className="br-lock" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ol>
        <Hatch mine={mine} onOpen={() => setHatchOpen(true)} />
      </section>

      <form className="br-bar" onSubmit={(e) => { e.preventDefault(); void play(); }}>
        <div className="br-you">
          <RegularPickerButton
            before={vipPass.check}
            variant="home"
            current={mine}
            // Whoever's across the table isn't yours to play as.
            taken={stage.id === "house" ? undefined : { [stage.id]: "" }}
            onChoose={(id) => storeCharacter(id)}
          />
          <input
            ref={box}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label={t.common.displayName}
            placeholder={t.common.namePlaceholder}
            data-vip={vipOf(name) ?? undefined}
            maxLength={24}
            autoComplete="off"
            data-testid="back-room-name"
          />
        </div>
        {!vipPass.accepted && vipPass.field}
        <button className="opening-action br-play" data-again={(!locked && best !== undefined) || undefined} disabled={(locked && !canOpen) || run.starting || vipPass.checking} data-testid="back-room-play">
          {canOpen ? words.openAll : locked
            ? (STAGES[at - 1].id === "house" ? words.lockedHouse : words.lockedLine(stageName(STAGES[at - 1].id, t)))
            : best !== undefined
              ? words.again(label)
              : stage.id === "house" ? words.playEveryone : words.play(label)}
          {locked ? <Lock /> : <ArrowRight />}
        </button>
      </form>

      {waiting && (
        <div className="br-waiting" role="status" data-testid="back-room-waiting">
          <span>{words.carryOn}</span>
          <button type="button" onClick={() => { click(); router.push(`/table/${waiting}`); }}>{words.carryOnButton} <ArrowRight aria-hidden /></button>
        </div>
      )}
      {run.starting && <div className="br-departure" role="status"><LoadingExperience show text={words.dealing} /></div>}
    </main>
    {hatchOpen && <KrakenReveal again onDone={shutHatch} />}
    </>
  );
}

/** What gives them away, once it's been worked out. */
function TellLine({ id, known }: { id: Stage["id"]; known: boolean }) {
  const words = useT().backRoom;
  if (!hasTell(id)) return <p className="br-tell">{id === "house" ? words.hintHouse : words.boss.noTell}</p>;
  if (!known) return <p className="br-tell">{words.unknownTell}</p>;
  return (
    <p className="br-tell is-known">
      <b>{words.knownTell}</b> {words.tells[id].means}
    </p>
  );
}

/** Faces for the wall; the last frame has a crowd in it. */
function TileArt({ id, beaten }: { id: Stage["id"]; beaten: boolean }) {
  const look = beaten ? "head-lose" : "head";
  if (id !== "house") return <SafeImg src={`/characters/${id}/${look}.svg`} />;
  return <>{(["ghost", "riot", "monarch", "shark"] as const).map((c) => <SafeImg key={c} src={`/characters/${c}/${look}.svg`} />)}</>;
}
