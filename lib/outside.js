// A second opinion from Globalping's volunteer probes around the world, then from check-host.net's servers.
export const pause = { ms: 1200 };
const wait = () => new Promise((resolve) => setTimeout(resolve, pause.ms));
const say = (value) => String(value ?? "").replace(/[^\p{L} .'-]/gu, "").slice(0, 40);

async function read(url, init = {}, good = [200]) {
  const response = await fetch(url, { ...init, headers: { accept: "application/json", "user-agent": "telegraph-miners/0.1", ...init.headers }, signal: AbortSignal.timeout(8000), redirect: "manual" });
  if (!good.includes(response.status)) throw new Error(`status ${response.status}`);
  const text = await response.text();
  if (text.length > 400_000) throw new Error("too large");
  return JSON.parse(text);
}

async function globalping(kind, target) {
  const url = kind === "http" ? new URL(target) : null;
  const body = kind === "ping"
    ? { type: "ping", target, limit: 3, locations: [{ magic: "world" }], measurementOptions: { packets: 3 } }
    : { type: "http", target: url.hostname, limit: 3, locations: [{ magic: "world" }], measurementOptions: { protocol: url.protocol === "https:" ? "HTTPS" : "HTTP", request: { method: "GET", path: url.pathname, query: url.search.slice(1) } } };
  const { id } = await read("https://api.globalping.io/v1/measurements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, [202]);
  if (!/^[\w-]{4,60}$/.test(id ?? "")) throw new Error("no measurement");
  for (let turn = 0; turn < 8; turn += 1) {
    await wait();
    const { status, results = [] } = await read(`https://api.globalping.io/v1/measurements/${id}`);
    if (status === "in-progress" && turn < 7) continue;
    return results.filter(({ result }) => result?.status !== "in-progress").map(({ probe, result }) => {
      const code = kind === "http" ? result.statusCode ?? null : null;
      const ms = kind === "http" ? result.timings?.total : result.stats?.avg;
      const steps = kind === "http" ? Object.fromEntries(["dns", "tcp", "tls", "firstByte"].map((name) => [name, Number.isFinite(result.timings?.[name]) ? Math.round(result.timings[name]) : null])) : null;
      const address = /^[0-9a-f.:]{3,45}$/i.test(result.resolvedAddress ?? "") ? result.resolvedAddress : null;
      return { ...(kind === "http" ? { address, steps } : {}), country: say(probe?.city), ok: kind === "http" ? code >= 100 && code < 500 : (result.stats?.rcv ?? 0) > 0, status: code, ms: Number.isFinite(ms) ? Math.round(ms) : null };
    });
  }
  return [];
}

async function checkHost(kind, target) {
  const { request_id: id, nodes } = await read(`https://check-host.net/check-${kind}?host=${encodeURIComponent(target)}&max_nodes=3`);
  if (!/^[\w-]{4,40}$/.test(id ?? "")) throw new Error("no check");
  let seen = [];
  for (let turn = 0; turn < 6; turn += 1) {
    await wait();
    const answers = await read(`https://check-host.net/check-result/${id}`);
    seen = Object.entries(answers).filter(([, answer]) => Array.isArray(answer) && answer[0]).map(([node, [answer]]) => {
      const pong = kind === "ping" ? answer?.find((ping) => ping?.[0] === "OK") : null;
      return { country: say(nodes?.[node]?.[2]), ok: kind === "http" ? answer[0] === 1 : Boolean(pong), status: kind === "http" && /^\d{3}$/.test(answer[3]) ? Number(answer[3]) : null, ms: Math.round((kind === "http" ? answer[1] : pong?.[1] ?? 0) * 1000) };
    });
    if (seen.length === Object.keys(answers).length) break;
  }
  return seen;
}

export async function lookFromOutside(kind, target) {
  for (const look of [globalping, checkHost]) {
    const seen = await look(kind, target).catch(() => []);
    if (seen.length) return seen;
  }
  return null;
}
