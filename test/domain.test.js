import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { canReach, checkCertificate, isTrusted } from "../miners/domain/certificate.js";
import { TYPES, lookUpRecord, parseType } from "../miners/domain/dns.js";
import { checkEmail, readDmarc, readSpf } from "../miners/domain/email.js";
import { isPublicAddress, parseName, reverseName } from "../miners/domain/names.js";
import { json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const CF = "cloudflare-dns.com";
const GOOGLE = "dns.google";

// A tiny zone: "name TYPE" to a status and records.
const resolver = (zone) => (url) => {
  const name = url.searchParams.get("name");
  const type = url.searchParams.get("type");
  const { status = 0, records = [], extra = [] } = zone[`${name} ${type}`] ?? {};
  return json({ Status: status, Answer: [...extra, ...records.map((data) => ({ name, type: TYPES[type], TTL: 60, data }))] });
};
const both = (zone, hosts = {}) => mockFetch({ [CF]: resolver(zone), [GOOGLE]: resolver(zone), ...hosts });

test("names are read from plain, URL and email forms, and junk is refused", () => {
  assert.equal(parseName("Example.COM."), "example.com");
  assert.equal(parseName("https://www.example.com/path?q=1"), "www.example.com");
  assert.equal(parseName("someone@example.com"), "example.com");
  assert.equal(parseName("_dmarc.example.com"), "_dmarc.example.com");
  assert.equal(parseName("münchen.de"), "xn--mnchen-3ya.de");
  for (const bad of ["a b.com", "a..com", "-a.com", "a.com&type=A", "a.com/x", `${"a".repeat(64)}.com`, `${"a.".repeat(130)}com`]) {
    assert.throws(() => parseName(bad), { status: 400 }, bad);
  }
});

test("private and reserved addresses are recognised", () => {
  for (const address of ["10.1.2.3", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "64:ff9b::a00:1", "2002:7f00:1::", "2001:db8::1", "junk"]) {
    assert.equal(isPublicAddress(address), false, address);
  }
  for (const address of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "1.1.1.1", "2606:4700:4700::1111", "2001:4860:4860::8888"]) assert.equal(isPublicAddress(address), true, address);
});

test("reverse names", () => {
  assert.equal(reverseName("8.8.4.4"), "4.4.8.8.in-addr.arpa");
  assert.equal(reverseName("2001:db8::1"), "1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa");
  assert.equal(reverseName("example.com"), null);
});

test("record types are limited to the ten the task lists", () => {
  assert.equal(parseType("mx record"), "MX");
  for (const bad of ["ANY", "constructor", "MX&cd=1", ""]) assert.throws(() => parseType(bad), { status: 400 }, bad);
});

test("answers yes and no", async () => {
  both({ "google.com MX": { records: ["10 smtp.google.com."] }, "example.invalid A": { status: 3 } });
  const yes = await lookUpRecord("google.com", "MX");
  assert.equal(yes.has_record, true);
  assert.equal(yes.answer, "Yes. google.com has 1 MX record: 10 smtp.google.com.");
  const none = await lookUpRecord("example.invalid", "A");
  assert.equal(none.has_record, false);
  assert.match(none.answer, /^No\. .*does not exist/);
  assert.match((await lookUpRecord("github.com", "AAAA")).answer, /^No\. github\.com has no AAAA record/);
});

test("a CNAME on the way is not counted as the record asked for", async () => {
  both({ "www.example.com AAAA": { extra: [{ name: "www.example.com", type: 5, TTL: 60, data: "example.com." }] } });
  assert.equal((await lookUpRecord("www.example.com", "AAAA")).has_record, false);
});

test("resolvers that disagree, or a server failure, mean it can't tell", async () => {
  mockFetch({ [CF]: resolver({ "a.com A": { records: ["8.8.8.8"] } }), [GOOGLE]: resolver({}) });
  await assert.rejects(lookUpRecord("a.com", "A"), /disagree/);
  mock.restoreAll();
  both({ "a.com A": { status: 2 } });
  await assert.rejects(lookUpRecord("a.com", "A"), { status: 503 });
  mock.restoreAll();
  mockFetch({});
  await assert.rejects(lookUpRecord("a.com", "A"), { status: 503 });
});

test("one resolver down still answers and says who it asked", async () => {
  mockFetch({ [GOOGLE]: resolver({ "a.com A": { records: ["8.8.8.8"] } }) });
  const result = await lookUpRecord("a.com", "A");
  assert.equal(result.has_record, true);
  assert.deepEqual(result.checked_with, ["Google Public DNS"]);
});

test("SPF and DMARC are read correctly", () => {
  assert.equal(readSpf(['"v=spf1 include:_spf.google.com ~all"']).verdict, "soft fail");
  assert.equal(readSpf(["v=spf1 -all"]).verdict, "strict");
  assert.equal(readSpf(["v=spf1 +all"]).verdict, "allows anyone");
  assert.equal(readSpf(["v=spf1 redirect=_spf.google.com"]).verdict, "set by another domain");
  assert.equal(readSpf(["v=spf1 -all", "v=spf1 ~all"]).verdict, "invalid, more than one SPF record");
  assert.equal(readSpf(["v=spf10 -all", "google-site-verification=x"]).found, false);
  assert.equal(readDmarc(['"v=DMARC1; p=reject; rua=mailto:a@b.c"']).policy, "reject");
  assert.equal(readDmarc(["v=DMARC1; sp=reject"]).policy, null);
  assert.equal(readDmarc(["v=spf1 -all"]).found, false);
});

test("lookup_ok follows the DNS status of the record asked for", async () => {
  both({
    "gmail.com MX": { records: ["5 gmail-smtp-in.l.google.com."] },
    "gmail.com TXT": { records: ['"v=spf1 redirect=_spf.google.com"'] },
    "_dmarc.gmail.com TXT": { records: ['"v=DMARC1; p=none; sp=quarantine"'] },
    "nope.invalid MX": { status: 3 }, "nope.invalid TXT": { status: 3 }, "_dmarc.nope.invalid TXT": { status: 3 },
    "broken.com MX": { status: 2 },
  });
  const ok = await checkEmail("gmail.com", "MX");
  assert.equal(ok.lookup_ok, true);
  assert.equal(ok.answer, 'The MX lookup for gmail.com succeeded (NOERROR) with 1 record. gmail.com does not block forged senders: its DMARC policy is "none", which only reports them, and its SPF record is set by another domain.');
  const gone = await checkEmail("nope.invalid", "MX");
  assert.equal(gone.lookup_ok, false);
  assert.match(gone.answer, /^The MX lookup for nope\.invalid failed with NXDOMAIN\. nope\.invalid does not exist/);
  assert.equal((await checkEmail("broken.com", "MX")).lookup_ok, false);
  assert.equal((await checkEmail("gmail.com", "DMARC")).looked_up, "_dmarc.gmail.com");
  assert.equal((await checkEmail("gmail.com", "spf record")).record_type, "TXT");
});

test("says whether forged mail is stopped, and never opens with yes for a lookup that found nothing", async () => {
  both({
    "strong.com TXT": { records: ['"v=spf1 include:x.com ~all"'] }, "_dmarc.strong.com TXT": { records: ['"v=DMARC1; p=quarantine; sp=reject"'] },
    "half.com TXT": { records: ['"v=spf1 -all"'] },
    "twice.com TXT": { records: ['"v=spf1 -all"', '"v=spf1 ~all"'] }, "_dmarc.twice.com TXT": { records: ['"v=DMARC1; p=reject"', '"v=DMARC1; p=none"'] },
  });
  const said = async (domain, type) => (await checkEmail(domain, type)).answer;
  assert.equal(await said("bare.com", "TXT"), "bare.com is not protected against forged senders: it has no SPF record and no DMARC record. The TXT lookup for bare.com succeeded (NOERROR) with 0 records.");
  assert.match(await said("bare.com", "DMARC"), /^bare\.com is not protected/);
  assert.match(await said("bare.com", "MX"), /^The MX lookup for bare\.com succeeded \(NOERROR\) with 0 records\. bare\.com is not protected/);
  assert.match(await said("strong.com", "SPF"), /^strong\.com is protected against forged senders: its DMARC policy tells receivers to quarantine mail that fails, and its SPF record is set to soft fail\./);
  assert.match(await said("mail.strong.com", "TXT"), /^mail\.strong\.com is protected against forged senders: the DMARC policy of strong\.com tells receivers to reject/);
  assert.match(await said("half.com", "TXT"), /^half\.com is only partly protected.*no DMARC record, and its SPF record is strict\./);
  assert.match(await said("twice.com", "TXT"), /^twice\.com is not protected by DMARC: its record is invalid.*its SPF record is invalid/);
});

const socket = (opened) => ({ opened, closed: new Promise(() => {}), close: async () => {} });
const dialer = (tcp) => {
  const calls = [];
  const connect = (address, options) => {
    calls.push([address, options]);
    return socket(tcp());
  };
  return { connect, calls };
};
const yes = () => Promise.resolve({});
const no = () => Promise.reject(new Error("refused"));

const answers = (status) => () => new Response(null, { status });

test("reaching a host and trusting it are separate", async () => {
  assert.equal(await canReach(dialer(yes).connect, "a.com"), true);
  assert.equal(await canReach(dialer(no).connect, "a.com"), false);
  assert.equal(await canReach(dialer(() => new Promise(() => {})).connect, "a.com", 443, 20), false);
  mockFetch({ "ok.com": answers(200), "moved.com": answers(301), "denied.com": answers(403), "sick.com": answers(500), "bad.com": answers(526), "shake.com": answers(525), "down.com": answers(522) });
  for (const host of ["ok.com", "moved.com", "denied.com", "sick.com"]) assert.equal(await isTrusted(host), true, host);
  assert.equal(await isTrusted("bad.com"), false);
  for (const host of ["shake.com", "down.com", "nothing.com"]) assert.equal(await isTrusted(host), null, host);
});

test("the certificate check never dials a private address", async () => {
  both({ "inside.com A": { records: ["8.8.8.8", "10.0.0.5"] }, "v6.com AAAA": { records: ["fd00::1"] }, "good.com A": { records: ["8.8.8.8"] } }, { "good.com": answers(200) });
  const { connect, calls } = dialer(yes);
  for (const host of ["inside.com", "v6.com", "127.0.0.1", "localhost", "169.254.169.254", "http://10.0.0.1/"]) await assert.rejects(checkCertificate(connect, host), { status: 400 }, host);
  assert.equal(calls.length, 0);
  assert.equal((await checkCertificate(connect, "https://good.com/login")).certificate_valid, true);
  assert.deepEqual(calls[0][0], { hostname: "good.com", port: 443 });
});

test("a certificate answer is yes, no or can't tell", async () => {
  const records = { "bad.com A": { records: ["8.8.8.8"] }, "shake.com A": { records: ["8.8.8.8"] }, "gone.com A": { status: 3 }, "gone.com AAAA": { status: 3 }, "sick.com A": { status: 2 }, "sick.com AAAA": { status: 2 } };
  both(records, { "bad.com": answers(526), "shake.com": answers(525) });
  await assert.rejects(checkCertificate(dialer(yes).connect, "sick.com"), { status: 503 });
  assert.equal((await checkCertificate(dialer(yes).connect, "bad.com")).certificate_valid, false);
  assert.equal((await checkCertificate(dialer(yes).connect, "gone.com")).reason, "no_address");
  await assert.rejects(checkCertificate(dialer(yes).connect, "shake.com"), { status: 503 });
  await assert.rejects(checkCertificate(dialer(no).connect, "bad.com"), { status: 503 });
});
