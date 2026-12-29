import { badInput, unavailable } from "../../lib/errors.js";
import { resolve } from "./dns.js";
import { isIpv4, isPublicAddress, parseName } from "./names.js";

const within = (promise, ms) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};

export async function requirePublic(host) {
  const found = await Promise.all([resolve(host, "A"), resolve(host, "AAAA")]);
  if (found.some(({ status }) => status !== "NOERROR" && status !== "NXDOMAIN")) {
    throw unavailable(`The DNS lookup for ${host} failed, so I can't tell.`);
  }
  const addresses = found.flatMap((result) => result.records);
  if (addresses.length === 0) return false;
  if (!addresses.every(isPublicAddress)) throw badInput(`${host} points to a private or reserved address, so I won't connect to it.`);
  return true;
}

const INVALID_CERTIFICATE = 526;

export async function canReach(connect, host, port = 443, timeoutMs = 8000) {
  let socket;
  try {
    socket = connect({ hostname: host, port }, { secureTransport: "off", allowHalfOpen: false });
    socket.closed.catch(() => {});
    await within(socket.opened, timeoutMs);
    return true;
  } catch {
    return false;
  } finally {
    await socket?.close().catch(() => {});
  }
}

// On Cloudflare a socket's startTls() accepts any certificate. fetch() checks the
// chain, dates and host name, and answers 526 when one of them is wrong.
export async function isTrusted(host, timeoutMs = 8000) {
  let response;
  try {
    response = await fetch(`https://${host}/`, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "telegraph-miners/0.1" },
    });
    await response.body?.cancel();
  } catch {
    return null;
  }
  if (response.status === INVALID_CERTIFICATE) return false;
  return response.status >= 520 && response.status <= 530 ? null : true;
}

const HOST_IN_TEXT = /(?<![\w.@-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?![\w-])/i;

// "otherwise" may answer for a host that this Worker can't open a connection to.
export async function checkCertificate(connect, rawHost, otherwise) {
  const text = rawHost.trim();
  const host = parseName((/\s/.test(text) ? text.match(HOST_IN_TEXT)?.[0] ?? text : text).replace(/:443(?=\/|$)/, "").replace(/^(?![a-z]+:\/\/)([^/\s]+)\/\S*$/i, "$1"), "host");
  if (isIpv4(host) || !host.includes(".") || host.includes("_")) throw badInput("host must be a public host name like example.com.");
  if (!(await requirePublic(host))) {
    return { host, certificate_valid: false, reason: "no_address", answer: `No. ${host} has no address in public DNS, so it serves no certificate.` };
  }
  // Hosts on Cloudflare's network stop here, because a 526 from one could be about its origin.
  if (!(await canReach(connect, host))) {
    const found = await otherwise?.(host);
    if (found) return found;
    throw unavailable(`I couldn't reach ${host} on port 443, so I can't tell.`);
  }
  const trusted = await isTrusted(host);
  if (trusted === null) throw unavailable(`${host} did not complete a secure connection, so I can't tell.`);
  return trusted
    ? { host, certificate_valid: true, reason: "trusted", answer: `Yes. ${host} has a valid certificate: it is in date, matches the host name and comes from a trusted authority.` }
    : { host, certificate_valid: false, reason: "not_trusted", answer: `No. The certificate for ${host} is not valid or not trusted. It may be expired, self-signed or for another host name.` };
}
