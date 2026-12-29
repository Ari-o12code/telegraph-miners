// A wide spread of ways to ask each miner, written for this project. Run with: npm run live -- --wide
const num = (low, high) => (value) => typeof value === "number" && value >= low && value <= high;
const is = (wanted) => (value) => value === wanted;

const rate = (text, passes = num(0, 60)) => ["rates", "/v1/rate", { rate: text }, "rate_pct", passes];
const RATES = [
  "What is the current US bank prime loan rate?", "WSJ prime rate", "prime rate", "30-year fixed mortgage rate", "What's the average rate on a 30 year mortgage in the US right now?", "Freddie Mac 15-year fixed", "current mortgage rates",
  "SOFR", "What was SOFR yesterday?", "30-day average SOFR", "effective federal funds rate", "federal funds target range", "What is the Fed interest rate?", "the Fed's discount rate", "interest rate on reserve balances", "overnight reverse repo rate",
  "10-year Treasury yield", "10 year treasury note yield on Dec 15", "2-year Treasury constant maturity rate", "3-month T-bill rate", "3-month Treasury bill secondary market rate", "30-year TIPS yield",
  "average credit card interest rate", "What is the average APR on credit cards in the United States?", "60-month new car loan rate", "average auto loan rate", "24-month personal loan rate at commercial banks", "30-year jumbo mortgage rate", "FHA 30-year mortgage rate", "VA loan rate",
  "ECB deposit facility rate", "ECB main refinancing rate", "3-month Euribor", "euro short-term rate", "Bank of England base rate", "UK Bank Rate", "SONIA", "Bank of Canada overnight rate target", "Canada prime rate", "CORRA",
  "average interest rate on new home loans in Germany", "bank lending rate for house purchase in France", "lending interest rate in Brazil", "real interest rate in India in 2022", "deposit interest rate in Kenya",
  "average interest rate on Treasury bills", "average interest rate on US Treasury notes in June 2025", "average interest rate on total marketable debt", "prime rate in 2019", "average 30-year mortgage rate in 2023", "10-year Treasury yield last month", "SOFR on 2025-03-04", "fed funds rate in July 2023",
  "Moody's Baa corporate bond yield", "Moody's Aaa corporate yield",
].map((text) => rate(text));
const PINNED = [rate("fed funds rate in July 2023", num(5.0, 5.2)), rate("average 30-year mortgage rate in 2023", num(6.7, 6.9)), rate("prime rate in 2019", num(5.2, 5.4)), rate("prime rate and SOFR", num(3, 12)), rate("What did the Bank of Japan set its policy rate at?", num(-1, 5)), rate("Reserve Bank of Australia cash rate", num(1, 8)), rate("Nigeria monetary policy rate", num(5, 40)), rate("3-month LIBOR", (value) => value === undefined)];

const change = (text, verdict) => ["changes", "/v1/regression", { change: text }, "verdict", Array.isArray(verdict) ? (value) => verdict.includes(value) : is(verdict)];
const patch = (text, passed) => ["changes", "/v1/patch", { patch: text }, "passed", is(passed)];
const CHANGES = [
  change("Baseline run: 212 passed, 0 failed. After merging the cache refactor: 209 passed, 3 failed (test_ttl_expiry, test_evict_lru, test_warm_start). Is this a regression?", "fail"),
  change("Before: test_login pass, test_logout pass, test_export fail. After: test_login pass, test_logout pass, test_export fail. Did the patch introduce a regression?", "pass"),
  change("Main branch p95 latency was 120 ms over ten runs. With the new serializer it is 121 ms over ten runs and all 88 tests pass. Regression?", "pass"),
  change("Main branch p95 latency was 120 ms over ten runs. With the new serializer it is 340 ms over ten runs, tests all green. Is that a performance regression?", "fail"),
  change("The build on this branch fails with 4 failing tests. I don't have the results from before the change. Did my change cause a regression?", "inconclusive"),
  change("We changed parse_date() to return None in place of raising ValueError on bad input. Three callers catch ValueError to show a message to the user. Does the change break existing behaviour?", "fail"),
  change("The commit only renames a private helper and updates its two call sites. Unit tests: 340 passed before, 340 passed after. Any regression?", "pass"),
  change("Accuracy on the held-out set went from 0.914 to 0.862 after switching the tokenizer, same seed and data. Did the model regress?", "fail"),
  change("Previously 500 tests ran and all passed. Now 430 tests run and all pass. Nobody removed tests on purpose. Is there a regression?", ["fail", "inconclusive"]),
  change("CI log on HEAD: FAIL src/cart.test.ts > applies discount (expected 90, received 100). The same test passed on the previous commit.", "fail"),
  change("Did nodejs/undici@f7e9def7a4e70b2db8e5cc1b8c0d0ce544680f86 introduce a regression?", ["fail", "pass", "inconclusive"]),
  change("https://github.com/expressjs/express/pull/5555", ["fail", "pass", "inconclusive"]),
  patch("Pytest summary: 57 passed, 2 skipped in 8.31s, exit code 0. Does the patch pass?", true),
  patch("npm test exited with code 1. Tests: 3 failed, 117 passed, 120 total. Is the patch OK to merge?", false),
  patch("cargo build finished with error[E0382]: borrow of moved value: `cfg` in src/main.rs. Did the patch build?", false),
  patch("The lint, build and unit jobs are green, but the required e2e job was cancelled after 60 minutes. Has the patch passed CI?", false),
  patch("diff --git a/sum.py b/sum.py\n--- a/sum.py\n+++ b/sum.py\n@@ -1,3 +1,3 @@\n def total(xs):\n-    return sum(xs) - 1\n+    return sum(xs)\nGoal: total([1,2,3]) must return 6. Does this patch fix it?", true),
  patch("diff --git a/sum.py b/sum.py\n--- a/sum.py\n+++ b/sum.py\n@@ -1,3 +1,3 @@\n def total(xs):\n-    return sum(xs) - 1\n+    return sum(xs) + 1\nGoal: total([1,2,3]) must return 6. Does this patch fix it?", false),
  patch("nodejs/undici f7e9def7a4e70b2db8e5cc1b8c0d0ce544680f86", false),
  patch("Did the latest checks on https://github.com/nodejs/undici/commit/f7e9def7a4e70b2db8e5cc1b8c0d0ce544680f86 pass?", false),
  ["changes", "/v1/patch", { patch: "https://gitlab.com/gitlab-org/gitlab-runner/-/pipelines/3231970006" }, "conclusion", (value) => typeof value === "string"],
];
const review = (text, verdict, field = "verdict") => ["review", "/v1/review", { target: text }, field, Array.isArray(verdict) ? (value) => verdict.includes(value) : typeof verdict === "function" ? verdict : is(verdict)];
const some = (value) => ["Secure", "Needs changes", "Insecure"].includes(value);
const REVIEWS = [
  review("npm lodash 4.17.15", "Insecure"), review("django==2.2.0", "Insecure"), review("Is lodash 4.17.15 on npm safe?", "Insecure"), review("lodash 4.17.15", "Insecure"), review("log4j-core 2.14.1", "Insecure"), review("Does requests 2.19.0 have known vulnerabilities?", "Insecure"),
  review("pkg:npm/minimist@1.2.5", "Insecure"), review("Is the express package on npm secure?", some), review("Review this requirements.txt:\nflask==0.12\njinja2==2.10\nrequests==2.31.0", "Insecure"), review('package.json dependencies: "axios": "0.21.0", "minimist": "1.2.5"', "Insecure"),
  review("CVE-2021-44228", some), review("Is GHSA-jfh8-c2jp-5v3q serious for log4j-core 2.14.1?", "Insecure"),
  review('def get_user(uid):\n    cur.execute("SELECT * FROM users WHERE id = %s" % uid)\n    return cur.fetchone()', "Insecure"),
  review('def get_user(uid):\n    cur.execute("SELECT * FROM users WHERE id = %s", (uid,))\n    return cur.fetchone()', "Secure"),
  review('app.get("/file", (req, res) => res.sendFile("/srv/data/" + req.query.name));', "Insecure"),
  review("function withdraw(uint amount) public { require(balances[msg.sender] >= amount); (bool ok,) = msg.sender.call{value: amount}(\"\"); require(ok); balances[msg.sender] -= amount; }", "Insecure"),
  review("Nginx config: server { listen 80; location / { proxy_pass http://app; } autoindex on; }", ["Needs changes", "Insecure"]),
  review("Our API accepts JWTs and skips signature checks when alg is none. Is that safe?", "Insecure"),
  review("Passwords are hashed with bcrypt at cost 12, sessions use random 256-bit ids in HttpOnly Secure cookies, and login is rate limited. Any weakness?", ["Secure", "Needs changes"]),
  review("GitHub Actions workflow runs on pull_request_target, checks out the pull request head and runs npm install with the deploy token in the environment.", "Insecure"),
  review("0xdAC17F958D2ee523a2206206994597C13D831ec7", some), review("Review the contract 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 on Ethereum", some),
  review("https://github.com/expressjs/express", some), review("https://example.com", some), review("Check the security headers of https://github.com", some),
  review("S3 bucket policy: Principal *, Action s3:GetObject, s3:PutObject on arn:aws:s3:::customer-uploads/*", "Insecure"),
];

export const SPREAD = [...RATES, ...PINNED, ...CHANGES, ...REVIEWS];
