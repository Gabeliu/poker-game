"use client";

import { DoorOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/LanguageProvider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import "./seat-changes.css";

interface ConfirmRemoveDialogProps {
  playerName: string;
  /** They're in the hand being played: they'd go once it's over. */
  afterHand?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

/** A single "are you sure?" step before a host kicks someone — removing a
 * player is disruptive and not easily undone (they'd need a new invite link
 * to come back), so it shouldn't fire from one misplaced click. */
export function ConfirmRemoveDialog({ playerName, afterHand = false, open, onOpenChange, onConfirm }: ConfirmRemoveDialogProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <div className="remove-dialog-who">
            <span aria-hidden><DoorOpen /></span>
            <DialogTitle>{t.removeDialog.title(playerName)}</DialogTitle>
          </div>
          <DialogDescription data-testid="confirm-remove-when">
            {afterHand ? t.removeDialog.afterHand : t.removeDialog.body}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button
            variant="destructive"
            className="remove-dialog-yes"
            data-testid="confirm-remove-player"
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
          >
            {afterHand ? t.removeDialog.confirmAfterHand : t.removeDialog.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
