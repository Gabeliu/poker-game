import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPrivateIp, networkOf } from "@/lib/network";
import { clientIp, describeDevice, readConnection } from "@/server/connection";
import { guessesUsedUp, noteWrongGuess, resetGuessesForTests } from "@/server/guessLimit";
import { handleOwnerApi } from "@/server/ownerApi";
import { grantVip } from "@/server/vipPass";

const UA = {
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1",
  wechat: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.60 NetType/WIFI Language/zh_CN",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15",
  edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
  samsung: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36",
  firefox: "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0",
};

describe("where a player connects from", () => {
  it("takes the address from the host's own header, not one a visitor can write", () => {
    expect(clientIp({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4, 203.0.113.7" }, "10.0.0.1")).toBe("203.0.113.7");
    expect(clientIp({ "x-forwarded-for": "203.0.113.9, 10.1.1.1" }, "10.0.0.1")).toBe("203.0.113.9");
    expect(clientIp({ "x-forwarded-for": "<script>" }, "::ffff:192.168.1.5")).toBe("192.168.1.5");
    expect(clientIp({}, "2001:DB8::1")).toBe("2001:db8::1");
    expect(clientIp({}, undefined)).toBe("");
  });

  it("names the device and browser, including apps that pose as Safari", () => {
    const read = (ua: string, touch = false) => Object.values(describeDevice(ua, touch)).join(" ");
    expect(read(UA.iphone)).toBe("iPhone Safari");
    expect(read(UA.iphoneChrome)).toBe("iPhone Chrome");
    expect(read(UA.wechat)).toBe("iPhone WeChat");
    expect(read(UA.mac)).toBe("Mac Safari");
    expect(read(UA.mac, true)).toBe("iPad Safari");
    expect(read(UA.edge)).toBe("Windows Edge");
    expect(read(UA.samsung)).toBe("Android Samsung Internet");
    expect(read(UA.firefox)).toBe("Linux Firefox");
    expect(read("")).toBe(" ");
  });

  it("reads the rest, and leaves out anything that isn't what it should be", () => {
    const headers = { host: "felt.example", "user-agent": UA.iphone, "accept-language": "zh-CN,zh;q=0.9", "cf-ipcountry": "ca", "cf-connecting-ip": "203.0.113.7" };
    expect(readConnection({ headers, auth: { timeZone: "America/Toronto", touch: true, from: "https://www.reddit.com/r/poker" } })).toEqual({
      ip: "203.0.113.7", country: "CA", timeZone: "America/Toronto", device: "iPhone", browser: "Safari", language: "zh-CN", from: "reddit.com",
    });
    // The game's own pages, nonsense, and things of the wrong kind.
    const odd = (auth: Record<string, unknown>) => readConnection({ headers: { host: "felt.example", "cf-ipcountry": "XX", "accept-language": "*" }, auth });
    const blank = { ip: "", country: "", timeZone: "", device: "", browser: "", language: "", from: "" };
    expect(odd({ timeZone: "Mars/Base", from: "https://felt.example/" })).toEqual(blank);
    expect(odd({ timeZone: { a: 1 }, from: 7, touch: "yes" })).toEqual(blank);
    expect(odd({ timeZone: "x".repeat(5000), from: "not a link" })).toEqual(blank);
    expect(readConnection({ headers: {} })).toEqual(blank);
  });

  it("tells whether two addresses share a connection", () => {
    expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("2001:db8:0:12:aaaa::1")).toBe(networkOf("2001:0db8:0000:0012:bbbb:1:2:3"));
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0");
    expect(networkOf("2001:db8:0:13::1")).not.toBe(networkOf("2001:db8:0:12::1"));
    for (const ip of ["", "127.0.0.1", "::1", "192.168.0.4", "10.2.3.4", "172.20.0.1", "fe80::1", "fd00::1"]) expect(networkOf(ip)).toBe("");
    expect(isPrivateIp("172.32.0.1")).toBe(false);
  });
});

describe("guessing a passcode", () => {
  beforeEach(resetGuessesForTests);
  afterEach(() => {
    vi.unstubAllEnvs();
    resetGuessesForTests();
  });

  it("stops an address after ten wrong ones, for ten minutes, and nobody else", () => {
    for (let i = 0; i < 10; i++) {
      expect(guessesUsedUp("a", 1000)).toBe(false);
      noteWrongGuess("a", 1000);
    }
    expect(guessesUsedUp("a", 1000)).toBe(true);
    expect(guessesUsedUp("b", 1000)).toBe(false);
    expect(guessesUsedUp("a", 1000 + 10 * 60_000)).toBe(false);
  });

  it("covers the special names: even the right passcode waits, and leaving it blank isn't a guess", () => {
    vi.stubEnv("CINDY_KEY", "moonlight");
    for (let i = 0; i < 20; i++) expect(() => grantVip("CINDY", "", "a")).toThrow(/Enter the passcode/);
    for (let i = 0; i < 10; i++) expect(() => grantVip("cindy", `guess ${i}`, "a")).toThrow(/not Cindy's/);
    expect(() => grantVip("cindy", "moonlight", "a")).toThrow(/Too many wrong tries/);
    expect(grantVip("cInDy", "moonlight", "b")).toBe("cindy");
  });

  it("covers the owner's page, where opening it without a key isn't a guess", async () => {
    vi.stubEnv("OWNER_KEY", "goldfish");
    const server = createServer((req, res) => void handleOwnerApi(req, res)).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const ask = async (key: string, ip: string) =>
      (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, { headers: { "x-owner-key": key, "cf-connecting-ip": ip } })).status;
    const many = (key: string) => Promise.all(Array.from({ length: 10 }, () => ask(key, "203.0.113.7")));
    expect(new Set(await many(""))).toEqual(new Set([401]));
    expect(await ask("goldfish", "203.0.113.7")).toBe(200);
    expect(new Set(await many("nope"))).toEqual(new Set([401]));
    expect(await ask("goldfish", "203.0.113.7")).toBe(429);
    expect(await ask("goldfish", "198.51.100.4")).toBe(200);
    server.close();
  });
});
