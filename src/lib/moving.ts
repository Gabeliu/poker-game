import { LANG_COOKIE } from "./i18n/lang";

/**
 * Moving the game to a new address (MOVED_TO in server.ts). What a player
 * has done is kept by their browser, which keeps it for one address only.
 * So the old address answers with a small page that packs it up and takes
 * it along, and the new one unpacks it before anything has read it.
 *
 * It travels after the "#", which browsers never send to a server.
 */

/** Where Back Room progress waits, to be added to any made here already. */
export const MOVED_PROGRESS_KEY = "felt:back-room-moved";

/** What comes along: from, to. Never a passcode, the owner's key or a seat:
 * an address can end up in a history or a screenshot. */
export const COMES_ALONG: readonly (readonly [string, string])[] = [
  ["felt:back-room", MOVED_PROGRESS_KEY],
  ...[
    "felt:back-room-ticket",
    "poker:displayName",
    "felt:character",
    "felt:ability-mode",
    "felt:four-colour-deck",
    "felt:show-made-hand",
    "felt:show-throws",
    "felt:find-the-ace-best",
    "felt-audio-settings-v1",
    "felt-bot-difficulty",
  ].map((key) => [key, key] as const),
];

const forScript = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
const forHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Run by the old address's page: packs up and goes. */
export const leaveScript = (to: string) => `(function () {
  var box = {}, any = "";
  try {
    ${forScript(COMES_ALONG.map(([from]) => from))}.forEach(function (key) {
      var value = localStorage.getItem(key);
      if (value !== null) { box[key] = value; any = 1; }
    });
  } catch (e) {}
  var lang = /(?:^|; )${LANG_COOKIE}=(\\w+)/.exec(document.cookie);
  if (lang) { box.lang = lang[1]; any = 1; }
  location.replace(${forScript(to)} + location.pathname + location.search +
    (any ? "#moved=" + encodeURIComponent(JSON.stringify(box)) : location.hash));
})()`;

/** Run first thing by every page of the new one: unpacks, and leaves
 * whatever's here already alone. Values are checked where they're read, the
 * same as ones saved here. */
export const ARRIVE_SCRIPT = `(function () {
  var moved = /^#moved=(.+)/.exec(location.hash);
  if (!moved) return;
  history.replaceState(history.state, "", location.pathname + location.search);
  try {
    var box = JSON.parse(decodeURIComponent(moved[1]));
    ${forScript(COMES_ALONG)}.forEach(function (key) {
      var value = box[key[0]];
      if (typeof value === "string" && value.length < 4000 && localStorage.getItem(key[1]) === null) localStorage.setItem(key[1], value);
    });
    if (box.lang === "zh" && !/(?:^|; )${LANG_COOKIE}=/.test(document.cookie)) {
      document.cookie = "${LANG_COOKIE}=zh; path=/; max-age=31536000; samesite=lax";
      location.reload();
    }
  } catch (e) {}
})()`;

/** The old address's one page. `path` is where they were going. */
export const movedPage = (to: string, path: string) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Noirante</title>
<noscript><meta http-equiv="refresh" content="0; url=${forHtml(to + path)}"></noscript>
<style>
html { height: 100%; background: #0b0d0c; color: #fff5de; font: 16px/1.6 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif; }
body { min-height: 100%; margin: 0; display: grid; place-content: center; text-align: center; }
a { color: #f3c969; }
</style>
<script>${leaveScript(to)}</script>
</head>
<body><p>Noirante has moved. <a href="${forHtml(to + path)}">Go to the new address</a><br><span lang="zh-CN">Noirante 搬家了，正在前往新地址……</span></p></body>
</html>
`;
