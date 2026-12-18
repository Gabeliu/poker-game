"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getVipPass, setVipPass, vipOf, type VipKind } from "@/lib/vip";
import { useT } from "@/lib/i18n/LanguageProvider";

/** Shown under the name field once the name is G-Money's or Cindy's: that
 * name's passcode, kept on this device so it's typed once (see joinRoom and
 * createRoom in useRoomStore, which send it). */
export function VipPassField({ name, className }: { name: string; className?: string }) {
  const kind = vipOf(name);
  return kind && <PassInput key={kind} kind={kind} className={className} />;
}

function PassInput({ kind, className }: { kind: VipKind; className?: string }) {
  const t = useT();
  const [pass, setPass] = useState("");
  useEffect(() => {
    // Read after mount: localStorage isn't there during the server render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPass(getVipPass(kind));
  }, [kind]);
  return (
    <div className={className ?? "grid gap-1.5"}>
      <Label htmlFor="vip-pass">{t.vip[kind].passLabel}</Label>
      <Input
        id="vip-pass"
        type="password"
        autoComplete="current-password"
        value={pass}
        data-vip={kind}
        data-testid="vip-pass"
        placeholder={t.vip[kind].passPlaceholder}
        onChange={(e) => {
          setPass(e.target.value);
          setVipPass(kind, e.target.value.trim());
        }}
      />
    </div>
  );
}
