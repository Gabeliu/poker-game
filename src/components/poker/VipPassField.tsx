"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRoomStore } from "@/hooks/useRoomStore";
import { getVipPass, setVipPass, vipOf, type VipKind } from "@/lib/vip";
import { translateMessage } from "@/lib/i18n/messages";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";

/** For a form that asks for a name. Once the name is G-Money's or Cindy's,
 * `field` is the box for its passcode, kept on this device so it's typed
 * once (see joinRoom and createRoom in useRoomStore, which send it). Call
 * `check` before going any further: it asks the server straight away, so a
 * missing or wrong passcode is pointed out here, under the box, and not
 * after they've picked a Regular. */
export function useVipPass(name: string, className = "grid gap-1.5") {
  const kind = vipOf(name);
  const { lang } = useLang();
  const [checking, setChecking] = useState(false);
  /** What the server said no to (in English), and whose passcode that was. */
  const [refused, setRefused] = useState<{ kind: VipKind; error: string } | null>(null);

  // What was unlocked under one name isn't under the next one typed in.
  useEffect(() => useRoomStore.getState().forgetUnlocks(), [name]);

  const check = async (): Promise<boolean> => {
    setChecking(kind !== null);
    const res = await useRoomStore.getState().checkVip(name.trim());
    setChecking(false);
    if (res.ok && res.note) toast(translateMessage(res.note, lang), { duration: 9000 });
    if (!kind) return true;
    setRefused(res.ok ? null : { kind, error: res.error });
    if (!res.ok) document.getElementById(INPUT_ID)?.focus();
    return res.ok;
  };

  const field = kind && (
    <PassInput
      key={kind}
      kind={kind}
      className={className}
      error={refused?.kind === kind ? refused.error : null}
      onEdit={() => setRefused(null)}
    />
  );
  return { field, check, checking };
}

const INPUT_ID = "vip-pass";

function PassInput({ kind, className, error, onEdit }: { kind: VipKind; className: string; error: string | null; onEdit: () => void }) {
  const t = useT();
  const { lang } = useLang();
  const [pass, setPass] = useState("");
  useEffect(() => {
    // Read after mount: localStorage isn't there during the server render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPass(getVipPass(kind));
  }, [kind]);
  return (
    <div className={className}>
      <Label htmlFor={INPUT_ID}>{t.vip[kind].passLabel}</Label>
      <Input
        id={INPUT_ID}
        type="password"
        autoComplete="current-password"
        value={pass}
        data-vip={kind}
        data-testid="vip-pass"
        placeholder={t.vip[kind].passPlaceholder}
        aria-invalid={error !== null}
        aria-describedby={error ? `${INPUT_ID}-error` : undefined}
        onChange={(e) => {
          setPass(e.target.value);
          setVipPass(kind, e.target.value.trim());
          onEdit();
        }}
      />
      {error && (
        <p id={`${INPUT_ID}-error`} role="alert" className="text-sm font-semibold" data-testid="vip-pass-error">{translateMessage(error, lang)}</p>
      )}
    </div>
  );
}
