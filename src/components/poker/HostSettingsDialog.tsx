"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatChips } from "@/lib/format";
import { hasBlindErrors, parseBlindText, validateBlindText } from "@/lib/blinds";
import { MAX_TURN_SECONDS, MIN_TURN_SECONDS } from "@/lib/roomLimits";
import type { BuyInSummary, PublicPlayer, RoomSettings } from "@/lib/types";
import { buyInLine } from "./BuyInsTable";
import { botBuyInFor } from "@/lib/bots";
import { ConfirmRemoveDialog } from "./ConfirmRemoveDialog";
import { fateLine, seatFate } from "./SeatChanges";
import { BlindFields } from "./BlindFields";
import { useT } from "@/lib/i18n/LanguageProvider";
import { useRoomStore } from "@/hooks/useRoomStore";
import { toast } from "sonner";
import { Bot } from "lucide-react";

interface HostSettingsDialogProps {
  settings: RoomSettings;
  players: PublicPlayer[];
  buyIns?: BuyInSummary[];
  hostPlayerId: string;
  onUpdateSettings: (settings: Partial<RoomSettings>) => Promise<{ ok: true } | { ok: false; error: string }>;
  onRemovePlayer: (playerId: string) => void;
  onTransferOwnership: (playerId: string) => void;
  children: React.ReactNode;
}

export function HostSettingsDialog({
  settings,
  players,
  hostPlayerId,
  onUpdateSettings,
  onRemovePlayer,
  buyIns,
  onTransferOwnership,
  children,
}: HostSettingsDialogProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(settings);
  // Blinds are edited as text so a field can be cleared and retyped; they're
  // only turned into numbers (after validation) when saving.
  const [blinds, setBlinds] = useState({ smallBlind: String(settings.smallBlind), bigBlind: String(settings.bigBlind) });
  // Same for the other number fields: typed as text, checked before saving.
  // (As number inputs, a cleared timer field was sent as 0 and quietly became
  // a 5-second clock, and nothing stopped a minimum buy-in above the maximum.)
  const [limits, setLimits] = useState(limitsText(settings));
  const [saveError, setSaveError] = useState<string | null>(null);
  const blindErrors = validateBlindText(blinds.smallBlind, blinds.bigBlind);
  const turnSeconds = limits.turnSeconds === "" ? NaN : Number(limits.turnSeconds);
  const turnError =
    Number.isFinite(turnSeconds) && turnSeconds >= MIN_TURN_SECONDS && turnSeconds <= MAX_TURN_SECONDS
      ? null
      : t.host.turnRange(MIN_TURN_SECONDS, MAX_TURN_SECONDS);
  const minBuyIn = limits.minBuyIn === "" ? null : Number(limits.minBuyIn);
  const maxBuyIn = limits.maxBuyIn === "" ? null : Number(limits.maxBuyIn);
  const minBuyInError = minBuyIn === 0 ? t.host.aboveZero : null;
  const maxBuyInError =
    maxBuyIn === 0
      ? t.host.aboveZero
      : minBuyIn != null && maxBuyIn != null && maxBuyIn < minBuyIn
        ? t.host.atLeastMin
        : null;
  const hasErrors = hasBlindErrors(blindErrors) || Boolean(turnError || minBuyInError || maxBuyInError);
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const pendingRemovePlayer = players.find((p) => p.id === pendingRemoveId);
  const removeBot = useRoomStore((s) => s.removeBot);
  const keepPlayer = useRoomStore((s) => s.keepPlayer);
  const handInProgress = useRoomStore((s) => s.room?.status === "in-hand");
  // Nothing to confirm: an AI player can always be added again.
  const takeOffBot = async (playerId: string) => {
    const res = await removeBot(playerId);
    if (!res.ok) toast.error(res.error);
  };

  const save = async () => {
    if (hasErrors) return;
    setSaveError(null);
    const res = await onUpdateSettings({
      ...form,
      smallBlind: parseBlindText(blinds.smallBlind),
      bigBlind: parseBlindText(blinds.bigBlind),
      minBuyIn,
      maxBuyIn,
      turnTimeLimitSeconds: turnSeconds,
    });
    // The server has the final say (e.g. blinds can't change mid-hand).
    if (res.ok) setOpen(false);
    else setSaveError(res.error);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) {
          setForm(settings);
          setBlinds({ smallBlind: String(settings.smallBlind), bigBlind: String(settings.bigBlind) });
          setLimits(limitsText(settings));
          setSaveError(null);
        }
      }}
    >
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.host.settingsTitle}</DialogTitle>
        </DialogHeader>
        <Tabs defaultValue="settings">
          <TabsList className="w-full max-md:!h-11">
            <TabsTrigger value="settings" className="flex-1">
              {t.host.tabTable}
            </TabsTrigger>
            <TabsTrigger value="players" className="flex-1">
              {t.host.tabPlayers}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="settings" className="flex flex-col gap-3 pt-2">
            <div className="grid gap-1.5">
              <Label>{t.host.roomName}</Label>
              <Input value={form.roomName} onChange={(e) => setForm({ ...form, roomName: e.target.value })} />
            </div>
            <BlindFields idPrefix="settings-" smallBlind={blinds.smallBlind} bigBlind={blinds.bigBlind} onChange={setBlinds} />
            <div className="grid grid-cols-2 gap-3">
              <NumberField
                id="settings-min-buyin"
                label={t.host.minBuyIn}
                placeholder={t.host.noMin}
                value={limits.minBuyIn}
                error={minBuyInError}
                onChange={(v) => setLimits({ ...limits, minBuyIn: v })}
              />
              <NumberField
                id="settings-max-buyin"
                label={t.host.maxBuyIn}
                placeholder={t.host.noMax}
                value={limits.maxBuyIn}
                error={maxBuyInError}
                onChange={(v) => setLimits({ ...limits, maxBuyIn: v })}
              />
            </div>
            <NumberField
              id="settings-turn-seconds"
              label={t.host.turnTime}
              value={limits.turnSeconds}
              error={turnError}
              maxDigits={3}
              onChange={(v) => setLimits({ ...limits, turnSeconds: v })}
            />
            <div className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-2">
              <Label htmlFor="allow-topups" className="text-sm font-normal">
                {t.host.allowTopUps}
              </Label>
              <Switch
                id="allow-topups"
                checked={form.allowAdditionalBuyIns}
                onCheckedChange={(v) => setForm({ ...form, allowAdditionalBuyIns: v })}
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-2">
              <Label htmlFor="allow-join" className="text-sm font-normal">
                {t.host.allowMidHand}
              </Label>
              <Switch
                id="allow-join"
                checked={form.allowJoinDuringHand}
                onCheckedChange={(v) => setForm({ ...form, allowJoinDuringHand: v })}
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-2">
              <Label htmlFor="run-it-twice" className="text-sm font-normal">
                {t.host.allowRunTwice}
              </Label>
              <Switch
                id="run-it-twice"
                checked={form.runItTwiceEnabled}
                onCheckedChange={(v) => setForm({ ...form, runItTwiceEnabled: v })}
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-2">
              <Label htmlFor="auto-deal" className="flex flex-col items-start gap-0.5 text-sm font-normal">
                {t.host.autoDeal}
                <span className="text-xs text-[var(--text-secondary)]">{t.host.autoDealHint}</span>
              </Label>
              <Switch
                id="auto-deal"
                data-testid="settings-auto-deal"
                checked={Boolean(form.autoDeal)}
                onCheckedChange={(v) => setForm({ ...form, autoDeal: v })}
              />
            </div>
            {/* Only where it matters: a table with AI players (or with it on). */}
            {(players.some((p) => p.bot) || settings.botRebuy) && (
              <div className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-2">
                <Label htmlFor="bot-rebuy" className="flex flex-col items-start gap-0.5 text-sm font-normal">
                  {t.host.botRebuy}
                  <span className="text-xs text-[var(--text-secondary)]">{t.host.botRebuyHint(formatChips(botBuyInFor(settings)))}</span>
                </Label>
                <Switch
                  id="bot-rebuy"
                  data-testid="settings-bot-rebuy"
                  checked={Boolean(form.botRebuy)}
                  onCheckedChange={(v) => setForm({ ...form, botRebuy: v })}
                />
              </div>
            )}
            {(players.some((p) => p.bot) || settings.botTalk === false) && (
              <div className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-2">
                <Label htmlFor="bot-talk" className="flex flex-col items-start gap-0.5 text-sm font-normal">
                  {t.host.botTalk}
                  <span className="text-xs text-[var(--text-secondary)]">{t.host.botTalkHint}</span>
                </Label>
                <Switch
                  id="bot-talk"
                  data-testid="settings-bot-talk"
                  checked={form.botTalk !== false}
                  onCheckedChange={(v) => setForm({ ...form, botTalk: v })}
                />
              </div>
            )}
            <DialogFooter className="pt-2">
              {saveError && (
                <p role="alert" className="mb-2 text-xs text-destructive" data-testid="settings-save-error">
                  {saveError}
                </p>
              )}
              <Button
                onClick={save}
                disabled={hasErrors}
                data-testid="settings-save"
                className="w-full bg-[var(--accent-lime)] text-[var(--accent-lime-foreground)] hover:bg-[var(--accent-lime)]/90"
              >
                {t.host.save}
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="players" className="pt-2">
            <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
              {players.map((p) => {
                const fate = seatFate(p);
                const boughtIn = buyInLine(buyIns?.find((b) => b.playerId === p.id), t);
                return (
                <div key={p.id} className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-2">
                  <div>
                    <p className="text-sm font-medium">
                      {p.displayName} {p.id === hostPlayerId && <span className="text-[var(--accent-lime)]">{t.host.hostTag}</span>}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {p.bot && <><Bot className="mr-1 inline h-3 w-3 align-[-2px] text-[var(--accent-lime)]" aria-hidden />{t.bots.label(t.bots.levels[p.bot.difficulty])} · </>}
                      {fate ? fateLine(fate, t) : <>{formatChips(p.chips)} {t.common.chips}</>}
                    </p>
                    {boughtIn && <p className="text-xs text-muted-foreground tabular-nums" data-testid="settings-buyin">{boughtIn}</p>}
                  </div>
                  {fate === "leaving" ? (
                    <Button size="sm" variant="outline" data-testid="keep-player" onClick={() => void keepPlayer(p.id)}>
                      {t.seats.keep}
                    </Button>
                  ) : p.bot ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-destructive/40 text-destructive hover:bg-destructive/10"
                      data-testid="remove-bot"
                      onClick={() => void takeOffBot(p.id)}
                    >
                      {t.bots.remove}
                    </Button>
                  ) : p.id !== hostPlayerId && (
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => onTransferOwnership(p.id)}>
                        {t.host.makeHost}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-destructive/40 text-destructive hover:bg-destructive/10"
                        onClick={() => setPendingRemoveId(p.id)}
                      >
                        {t.common.remove}
                      </Button>
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
      {pendingRemovePlayer && (
        <ConfirmRemoveDialog
          playerName={pendingRemovePlayer.displayName}
          afterHand={handInProgress && ["active", "all-in", "folded"].includes(pendingRemovePlayer.handStatus)}
          open={Boolean(pendingRemoveId)}
          onOpenChange={(v) => { if (!v) setPendingRemoveId(null); }}
          onConfirm={() => onRemovePlayer(pendingRemovePlayer.id)}
        />
      )}
    </Dialog>
  );
}

function limitsText(settings: RoomSettings) {
  return {
    minBuyIn: settings.minBuyIn == null ? "" : String(settings.minBuyIn),
    maxBuyIn: settings.maxBuyIn == null ? "" : String(settings.maxBuyIn),
    turnSeconds: String(settings.turnTimeLimitSeconds),
  };
}

/** A whole-number field edited as text: only digits get through, so it can be
 * cleared and retyped, and its problem (if any) is spelled out underneath. */
function NumberField({
  id,
  label,
  value,
  onChange,
  error,
  placeholder,
  maxDigits = 9,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  placeholder?: string;
  maxDigits?: number;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, maxDigits))}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive" data-testid={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}
