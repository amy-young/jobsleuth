import type { MiddlewareHandler } from "hono";

// JobSleuth can start programs and open the owner's documents, and listening on 127.0.0.1 does not keep out another
// website open in the same browser. So every API request must be addressed to this computer; none that another site
// started is answered (`Sec-Fetch-Site` other than same-origin, or none for an address the owner typed, or an `Origin`
// at another address); and one that changes something must name JobSleuth's own page as its `Origin`. A browser sets
// these headers itself; a page cannot forge them.

const LOCAL_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"];

/** The URL's parts, or null when it is not one ("null", the Origin of a sandboxed page, is not). */
const parsed = (url: string | undefined) => (url === undefined ? null : URL.parse(url));

export const ownPageOnly: MiddlewareHandler = async (c, next) => {
  const host = c.req.header("Host") ?? new URL(c.req.url).host;
  const address = parsed(`http://${host}`);
  if (!address || !LOCAL_HOSTNAMES.includes(address.hostname)) {
    return c.json({ problem: "JobSleuth only answers at an address on this computer." }, 403);
  }
  const site = c.req.header("Sec-Fetch-Site") ?? "none";
  const origin = c.req.header("Origin");
  const changes = c.req.method !== "GET" && c.req.method !== "HEAD";
  if (!["same-origin", "none"].includes(site) || ((changes || origin !== undefined) && parsed(origin)?.host !== address.host)) {
    return c.json({ problem: "JobSleuth only takes requests from its own page." }, 403);
  }
  return next();
};
