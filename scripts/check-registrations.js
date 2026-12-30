// Check each registration file against the published key lists and this repo's own routes.
import { readdirSync, readFileSync } from "node:fs";
import * as yaml from "js-yaml";

// Task names in Telegraph's on-chain registry. The registration form refuses any other.
const REGISTERED = new Set(JSON.parse(readFileSync(new URL("intents.json", import.meta.url), "utf8")));

const KEYS = {
  root: ["version", "kind", "slug", "protocol", "name", "description", "base_url", "auth", "endpoints", "semantics", "errors", "limitations", "intent_mapping",
    "input_schema", "output_schema", "on_chain", "rate_limit_per_sec", "cache_ttl_sec", "circuit_threshold", "circuit_cooldown_seconds"],
  endpoint: ["path", "external_path", "method", "description", "intents", "params", "endpoint_base_url", "content_type", "multipart_fields", "param_map"],
  param: ["name", "type", "intents", "description", "accepted_fields"],
  signal: ["confidence_field", "label_field", "reason_field"],
};
// The registration form refuses a miner without these, though its guide calls them optional.
const NEEDED = ["input_schema", "output_schema", "intent_mapping"];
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
  ROUTE_ETA_GENERAL: "duration",
  GAME_RESULT_GENERAL: "winner",
  SPORTS_SCORE_GENERAL: "status",
  FINANCIAL_DATA_GENERAL: "metrics",
  FRAUD_DETECTION_GENERAL: "verdict",
  SOCIAL_BOT_DETECTION_GENERAL: "bot_score",
  PLAGIARISM_DETECTION_GENERAL: "verdict",
  CONTENT_MODERATION_GENERAL: "verdict",
  EVENT_OUTCOME_RESOLUTION_GENERAL: "outcome",
  FARE_RULE_VERIFY_GENERAL: "refundable",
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
  CRYPTO_PRICE_USD: "price_usd",
  ASSET_RESERVE_ATTESTATION_GENERAL: "attested_reserve",
  WEATHER_CHECK_TEMPERATURE: "temperature_c",
  ACADEMIC_SEARCH_GENERAL: "paper_titles",
  SANCTIONS_SCREENING_MATCH_GENERAL: "matched",
  WEATHER_FORECAST_GENERAL: "temp_max_c",
  WEATHER_FORECAST_VERIFY_GENERAL: "temp_max_c",
  STORM_ALERT_GENERAL: "risk_score",
  TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL: "total_supply",
  STOCK_PRICE_US_EQUITY: "price_usd",
  B2B_IDENTITY_ENRICHMENT_GENERAL: "employee_count",
  SATELLITE_IMAGERY_ANALYSIS_GENERAL: "findings",
  STOCK_PRICE_ASX_EQUITY: "price_aud",
  TOKEN_HOLDER_COUNT_GENERAL: "holders_count",
  VULNERABILITY_TRIAGE_GENERAL: "cvss_base_score",
  CURRENCY_EXCHANGE_CONVERT: "converted_amount",
  URL_SCAN_VERDICT: "safe",
  TRANSACTION_RISK_GENERAL: "risk_score",
  ONCHAIN_METRIC_VERIFY_GENERAL: "balance_gwei",
  SERVER_UPTIME_MONITOR_GENERAL: "up",
  GRAMMAR_SPELL_CHECK_GENERAL: "corrected_text",
  QUESTION_ANSWERING_GENERAL: "short_answer",
  CHAT_COMPLETION_GENERAL: "reply",
  RESEARCH_QUERY_GENERAL: "brief",
  FACT_CHECK_GENERAL: "verdict",
  CODE_REVIEW_GENERAL: "verdict",
  PAYMENT_METHOD_VERIFY_GENERAL: "network",
  SLA_COMPLIANCE_GENERAL: "compliant",
  AIR_QUALITY_INDEX_GENERAL: "aqi",
  CRYPTO_TRANSFER_VERIFY_GENERAL: "verified",
  CROSS_CHAIN_STATE_VERIFY_GENERAL: "consistent",
  WASH_TRADING_DETECTION_GENERAL: "verdict",
  DELIVERY_WINDOW_VERIFY_GENERAL: "transit_days_max",
  CARRIER_SERVICEABILITY_GENERAL: "serviceable",
  RETURN_POLICY_VERIFY_GENERAL: "return_window_days",
  LANGUAGE_TRANSLATION_GENERAL: "translation",
  CONTENT_EXTRACTION_GENERAL: "brief",
  SENTIMENT_ANALYSIS_GENERAL: "sentiment",
  WEB_SEARCH_GENERAL: "results",
  DOCUMENT_AUTHENTICITY_GENERAL: "verdict",
  SMART_CONTRACT_AUDIT_GENERAL: "risk_level",
  KEYWORD_EXTRACTION_GENERAL: "keywords",
  NEWS_HEADLINES_GENERAL: "headlines",
  INVOICE_LEDGER_RECONCILE_GENERAL: "reconciled",
  PURCHASE_ORDER_VERIFY_GENERAL: "verified",
  SHIPMENT_DELAY_RISK_GENERAL: "risk_level",
  CUSTOMER_TICKET_RESOLUTION_GENERAL: "resolved",
  LLM_OUTPUT_EVALUATION_GENERAL: "score",
  REGULATORY_FILING_MONITOR_GENERAL: "filing_count",
  IP_GEOLOCATION_GENERAL: "country",
  API_HEALTH_CHECK_GENERAL: "healthy",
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
  for (const key of NEEDED) if (!config[key]) problems.push(`${key} is missing`);
  for (const key of ["input_schema", "output_schema"]) if (config[key] && (config[key].type !== "object" || !config[key].properties)) problems.push(`${key} must be an object with properties`);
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
      if (!REGISTERED.has(intent)) problems.push(`${intent} is not in Telegraph's registry`);
      if (!FIELDS[intent]) problems.push(`${endpoint.path}: ${intent} is not a known task`);
    }
    for (const param of endpoint.params?.query?.required ?? []) {
      only(param, KEYS.param, `${endpoint.path} ${param.name}`);
      if (!new RegExp(`\\b${param.name}: \\{ required: true`).test(source)) problems.push(`${endpoint.path}: ${param.name} is not a required parameter in the code`);
    }
    for (const param of endpoint.params?.query?.optional ?? []) {
      only(param, KEYS.param, `${endpoint.path} ${param.name}`);
      const whole = param.name === "question" && /\breads: "/.test(source);
      if (!whole && !new RegExp(`\\b${param.name}: \\{(?! required: true)`).test(source)) problems.push(`${endpoint.path}: ${param.name} is not an optional parameter in the code`);
    }
  }
  for (const intent of supported) if (!declared.has(intent)) problems.push(`${intent}: no endpoint serves it`);
  for (const intent of supported) if (config.intent_mapping && !config.intent_mapping[intent]) problems.push(`${intent}: no mapping`);
  for (const [intent, mapping] of Object.entries(config.intent_mapping ?? {})) {
    const query = (config.endpoints ?? []).find((e) => e.path === mapping.endpoint)?.params?.query ?? {};
    const names = [...(query.required ?? []), ...(query.optional ?? [])].map(({ name }) => name);
    for (const { name } of query.required ?? []) if (!mapping.input?.[name]) problems.push(`${intent}: mapping does not fill ${name}`);
    for (const name of Object.keys(mapping.input ?? {})) if (!names.includes(name) || !config.input_schema?.properties?.[name]) problems.push(`${intent}: ${name} is not declared`);
    for (const { path } of Object.values(mapping.output ?? {})) if (!config.output_schema?.properties?.[path]) problems.push(`${intent}: ${path} is not in output_schema`);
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
