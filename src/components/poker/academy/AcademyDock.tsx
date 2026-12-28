"use client";

import { useAcademyStore } from "@/hooks/useAcademy";
import { ActionDock } from "../ActionDock";
import { CoachCard, CoachStrip, coachStage } from "./CoachDock";
import "./academy.css";

/** The ordinary dock, with the coach along the top of the keys on your turn
 * and in their place for the rest of the hand. */
export default function AcademyDock(props: Omit<React.ComponentProps<typeof ActionDock>, "coach">) {
  const stage = coachStage(props.room, useAcademyStore((s) => s.verdicts));
  return (
    <>
      <CoachStrip room={props.room} />
      <ActionDock {...props} coach={stage === "turn" ? undefined : <CoachCard room={props.room} />} />
    </>
  );
}
