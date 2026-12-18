import { describe, expect, it } from "vitest";
import { ABILITY_BEAT_MS, ABILITY_MS, abilityHold, abilityRest, planAbility, planWin, RAPID_WINDOW_MS } from "@/lib/abilityDirector";

const NOW = 100_000;

describe("which actions earn a performance, and how big", () => {
  it("plays nothing when animations are off or the device asks for reduced motion", () => {
    expect(planAbility("ultimate", "off", false, [], NOW)).toBeNull();
    expect(planAbility("ultimate", "full", true, [], NOW)).toBeNull();
    expect(planAbility("skill", "lite", true, [], NOW)).toBeNull();
  });

  it("Ultimates Only skips raises but keeps all-ins", () => {
    expect(planAbility("skill", "ultimates", false, [], NOW)).toBeNull();
    expect(planAbility("ultimate", "ultimates", false, [], NOW)).toEqual({ variant: "full", ms: ABILITY_MS.ultimate.full, beat: 1300 });
  });

  it("the choreography stays snappy: entrances are drawn on the brief's short beat", () => {
    expect(planAbility("skill", "full", false, [], NOW)!.beat).toBe(560);
    expect(planAbility("ultimate", "full", false, [], NOW)!.beat).toBe(1300);
    expect(ABILITY_BEAT_MS.skill.lite).toBeLessThanOrEqual(250);
    expect(ABILITY_BEAT_MS.ultimate.lite).toBeLessThanOrEqual(400);
  });

  it("every move stays up long enough to read, the same for every Regular", () => {
    for (const kind of ["skill", "ultimate", "win"] as const) {
      for (const variant of ["full", "lite", "stamp"] as const) {
        const [from, to] = abilityHold(kind, variant);
        const beat = ABILITY_BEAT_MS[kind][variant], total = ABILITY_MS[kind][variant];
        // The landed move (and its name) is up for at least most of a second.
        expect(total - beat + beat * (to - from), `${kind} ${variant}`).toBeGreaterThanOrEqual(800);
        expect(total).toBeGreaterThan(beat);
      }
    }
    expect(ABILITY_MS.skill.full).toBeLessThan(ABILITY_MS.ultimate.full);
    expect(ABILITY_MS.skill.lite).toBeLessThan(ABILITY_MS.skill.full);
  });
});

describe("rapid play shortens what's drawn, never the saved choice", () => {
  it("a re-raise is shortened and a run of raises becomes stamps", () => {
    expect(planAbility("skill", "full", false, [NOW - 400], NOW)!.variant).toBe("lite");
    expect(planAbility("skill", "full", false, [NOW - 800, NOW - 400], NOW)!.variant).toBe("stamp");
  });

  it("forgets performances older than the rapid window", () => {
    const old = [NOW - RAPID_WINDOW_MS - 1, NOW - RAPID_WINDOW_MS - 500];
    expect(planAbility("skill", "full", false, old, NOW)!.variant).toBe("full");
  });

  it("an all-in hard on the heels of another is cut short; a pile-up becomes stamps", () => {
    expect(planAbility("ultimate", "full", false, [NOW - 650], NOW)).toEqual({ variant: "lite", ms: ABILITY_MS.ultimate.lite, beat: ABILITY_BEAT_MS.ultimate.lite });
    expect(planAbility("ultimate", "full", false, [NOW - 1900, NOW - 1300, NOW - 650], NOW)!.variant).toBe("stamp");
    expect(planAbility("ultimate", "full", false, [NOW - 2000], NOW)!.variant).toBe("full");
  });

  it("is pure: reads the recent list without changing it", () => {
    const recent = Object.freeze([NOW - 300]);
    expect(() => planAbility("skill", "full", false, recent, NOW)).not.toThrow();
    expect(planAbility("skill", "full", false, recent, NOW)).toEqual(planAbility("skill", "full", false, recent, NOW));
  });

  it("ignores start times from the future (a clock that jumped back)", () => {
    expect(planAbility("skill", "full", false, [NOW + 500], NOW)!.variant).toBe("full");
  });
});

describe("the winner's celebration", () => {
  const showdown = { contested: true, allIn: false };

  it("plays nothing when animations are off or the device asks for reduced motion", () => {
    expect(planWin("off", false, showdown)).toBeNull();
    expect(planWin("full", true, showdown)).toBeNull();
    expect(planWin("lite", true, { ...showdown, allIn: true })).toBeNull();
  });

  it("every pot won gets the full show, the longest there is, shown down or not", () => {
    const full = { variant: "full", ms: ABILITY_MS.win.full, beat: ABILITY_BEAT_MS.win.full };
    expect(planWin("full", false, showdown)).toEqual(full);
    expect(planWin("full", false, { contested: false, allIn: false })).toEqual(full);
    expect(ABILITY_MS.win.full).toBeGreaterThanOrEqual(4000);
    expect(ABILITY_MS.win.full).toBeGreaterThan(ABILITY_MS.ultimate.full);
  });

  it("leaves the end of a full win's hold still, for its sound to ring out in", () => {
    const rest = abilityRest("win", "full");
    const [from, to] = abilityHold("win", "full");
    const still = ABILITY_MS.win.full - ABILITY_BEAT_MS.win.full * (1 - (to - from));
    expect(rest).toBeGreaterThan(0);
    expect(rest).toBeLessThan(still / 2);
    for (const kind of ["skill", "ultimate"] as const) expect(abilityRest(kind, "full")).toBe(0);
    expect(abilityRest("win", "lite")).toBe(0);
  });

  it("Lite keeps it small; Ultimates Only keeps it to all-ins that reach a showdown", () => {
    expect(planWin("lite", false, showdown)!.variant).toBe("lite");
    expect(planWin("ultimates", false, showdown)).toBeNull();
    expect(planWin("ultimates", false, { contested: false, allIn: true })).toBeNull();
    expect(planWin("ultimates", false, { ...showdown, allIn: true })!.variant).toBe("full");
  });
});
