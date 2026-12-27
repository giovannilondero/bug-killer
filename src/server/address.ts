/**
 * Where a browser connects from, for the limit on runs per address. Behind a
 * proxy every socket comes from the proxy, and the browser's address is in a
 * header anyone could write: it counts only when the proxy is declared.
 */
import type { IncomingHttpHeaders } from "node:http"

/** The proxy in front of the server, whose header is believed; null for none. */
export type ProxyTrust = "cloudflare" | "forwarded" | null

/** `TRUST_PROXY` as set by whoever runs the server; anything unknown trusts nobody. */
export const readTrust = (value: string | undefined): ProxyTrust => (value === "cloudflare" || value === "forwarded" ? value : null)

const isLoopback = (address: string) => address === "::1" || /^(::ffff:)?127\./i.test(address)

/** The address a browser's runs count against; undefined when it is not known, and then no limit per address applies. */
export const peerAddress = (remoteAddress: string | undefined, headers: IncomingHttpHeaders, trust: ProxyTrust): string | undefined => {
  if (trust === null) {
    // This same machine is local play, or a proxy nobody declared: counted, everyone behind it would share one limit.
    return remoteAddress && !isLoopback(remoteAddress) ? remoteAddress : undefined
  }
  const header = headers[trust === "cloudflare" ? "cf-connecting-ip" : "x-forwarded-for"]
  const value = Array.isArray(header) ? header.join(",") : header
  if (trust === "cloudflare") return value?.trim() || undefined
  // The nearest proxy adds its entry last; the ones before it are whatever the browser claimed.
  return value?.split(",").at(-1)?.trim() || undefined
}
