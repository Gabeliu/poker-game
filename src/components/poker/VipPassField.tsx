"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getVipPass, isVip, setVipPass } from "@/lib/vip";
import { useT } from "@/lib/i18n/LanguageProvider";

/** Shown under the name field once the name is G-Money's: the passcode,
 * kept on this device so it's typed once (see joinRoom/createRoom in
 * useRoomStore, which send it). */
export function VipPassField({ name, className }: { name: string; className?: string }) {
  const t = useT();
  const [pass, setPass] = useState("");
  useEffect(() => {
    // Read after mount: localStorage isn't there during the server render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPass(getVipPass());
  }, []);
  if (!isVip(name)) return null;
  return (
    <div className={className ?? "grid gap-1.5"}>
      <Label htmlFor="vip-pass">{t.vip.passLabel}</Label>
      <Input
        id="vip-pass"
        type="password"
        autoComplete="current-password"
        value={pass}
        data-vip
        data-testid="vip-pass"
        placeholder={t.vip.passPlaceholder}
        onChange={(e) => {
          setPass(e.target.value);
          setVipPass(e.target.value.trim());
        }}
      />
    </div>
  );
}
