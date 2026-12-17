import { formatOdds } from "@/lib/odds";
import { cn } from "@/lib/utils";

/** A player's chance of the pot while a runout is dealt, in place of their
 * stack (nothing left to bet with) on the seat's own second line, so it
 * never moves or covers anything. Each new number pops in. */
export function SeatOdds({ share, className }: { share: number; className?: string }) {
  const text = formatOdds(share);
  return (
    <span
      className={cn("seat-odds", className)}
      data-testid="seat-odds"
      data-lead={share >= 0.5 || undefined}
      aria-label={`${text} to win`}
    >
      <b key={text}>{text}</b>
    </span>
  );
}
