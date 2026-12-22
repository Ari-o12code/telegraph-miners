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

// Open TCP first, then TLS, so a dead server isn't reported as a bad certificate.
export async function probe(connect, host, port = 443, timeoutMs = 8000) {
  let socket;
  let secure;
  try {
    try {
      socket = connect({ hostname: host, port }, { secureTransport: "starttls", allowHalfOpen: false });
      socket.closed.catch(() => {});
      await within(socket.opened, timeoutMs);
    } catch {
      return { reached: false };
    }
    try {
      secure = socket.startTls();
      secure.closed.catch(() => {});
      await within(secure.opened, timeoutMs);
      return { reached: true, trusted: true };
    } catch (error) {
      if (error?.message === "timed out") return { reached: false };
      return { reached: true, trusted: false };
    }
  } finally {
    await Promise.allSettled([secure?.close(), socket?.close()].filter(Boolean));
  }
}

export async function checkCertificate(connect, rawHost) {
  const host = parseName(rawHost.replace(/:443$/, ""), "host");
  if (isIpv4(host) || !host.includes(".") || host.includes("_")) throw badInput("host must be a public host name like example.com.");
  if (!(await requirePublic(host))) {
    return { host, certificate_valid: false, reason: "no_address", answer: `No. ${host} has no address in public DNS, so it serves no certificate.` };
  }
  const { reached, trusted } = await probe(connect, host);
  if (!reached) throw unavailable(`I couldn't reach ${host} on port 443, so I can't tell.`);
  return trusted
    ? { host, certificate_valid: true, reason: "trusted", answer: `Yes. ${host} has a valid certificate: it is in date, matches the host name and comes from a trusted authority.` }
    : { host, certificate_valid: false, reason: "tls_refused", answer: `No. The certificate for ${host} is not valid or not trusted. It may be expired, self-signed or for another host name.` };
}
