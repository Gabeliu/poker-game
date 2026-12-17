import { describe, expect, it } from "vitest";
import { MUSIC_LIBRARY } from "@/audio/music";

describe("music", () => {
  it("plays a different song on the title screen than at the table", () => {
    const home = MUSIC_LIBRARY.filter((t) => t.moods.includes("home")).map((t) => t.id);
    const table = MUSIC_LIBRARY.filter((t) => t.moods.includes("table")).map((t) => t.id);
    expect(home.length).toBeGreaterThan(0);
    expect(table.length).toBeGreaterThan(0);
    expect(home.filter((id) => table.includes(id))).toEqual([]);
  });
});
