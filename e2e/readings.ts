import type { Page } from "@playwright/test";

/** The contrast each text is drawn with: its own pixels against the same
 * pixels without it, from two pictures of one frozen frame. */
export async function readings(page: Page, selectors: string[]): Promise<{ what: string; text: string; size: number; ratio: number | null }[]> {
  await page.addStyleTag({ content: `
    .still *, .still *::before, .still *::after { animation-play-state: paused !important; transition: none !important; }
    .wordless [data-read], .wordless [data-read] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }` });
  const items = await page.evaluate((sels) => {
    document.documentElement.classList.add("still");
    const wrap = document.querySelector(".poker-table-wrap");
    const scale = wrap ? new DOMMatrix(getComputedStyle(wrap).transform).a : 1;
    return sels.flatMap((what) => [...document.querySelectorAll<HTMLElement>(what)].flatMap((el) => {
      const words = document.createRange();
      words.selectNodeContents(el);
      const r = words.getBoundingClientRect();
      if (r.width < 3 || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return [];
      el.setAttribute("data-read", "");
      return [{ what, text: el.textContent!.trim(), x: r.left, y: r.top, w: r.width, h: r.height, size: parseFloat(getComputedStyle(el).fontSize) * (wrap?.contains(el) ? scale : 1) }];
    }));
  }, selectors);
  const drawn = (await page.screenshot()).toString("base64");
  await page.evaluate(() => document.documentElement.classList.add("wordless"));
  const bare = (await page.screenshot()).toString("base64");
  await page.evaluate(() => {
    document.documentElement.classList.remove("still", "wordless");
    document.querySelectorAll("[data-read]").forEach((el) => el.removeAttribute("data-read"));
  });
  return page.evaluate(async ({ items, drawn, bare }) => {
    const pixels = async (png: string) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const pen = canvas.getContext("2d", { willReadFrequently: true })!;
      pen.drawImage(img, 0, 0);
      return pen.getImageData(0, 0, img.width, img.height);
    };
    const [a, b] = [await pixels(drawn), await pixels(bare)];
    const linear = (c: number) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    const light = (d: Uint8ClampedArray, i: number) => 0.2126 * linear(d[i]) + 0.7152 * linear(d[i + 1]) + 0.0722 * linear(d[i + 2]);
    const middle = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1];
    const k = a.width / innerWidth;
    return items.map(({ what, text, size, x, y, w, h }) => {
      const found: [number, number, number][] = [];
      for (let py = Math.max(0, Math.round(y * k)); py < Math.min(a.height, (y + h) * k); py++) {
        for (let px = Math.max(0, Math.round(x * k)); px < Math.min(a.width, (x + w) * k); px++) {
          const i = (py * a.width + px) * 4;
          const change = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
          if (change > 24) found.push([change, light(a.data, i), light(b.data, i)]);
        }
      }
      // The heart of the letters, not their soft edges.
      const core = found.sort((p, q) => q[0] - p[0]).slice(0, Math.max(6, found.length >> 2));
      if (core.length < 6) return { what, text, size, ratio: null }; // behind something else
      const [ink, ground] = [middle(core.map((c) => c[1])), middle(core.map((c) => c[2]))];
      return { what, text, size, ratio: (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05) };
    });
  }, { items, drawn, bare });
}
