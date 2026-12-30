// Large outages that vendors have reported on themselves, for the time before their status feeds begin.
// Times are UTC, from each vendor's own report. 1 is a full stop, 0.3 a partial one.
const REPORTS = {
  AWS: [
    { title: "DynamoDB DNS failure in us-east-1", start: "2025-10-20T06:48Z", end: "2025-10-20T21:20Z", parts: { "dynamodb in us-east-1": ["2025-10-20T06:48Z", "2025-10-20T09:40Z", 1], "ec2 in us-east-1": ["2025-10-20T06:48Z", "2025-10-20T20:50Z", 0.3], "elb in us-east-1": ["2025-10-20T12:30Z", "2025-10-20T21:09Z", 0.3], "lambda in us-east-1": ["2025-10-20T06:51Z", "2025-10-20T21:15Z", 0.3], "ecs in us-east-1": ["2025-10-20T06:45Z", "2025-10-20T21:20Z", 0.3], "eks in us-east-1": ["2025-10-20T06:45Z", "2025-10-20T21:20Z", 0.3], "connect in us-east-1": ["2025-10-20T06:56Z", "2025-10-20T20:20Z", 0.3] } },
  ],
  GCP: [{ title: "Service Control crash that broke most Google Cloud APIs", start: "2025-06-12T17:49Z", end: "2025-06-12T20:49Z", parts: { "Multiple products": ["2025-06-12T17:49Z", "2025-06-12T20:49Z", 1] } }],
  Azure: [{ title: "Azure Front Door configuration failure", start: "2025-10-29T15:41Z", end: "2025-10-30T00:05Z", parts: { "Azure Front Door": ["2025-10-29T15:41Z", "2025-10-30T00:05Z", 1], "Azure SQL Database": ["2025-10-29T15:41Z", "2025-10-30T00:05Z", 0.3], "Azure App Service": ["2025-10-29T15:41Z", "2025-10-30T00:05Z", 0.3] } }],
  Cloudflare: [
    { title: "Bot Management file that crashed the core proxy", start: "2025-11-18T11:20Z", end: "2025-11-18T17:06Z", parts: { "CDN and security services": ["2025-11-18T11:20Z", "2025-11-18T14:30Z", 1], "Remaining services": ["2025-11-18T14:30Z", "2025-11-18T17:06Z", 0.3] } },
    { title: "Firewall change that failed about 28% of HTTP traffic", start: "2025-12-05T08:47Z", end: "2025-12-05T09:12Z", parts: { "CDN and security services": ["2025-12-05T08:47Z", "2025-12-05T09:12Z", 0.3] } },
  ],
};

export function reported(vendor, from, to) {
  const near = (REPORTS[vendor] ?? []).filter(({ start, end }) => Date.parse(end) >= from && Date.parse(start) <= to);
  if (!near.length) return null;
  const parts = {};
  for (const { parts: each } of near) for (const [name, [start, end, weight]] of Object.entries(each)) (parts[name] ??= []).push([Date.parse(start), Date.parse(end), weight]);
  return { parts, events: near.map(({ title, start, end, parts: each }) => ({ title, impact: "critical", start: Date.parse(start), end: Date.parse(end), parts: Object.keys(each) })), oldest: 0, page: null, own: true };
}
