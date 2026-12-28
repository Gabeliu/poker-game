import type { Grade } from "@/lib/academy";
import type { AcademyText } from "@/lib/i18n/academy";
import "./grades.css";

/** The marks a chess book puts after a move, which say it at a glance and
 * without a colour. */
export const MARK: Record<Grade, string> = { excellent: "!!", good: "!", acceptable: "?!", mistake: "?", major: "??" };

/** A grade, stamped. */
export function Stamp({ grade, a, small, ...rest }: { grade: Grade; a: AcademyText; small?: boolean } & React.ComponentProps<"span">) {
  return (
    <span className="grade-stamp" data-grade={grade} data-small={small || undefined} {...rest}>
      <i aria-hidden>{MARK[grade]}</i><b>{a.grades[grade]}</b>
    </span>
  );
}

/** Just the mark, for a row of decisions. */
export function Mark({ grade, label }: { grade: Grade | null; label?: string }) {
  return <i className="grade-mark" data-grade={grade ?? undefined} aria-label={label} aria-hidden={label ? undefined : true}>{grade ? MARK[grade] : "·"}</i>;
}
