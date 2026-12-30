import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { looksLikeCode, reviewCode } from "../miners/review/code.js";
import { baseScore } from "../miners/review/cvss3.js";
import { groupFindings, parsePackage, reviewPackage, verdictBy } from "../miners/review/packages.js";
import { parseSite, readHeaders } from "../miners/review/site.js";
import service from "../miners/review/index.js";
import { call, get, json, mockFetch, openLimits } from "./helpers.js";

afterEach(() => mock.restoreAll());
const OSV = "api.osv.dev";

test("base scores match published ones", () => {
  const cases = {
    "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H": 10,
    "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H": 9.8,
    "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N": 7.5,
    "CVSS:3.0/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H": 8.1,
    "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N": 6.1,
    "CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H": 7.8,
    "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N": 0,
  };
  for (const [vector, score] of Object.entries(cases)) assert.equal(baseScore(vector), score, vector);
  for (const bad of ["CVSS:4.0/AV:N", "CVSS:3.1/AV:N", "", undefined]) assert.equal(baseScore(bad), null);
});

test("reads a package and version from the ways people write them", () => {
  const cases = {
    "npm lodash 4.17.15": ["npm", "lodash", "4.17.15"],
    "lodash@4.17.15": ["npm", "lodash", "4.17.15"],
    "@babel/traverse@7.23.0": ["npm", "@babel/traverse", "7.23.0"],
    "lodash 4.17.15 (npm)": ["npm", "lodash", "4.17.15"],
    "django==2.2.0": ["PyPI", "django", "2.2.0"],
    "PyPI package requests version 2.19.0": ["PyPI", "requests", "2.19.0"],
    "pkg:npm/%40babel/traverse@7.23.0": ["npm", "@babel/traverse", "7.23.0"],
    "pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1": ["Maven", "org.apache.logging.log4j:log4j-core", "2.14.1"],
    "org.apache.logging.log4j:log4j-core:2.14.1": ["Maven", "org.apache.logging.log4j:log4j-core", "2.14.1"],
    "log4j-core 2.14.1": ["Maven", "org.apache.logging.log4j:log4j-core", "2.14.1"],
    "We still ship lodash@4.17.15 in production, is that a problem?": ["npm", "lodash", "4.17.15"],
    "Our requirements.txt pins django==2.2.0, what should we fix first?": ["PyPI", "django", "2.2.0"],
    "List the published advisories against the PyPI package jinja2 version 2.10.1, worst first.": ["PyPI", "jinja2", "2.10.1"],
    "Which flaws are published against axios 0.21.0 on npm?": ["npm", "axios", "0.21.0"],
    "Should we upgrade log4j-core 2.14.1 this week?": ["Maven", "org.apache.logging.log4j:log4j-core", "2.14.1"],
    "Is npm minimist 0.0.8 vulnerable?": ["npm", "minimist", "0.0.8"],
  };
  for (const [text, [ecosystem, name, version]] of Object.entries(cases)) assert.deepEqual(parsePackage(text), { ecosystem, name, version }, text);
  assert.throws(() => parsePackage("lodash 4.17.15"), { status: 422 });
  assert.throws(() => parsePackage("compare lodash@4.17.15 with lodash@4.17.21 please"), { status: 422 });
  for (const text of ["npm lodash", "Is the site down since version 2 went out?", "how safe is it"]) assert.equal(parsePackage(text), null, text);
});

test("one flaw under several ids counts once, and withdrawn ones don't count", () => {
  const found = groupFindings([
    { id: "PYSEC-1", aliases: ["CVE-1"] },
    { id: "PYSEC-9", aliases: ["CVE-9"] },
    { id: "GHSA-x", aliases: ["CVE-1", "PYSEC-1"], database_specific: { severity: "HIGH" } },
    { id: "GHSA-y", aliases: [], database_specific: { severity: "LOW" } },
    { id: "GHSA-old", withdrawn: "2024-01-01T00:00:00Z" },
  ]);
  assert.deepEqual(found.map(({ id, rank }) => [id, rank]), [["CVE-1", 3], ["GHSA-y", 1], ["CVE-9", 0]]);
});

test("a package review reads every page and rates the worst", async () => {
  const bodies = [];
  mock.method(globalThis, "fetch", async (_, { body }) => {
    bodies.push(JSON.parse(body));
    return bodies.length === 1
      ? json({ vulns: [{ id: "GHSA-a", severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H" }] }], next_page_token: "t" })
      : json({ vulns: [{ id: "GHSA-b", database_specific: { severity: "MODERATE" } }] });
  });
  const result = await reviewPackage({ ecosystem: "npm", name: "lodash", version: "4.17.15" });
  assert.deepEqual([result.verdict, result.vulnerability_count, result.issues], ["Insecure", 2, ["GHSA-a", "GHSA-b"]]);
  assert.match(result.answer, /^2\. Insecure\./);
  assert.equal(bodies[1].page_token, "t");
  assert.deepEqual(bodies[0], { version: "4.17.15", package: { name: "lodash", ecosystem: "npm" } });
});

test("no listed flaw is worded as that, and a dead source is not a clean bill", async () => {
  mockFetch({ [OSV]: () => json({}) });
  const clean = await reviewPackage({ ecosystem: "npm", name: "left-pad", version: "1.3.0" });
  assert.deepEqual([clean.verdict, clean.vulnerability_count], ["Secure", 0]);
  assert.match(clean.summary, /published advisories only/);
  mock.restoreAll();
  mockFetch({});
  await assert.rejects(reviewPackage({ ecosystem: "npm", name: "a", version: "1.0.0" }), { status: 503 });
});

test("a named advisory gets its own yes or no", async () => {
  mockFetch({ [OSV]: () => json({ vulns: [{ id: "GHSA-aaaa-bbbb-cccc", aliases: ["CVE-2021-23337"], database_specific: { severity: "HIGH" } }] }) });
  const ask = async (target) => (await call(service, get(`/v1/review?target=${encodeURIComponent(target)}`))).body;
  const yes = await ask("Is npm lodash 4.17.15 affected by CVE-2021-23337?");
  assert.deepEqual([yes.vulnerability_count, yes.affected], [1, true]);
  assert.match(yes.answer, /CVE-2021-23337 affects this version/);
  assert.equal((await ask("Is npm lodash 4.17.15 affected by CVE-2020-1111?")).affected, false);
  assert.equal((await ask("Is npm lodash 4.17.15 affected by ghsa-aaaa-bbbb-cccc?")).affected, true);
});

const WEAK = {
  "CWE-89": ['cursor.execute("SELECT * FROM users WHERE id = " + uid)', "db.query(`SELECT * FROM t WHERE a = ${x}`)", 'cur.execute(f"DELETE FROM t WHERE id={x}")', 'cur.execute("SELECT a FROM t WHERE b = %s" % x)'],
  "CWE-78": ["os.system('ping ' + host)", "subprocess.run(cmd, shell=True)", "exec(`ls ${dir}`)"],
  "CWE-95": ["eval(userInput)", "new Function(code)()"],
  "CWE-502": ["pickle.loads(data)", "yaml.load(f)"],
  "CWE-798": [`password = "${"x7".repeat(7)}"`, `const apiKey = "${"q".repeat(16)}"`],
  "CWE-79": ["el.innerHTML = location.hash", "document.write(name)"],
  "CWE-120": ["char b[8]; strcpy(b, argv[1]);"],
  "CWE-295": ["requests.get(url, verify=False)"],
  "CWE-477": ["require(tx.origin == owner);"],
  "CWE-841": ['(bool ok,) = msg.sender.call{value: amt}(""); require(ok); balances[msg.sender] -= amt;'],
  "CWE-327": ["hashlib.md5(pw)"],
  "CWE-338": ["const token = Math.random()"],
};
const FINE = [
  'cursor.execute("SELECT * FROM users WHERE id = %s", (uid,))', "db.query('SELECT * FROM t WHERE a = ?', [x])", "subprocess.run(['ls', d])", "yaml.load(f, Loader=yaml.SafeLoader)", "yaml.safe_load(f)",
  'password = os.environ["PASSWORD"]', "el.textContent = name", "requests.get(url)", "snprintf(b, sizeof b, \"%s\", s);", "hashlib.sha256(x)", "const x = Math.random()", "regex.exec(text)", "model.eval()",
  'balances[msg.sender] -= amt; (bool ok,) = msg.sender.call{value: amt}(""); require(ok);',
];

test("each rule finds its weakness and leaves the safe version alone", () => {
  for (const [id, snippets] of Object.entries(WEAK)) for (const code of snippets) assert.ok(reviewCode(code).issues.includes(id), `${id}: ${code}`);
  for (const code of FINE) assert.deepEqual(reviewCode(code).issues, [], code);
  assert.match(reviewCode("const a = 1;").summary, /not proof/);
});

test("the rules stay fast on hostile input", () => {
  for (const nasty of ['"select '.repeat(250), ".call{value:".repeat(160), "a(".repeat(1000), "balances[".repeat(220), ' "+'.repeat(600), "password=".repeat(220)]) {
    const start = performance.now();
    reviewCode(nasty.slice(0, 2000));
    looksLikeCode(nasty.slice(0, 2000));
    parsePackage(nasty.slice(0, 500).replace(/[^\w ]/g, "a"));
    assert.ok(performance.now() - start < 100, nasty.slice(0, 12));
  }
});

test("package reading stays fast on hostile input", () => {
  for (const nasty of ["a.".repeat(250), "1.".repeat(250), "a/".repeat(250), "@a".repeat(250), "a 1.1".repeat(100), "a==1.".repeat(100), "1.1-1".repeat(100), "a:".repeat(250)]) {
    const start = performance.now();
    try { parsePackage(nasty.slice(0, 500)); } catch (error) { assert.equal(error.status, 422); }
    assert.ok(performance.now() - start < 60, nasty.slice(0, 12));
  }
});

test("site headers", () => {
  assert.equal(readHeaders(new Headers()).length, 4);
  assert.deepEqual(readHeaders(new Headers({ "strict-transport-security": "max-age=31536000", "content-security-policy": "default-src 'self'; frame-ancestors 'none'", "x-content-type-options": "nosniff" })), []);
  assert.equal(parseSite("https://example.com/a?b"), "example.com");
  assert.equal(parseSite("example.com"), "example.com");
  assert.equal(parseSite("npm lodash 4.17.15"), null);
  assert.equal(parseSite("el.innerHTML = x"), null);
  assert.equal(parseSite('requests.get("https://api.test.com", verify=False)'), null);
  assert.equal(parseSite("Review the site https://example.com for problems"), "example.com");
});

const dns = (address) => (url) => json({ Status: 0, Answer: url.searchParams.get("type") === "A" ? [{ type: 1, data: address }] : [] });

test("the endpoint sorts targets and refuses what it can't review", async () => {
  const seen = mockFetch({
    [OSV]: () => json({}), "cloudflare-dns.com": dns("8.8.8.8"), "dns.google": dns("8.8.8.8"),
    "shop.test.com": () => new Response("<html>", { headers: { "x-content-type-options": "nosniff" } }),
    "github.com": () => new Response("<html>"),
    "bare.test.com": () => new Response(null, { status: 301, headers: { location: "https://www.bare.test.com/" } }),
    "www.bare.test.com": () => new Response("<html>"),
    "loop.test.com": () => new Response(null, { status: 301, headers: { location: "https://www.loop.test.com/" } }),
    "www.loop.test.com": () => new Response(null, { status: 301, headers: { location: "https://loop.test.com/" } }),
    "path.test.com": (url) => (url.pathname === "/" ? new Response(null, { status: 302, headers: { location: "/en?a=1" } }) : new Response("<html>", { status: url.search === "?a=1" ? 200 : 404 })),
    "expired.test.com": () => new Response(null, { status: 526 }),
    "moved.test.com": () => new Response(null, { status: 302, headers: { location: "https://elsewhere.test/" } }),
  });
  const ask = async (target) => { const { status, body } = await call(service, get(`/v1/review?target=${encodeURIComponent(target)}`)); return [status, body.kind]; };
  assert.deepEqual(await ask("npm left-pad 1.3.0"), [200, "package"]);
  assert.deepEqual(await ask("eval(x)\nprint(1)"), [200, "code"]);
  assert.deepEqual(await ask("https://shop.test.com/login"), [200, "site"]);
  assert.deepEqual(await ask("https://github.com"), [200, "site"]);
  for (const target of ["https://bare.test.com", "https://path.test.com"]) assert.deepEqual(await ask(target), [200, "site"], target);
  for (const target of ["https://moved.test.com", "https://loop.test.com", "https://expired.test.com"]) assert.deepEqual(await ask(target), [503, undefined], target);
  assert.deepEqual(await ask('requests.get("https://api.test.com", verify=False)'), [200, "code"]);
  assert.equal((await call(service, get("/v1/review?target=hello%20there"))).body.code, "not_covered");
  assert.ok(!seen.some((url) => url.hostname === "elsewhere.test" || url.pathname === "/login"));
});

test("a site on a private address is never fetched", async () => {
  const seen = mockFetch({ "cloudflare-dns.com": dns("10.0.0.1"), "dns.google": dns("10.0.0.1") });
  assert.equal((await call(service, get("/v1/review?target=https://internal.corp.com"))).body.code, "bad_input");
  assert.ok(!seen.some((url) => url.hostname === "internal.corp.com"));
});

test("reads lists, latest versions, contracts, repositories and lone advisories", async () => {
  mockFetch({
    [OSV]: (url) => json(url.pathname.startsWith("/v1/vulns/") ? { id: "CVE-2021-44228", summary: "Remote code injection in Log4j", affected: [{ package: { name: "log4j-core", ecosystem: "Maven" }, ranges: [{ type: "ECOSYSTEM", events: [{ fixed: "2.15.0" }] }] }] } : { vulns: [{ id: "GHSA-aaaa-bbbb-cccc", database_specific: { severity: "HIGH" } }] }),
    "api.deps.dev": (url) => (url.pathname.includes("/npm/packages/lodash") ? json({ versions: [{ versionKey: { version: "4.17.21" }, isDefault: true }, { versionKey: { version: "4.17.15" } }] }) : json({}, 404)),
    "sourcify.dev": (url) => (url.pathname.includes("/1/0xaaaa") ? json({ compilation: { name: "Vault" }, sources: { "Vault.sol": { content: "contract Vault { function f() public { require(tx.origin == owner); } }" } }, proxyResolution: { isProxy: true } }) : json({}, 404)),
    "api.securityscorecards.dev": () => json({ date: "2026-12-20", score: 5.1, checks: [{ name: "Vulnerabilities", score: 0, reason: "7 existing vulnerabilities detected" }, { name: "Dangerous-Workflow", score: 10, reason: "none" }] }),
  });
  const ask = async (target) => (await call(service, get(`/v1/review?target=${encodeURIComponent(target)}`))).body;
  assert.deepEqual(Object.values(await ask("django==2.2.0\nrequests==2.19.0")).slice(1, 4), ["packages", "Insecure", 2]);
  assert.match((await ask("Is the lodash package on npm safe to use?")).summary, /lodash 4\.17\.21/);
  assert.match((await ask("lodash 4.17.15 has any known holes?")).summary, /lodash 4\.17\.15 \(npm\)/);
  const contract = await ask(`0x${"a".repeat(40)}`);
  assert.deepEqual([contract.kind, contract.issues, /proxy/.test(contract.answer)], ["contract", ["CWE-477"], true]);
  assert.equal((await ask(`0x${"b".repeat(40)} on Base`)).code, "not_found");
  assert.deepEqual([(await ask("https://github.com/a/b")).vulnerability_count, (await ask("https://github.com/a/b")).verdict], [7, "Needs changes"]);
  assert.match((await ask("CVE-2021-44228")).summary, /fixed in 2\.15\.0/);
});

test("uses the model for code, and refuses a reply it can't check", async () => {
  mockFetch({});
  const env = (reply) => ({ ...openLimits, AI: { run: async () => reply } });
  const target = encodeURIComponent('query = "SELECT * FROM users WHERE id = " + request.args["id"]; db.execute(query)');
  const judged = await call(service, get(`/v1/review?target=${target}`), env({ choices: [{ message: { content: '{"verdict":"Insecure","issues":["cwe-89","nonsense"],"vulnerability_count":1,"reason":"Input <b>joins</b> the query."}' } }] }));
  assert.deepEqual([judged.body.verdict, judged.body.issues, judged.body.vulnerability_count, /<b>/.test(judged.body.answer)], ["Insecure", ["CWE-89"], 1, false]);
  const bad = await call(service, get(`/v1/review?target=${encodeURIComponent('q = "SELECT * FROM t WHERE id = " + request.args["x"]; db.execute(q)')}`), env({ response: "I can't say" }));
  assert.equal(bad.body.source, "pattern checks");
});

test("follows the caller's own rule for the verdict", () => {
  const rule = "0 advisories means safe, 1-2 means needs review and more than 2 means insecure";
  assert.deepEqual([0, 2, 3].map((count) => verdictBy(rule, count)), ["Safe", "Needs review", "Insecure"]);
  const listed = "None = Secure; 1 to 3 = Needs changes; 4 or more = Insecure. List the worst first.";
  assert.deepEqual([0, 3, 4].map((count) => verdictBy(listed, count)), ["Secure", "Needs changes", "Insecure"]);
  for (const text of ["", "lodash 4.17.11 is safe?", "0 = Secure."]) assert.equal(verdictBy(text, 0), null, text);
});

test("reads a weakness described in words when the model is out", async () => {
  mockFetch({});
  const down = { ...openLimits, AI: { run: async () => { throw new Error("4006"); } } };
  const ask = async (target) => (await call(service, get(`/v1/review?target=${encodeURIComponent(target)}`), down)).body;
  const found = await ask("Our kiosk keeps card numbers in plain text on a shared folder.");
  assert.deepEqual([found.verdict, found.issues], ["Insecure", ["CWE-312"]]);
  assert.deepEqual((await ask("A guest can read another guest's booking by changing the booking number in the link.")).issues, ["CWE-639"]);
  assert.equal((await ask("Card numbers are never stored in plain text and the page escapes what guests type.")).code, "source_unavailable");
});

test("reads more weaknesses in short code, and leaves the safe forms alone", () => {
  const ids = (code) => reviewCode(code).issues;
  const weak = {
    "CWE-942": "const o = req.headers.origin; res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Access-Control-Allow-Credentials', 'true');", "CWE-347": "jwt.decode(token, options={'verify_signature': False})", "CWE-915": "await User.create(req.body)", "CWE-601": "res.redirect(req.query.next)",
    "CWE-352": "http.csrf().disable()", "CWE-862": "function mint(address to, uint256 n) external { _mint(to, n); }", "CWE-1336": "render_template_string('Hi ' + request.args['name'])", "CWE-208": "if (signature === computed) next()",
  };
  for (const [id, code] of Object.entries(weak)) assert.ok(ids(code).includes(id), id);
  for (const code of ["if (allowed.includes(o)) res.setHeader('Access-Control-Allow-Origin', o)", "jwt.decode(token, KEY, algorithms=['RS256'])", "res.redirect('/login')", "function mint(address to, uint256 n) external onlyOwner { _mint(to, n); }"]) assert.deepEqual(ids(code), [], code);
  assert.match(reviewCode("res.redirect(req.query.next)").answer, /^Needs changes\. .*To fix it, allow only relative paths/);
});

test("names the weakness, what it allows and the fix", () => {
  const said = reviewCode("requests.get(customer_link)", "A service with many tenants").answer;
  assert.match(said, /high: CWE-918, server-side request forgery \(SSRF\).*internal services.*To fix it, allow only known hosts.*one customer could reach another's data/);
  assert.deepEqual(reviewCode(`cur.execute("SELECT * FROM t WHERE name = '" + name + "'")`).issues, ["CWE-89"]);
});
