"use client";

import { useSyncExternalStore } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { SafeImg } from "./SafeImg";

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
          className="loading-club fixed inset-0 z-50 flex flex-col items-center justify-center gap-6"
        >
          {/* Ace, the title screen's host, running a shell game while you wait. */}
          <div className="loading-deal" aria-hidden>
            <span className="loading-burst" />
            <SafeImg className="loading-ace" src="/characters/ace/head.svg" />
            <SafeImg className="loading-ace is-grin" src="/characters/ace/head-win.svg" />
            <span className="loading-cards">
              <i />
              <i />
              <i />
            </span>
          </div>

          <motion.p
            key={text}
            initial={reduce ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="loading-text"
          >
            {text.toUpperCase()}
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
