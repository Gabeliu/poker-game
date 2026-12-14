"use client";

import { useSyncExternalStore } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { PlayingCard } from "./PlayingCard";

interface LoadingExperienceProps {
  show: boolean;
  text: string;
}

/** A Felt-themed transition screen for create/join/reconnect — never a
 * generic spinner. Only stays up as long as the real work takes; the
 * parent controls `show` directly rather than this component faking a
 * minimum duration. */
const noSubscription = () => () => {};

export function LoadingExperience({ show, text }: LoadingExperienceProps) {
  // The server can't know the reduced-motion setting, so the first render in
  // the browser has to match its guess (motion on), or React reports a
  // hydration mismatch. The real setting applies right after.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const reduce = useReducedMotion() && hydrated;
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.16 }}
          className="ambient-page-bg fixed inset-0 z-50 flex flex-col items-center justify-center gap-6"
        >
          <div className="relative flex h-28 w-36 items-center justify-center" aria-hidden>
            {[-1, 0, 1].map((side, i) => (
              <motion.div
                key={side}
                className="absolute origin-bottom"
                animate={reduce ? { x: side * 18, rotate: side * 14 } : {
                  x: [0, side * 18, side * 15, 0],
                  y: [0, -14 + Math.abs(side) * 6, -6, 0],
                  rotate: [0, side * 19, side * 14, 0],
                }}
                transition={reduce ? { duration: 0 } : {
                  duration: 1.25, repeat: Infinity, delay: i * .045,
                  ease: "easeInOut", times: [0, .32, .62, 1],
                }}
              >
                <PlayingCard size="md" faceDown instant />
              </motion.div>
            ))}
          </div>

          <motion.p
            key={text}
            initial={reduce ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-sm font-semibold tracking-[0.25em] text-[var(--text-secondary)]"
          >
            {text.toUpperCase()}
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
