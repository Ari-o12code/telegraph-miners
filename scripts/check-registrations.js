// Check each registration file against the published key lists and this repo's own routes.
import { readdirSync, readFileSync } from "node:fs";
import * as yaml from "js-yaml";

const KEYS = {
  root: ["version", "kind", "slug", "name", "description", "base_url", "auth", "endpoints", "semantics", "errors", "limitations", "intent_mapping",
    "input_schema", "output_schema", "on_chain", "rate_limit_per_sec", "cache_ttl_sec", "circuit_threshold", "circuit_cooldown_seconds"],
  endpoint: ["path", "external_path", "method", "description", "intents", "params", "endpoint_base_url", "content_type", "multipart_fields", "param_map"],
  param: ["name", "type", "intents", "description", "accepted_fields"],
  signal: ["confidence_field", "label_field", "reason_field"],
};
const FIELDS = {
  CVE_LOOKUP_CVSS: "cvss_score",
  DNS_RECORD_LOOKUP_GENERAL: "has_record",
  EMAIL_SECURITY_GENERAL: "lookup_ok",
  SSL_VERIFICATION_CERT: "certificate_valid",
  LOAN_INTEREST_RATE_QUOTE_GENERAL: "rate_pct",
  CODE_PATCH_VERIFY_GENERAL: "passed",
  REGRESSION_VERIFY_GENERAL: "regression_found",
  SECURITY_REVIEW_GENERAL: "vulnerability_count",
  MACRO_ECONOMIC_INDICATOR_GENERAL: "rate_pct",
  MINING_HASHPRICE_VERIFY_GENERAL: "hashprice_sats_per_ph_day",
  CORPORATE_REGISTRY_LOOKUP_GENERAL: "active",
  TRAVEL_DISRUPTION_GENERAL: "disrupted",
  WALLET_BALANCE_CHECK_GENERAL: "balance",
  ONCHAIN_TX_LOOKUP_GENERAL: "status",
  GAS_PRICE_GENERAL: "gas_price_gwei",
  VALIDATOR_PERFORMANCE_VERIFY_GENERAL: "effective_balance",
  VENDOR_VERIFY_GENERAL: "valid",
  LIQUIDITY_DEPTH_VERIFY_GENERAL: "liquidity_usd",
  CRYPTO_YIELD_RATE_GENERAL: "supply_apy",
  GRID_POWER_PRICE_GENERAL: "lmp_usd_per_mwh",
  SENSOR_TELEMETRY_VERIFY_GENERAL: "value",
  URL_SAFE_GENERAL: "verdict",
  THREAT_INTELLIGENCE_INDICATOR: "malicious",
  MALWARE_DETECTION_HASH: "malicious",
  FX_NOW_EUR: "rate",
  FX_NOW_CAD: "rate",
  FX_NOW_SEK: "rate",
};

export function check(config, source, { ready = false } = {}) {
  const problems = [];
  const only = (object, allowed, where) => {
    for (const key of Object.keys(object ?? {})) if (!allowed.includes(key)) problems.push(`${where}: unknown key ${key}`);
  };
  only(config, KEYS.root, "root");
  if (config.version !== "1") problems.push('version must be the text "1"');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(config.slug ?? "") || !/[a-z]/.test(config.slug)) problems.push("slug is not kebab-case");
  if (!/^https:\/\//.test(config.base_url ?? "")) problems.push("base_url must use https");
  if (ready && config.base_url.includes("REPLACE-ME")) problems.push("base_url is not set");
  const supported = config.semantics?.supported_intents ?? [];
  only(config.semantics?.signal_mapping, KEYS.signal, "signal_mapping");
  const declared = new Set();
  for (const endpoint of config.endpoints ?? []) {
    only(endpoint, KEYS.endpoint, endpoint.path);
    if (!endpoint.description) problems.push(`${endpoint.path}: no description`);
    if (!source.includes(`"${endpoint.path}": {`)) problems.push(`${endpoint.path}: no such route in the code`);
    for (const intent of endpoint.intents ?? []) {
      declared.add(intent);
      if (!supported.includes(intent)) problems.push(`${endpoint.path}: ${intent} is not in supported_intents`);
      if (!FIELDS[intent]) problems.push(`${endpoint.path}: ${intent} is not a known task`);
    }
    for (const param of endpoint.params?.query?.required ?? []) {
      only(param, KEYS.param, `${endpoint.path} ${param.name}`);
      if (!new RegExp(`\\b${param.name}: \\{ required: true`).test(source)) problems.push(`${endpoint.path}: ${param.name} is not a required parameter in the code`);
    }
    for (const param of endpoint.params?.query?.optional ?? []) {
      only(param, KEYS.param, `${endpoint.path} ${param.name}`);
      if (!new RegExp(`\\b${param.name}: \\{(?! required: true)`).test(source)) problems.push(`${endpoint.path}: ${param.name} is not an optional parameter in the code`);
    }
  }
  for (const intent of supported) if (!declared.has(intent)) problems.push(`${intent}: no endpoint serves it`);
  for (const [intent, mapping] of Object.entries(config.intent_mapping ?? {})) {
    if (!(config.endpoints ?? []).some((e) => e.path === mapping.endpoint && e.intents.includes(intent))) problems.push(`${intent}: mapping points to the wrong endpoint`);
    if (!mapping.output?.[FIELDS[intent]]) problems.push(`${intent}: mapping lacks ${FIELDS[intent]}`);
  }
  return problems;
}

if (import.meta.main ?? process.argv[1] === new URL(import.meta.url).pathname) {
  const root = new URL("../miners/", import.meta.url);
  let bad = 0;
  for (const name of readdirSync(root)) {
    const config = yaml.load(readFileSync(new URL(`${name}/registration.yaml`, root), "utf8"));
    const problems = check(config, readFileSync(new URL(`${name}/index.js`, root), "utf8"), { ready: process.argv.includes("--ready") });
    bad += problems.length;
    console.log(problems.length ? `${name}: ${problems.join("; ")}` : `${name}: ok`);
  }
  process.exitCode = bad ? 1 : 0;
}
