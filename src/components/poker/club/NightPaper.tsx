"use client";

import { useEffect, useState } from "react";
import { Download, Newspaper } from "lucide-react";
import { audioManager } from "@/audio/AudioManager";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { characterById } from "@/lib/characters";
import { shortChips } from "@/lib/format";
import { HTML_LANG } from "@/lib/i18n/lang";
import { useLang, useT } from "@/lib/i18n/LanguageProvider";
import { edition, headlineOf, type Edition } from "@/lib/night";
import type { ClientRoomView } from "@/lib/types";

/**
 * The table's own newspaper: a front page about tonight, with whoever's up
 * the most on it. It's drawn once, as a picture, and that's what's shown and
 * what's saved or shared, so the page somebody posts is the page they saw.
 */

const W = 1080, H = 1350, M = 54;
const INK = "#0c1113", PAPER = "#fff5de", RED = "#c3261a";

interface Page { paper: Edition; roomId: string; date: string; words: ReturnType<typeof useT>["night"]; face: string; body: string; zh: boolean }

const picture = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** Words, broken to fit a width: between words, or anywhere in Chinese if
 * its phrases are too long to keep whole. A number stays with what it
 * counts, and no line starts with a comma or a full stop. */
const PHRASES = /[\d,.]+\S*\s[\u2e80-\u9fff]\S*\s*|\S+\s*/g;
const CHARACTERS = /[\d,.]+[a-z]*\s[\u2e80-\u9fff][，。！？：、）]*|[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f][，。！？：、）]*|[^\s\u2e80-\u9fff]+\s*|\s+/gi;
function lines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const phrases = text.match(PHRASES) ?? [text], out: string[] = [];
  const parts = phrases.every((p) => ctx.measureText(p.trimEnd()).width <= width) ? phrases : text.match(CHARACTERS) ?? phrases;
  let line = "";
  for (const part of parts) {
    if (line && ctx.measureText((line + part).trimEnd()).width > width) {
      out.push(line.trimEnd());
      line = part.trimStart();
    } else line += part;
  }
  return [...out, line.trimEnd()].filter(Boolean);
}

/** The biggest size, down from `max`, at which the text fits the box. */
function fit(ctx: CanvasRenderingContext2D, font: (px: number) => string, text: string, width: number, rows: number, max: number, min: number) {
  for (let px = max; ; px -= 2) {
    ctx.font = font(px);
    const set = lines(ctx, text, width);
    if (px <= min || (set.length <= rows && set.every((l) => ctx.measureText(l).width <= width))) return { px, set };
  }
}

async function draw(canvas: HTMLCanvasElement, { paper, roomId, date, words, face, body, zh }: Page): Promise<void> {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const poster = (px: number) => `900 ${px}px ${face}`, text = (px: number, weight = 500) => `${weight} ${px}px ${body}`;
  const star = characterById(paper.star.character);
  const headline = words.headlines[headlineOf(roomId, paper.star.name, words.headlines.length)](paper.star.name);
  const [art, ...heads] = await Promise.all([
    star ? picture(`/characters/${star.id}/win.svg`) : null,
    ...paper.columns.map((c) => (c.character ? picture(`/characters/${c.character}/head.svg`) : null)),
    document.fonts.load(poster(80), headline + words.masthead).catch(() => null),
    document.fonts.load(text(30), "a").catch(() => null),
  ]) as (HTMLImageElement | null)[];

  canvas.width = W;
  canvas.height = H;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = INK;
  ctx.textBaseline = "alphabetic";

  // The masthead, between its two rules.
  ctx.font = text(24, 700);
  ctx.fillText(words.edition, M, 66);
  ctx.textAlign = "right";
  ctx.fillText(date, W - M, 66);
  ctx.textAlign = "center";
  ctx.font = poster(fit(ctx, poster, words.masthead, W - 2 * M, 1, 190, 60).px);
  ctx.fillText(words.masthead, W / 2, 221);
  ctx.textAlign = "left";
  ctx.fillRect(M, 240, W - 2 * M, 9);
  ctx.fillRect(M, 255, W - 2 * M, 3);

  // The headline: as big as it goes on two lines.
  const head = fit(ctx, poster, headline, W - 2 * M, 2, zh ? 132 : 148, 44);
  let y = 272;
  for (const l of head.set) ctx.fillText(l, M - 4, (y += head.px * (zh ? 1.1 : 0.98)));
  y += 40;

  // Whoever it's about, standing out of the top of their picture.
  const left = 590, top = y + 26, bottom = H - 104;
  const { color, deep } = star?.ground ?? star ?? { color: "#c4f450", deep: "#2e3a12" };
  ctx.fillStyle = color;
  ctx.fillRect(M, top, left - M, bottom - top);
  ctx.save();
  ctx.beginPath();
  ctx.rect(M, top, left - M, bottom - top);
  ctx.clip();
  ctx.fillStyle = deep;
  ctx.globalAlpha = 0.5;
  for (let r = 0; r * 15 < bottom - top; r++) for (let c = 0; c * 15 < left - M; c++) {
    const size = 5.4 * (r * 15) / (bottom - top);
    if (size < 0.8) continue;
    ctx.beginPath();
    ctx.arc(M + c * 15 + (r % 2 ? 7.5 : 0), top + r * 15, size, 0, 7);
    ctx.fill();
  }
  ctx.restore();
  if (art) {
    const size = Math.min(left - M + 26, bottom - top + 40);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, left + 14, bottom);
    ctx.clip();
    ctx.drawImage(art, M + (left - M - size) / 2, bottom - size, size, size);
    ctx.restore();
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.strokeRect(M, top, left - M, bottom - top);

  // What happened, and the columns.
  const x = left + 34, width = W - M - x;
  y = top - 6;
  const say = (words: string, px: number, weight: number, fill: string, lead = 1.32, at = x, wide = width) => {
    ctx.font = text(px, weight);
    ctx.fillStyle = fill;
    for (const l of lines(ctx, words, wide)) ctx.fillText(l, at, (y += px * lead));
  };
  say(words.lead(shortChips(paper.star.net), paper.hands), 31, 700, INK);
  if (paper.payer) { y += 6; say(words.payer(paper.payer), 27, 500, INK); }
  paper.columns.forEach((c, i) => {
    y += 24;
    ctx.fillStyle = INK;
    ctx.fillRect(x, y, width, 3);
    y += 18;
    const from = y, who = characterById(c.character), img = heads[i], side = 84;
    if (img && who) {
      ctx.fillStyle = (who.ground ?? who).color;
      ctx.fillRect(x, y, side, side);
      ctx.drawImage(img, x, y, side, side);
      ctx.lineWidth = 4;
      ctx.strokeRect(x, y, side, side);
    }
    const at = img && who ? x + side + 18 : x, wide = W - M - at;
    y -= 6;
    ctx.fillStyle = RED;
    const title = fit(ctx, poster, words.columns[c.id].title, wide, 2, 32, 20);
    for (const l of title.set) ctx.fillText(l, at, (y += title.px * 1.08));
    y += 2;
    const line: (name: string, n: string, of: number) => string = words.columns[c.id].line;
    say(line(c.name, c.id === "pot" ? shortChips(c.n) : String(c.n), c.of), 25, 500, INK, 1.28, at, wide);
    y = Math.max(y, from + side);
  });

  ctx.fillStyle = INK;
  ctx.fillRect(M, H - 72, W - 2 * M, 3);
  ctx.font = text(23, 700);
  ctx.fillText(words.foot, M, H - 34);
  ctx.textAlign = "right";
  ctx.fillText(window.location.host, W - M, H - 34);
  ctx.textAlign = "left";
}

/** The button in the club panel, and the paper it opens. */
export function NightPaper({ room }: { room: ClientRoomView }) {
  const t = useT();
  const words = t.night;
  const { lang } = useLang();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<{ url: string; blob: Blob } | null>(null);
  // (State, not a ref: the dialog's insides turn up a render after it opens.)
  const [holder, setHolder] = useState<HTMLDivElement | null>(null);
  const news = edition(room);
  // The page as it was when it was opened: a paper doesn't change in your hand.
  const [held, setHeld] = useState<Edition | null>(null);

  useEffect(() => {
    if (!held || !holder) return;
    let here = true, url: string | null = null;
    const css = getComputedStyle(holder);
    const canvas = document.createElement("canvas");
    void draw(canvas, {
      paper: held, roomId: room.id, words, zh: lang === "zh",
      date: new Intl.DateTimeFormat(HTML_LANG[lang], { day: "numeric", month: "long", year: "numeric" }).format(new Date()),
      face: css.getPropertyValue("--paper-face"), body: css.getPropertyValue("--paper-body"),
    }).then(() => canvas.toBlob((blob) => {
      if (!here || !blob) return;
      url = URL.createObjectURL(blob);
      setPage({ url, blob });
    }, "image/png"));
    return () => {
      here = false;
      if (url) URL.revokeObjectURL(url);
      setPage(null);
    };
  }, [holder, held, room.id, words, lang]);

  const save = async () => {
    if (!page) return;
    audioManager.play("ui-click", { gain: 0.7 });
    const file = new File([page.blob], `noirante-${room.id}.png`, { type: "image/png" });
    // A phone can hand it straight to a chat; anywhere else it's a download.
    if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    const a = document.createElement("a");
    a.href = page.url;
    a.download = file.name;
    a.click();
  };

  if (!room.buyIns) return null;
  return (
    <Dialog open={open} onOpenChange={(next) => { if (next) setHeld(news); setOpen(next); }}>
      <DialogTrigger asChild>
        <button type="button" className="paper-key" disabled={!news} data-testid="night-paper-trigger">
          <Newspaper aria-hidden />
          <span><b>{words.open}</b><small>{news ? words.openLine : words.noNews}</small></span>
        </button>
      </DialogTrigger>
      <DialogContent className="paper-sheet" data-testid="night-paper">
        <DialogTitle>{words.open}</DialogTitle>
        <DialogDescription className="sr-only">{words.openLine}</DialogDescription>
        <div className="paper-page" ref={setHolder}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture made here, not a file to optimise */}
          {page && held && <img src={page.url} width={W} height={H} alt={`${words.headlines[headlineOf(room.id, held.star.name, words.headlines.length)](held.star.name)}. ${words.lead(shortChips(held.star.net), held.hands)}`} data-testid="night-paper-page" />}
        </div>
        <button type="button" className="paper-save" onClick={() => void save()} disabled={!page} data-testid="night-paper-save"><Download aria-hidden /> {words.save}</button>
      </DialogContent>
    </Dialog>
  );
}
