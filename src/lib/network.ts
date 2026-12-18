/** Addresses that only mean something on one's own network. */
export const isPrivateIp = (ip: string) =>
  /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe80:)/i.test(ip);

/** The internet connection an address belongs to. Everyone in a home shares
 * one IPv4 address; with IPv6 each device has its own, and the first half
 * (four groups) is what they share. "" when there's nothing to compare. */
export function networkOf(ip: string): string {
  if (!ip || isPrivateIp(ip)) return "";
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const end = tail ? tail.split(":") : [];
    while (groups.length + end.length < 8) groups.push("0");
    groups.push(...end);
  }
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "").toLowerCase()).join(":");
}
