"use client";

import { memo, useEffect } from "react";
import { motion, useMotionValue, useSpring, useTransform, type MotionValue } from "framer-motion";
import { audioManager } from "@/audio/AudioManager";
import { AceHost } from "./AceHost";
import { useT } from "@/lib/i18n/LanguageProvider";
import { HERO_ASSETS } from "./heroAssets";

const tracking = "(min-width: 768px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

/** Flicks of the pen: two off his crest, and the near chip's on its way past. */
const FLICKS = [
  "M5 37 1 13 10 35ZM13 33 23 2 19 34ZM21 37 40 22 24 41Z",
  "M8 36 6 14 14 35ZM18 34 34 12 23 37Z",
  "M4 12 27 3 8 18ZM3 22 38 20 4 27ZM5 31 30 36 8 37Z",
];

function useAim() {
  const x = useMotionValue(0);
  const y = useMotionValue(0);

  useEffect(() => {
    const query = window.matchMedia(tracking);
    function move(e: PointerEvent) {
      if (e.pointerType === "touch") return;
      x.set((e.clientX / window.innerWidth) * 2 - 1);
      y.set((e.clientY / window.innerHeight) * 2 - 1);
    }
    function reset() {
      x.set(0);
      y.set(0);
    }
    function stop() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("blur", reset);
      document.documentElement.removeEventListener("pointerleave", reset);
      reset();
    }
    function sync() {
      if (!query.matches) return stop();
      window.addEventListener("pointermove", move, { passive: true });
      window.addEventListener("blur", reset);
      document.documentElement.addEventListener("pointerleave", reset);
    }
    sync();
    query.addEventListener("change", sync);
    return () => {
      query.removeEventListener("change", sync);
      stop();
    };
  }, [x, y]);

  const spring = { stiffness: 125, damping: 18, mass: 0.73 };
  return { sx: useSpring(x, spring), sy: useSpring(y, spring) };
}

// Restart just the local flourish. The aim and idle transforms live on
// different elements so tapping again never resets the cursor's position.
function toss(target: HTMLElement) {
  audioManager.play("bet", { gain: 0.75 });
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  target.getAnimations().forEach((animation) => animation.cancel());
  const frames = [
    "none",
    "translateY(13%) scale(1.12,.79)",
    "translateY(-94%) rotateY(204deg) rotate(-20deg)",
    "translateY(3%) rotateY(360deg) scale(1.13,.84)",
    "translateY(-12%) rotateY(362deg)",
    "translateY(0) rotateY(360deg)",
  ];
  target.animate({ transform: frames, offset: [0, .14, .43, .76, .89, 1], easing: "ease-in-out" }, { duration: 680 });
}

interface DiscProps {
  far?: boolean;
  sx: MotionValue<number>;
  sy: MotionValue<number>;
}

function Disc({ far, sx, sy }: DiscProps) {
  const t = useT();
  const x = useTransform(sx, (v) => v * (far ? -13 : 32));
  const y = useTransform(sy, (v) => v * (far ? -9 : 24));
  const rotate = useTransform(sx, (v) => v * (far ? -12 : 17));
  return (
    <motion.button
      className={far ? "opening-disc far" : "opening-disc hero-chips-raster"}
      aria-label={t.ace.flipChip(Boolean(far))}
      style={{ x, y, rotate }}
      onClick={(e) => toss(e.currentTarget.firstElementChild as HTMLElement)}
    >
      <span>
        {/* eslint-disable-next-line @next/next/no-img-element -- local vector, already sized by the scene */}
        <img src={HERO_ASSETS.chips} alt="" className="hero-raster" draggable={false} />
      </span>
    </motion.button>
  );
}

export const HeroStage = memo(function HeroStage() {
  const { sx, sy } = useAim();
  const sweep = useTransform(sx, (v) => v * -23);

  return (
    <div className="hero-stage" data-testid="hero-stage">
      <div className="opening-burst" />
      <motion.div className="opening-impact" style={{ x: sweep }} aria-hidden>
        {FLICKS.map((d, i) => <svg key={i} viewBox="0 0 40 40"><path d={d} /></svg>)}
      </motion.div>
      <AceHost sx={sx} sy={sy} />
      <Disc far sx={sx} sy={sy} />
      <Disc sx={sx} sy={sy} />
    </div>
  );
});
