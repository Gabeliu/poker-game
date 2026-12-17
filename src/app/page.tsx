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
import { ArrowRight, BookOpen, Club, Diamond, Heart, Plus, Spade, Users } from "lucide-react";
import { useRoomStore } from "@/hooks/useRoomStore";
import { getStoredDisplayName, storeDisplayName } from "@/lib/socketClient";
import { VIP_NAME, getVipPass, isVip } from "@/lib/vip";
import { VipPassField } from "@/components/poker/VipPassField";
import { HeroStage } from "@/components/poker/hero/HeroStage";
import { BlindFields } from "@/components/poker/BlindFields";
import { hasBlindErrors, parseBlindText, validateBlindText } from "@/lib/blinds";
import "./landing-hero.css";
import { LoadingExperience } from "@/components/poker/LoadingExperience";
import { useRegularGate } from "@/components/poker/RegularPickerButton";
import { DocumentFlag } from "@/components/poker/DocumentFlag";
import { useMusicMood } from "@/hooks/useAudioSettings";

// The sound toggle reflects a device preference read from local storage.
const SoundControl = dynamic(() => import("@/components/poker/SoundControl").then((m) => m.SoundControl), {
  ssr: false,
  loading: () => <span className="opening-sound-slot" />,
});

export default function Home() {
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
  const [roomName, setRoomName] = useState("Poker Night");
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

  const gate = useRegularGate();
  const handleCreate = async () => {
    if (creating || !name.trim() || hasBlindErrors(blindErrors)) return;
    setCreating(true);
    audioManager.play("card-deal");
    storeDisplayName(name.trim());
    const res = await createRoom(name.trim(), {
      roomName: roomName.trim() || "Poker Night",
      smallBlind: parseBlindText(smallBlind),
      bigBlind: parseBlindText(bigBlind),
    });
    if (res.ok && res.roomId) {
      setCreateOpen(false);
      enterTable(res.roomId, "Opening your table…");
    } else {
      setCreating(false);
      toast.error(!res.ok ? res.error : "Couldn't create the room.");
    }
  };

  const handleJoin = () => {
    const code = cleanRoomCode(joinCode);
    if (!code) return;
    audioManager.play("card-deal");
    setJoinOpen(false);
    enterTable(code, "Joining table…");
  };

  return (
    <main className="opening">
      {gate.picker}
      <header className="opening-bar">
        <div className="opening-suits" aria-hidden>
          <Spade /><Heart /><Club /><Diamond />
        </div>
        <nav aria-label="Game menu">
          <Dialog>
            <DialogTrigger asChild>
              <button className="opening-guide" data-testid="guide-trigger" onClick={menuSound}>
                <BookOpen size={18} strokeWidth={2.6} /> How to play
              </button>
            </DialogTrigger>
            <DialogContent className="opening-dialog">
              <DocumentFlag name="opening" />
              <DialogTitle>How to play</DialogTitle>
              <DialogDescription>Private, no-limit Texas Hold’em for 2–8 friends. Play chips only. No account needed.</DialogDescription>
              <ol className="opening-guide-steps">
                <li><strong>Get everyone in.</strong> Create a table, set the blinds and send the invite link. Got a code? Pick Join Table and paste it in.</li>
                <li><strong>Grab a seat.</strong> Request your chips. The host sets buy-in limits, approves or declines requests and can check the ledger.</li>
                <li><strong>Deal the first hand.</strong> Once two players are seated with chips, the host can start. You get two private cards. Five shared cards come out in three rounds.</li>
                <li><strong>Take the pot.</strong> Check or bet when play reaches you. Facing a bet, call, raise or fold. The best five-card hand wins, or the last player left if everyone else folds.</li>
              </ol>
              <p>Watch the turn timer, talk in chat and replay the action in hand history. You can adjust sound at any time.</p>
            </DialogContent>
          </Dialog>
          <SoundControl />
        </nav>
      </header>

      <h1 className="opening-title"><span className="sr-only">Felt Poker</span></h1>

      <section className="opening-menu" aria-label="Play poker">
        {isVip(name) && getVipPass() ? (
          <p className="vip-welcome" data-testid="vip-welcome">Welcome back, <b>{VIP_NAME}</b>.</p>
        ) : (
          <p>Texas Hold’em with <em>friends.</em></p>
        )}
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <button data-testid="create-table-trigger" className="opening-action" onClick={menuSound}>
              <Plus strokeWidth={3.4} /> Create table <ArrowRight />
            </button>
          </DialogTrigger>
          <DialogContent className="opening-dialog">
            <DocumentFlag name="opening" />
            <DialogTitle>Create a table</DialogTitle>
            <DialogDescription>Set the blinds, then invite your friends.</DialogDescription>
            <form onSubmit={(e) => {
              e.preventDefault();
              if (creating || !name.trim() || hasBlindErrors(blindErrors)) return;
              void gate.ensure(() => void handleCreate(), setCreateOpen);
            }}>
              <div className="grid gap-1.5">
                <Label htmlFor="display-name">Your display name</Label>
                <Input
                  id="display-name"
                  value={name}
                  data-vip={isVip(name) || undefined}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Gabriel"
                  maxLength={24}
                  autoFocus
                />
              </div>
              <VipPassField name={name} />
              <div className="grid gap-1.5">
                <Label htmlFor="room-name">Room name</Label>
                <Input
                  id="room-name"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="Poker Night"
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
              <p>Set buy-in limits and other house rules at the table.</p>
              <button
                className="opening-action"
                disabled={!name.trim() || creating || hasBlindErrors(blindErrors)}
                data-testid="create-table-submit"
              >
                {creating ? "Creating…" : "Create table"} <ArrowRight />
              </button>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={joinOpen} onOpenChange={setJoinOpen}>
          <DialogTrigger asChild>
            <button data-testid="join-table-trigger" className="opening-action opening-join" onClick={menuSound}>
              <Users strokeWidth={2.8} /> Join table <ArrowRight />
            </button>
          </DialogTrigger>
          <DialogContent className="opening-dialog">
            <DocumentFlag name="opening" />
            <DialogTitle>Join a table</DialogTitle>
            <DialogDescription>Paste an invite link or enter the code from your host.</DialogDescription>
            <form onSubmit={(e) => {
              e.preventDefault();
              if (!cleanRoomCode(joinCode)) return;
              // No pick here: the table asks when you take a seat, and
              // someone going back to a seat they still hold goes straight in.
              handleJoin();
            }}>
              <div className="grid gap-1.5">
                <Label htmlFor="invite-code">Room code</Label>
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
                  placeholder="Enter room code"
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
                Join table <ArrowRight />
              </button>
            </form>
          </DialogContent>
        </Dialog>
      </section>

      <HeroStage />

      <footer>2–8 players <Diamond size={10} fill="currentColor" /> Play chips only</footer>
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
