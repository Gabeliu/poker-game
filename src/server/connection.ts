import type { IncomingHttpHeaders } from "node:http";
import { isIP } from "node:net";

/**
 * Where a player is connecting from, for the owner's page only (see
 * playLog.ts): never sent to anyone at the table. Everything here comes from
 * the visitor's own browser or the host's proxy, so each part is checked and
 * cut to size, and left blank when it isn't what it should be.
 */
export interface Connection {
  ip: string;
  /** Two letters ("CA"), worked out from the address by the host's proxy. */
  country: string;
  /** The device's own setting, e.g. "America/Toronto". */
  timeZone: string;
  /** "iPhone", "Windows"... */
  device: string;
  browser: string;
  /** The browser's first choice, e.g. "zh-CN". */
  language: string;
  /** The site whose link brought them here, if the browser says. */
  from: string;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(",")[0].trim() ?? "";

/** The visitor's address. The host's proxy (Cloudflare, on Render) puts it
 * in a header of its own, which a visitor can't fake; x-forwarded-for can
 * be, so it's only the fallback. */
export function clientIp(headers: IncomingHttpHeaders, remote: string | undefined): string {
  for (const raw of [first(headers["cf-connecting-ip"]), first(headers["true-client-ip"]), first(headers["x-forwarded-for"]), remote ?? ""]) {
    const ip = raw.replace(/^::ffff:(?=\d+\.)/i, "");
    if (isIP(ip)) return ip.toLowerCase();
  }
  return "";
}

const BROWSERS: [RegExp, string][] = [
  // Apps that open links in their own window come first: they also claim to be Safari or Chrome.
  [/MicroMessenger/, "WeChat"], [/Instagram/, "Instagram"], [/FBAN|FBAV/, "Facebook"], [/Discord/, "Discord"], [/\bLine\//, "LINE"],
  [/Edg(e|A|iOS)?\//, "Edge"], [/OPR\/|OPT\//, "Opera"], [/SamsungBrowser/, "Samsung Internet"],
  [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"],
];

export function describeDevice(userAgent: string, touch: boolean): { device: string; browser: string } {
  const device = /iPhone|iPod/.test(userAgent) ? "iPhone"
    // An iPad says it's a Mac; a Mac has no touch screen.
    : /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touch) ? "iPad"
    : /Android/.test(userAgent) ? "Android"
    : /Windows/.test(userAgent) ? "Windows"
    : /Macintosh/.test(userAgent) ? "Mac"
    : /CrOS/.test(userAgent) ? "Chromebook"
    : /Linux/.test(userAgent) ? "Linux" : "";
  return { device, browser: BROWSERS.find(([is]) => is.test(userAgent))?.[1] ?? "" };
}

function timeZone(v: unknown): string {
  if (typeof v !== "string" || v.length > 40) return "";
  try {
    new Intl.DateTimeFormat("en", { timeZone: v });
    return v;
  } catch {
    return "";
  }
}

function cameFrom(v: unknown, host: string): string {
  if (typeof v !== "string" || !v || v.length > 2000) return "";
  try {
    const url = new URL(v);
    return url.host === host || url.hostname.length > 60 ? "" : url.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function readConnection(handshake: { headers: IncomingHttpHeaders; address?: string; auth?: Record<string, unknown> }): Connection {
  const { headers, address, auth } = handshake;
  const country = first(headers["cf-ipcountry"]).toUpperCase();
  const language = first(headers["accept-language"]).split(";")[0];
  return {
    ip: clientIp(headers, address),
    country: /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : "",
    timeZone: timeZone(auth?.timeZone),
    ...describeDevice(headers["user-agent"] ?? "", auth?.touch === true),
    language: /^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$/i.test(language) ? language : "",
    from: cameFrom(auth?.from, first(headers.host)),
  };
}
