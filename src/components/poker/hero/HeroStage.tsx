"use client";

import { memo, useEffect, useState } from "react";
import { motion, useMotionValue, useSpring, useTransform, type MotionValue } from "framer-motion";
import { audioManager } from "@/audio/AudioManager";
import { AceCard, AceHandBack, AceHandFront } from "./AceHandArt";
import { HERO_ASSETS } from "./heroAssets";

const tracking = "(min-width: 768px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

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
function play(target: HTMLElement, trick: "flick" | "toss") {
  audioManager.play(trick === "flick" ? "card-flip" : "bet", { gain: 0.75 });
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  target.getAnimations().forEach((animation) => animation.cancel());
  const flick = [
    "none",
    "rotate(6deg) translateY(1.5%)",
    "translate(-3%,-7%) rotate(-15deg)",
    "translateY(1%) rotate(3deg)",
    "rotate(-1deg)",
    "none",
  ];
  const toss = [
    "none",
    "translateY(13%) scale(1.12,.79)",
    "translateY(-94%) rotateY(204deg) rotate(-20deg)",
    "translateY(3%) rotateY(360deg) scale(1.13,.84)",
    "translateY(-12%) rotateY(362deg)",
    "translateY(0) rotateY(360deg)",
  ];
  target.animate({ transform: trick === "flick" ? flick : toss, offset: [0, .14, .43, .76, .89, 1], easing: "ease-in-out" },
    { duration: trick === "flick" ? 530 : 680 });
}

interface DiscProps {
  far?: boolean;
  sx: MotionValue<number>;
  sy: MotionValue<number>;
}

function Disc({ far, sx, sy }: DiscProps) {
  const x = useTransform(sx, (v) => v * (far ? -13 : 32));
  const y = useTransform(sy, (v) => v * (far ? -9 : 24));
  const rotate = useTransform(sx, (v) => v * (far ? -12 : 17));
  return (
    <motion.button
      className={far ? "opening-disc far" : "opening-disc hero-chips-raster"}
      aria-label={far ? "Flip the far chip" : "Flip the near chip"}
      style={{ x, y, rotate }}
      onClick={(e) => play(e.currentTarget.firstElementChild as HTMLElement, "toss")}
    >
      <span>
        {/* eslint-disable-next-line @next/next/no-img-element -- local vector, already sized by the scene */}
        <img src={HERO_ASSETS.chips} alt="" className="hero-raster" draggable={false} />
      </span>
    </motion.button>
  );
}

export const HeroStage = memo(function HeroStage() {
  const [missing, setMissing] = useState(false);
  const { sx, sy } = useAim();
  const x = useTransform(sx, (v) => v * 12);
  const y = useTransform(sy, (v) => v * 9);
  const wrist = useTransform(sx, (v) => v * 2.2);
  const tilt = useTransform(sx, (v) => v * 6);
  const pitch = useTransform(sy, (v) => v * -5);
  const pivot = useTransform(sx, (v) => v * 2.5);
  const sweep = useTransform(sx, (v) => v * -23);

  return (
    <div className="hero-stage" data-testid="hero-stage">
      <div className="opening-burst" />
      <motion.div className="opening-impact" style={{ x: sweep }} aria-hidden>
        <i /><i /><i />
      </motion.div>
      <div className="opening-arm">
        <motion.div className="opening-wrist" style={{ x, y, rotate: wrist }}>
          <div className="opening-breathe">
            <div className="opening-snap">
              {missing ? (
                <><AceHandBack /><AceCard /><AceHandFront /></>
              ) : (
                <>
                  {/* Both cuts use the same cached print. Pivot the paper at
                      the contact point and let the glove occlude it. */}
                  <motion.div
                    className="opening-paper"
                    data-testid="hero-ace"
                    style={{ transformPerspective: 1150, rotateY: tilt, rotateX: pitch, rotate: pivot }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- preserve registration with the foreground mask */}
                    <img src={HERO_ASSETS.hand} alt="" fetchPriority="high" draggable={false}
                      className="hero-raster" onError={() => setMissing(true)} />
                  </motion.div>
                  <div className="opening-glove" />
                </>
              )}
              <button className="opening-flick" aria-label="Flick the ace of spades"
                onClick={(e) => play(e.currentTarget.parentElement!, "flick")} />
            </div>
          </div>
        </motion.div>
      </div>
      <Disc far sx={sx} sy={sy} />
      <Disc sx={sx} sy={sy} />
    </div>
  );
});
