"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { audioManager } from "@/audio/AudioManager";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ArrowRight, BookOpen, Club, Diamond, DoorOpen, GraduationCap, Heart, Lock, Plus, Spade, Users } from "lucide-react";
import { useMyUnlocks, useRoomStore } from "@/hooks/useRoomStore";
import { getStoredDisplayName, storeDisplayName } from "@/lib/socketClient";
import { getVipPass, vipOf } from "@/lib/vip";
import { useT } from "@/lib/i18n/LanguageProvider";
import { LanguageToggle } from "@/components/poker/LanguageToggle";
import { useVipPass } from "@/components/poker/VipPassField";
import { HeroStage } from "@/components/poker/hero/HeroStage";
import { BlindFields } from "@/components/poker/BlindFields";
import { HandRanks } from "@/components/poker/HandGuide";
import { hasBlindErrors, parseBlindText, validateBlindText } from "@/lib/blinds";
import "./landing-hero.css";
import { LoadingExperience } from "@/components/poker/LoadingExperience";
import { useRegularGate } from "@/components/poker/RegularPickerButton";
import { DocumentFlag } from "@/components/poker/DocumentFlag";
import { SafeImg } from "@/components/poker/SafeImg";
import { useMusicMood } from "@/hooks/useAudioSettings";
import { useProgress } from "@/hooks/useBackRoom";
import { isLocked } from "@/lib/entitlements";
import { STAGES, gamesWon } from "@/lib/backRoom";
import { GAME_NAME } from "@/lib/brand";

// The sound toggle reflects a device preference read from local storage.
const SoundControl = dynamic(() => import("@/components/poker/SoundControl").then((m) => m.SoundControl), {
  ssr: false,
  loading: () => <span className="opening-sound-slot" />,
});

export default function Home() {
  const t = useT();
  const router = useRouter();
  const initListeners = useRoomStore((s) => s.initListeners);
  const createRoom = useRoomStore((s) => s.createRoom);

  useEffect(() => {
    initListeners();
    audioManager.attachUnlockListeners();
  }, [initListeners]);
  useMusicMood("home");

  const [createOpen, setCreateOpen] = useState(false);
  // Seeded empty, not read from localStorage, so the client's first render
  // can't diverge from the server-rendered HTML (see the table page for the
  // hydration bug this pattern caused there). Hydrated client-side below.
  const [name, setName] = useState("");
  useEffect(() => {
    const stored = getStoredDisplayName();
    if (stored) setTimeout(() => setName(stored), 0);
  }, []);
  const vip = vipOf(name);
  const vipPass = useVipPass(name);
  const [roomName, setRoomName] = useState(t.common.defaultRoomName);
  const [smallBlind, setSmallBlind] = useState("25");
  const [bigBlind, setBigBlind] = useState("50");
  const [creating, setCreating] = useState(false);

  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [loadingText, setLoadingText] = useState<string | null>(null);

  const blindErrors = validateBlindText(smallBlind, bigBlind);

  function enterTable(roomId: string, message: string) {
    setLoadingText(message);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.getElementById("deal-through")?.animate(
        [
          { transform: "translate3d(100%,0,0)", visibility: "visible" },
          { transform: "translate3d(0,0,0)", visibility: "visible", offset: .44 },
          { transform: "translate3d(-100%,0,0)", visibility: "visible" },
        ],
        { duration: 520, easing: "cubic-bezier(.28,.56,.7,.46)" },
      );
    }
    router.push(`/table/${roomId}`);
  }

  // Only which sign's on the door: the page itself has the passcode checked.
  const studying = vip === "gmoney" && getVipPass("gmoney") !== "";
  const progress = useProgress();
  const prizeOpen = isLocked("kraken", useMyUnlocks());
  const gamesTaken = gamesWon(progress);
  const gate = useRegularGate();
  const handleCreate = async () => {
    if (creating || !name.trim() || hasBlindErrors(blindErrors)) return;
    setCreating(true);
    audioManager.play("card-deal");
    storeDisplayName(name.trim());
    const res = await createRoom(name.trim(), {
      roomName: roomName.trim() || t.common.defaultRoomName,
      smallBlind: parseBlindText(smallBlind),
      bigBlind: parseBlindText(bigBlind),
    });
    if (res.ok && res.roomId) {
      setCreateOpen(false);
      enterTable(res.roomId, t.home.opening);
    } else {
      setCreating(false);
      toast.error(!res.ok ? res.error : t.home.createFailed);
    }
  };

  const handleJoin = () => {
    const code = cleanRoomCode(joinCode);
    if (!code) return;
    audioManager.play("card-deal");
    setJoinOpen(false);
    enterTable(code, t.home.joining);
  };

  return (
    <main className="opening" data-prize={prizeOpen || undefined}>
      {gate.picker}
      <header className="opening-bar">
        <div className="opening-suits" aria-hidden>
          <Spade /><Heart /><Club /><Diamond />
        </div>
        <nav aria-label={t.home.menu}>
          <Dialog>
            <DialogTrigger asChild>
              <button className="opening-guide" data-testid="guide-trigger" onClick={menuSound}>
                <BookOpen size={18} strokeWidth={2.6} /> {t.home.howToPlay}
              </button>
            </DialogTrigger>
            <DialogContent className="opening-dialog">
              <DocumentFlag name="opening" />
              <DialogTitle>{t.home.howToPlay}</DialogTitle>
              <DialogDescription>{t.home.guideIntro}</DialogDescription>
              <ol className="opening-guide-steps">
                {t.home.guideSteps.map(([lead, rest]) => (
                  <li key={lead}><strong>{lead}</strong> {rest}</li>
                ))}
              </ol>
              <p>{t.home.guideOutro}</p>
              <h3>{t.ranks.title}</h3>
              <HandRanks />
            </DialogContent>
          </Dialog>
          <LanguageToggle />
          <SoundControl />
        </nav>
      </header>

      <h1 className="opening-title"><span className="sr-only">{GAME_NAME}</span></h1>

      <section className="opening-menu" aria-label={t.home.playPoker}>
        {vip && getVipPass(vip) ? (
          <p className="vip-welcome" data-vip={vip} data-testid="vip-welcome">{t.home.welcomeBack(t.vip[vip].name)}</p>
        ) : (
          <p>{t.home.tagline()}</p>
        )}
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <button data-testid="create-table-trigger" className="opening-action" onClick={menuSound}>
              <Plus strokeWidth={3.4} /> {t.home.createTable} <ArrowRight />
            </button>
          </DialogTrigger>
          <DialogContent className="opening-dialog">
            <DocumentFlag name="opening" />
            <DialogTitle>{t.home.createTitle}</DialogTitle>
            <DialogDescription>{t.home.createIntro}</DialogDescription>
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (creating || vipPass.checking || !name.trim() || hasBlindErrors(blindErrors)) return;
              if (await vipPass.check()) void gate.ensure(() => void handleCreate(), setCreateOpen);
            }}>
              <div className="grid gap-1.5">
                <Label htmlFor="display-name">{t.common.displayName}</Label>
                <Input
                  id="display-name"
                  value={name}
                  data-vip={vip ?? undefined}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.common.namePlaceholder}
                  maxLength={24}
                  autoFocus
                />
              </div>
              {vipPass.field}
              <div className="grid gap-1.5">
                <Label htmlFor="room-name">{t.home.roomName}</Label>
                <Input
                  id="room-name"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder={t.common.defaultRoomName}
                />
              </div>
              <BlindFields
                smallBlind={smallBlind}
                bigBlind={bigBlind}
                onChange={(next) => {
                  setSmallBlind(next.smallBlind);
                  setBigBlind(next.bigBlind);
                }}
              />
              <p>{t.home.houseRulesLater}</p>
              <button
                className="opening-action"
                disabled={!name.trim() || creating || vipPass.checking || hasBlindErrors(blindErrors)}
                data-testid="create-table-submit"
              >
                {creating ? t.home.creating : t.home.createTable} <ArrowRight />
              </button>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={joinOpen} onOpenChange={setJoinOpen}>
          <DialogTrigger asChild>
            <button data-testid="join-table-trigger" className="opening-action opening-join" onClick={menuSound}>
              <Users strokeWidth={2.8} /> {t.common.joinTable} <ArrowRight />
            </button>
          </DialogTrigger>
          <DialogContent className="opening-dialog">
            <DocumentFlag name="opening" />
            <DialogTitle>{t.home.joinTitle}</DialogTitle>
            <DialogDescription>{t.home.joinIntro}</DialogDescription>
            <form onSubmit={(e) => {
              e.preventDefault();
              if (!cleanRoomCode(joinCode)) return;
              // No pick here: the table asks when you take a seat, and
              // someone going back to a seat they still hold goes straight in.
              handleJoin();
            }}>
              <div className="grid gap-1.5">
                <Label htmlFor="invite-code">{t.common.roomCode}</Label>
                <Input
                  id="invite-code"
                  value={joinCode}
                  onChange={(e) => setJoinCode(cleanRoomCode(e.target.value))}
                  onPaste={(e) => {
                    const fromLink = /\/table\/([A-Za-z0-9]+)/.exec(e.clipboardData.getData("text"));
                    if (fromLink) {
                      e.preventDefault();
                      setJoinCode(cleanRoomCode(fromLink[1]));
                    }
                  }}
                  placeholder={t.home.codePlaceholder}
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <button
                className="opening-action"
                data-testid="landing-join-submit"
                disabled={!cleanRoomCode(joinCode)}
              >
                {t.common.joinTable} <ArrowRight />
              </button>
            </form>
          </DialogContent>
        </Dialog>

        {/* Nobody around? The Regulars are, one at a time. */}
        <div className="opening-side-doors">
        <button
          className="opening-action opening-back-room"
          data-testid="back-room-trigger"
          data-all={gamesTaken === STAGES.length || undefined}
          onPointerEnter={() => router.prefetch("/back-room")}
          onClick={() => { menuSound(); router.push("/back-room"); }}
        >
          {gamesTaken === 0 && <DoorOpen strokeWidth={2.8} />} {t.backRoom.title}
          {/* The owner's seal: only for beating the last game alone. */}
          {progress.seal && <SafeImg className="opening-seal" src="/characters/tycoon/seal.svg" />}
          {gamesTaken > 0 && <small>{t.backRoom.progress(gamesTaken, STAGES.length)}</small>}
        </button>
        {/* G-Money's for now: anyone can look in. */}
        <button
          className="opening-action opening-academy"
          data-testid="academy-trigger"
          data-locked={!studying || undefined}
          aria-label={studying ? t.academy.name : `${t.academy.name} (${t.academy.locked})`}
          onPointerEnter={() => router.prefetch("/academy")}
          onClick={() => { menuSound(); router.push("/academy"); }}
        >
          <GraduationCap strokeWidth={2.6} /> {t.academy.door}
          {!studying && <Lock strokeWidth={3} />}
        </button>
        </div>
      </section>

      <HeroStage />

      <footer>
        {/* What there is to win in the Back Room, until it's been won. */}
        {prizeOpen && <p className="opening-prize" data-testid="opening-prize"><SafeImg src="/characters/kraken/head-dark.svg" /> {t.home.prize}</p>}
        <span>{t.home.footerPlayers} <Diamond size={10} fill="currentColor" /> {t.home.footerChips}</span>
      </footer>
      {loadingText && (
        <div className="opening-departure" role="status">
          <LoadingExperience show text={loadingText} />
        </div>
      )}
    </main>
  );
}

function menuSound() {
  audioManager.play("ui-click", { gain: 0.7 });
}

/** The pick made here goes with the player to the next table they create
 * or join; it's a look only, so it never changes how they play. */

function cleanRoomCode(text: string): string {
  return text.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}
