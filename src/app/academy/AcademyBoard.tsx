"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Lock } from "lucide-react";
import { toast } from "sonner";
import { audioManager } from "@/audio/AudioManager";
import { DocumentFlag } from "@/components/poker/DocumentFlag";
import { LanguageToggle } from "@/components/poker/LanguageToggle";
import { LoadingExperience } from "@/components/poker/LoadingExperience";
import { RegularPickerButton, useRegularGate } from "@/components/poker/RegularPickerButton";
import { useVipPass } from "@/components/poker/VipPassField";
import { Classroom } from "@/components/poker/academy/Classroom";
import { HowItWorks } from "@/components/poker/academy/HowItWorks";
import { RangeWall } from "@/components/poker/academy/RangeWall";
import { ReportCard } from "@/components/poker/academy/ReportCard";
import { Stamp } from "@/components/poker/academy/Stamp";
import "@/components/poker/academy/academy.css";
import "@/components/poker/academy/academy-page.css";
import { academy, academySetup, openAcademy, rememberAcademy, rememberSetup } from "@/hooks/useAcademy";
import { useMusicMood } from "@/hooks/useAudioSettings";
import { myUnlocks, useRoomStore } from "@/hooks/useRoomStore";
import { DEFAULT_SETUP, seatedWith, weaknesses, type AcademyProfile, type AcademySetup } from "@/lib/academy";
import { characterFontVars } from "@/lib/characterFonts";
import type { CharacterId } from "@/lib/characters";
import { canPlay, hasFeature } from "@/lib/entitlements";
import { useAcademyText } from "@/lib/i18n/academy";
import { useT } from "@/lib/i18n/LanguageProvider";
import { getPresentationPrefs, storeCharacter, usePresentationPrefs } from "@/lib/presentationPrefs";
import { getStoredDisplayName, getStoredToken, storeDisplayName } from "@/lib/socketClient";
import { cn } from "@/lib/utils";
import { vipOf } from "@/lib/vip";

// The sound toggle reflects a device preference read from local storage.
const SoundControl = dynamic(() => import("@/components/poker/SoundControl").then((m) => m.SoundControl), { ssr: false, loading: () => <span className="academy-sound-slot" /> });

const click = () => audioManager.play("ui-click", { gain: 0.7 });
const TABS = ["practise", "record", "how"] as const;
type Tab = (typeof TABS)[number];

export function AcademyBoard() {
  const t = useT(), a = useAcademyText(), router = useRouter();
  const open = hasFeature("academy", useRoomStore(myUnlocks));
  const { character: mine } = usePresentationPrefs();
  useMusicMood("select");

  // Seeded empty, not read from localStorage: see the title page.
  const [name, setName] = useState("");
  const vipPass = useVipPass(name, "academy-pass", true);
  const [tab, setTab] = useState<Tab>("practise");
  const [setup, setSetup] = useState<AcademySetup>(DEFAULT_SETUP);
  /** Null: it couldn't be had. */
  const [record, setRecord] = useState<AcademyProfile | null | undefined>(undefined);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const gate = useRegularGate(), box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    useRoomStore.getState().initListeners();
    audioManager.attachUnlockListeners();
    // (Typed before the page's code was here: it counts.)
    const typed = box.current?.value;
    setTimeout(() => {
      const first = typed || getStoredDisplayName();
      if (first) setName(first);
      setSetup(academySetup());
    }, 0);
    // A table left a moment ago is still there: offered, if it is.
    const table = openAcademy();
    if (!table || !getStoredToken(table)) return;
    let here = true;
    void useRoomStore.getState().peekCharacters(table).then((there) => { if (here && there) setWaiting(table); });
    return () => { here = false; };
  }, []);

  useEffect(() => {
    if (!open) return;
    let here = true;
    void academy.record(name.trim()).then((res) => { if (here) setRecord(res.ok ? res.profile : null); });
    return () => { here = false; };
    // (Asked once it's opened, not for every letter of a name.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const change = (patch: Partial<AcademySetup>) => {
    const next = { ...setup, ...patch, trap: null };
    setSetup(next);
    rememberSetup(next);
  };

  /** Sits down. `kept`: straight into a mistake from before. */
  const begin = (wanted: AcademySetup, kept?: string) => {
    if (starting) return;
    const seated = { ...wanted, opponents: seatedWith(wanted, mine, record?.kept.find((k) => k.id === kept)?.seats) };
    const go = async () => {
      setStarting(true);
      const res = await useRoomStore.getState().createRoom(name.trim(), {}, undefined, seated);
      if (!res.ok || !res.roomId) {
        toast.error(res.ok ? t.backRoom.failed : res.error);
        setStarting(false);
        return;
      }
      if (kept) await academy.next(res.roomId, { kept });
      storeDisplayName(name.trim());
      rememberAcademy(res.roomId);
      audioManager.play("card-deal");
      router.push(`/table/${res.roomId}`);
    };
    const across = seated.opponents.flatMap((o): CharacterId[] => (o.character === "tycoon" ? [] : [o.character]));
    const me = getPresentationPrefs().character;
    if (canPlay(me, myUnlocks(useRoomStore.getState())) && !across.includes(me!)) void go();
    else void gate.ensure(() => void go(), undefined, undefined, across);
  };

  const isOwner = vipOf(name) === "gmoney", opponents = seatedWith(setup, mine), weak = record ? weaknesses(record.leaks) : [];
  return (
    <main className={cn("academy-page", characterFontVars)} data-locked={!open || undefined} data-testid="academy">
      <DocumentFlag name="opening" />
      {gate.picker}
      <header className="academy-top">
        <button type="button" className="academy-back" aria-label={t.backRoom.leave} title={t.backRoom.leave} onClick={() => { click(); router.push("/"); }}><ArrowLeft /></button>
        <h1>{a.name}</h1>
        {open && (
          <div className="academy-tabs academy-sections" role="tablist" aria-label={a.name}>
            {TABS.map((x) => <button key={x} type="button" role="tab" aria-selected={tab === x} data-testid={`academy-tab-${x}`} onClick={() => { click(); setTab(x); window.scrollTo({ top: 0 }); }}>{a.page.tabs[x]}</button>)}
          </div>
        )}
        <nav><LanguageToggle /><SoundControl /></nav>
      </header>
      {waiting && open && (
        <div className="academy-waiting" role="status" data-testid="academy-waiting">
          <span>{a.page.carryOn}</span>
          <button type="button" onClick={() => { click(); router.push(`/table/${waiting}`); }}>{a.page.carryOnButton} <ArrowRight aria-hidden /></button>
        </div>
      )}

      {!open ? (
        <Locked
          box={box} name={name} onName={setName} field={vipPass.field} ready={isOwner && !vipPass.checking}
          onOpen={async () => { if (await vipPass.check()) storeDisplayName(name.trim()); }}
        />
      ) : tab === "practise" ? (
        <Classroom setup={{ ...setup, opponents }} mine={mine} weak={weak[0]?.leak ?? null} onChange={change}>
          <div className="academy-bar-start">
            <div className="academy-you">
              <RegularPickerButton variant="home" current={mine} taken={Object.fromEntries(opponents.flatMap((o) => (o.character === "tycoon" ? [] : [[o.character, ""]])))} onChoose={(id) => storeCharacter(id)} />
              <b data-vip="gmoney">{name.trim()}</b>
            </div>
            <button type="button" className="opening-action" disabled={starting} data-testid="academy-start" onClick={() => begin({ ...setup, trap: null })}>{a.page.start}<ArrowRight /></button>
          </div>
        </Classroom>
      ) : tab === "record" ? (
        <ReportCard record={record} onPractise={(trap) => begin({ ...setup, practice: "mixed", trap })} onReplay={(id) => begin(setup, id)} />
      ) : <HowItWorks />}

      {starting && <div className="academy-departure" role="status"><LoadingExperience show text={a.page.dealing} /></div>}
    </main>
  );
}

/** For everyone else: what it is, and whose. */
function Locked({ box, name, onName, field, ready, onOpen }: { box: RefObject<HTMLInputElement | null>; name: string; onName: (name: string) => void; field: ReactNode; ready: boolean; onOpen: () => void }) {
  const t = useT(), a = useAcademyText();
  return (
    <div className="academy-locked">
      <div className="academy-locked-wall" aria-hidden>
        <RangeWall players={6} stack={100} plain />
        <Stamp grade="major" a={a} /><Stamp grade="good" a={a} /><Stamp grade="excellent" a={a} />
      </div>
      <section>
        <p className="academy-members"><Lock aria-hidden />{a.page.lockedTitle}</p>
        <h2>{a.page.tagline}</h2>
        <ul>{a.page.points.map((p) => <li key={p}>{p}</li>)}</ul>
        <form onSubmit={(e) => { e.preventDefault(); if (ready) onOpen(); }}>
          <p><b>{a.page.locked}</b> {a.page.lockedHow}</p>
          <input
            ref={box} value={name} onChange={(e) => onName(e.target.value)} aria-label={t.common.displayName} placeholder={t.common.namePlaceholder}
            data-vip={vipOf(name) ?? undefined} maxLength={24} autoComplete="off" data-testid="academy-name"
          />
          {field}
          <button className="opening-action" disabled={!ready} data-testid="academy-unlock">{a.page.unlock}<Lock /></button>
        </form>
      </section>
    </div>
  );
}
