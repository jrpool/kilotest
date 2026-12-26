# Service

This document describes one deployment of Kilotest as a web service.

## Host

The host of the service is a [Vultr](https://www.vultr.com) Cloud Compute High Frequency virtual machine named `jpdev` with the IPV4 address 149.28.208.106. The host has 1 vCPU, 2GB of RAM, and 64GB NVMe of storage.

The server operating system is Ubuntu LTS 22.04.

The server has a `sudo`-capable non-root user named `linuxuser`, which is the owner of the project directory and files.

Connection to the host is made with `ssh linuxuser@kilotest.com`. Periodically the server requires password authentication in addition to public key authentication. The password is available in the server details on the Vultr web console, after the administrator logs in via GitHub.

## Applications

Kilotest is installed at `/opt/jpdev/kilotest` on the server.

Any other application `xyz` can be installed at `/opt/jpdev/xyz` on the server. (Previously, the QAI tutorial application was deployed as a separate service at `/opt/jpdev/qai`; it has been integrated into Kilotest itself and no longer runs as a separate process, though the documentation structure remains generic to accommodate future independent applications should they be needed.)

## Process management

### Process manager

Kilotest is managed with [PM2](https://pm2.keymetrics.io) on the server (not on the local development host). The PM2 configuration is specified in the repository as `pm2.config.cjs` (CommonJS is required because PM2 loads configuration files with `require()`, which cannot load ES modules):

```javascript
module.exports = {
  apps: [
    {
      name: 'kilotest',
      // index.ts cannot be the PM2 script: its autostart guard (import.meta.main) is
      // false inside PM2's process container, so the server would never start.
      script: 'serve.ts',
      // PM2 maps the .ts extension to the bun interpreter, so node must be specified explicitly.
      interpreter: 'node',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      time: true,
      env: {
        NODE_ENV: 'production',
        BASE_PATH: '/',
        DEMO_SSE_DELAY_MS: '100'
      }
    }
  ]
};
```

When the PM2 configuration or environment is changed, restart PM2 with:

```text
pm2 restart kilotest --time --update-env
pm2 save
```

If the `script` entry point itself has changed, `pm2 restart` reuses the stored path and cannot pick up the new one; delete and recreate the process instead:

```text
pm2 delete kilotest
pm2 start pm2.config.cjs
pm2 save
```

### PM2 log rotation

PM2's own log management is [documented by PM2](https://pm2.keymetrics.io/docs/usage/log-management/), but PM2 does not rotate its logs by default. Since the general request log (see “Request logging” above) writes one line per request rather than only for rejections, log volume is meaningfully higher than before that addition, so explicit rotation is configured via the [`pm2-logrotate`](https://github.com/keymetrics/pm2-logrotate) module:

```text
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 20M
pm2 set pm2-logrotate:retain 14
pm2 set pm2-logrotate:compress true
```

This rotates `~/.pm2/logs/kilotest-out-0.log` (and the error log) once it reaches 20MB, keeps 14 rotated files, and compresses rotated files with gzip.

### Process tuning

The server configuration has been tuned for improved performance. The file edited for this purpose is `/etc/default/zramswap`:

```properties
# Compression algorithm selection
# speed: lz4 > zstd > lzo
# compression: zstd > lzo > lz4
# This is not inclusive of all that is available in latest kernels
# See /sys/block/zram0/comp_algorithm (when zram module is loaded) to see
# what is currently set and available for your kernel[1]
# [1]  https://github.com/torvalds/linux/blob/master/Documentation/blockdev/zram.txt#L86
ALGO=zstd

# Specifies the amount of RAM that should be used for zram
# based on a percentage the total amount of available memory
# This takes precedence and overrides SIZE below
PERCENT=75

# Specifies a static amount of RAM that should be used for
# the ZRAM devices, this is in MiB
#SIZE=256

# Specifies the priority for the swap devices. See swapon(2)
# for more details. Higher number = higher priority
# This should probably be higher than hdd/ssd swaps.
#PRIORITY=100
```

This enables `zram` and decreases the amount of disk swapping.

## Keepalive

The SSH configuration on the local client is customized so that connections will be kept alive longer than the default. This customization is performed in the `~/.ssh/config` file:

```ssh-config
Host kilotest.com 149.28.208.106
  HostName 149.28.208.106
  User linuxuser
  IdentityFile ~/.ssh/id_ed25519
  IdentitiesOnly yes
  ServerAliveInterval 60
  ServerAliveCountMax 3
  TCPKeepAlive yes
```

The corresponding server file `/etc/ssh/sshd_config` needs no customization.

## Internet domain

The domain name `kilotest.com` is registered with [Porkbun](https://porkbun.com) for use by this application.

## DNS Configuration

### kilotest.com

The DNS records for `kilotest.com` are configured as follows. In each case, `TTL` is set to 3600 (1 hour). (The Porkbun interface uses `kilotest.com` as a name where some others use `@`.)

1. **A**
   - **Host**: kilotest.com
   - **Answer**: 149.28.208.106

2. **AAAA** (if IPv6 is used)
   - **Host**: @
   - **Answer**: IPv6 address

3. **CNAME**
   - **Host**: www
   - **Answer**: kilotest.com

4. **MX** (for email forwarding)
   - **Host**: kilotest.com
   - **Answer**: fwd1.porkbun.com or fwd2.porkbun.com
   - **Priority**: 10 or 20, respectively

5. **TXT** (domain validation)
   - **Host**: _acme-challenge.kilotest.com
   - **Answers**: validation tokens provided by Porkbun ACME client

6. **TXT** (SPF for Porkbun-handled mail)
   - **Host**: kilotest.com
   - **Answer**: `v=spf1 include:_spf.porkbun.com ~all`

7. **MX and TXT** (Resend MAIL FROM domain; provides SPF alignment for Resend mail)
   - **Host**: send.kilotest.com
   - **Answers**: MX `feedback-smtp.us-east-1.amazonses.com` (priority 10); TXT `v=spf1 include:amazonses.com ~all`

8. **TXT** (Resend DKIM public key)
   - **Host**: resend._domainkey.kilotest.com
   - **Answer**: an RSA public key in `p=...` form, issued by Resend

9. **TXT** (DMARC policy)
   - **Host**: _dmarc.kilotest.com
   - **Answer**: `v=DMARC1; p=none;`

10. **TXT** (site verification)
    - **Host**: kilotest.com
    - **Answers**: `google-site-verification=...` and `smithery-verification=...` tokens issued by Google and Smithery

The DNS configuration as CSV:

```csv
DOMAIN,HOST,TYPE,ANSWER,TTL,PRIO
kilotest.com,kilotest.com,A,149.28.208.106,3600,0
kilotest.com,www.kilotest.com,CNAME,kilotest.com,3600,0
kilotest.com,kilotest.com,MX,fwd1.porkbun.com,3600,10
kilotest.com,kilotest.com,MX,fwd2.porkbun.com,3600,20
kilotest.com,send.kilotest.com,MX,feedback-smtp.us-east-1.amazonses.com,3600,10
kilotest.com,kilotest.com,TXT,"v=spf1 include:_spf.porkbun.com ~all",3600,0
kilotest.com,send.kilotest.com,TXT,"v=spf1 include:amazonses.com ~all",3600,0
kilotest.com,resend._domainkey.kilotest.com,TXT,"p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDWjPkYLQ+xYcmMRODdXoXl7QTXK5TkhNQXjl5HcPvk1D5A5eqtjuw17lgZOQy1wiUq8BGId+Iq3BWO32kYTJo+lWMQJ8/Me4M0xQ0qaYPmtTJ9cQ8oyrFUuheu7T0MqTYEwYRbHwE74WkQSQTHnCx0Uy98pcXqOaucA3n1v3YkjQIDAQAB",3600,0
kilotest.com,_dmarc.kilotest.com,TXT,"v=DMARC1; p=none;",3600,0
kilotest.com,kilotest.com,TXT,google-site-verification=EnNe2chUyUaV645ENd3c6pHs1PZ_Zb3u5516HSirvrA,3600,0
kilotest.com,kilotest.com,TXT,smithery-verification=6a3a2327c26bc478be748041f340e14fa50c4386eea3b2692eeffda703b8b3f9,3600,0
kilotest.com,_acme-challenge.kilotest.com,TXT,GIzAHOFW416fHp7cuTkg4gvJDsyuPZvsPlSsnyViFLQ,3600,0
kilotest.com,_acme-challenge.kilotest.com,TXT,qQdIIiUSC76PvYuku-AxPsRPY-fJV7T7i3b8fimlFjU,3600,0
```

### Kilotest service

Reliance on the default Vultr DNS resolvers has caused erratic failures. Therefore, the service has been configured to use specific DNS resolvers.

These commands disabled `cloud-init` network management:

```bash
sudo mkdir -p /etc/cloud/cloud.cfg.d
printf "network: {config: disabled}\n" | sudo tee /etc/cloud/cloud.cfg.d/99-disable-network-config.cfg
```

The following `/etc/netplan/01-dns.yaml` file with `root` as owner and group was created and given permissions 600. It custom-configures network management and specifies the DNS resolvers of APNIC Research and Development and Google LLC.

```yaml
network:
  version: 2
  ethernets:
    enp1s0:
      dhcp4: true
      dhcp6: true
      nameservers:
        addresses:
          - 1.1.1.1
          - 8.8.8.8
          - 2606:4700:4700::1111
          - 2001:4860:4860::8888
```

These commands applied and verified the configuration:

```bash
sudo netplan generate
sudo netplan apply
resolvectl status
dig +short A example.com
curl -sv https://example.com/ -o /dev/null
```

## Request management

Requests to `https://kilotest.com` are received on port 443 and processed by [Caddy](https://caddyserver.com/), which forwards them via HTTP to the application at `localhost:3000`. Caddy manages, provisions, and renews a TLS certificate via Let’s Encrypt. Any request to `http://kilotest.com` is received on port 80, and Caddy redirects it to an `https` request. Caddy forwards `https` requests to the [local server](http://localhost:3000), where it is processed by the Kilotest service.

The Caddy configuration is maintained and tracked in `/etc/caddy/Caddyfile`. Leading 2 spaces below represent 1 Tab character. Requests are forwarded to Kilotest on port 3000, which handles all paths including tutorial content and backward-compatibility redirects.

```caddyfile
# Configuration of the Caddy web server.
# Docs: https://caddyserver.com/docs/caddyfile.

kilotest.com {
  # Log every request in structured JSON, rotated so it cannot grow unbounded. See
  # "Request logging" below for why this exists alongside Kilotest's own request log.
  log {
    output file /var/log/caddy/kilotest-access.log {
      roll_size 50mb
      roll_keep 10
      roll_keep_for 720h
    }
    format json
  }
  # Enable Zstandard and Gzip compression of responses.
  encode zstd gzip
  # Specify the only paths of forwardable requests.
  @allowedGET {
    method GET
    path /mcp / /index.html /.well-known/* /robots.txt /openapi.yaml /openapi.json /swagger.yaml /swagger.json /api-docs /llms.txt /llms-full.txt /capability.md *.html* /fullReport.json/* /api/* /tutorialWeb/images/* /tutorialAI/images/* /blog/posts/*/images/* /media/* /favicon.* /logo.png /style.css /sitemap.xml
  }
  # UptimeRobot's uptime check is the only known HEAD caller, and it targets only the site
  # root (see "Health monitoring" below), so HEAD is forwarded only for that path, not the
  # full GET allowlist above. index.ts's HEAD branch matches this same scope.
  @allowedHEAD {
    method HEAD
    path / /index.html
  }
  @allowedPOST {
    method POST
    path /mcp /requestRetest.html/* /requestNewTest.html /requestAction.html /reannotate.html /renewWCAG.html /abandonShardForm.html /ai0BalanceForm.html /deleteNotesForm.html /expungeReportsForm.html /hideReportForm.html /metrics.html /pruneReportsForm.html /reregisterForm.html /retestShardForm.html /rewindReportsForm.html /showHiddenReportsForm.html /unhideReportForm.html /api/* /tutorialWebComment.html /tutorialAIComment.html /worker/job /worker/report
  }
  # Respond to OPTIONS requests.
  @allowedOPTIONS method OPTIONS
  # Reject requests from hosting ranges known to originate bulk scraping of the
  # report pages (see "The link gate" below). handle blocks are mutually
  # exclusive and evaluated in order, so this handle must precede the
  # forwarding handles.
  @bulkScrapers client_ip 23.230.0.0/16 47.74.0.0/15 47.76.0.0/14 47.80.0.0/13 116.204.0.0/18 142.86.0.0/17
  handle @bulkScrapers {
    respond 403
  }
  handle @allowedOPTIONS {
    header {
      Access-Control-Allow-Origin *
      Access-Control-Allow-Methods GET,HEAD,POST,OPTIONS
      Access-Control-Allow-Headers Content-Type,Authorization
    }
    respond 204
  }
  # Forward any other GET, HEAD, or POST request, if allowed, to port 3000.
  handle @allowedGET {
    reverse_proxy localhost:3000 {
      # Improve SSE latency.
      flush_interval -1
    }
  }
  handle @allowedHEAD {
    reverse_proxy localhost:3000 {
      # Improve SSE latency.
      flush_interval -1
    }
  }
  handle @allowedPOST {
    reverse_proxy localhost:3000 {
      # Improve SSE latency.
      flush_interval -1
    }
  }
  # Return not-found for any other request.
  handle {
    respond 404
  }
}
```

This configuration can be futher tightened if experience warrants.

The `flush_interval` setting prevents granular reporting by Testaro workers from being buffered, so the updates reach the browser without delay.

### The link gate

Serving a `listDiagnoses` page or a `fullReport.json` download requires reading a report averaging about 0.8 MB, and in December 2026 a bulk scraper began fetching diagnoses URLs (of which about 400,000 exist) at up to 215,000 requests per day, replaying links it had stored rather than navigating to them. Because the crawler rotates residential-proxy addresses and browser-faithful headers, ordinary defenses cannot distinguish it from a user, so Kilotest requires proof of navigation instead (see [ADR 017](decisions/017-link-gate.md) for the evidence and the rejected alternatives).

Every link that a page emits to a gated resource ends with a `<time>-<signature>` segment: the time the page was built, signed with HMAC-SHA256 over the resource identifier, time, and requesting address (full IPv4 address, or the 64-bit IPv6 prefix), under a key derived from `AUTH_CODE`. The gated resources are `listDiagnoses` pages (linked by `listViolators` pages) and `fullReport.json` downloads (linked by all three drill-down pages). A request whose tail is a well-formed URL for one of them is served only when its final segment is a fresh (less than 2 hours old), valid signature for the resource and the requesting address, or when its user agent is an exempt user-driven agent (`Claude-User`, `ChatGPT-User`, `Perplexity-User`). Otherwise the request is refused without reading the report, with a 403 response (`Cache-Control: no-store`, `X-Robots-Tag: noindex`) linking to the matching `listViolators` or `listIssues` page, which issues a fresh signed link for that address. A copied or stale link therefore degrades to one extra click rather than failing outright. The three drill-down pages are sent `Cache-Control: private`, since their links are signed per client.

Machine clients keep an ungated route to report content: `/api/getReport/{reportID}` returns the full report JSON and requires no signature, so agents and integrations should use it rather than `fullReport.json`.

In the request log this shows up as 403 responses for `listDiagnoses.html` and `fullReport.json` paths; those lines are the gate's marker, and no separate logging exists for refusals. A rise in 403 responses with a matching fall in 200 responses on those paths confirms the gate is working. If an adversary adapts by fetching each linking page within 2 hours and from a stable address, or pivots to the API paths, the pass rate rises; the measured pass rate before deployment was 1 in 192,817 requests.

Two related responses changed at the same time: requests for a report that no longer exists (on `listIssues`, `listViolators`, `listDiagnoses`, and `fullReport.json`) are answered 410 Gone, as are requests for the retired page names `diagnoses` and `reportIssue`.

The Caddyfile above also rejects the hosting-network ranges that the observed scraper used, complementing the gate (residential-proxy addresses are unaffected by the range block and are stopped only by the gate). The `@bulkScrapers` matcher names the ranges observed at analysis time — EGIHosting `23.230.0.0/16`, Alibaba `47.74.0.0/15`, `47.76.0.0/14`, and `47.80.0.0/13`, Huawei `116.204.0.0/18`, and Tencent `142.86.0.0/17` — and its `handle` block, placed before the forwarding handles because `handle` blocks are mutually exclusive and evaluated in order, answers their requests 403 at the proxy. This drops about a quarter of the observed traffic before it reaches Kilotest. If the documented Caddyfile and the deployed `/etc/caddy/Caddyfile` diverge, update the deployed file to match and reload Caddy.

### Request logging

Two independent request logs exist, added as part of the abuse evaluation in [GitHub issue #3](https://github.com/jrpool/kilotest/issues/3), so that suspicious traffic can be recognized after the fact rather than only the narrower set of cases that already trigger a rejection:

- **Application-level, general request log** (`index.ts`): every request Kilotest itself receives, whether it succeeds or is rejected, is logged as one single-line JSON record via `console.log` (captured by PM2 like all of Kilotest's other console output), with the fields `type: 'request'`, `time`, `ip`, `method`, `path` (no query string, so a parameter such as `authCode` is never written to a log file), `status`, and `userAgent`. This is separate from, and does not replace, `getAbuseError`'s existing multi-line dump, which remains a rarer, human-read-in-the-moment record logged only for rejected requests. Smoke-test-tagged requests (`x-kilotest-smoke`) are excluded from this log, exactly as they are already excluded from usage metrics; the maintainer's own manual testing is deliberately *not* excluded (unlike usage metrics), since abuse visibility should see all real traffic.
- **Caddy access log**: enabled at the reverse-proxy layer for connection- and pre-dispatch-level visibility the application itself never sees (for example, requests to paths outside Kilotest's own allowlist, which Caddy rejects before ever forwarding them). See the `log` directive in the Caddyfile above.

Both logs are rotated; see “PM2 log rotation” above for the application log and the `log` directive’s own `roll_size`/`roll_keep` options for the Caddy log.

## Version management

When the Kilotest web, API, or MCP interface is revised in a feature branch:

1. Update the version in `package.json`
1. Update any changes in the API in `lhm.plugin.json`
1. Run the `generate` script
1. Execute the command `npx @lobehub/market-cli plugin update --dir .`
1. Commit and push the changes to the feature branch
1. Create a pull request to merge the feature branch into `main`
1. Once the checks succeed, squash and merge the branch into `main`
1. Execute `npm publish`

When a new version of the `kilotest` package has been published, update the service as follows:

1. Connect to the server: `ssh linuxuser@kilotest.com`
1. Navigate to the package root: `cd /opt/jpdev/kilotest`
1. Discard any locally altered lockfile: `git stash`
1. Delete the record of that discard: `git stash drop`
1. Fetch and merge the new version: `git pull`
1. Update the dependencies: `npm update`
1. Restart the service: `pm2 restart kilotest`

## Branch protection

The `main` branch on GitHub is protected to prevent direct pushes and to require a passing smoke test before any pull request can merge. The settings are configured in the GitHub repository as a ruleset under Settings > Branches > Branch protection rules.

The required settings are:

1. Require a pull request before merging.
1. Require status checks to pass before merging.
1. Add "Smoke Test" as a required status check.
1. Require branches to be up to date before merging.
1. Do not allow bypassing the above settings.

A copy of the ruleset is located at `docs/Smoke Test.json`.

The smoke-test check is defined in `.github/workflows/smoke-test.yml` and runs `smokeTest.js`, which sends HTTPS requests to all valid GET and POST paths on the deployed server and verifies that Caddy forwards each one to Kilotest rather than returning a bare 404.

When a pull request adds a new route to `index.js`, the Caddyfile at `/etc/caddy/Caddyfile` on the server must be updated to forward the new path before the pull request can merge. The workflow to follow is:

1. Add the new route to the authorized-path list of its interface (`web/routePaths.ts`, `api/routePaths.ts`, or `worker/routePaths.ts`, or the unmarked list in `routeAuth.ts`) and to the dispatch chain of the corresponding module (`web/index.ts`, `api/index.ts`, `worker/index.ts`, or `index.ts`).
1. Update the Caddyfile (`/etc/caddy/Caddyfile`) on the server to forward the new path, then reload Caddy so the change takes effect: `sudo systemctl reload caddy` (a reload, not a restart, so in-flight connections are not dropped).
1. Open or update the pull request.
1. The smoke test workflow runs and verifies that all paths, including the new one, are forwarded by Caddy.
1. If the Caddyfile was not updated, the smoke test reports a bare 404 for the new path, the required status check fails, and the pull request cannot merge.

## Smoke testing

A periodic GitHub Actions workflow runs smoke tests daily against the deployed service. This workflow is defined in `.github/workflows/periodic-smoke-tests.yml` and runs on a daily schedule at 14:14 UTC. It can also be triggered manually from the GitHub Actions interface.

The periodic smoke tests validate that the deployed Kilotest service is functioning correctly end-to-end, independent of code deployments. Code and infrastructure are deployed together, and this periodic check validates them independently. If a deployment introduces a regression—for example, a missing Caddyfile update or a broken route—the periodic tests will detect it within 24 hours.

The workflow checks all valid GET and POST paths by running `smokeTest.ts` against the deployed service at `kilotest.com`, verifying that Caddy forwards each path to Kilotest rather than returning a bare 404.

## Health monitoring

The deployment is monitored for external health and availability using [UptimeRobot](https://dashboard.uptimerobot.com/). The monitoring target is the site root `/`. UptimeRobot checks this target hourly with a `HEAD` request and sends an email alert to the maintainer in either of two cases:

- The response status code is 502 (Bad Gateway). This typically indicates that Caddy cannot reach the Kilotest application on `localhost:3000`, suggesting the application process has crashed or become unresponsive.
- The request times out (connection timeout). This suggests a network issue, a host down, or a severely degraded application.

UptimeRobot also sends a recovery message when the service recovers and a subsequent check succeeds after a prior failure.

This monitoring service requires both `Caddyfile` and Kilotest itself to permit `HEAD` requests, not only `GET` requests, to the root path: `Caddyfile`’s `@allowedHEAD` matcher forwards such a request to port 3000, and `index.ts`’s own dedicated `HEAD` branch in `handleRequest` answers it. Before that branch existed, Kilotest treated `HEAD` as an invalid method for every path (its dispatch recognized only `GET` and `POST`), so UptimeRobot’s hourly check received a `400` response and reported the service as down even while it was actually up.

## Alerting

Kilotest sends email alerts to the maintainer when certain events occur during normal operation. This section describes when and how those alerts are configured and sent.

### When alerts are sent

Alerts are sent to the maintainer in the following conditions:

1. **Tutorial comment received**: When a user submits a comment on either the web tutorial page (`/tutorialWeb.html`) or the AI agent tutorial page (`/tutorialAI.html`), an alert is sent with subject `"New web tutorial comment received"` or `"New AI tutorial comment received"`.

2. **Annotations become obsolete**: The `/listTopIssues.html` page displays no individual report; it aggregates violation counts, across all stored reports (one per tested page, its latest only), into a single cross-report summary of the most frequently reported issues. To build that summary, Kilotest reads the `issueID` field that it previously wrote onto each violating standard instance during annotation, and looks that `issueID` up as a key in the current `testaro-issues` package's issue definitions. The alert fires only if that key is entirely absent, i.e., the issue that this violation was previously classified under has since been removed (or renamed to a different key) in `testaro-issues`. It does not fire, and this check cannot detect, a rule being *reclassified* to a different, still-existing issue; that broader discrepancy (any stored `issueID` that no longer matches what `testaro-issues` currently assigns the rule, whether because the issue vanished or because the rule was moved to a different issue) is instead surfaced separately, without an alert, on the `/reannotateForm.html` page, which lists both such "reclassified" rules and rules that remain wholly unclassified. Each violating instance is checked independently, so a single stored report can trigger this alert once per distinct missing issue ID it contains, and the alert body names one such issue ID at a time. Despite naming a specific issue, the alert does not point at a way to reannotate just that issue: Kilotest's only reannotation mechanism, reached via `/reannotateForm.html` and submitted at `/reannotate.html`, always re-annotates every standard instance of every currently stored report in one bulk operation (see `web/reannotate/index.ts`); there is no per-issue or per-report reannotation. The named issue ID is diagnostic detail only, telling the maintainer why reannotation is needed, not a parameter to a targeted fix.

3. **Unclassified rules violated**: When a Testaro report is received and annotated, Kilotest attempts to classify every rule violation by looking up each rule in the `testaro-issues` package, which Kilotest depends on (`testaro-issues` in `package.json`) but does not itself define. If a rule has no classification in the currently installed `testaro-issues` package (i.e., the rule has never been assigned to any issue), that rule is added to an `issuelessRules` list in the report, and an alert is sent with subject `"Kilotest: unclassified rules violated"`, listing which rules in which rule engines lack classifications. Because Kilotest can only look up classifications that `testaro-issues` already provides, it has no means to give such a violation an issue ID until `testaro-issues` is updated to supply one; the remedy is two-fold and cannot be done in Kilotest alone: first update `testaro-issues` to add the missing rule-to-issue mapping, then, once Kilotest's dependency on `testaro-issues` is updated to that new version, reannotate the stored reports (`/reannotateForm.html`, see item 2 above) so their violating instances of that rule are written with the new issue ID. The two packages currently share a maintainer, so coordinating the two steps is not an external obstacle, but both steps remain necessary.

4. **Unusable report received**: When a Testaro worker submits a report that does not conform to the schema in `reportSchema.ts` of the parts of a report that Kilotest reads (e.g., malformed data), the report is saved for diagnosis in `db/unusableReports`, the job is reclassified as failed at once (since a schema deviation is structural rather than a browser-specific failure), and an alert is sent with subject `"Kilotest: unusable report received"`, indicating which job produced the report, which worker submitted it, and how the report deviates from the schema. When a worker submits a report of an aborted job, which has no test results and, if saved, would be indistinguishable from a report of a page with no violations, the report is saved for diagnosis in `db/unusableReports`, the job is reclassified as failed at once (since Testaro aborts a job only after its own retries under every browser type, or when the job is invalid), and an alert is sent with subject `"Kilotest: aborted job failed"`, including the job, the page, the worker, and Testaro’s abort message. When a worker that has a claimed but unreported job requests another job, the claimed job is likewise reclassified as failed and an alert is sent with subject `"Kilotest: abandoned job failed"`, including the job, the page, and the worker; a job is not requeued automatically on failure, since a failure that produced no report gives Kilotest no evidence about its cause. The same applies to each shard of a sharded job: an unusable report shard is saved in `db/unusableReports` and its job shard is reclassified as failed. A manager can then retest the failed shards, or the whole job, with `/retestShardForm.html`, or abandon the job's report shards that await merger, with `/abandonShardForm.html`.

5. **Requested full report unavailable**: When a user requests a full report via the API but the report cannot be retrieved (e.g., the report file is missing from disk), an alert is sent with subject `"Kilotest: requested full report unavailable"`, including details on which report was requested and why it could not be retrieved.

6. **Request for a test or retest received**: When a request to test or retest a page is accepted, an alert is sent, whichever interface it came through: the web UI (`/requestNewTest.html` or `/requestRetest.html`), the API (the `requestNewTest` or `requestRetest` operation), or the MCP server (the `requestNewTest` or `requestRetest` tool). The subject and the first line of the body name that interface as `web`, `API`, or `MCP`. If the request is added to the requests awaiting approval, the subject is `"Kilotest: [interface] request for a new test awaits approval"` or `"Kilotest: [interface] request for a retest awaits approval"`, followed by `" (referred from immediate review)"` if immediate review was requested but the request has any referral reason (see “Referral limits” below), and the alert includes the site and page names, the URL, the stated reason, the referral reasons, if any, and the number of requests now awaiting approval. If instead the request passes immediate review, so that a job is created at once (possible only through the API and the MCP server, since the web UI always requests management review), the subject is `"Kilotest: [interface] request for a new test approved immediately"` or `"Kilotest: [interface] request for a retest approved immediately"`, and the alert includes the site and page names, the URL, the stated reason, and the report identifier. All paths use `submitTestRequest` in `testRequests.ts`, which sends both alerts. A refused request triggers no alert, except that the first refusal caused only by the requests awaiting approval being full (and the first such refusal again each time they cease to be full and fill up again) sends an alert with subject `"Kilotest: requests awaiting approval are full"` followed by the count and the limit, and includes the interface, the site and page names, and the URL; further refusals while the queue remains full send no alert. In particular, a request is a duplicate, and no alert is sent for it, if a request awaiting approval in `db/jobs/testRequests.json` has the same URL, the same target (site and page, or page for a retest), and the same reason. When the maintainer approves a request on `/enqueueForm.html`, all requests awaiting approval for its URL are removed, so a later identical request alerts again.

7. **MCP feature request received**: When a user submits a feature request via the MCP server's `requestFeature` tool, an alert is sent with subject `"MCP feature request received"`, including the text of the feature request, and the request is also appended to `db/featureRequests.json`, the same way tutorial comments are appended to their own files (see item 1), so that a manager can review or delete it later via `/deleteNotesForm.html`.

8. **Diagnosis disagreement received**: When a user questions a diagnosis via the API’s or MCP server’s `questionDiagnosis` operation, an alert is sent with subject `"Kilotest: diagnosis disagreement received"`, including the reason, the disputed diagnosis (rule engine, rule, issue, element, and report), and the disagreement is also appended to `db/disagreements.json`, so that a manager can review it and, when warranted, propose a correction to the `testaro-issues` classification (see item 3 for how such corrections take effect).

9. **WAVE balance low**: When Kilotest detects that the account balance for the WAVE API service (used for accessibility testing) has fallen below a threshold, an alert is sent with subject `"Kilotest: WAVE balance low"`, indicating the number of credits remaining.

10. **AI service balance low**: When Kilotest detects that the account balance for an AI service account (such as Anthropic) has fallen below a threshold, an alert is sent with subject `"Kilotest: AI service [N] balance low"`, indicating the approximate remaining balance in dollars and the estimated cost per job.

11. **Prevented test acts received**: When a Testaro worker submits a usable report whose `jobData.preventions` records that one or more rule engines were prevented from testing (each prevented engine corresponding to a prevented test act), the report is recorded as usual, and an alert is sent with subject `"Kilotest: report with prevented test acts received"`, indicating which job and page produced the report, which worker submitted it, and each prevented rule engine with its stated reason. This alert is informational rather than a rejection: a prevention means the page was only partially tested and can reflect a correctable failure (e.g., edge protection blocking the engine, or an engine outage) rather than a property of the page. Preventions of the tests of individual rules within an act that otherwise ran (recorded in the act’s `rulePreventions`, not in `jobData.preventions`) do not trigger this alert.

12. **Unusable merged report**: When the reports of all the shards of a sharded job (see [ADR 016](decisions/016-sharding.md)) have been received and are usable but the report merged from them is not, the merged report is saved for diagnosis in `db/unusableReports` under the job's ID, the report shards are deleted, and an alert is sent with subject `"Kilotest: unusable merged report"`, indicating the job, the page, the saved file, and how the merged report deviates from the schema.

13. **Testaro worker silent**: When a Testaro worker named in `TESTARO_WORKERS` has requested no job for more than 10 minutes, an alert is sent with subject `"Kilotest: Testaro worker silent"`, naming the worker and the time of its latest job request. Such a worker may have stopped operating or connecting to Kilotest, possibly while performing a job, which would leave that job claimed, or a sharded job awaiting the report of a shard, until the worker requests a job again (see [ADR 016](decisions/016-sharding.md)). After this alert, no further alert about the same worker is sent until it has again requested a job. Kilotest checks for silent workers every minute, so the alert can arrive up to a minute after the 10 minutes elapse. The times of job requests are kept in memory only, so after a restart the silence of a worker is measured from the restart, and a worker that was silent before the restart is alerted about again if it remains silent for 10 minutes after the restart. A worker in `TESTARO_WORKERS` without a `name` is not monitored, since it cannot be authenticated.

### Alert configuration

Alerts are sent via the `sendAlert()` function in [alerts.ts](../alerts.ts), which requires five environment variables to be configured:

1. **`MANAGER_EMAIL`**: The email address to which alerts should be sent. This is typically the maintainer's email address.
2. **`ALERT_API_HOST`**: The hostname of the email delivery service. For Kilotest, this is configured to use [Resend](https://resend.com/), a transactional email service.
3. **`ALERT_API_PATH`**: The API endpoint path on the email delivery service. For Resend, this is typically `/emails` or similar, depending on the API version.
4. **`ALERT_API_KEY`**: An API key issued by the email delivery service for authentication. For Resend, this is the API key generated in the Resend dashboard.
5. **`ALERT_FROM`**: The sender email address for outgoing alerts. This must be a verified sender address on the email delivery service.

If any of these five variables is missing or empty at alert time, the alert is not sent. Instead, a warning message is logged to the console, and the application continues normal operation. The warning includes the alert subject and body so the maintainer can manually review what would have been sent.

### Inbox size limits

Five submission types (test requests and retest requests together, web tutorial comments, AI tutorial comments, MCP feature requests, and diagnosis disagreements) are each held in a pending "inbox" (`db/jobs/testRequests.json`, `db/comments/tutorialWeb.json`, `db/comments/tutorialAI.json`, `db/featureRequests.json`, and `db/disagreements.json` respectively) awaiting manual review by the maintainer. Each inbox has a maximum size; once reached, a new, distinct submission is rejected (with a message suggesting the requester instead post to the [GitHub issues page](https://github.com/jrpool/kilotest/issues) or email `info@kilotest.com`) rather than added, so neither the inbox file nor the manager alert emails it generates can grow without bound (see GitHub issue #3, abuse type 3, repeated/automated submissions). This is modeled on a full mailbox rejecting new mail, rather than on a submission rate limit: it is the backlog size itself, not how quickly it grows, that costs the maintainer review time and risks unbounded storage. Every alert sent for an accepted submission reports the resulting inbox count against its cap, so a maintainer returning after an absence can immediately see how close an inbox is to full.

Each cap defaults to 20 and can be set independently via an environment variable:

1. **`TEST_REQUEST_QUEUE_MAX`**: The maximum number of test and retest requests awaiting approval at once, summed across all requested URLs.
2. **`TUTORIAL_WEB_COMMENTS_MAX`**: The maximum number of comments held on the web tutorial page (`/tutorialWeb.html`).
3. **`TUTORIAL_AI_COMMENTS_MAX`**: The maximum number of comments held on the AI agent tutorial page (`/tutorialAI.html`).
4. **`FEATURE_REQUESTS_MAX`**: The maximum number of feature requests held via the MCP server's `requestFeature` tool.
5. **`DISAGREEMENTS_MAX`**: The maximum number of disagreements with diagnoses held via the API’s or MCP server’s `questionDiagnosis` operation.

Each variable, if set, must be a non-negative integer; if unset, empty, or not a non-negative integer, the default of 20 is used instead. A value of `0` means no limit: that inbox is never treated as full, regardless of size. Unlike the alert-configuration variables above, these are not required: an unset value never disables the limit, it only selects the default size.

### Referral limits

A request for immediate review of a test or retest is checked against referral rules (see [ADR 018](decisions/018-request-referral-rules.md)) by `getReferralReasons` in `testRequests.ts`. A request that triggers any rule is referred to management review instead of approved at once; the referral reasons are returned to the requester, stored with the request in `db/jobs/testRequests.json`, listed in the approval alert, and shown on `/enqueueForm.html`. Five of the rules compare against limits set by environment variables, with these defaults:

1. **`SITE_PAGE_REFERRAL_MIN`** (default 12): the number of pages of a site at or above which a request for a further page of it is referred.
2. **`PAGE_NAME_REFERRAL_MAX`** (default 90): the maximum acceptable length of a page name.
3. **`PAGE_DAY_TEST_MAX`** (default 2): the number of jobs, available reports, and queued or claimed jobs of one page in the preceding 24 hours at or above which a retest request for the page is referred.
4. **`IMMEDIATE_HOUR_MAX`** (default 10): the number of jobs approved immediately in the preceding hour, summed over all sites, at or above which further immediate-review requests are referred.
5. **`SITE_IMMEDIATE_DAY_MAX`** (default 10): the number of jobs approved immediately for pages of the same site in the preceding 24 hours at or above which further immediate-review requests for its pages are referred.

Each variable, if set, must be a non-negative integer; if unset, empty, or not a non-negative integer, the default is used instead. A value of `0` disables that rule.

`db/immediateApprovals.json` records the time, page identifier, and site identifier of each job approved immediately, supplying the counts for the last two limits; entries more than 24 hours old are removed on each addition. It is not among the files backed up externally (see “Report protection” below), so its loss would only reset the immediate-approval counts.

### Resend integration

Kilotest uses [Resend](https://resend.com/) as its transactional email delivery service. Resend is configured through the environment variables above.

**Resend configuration for Kilotest**: `ALERT_API_HOST` and `ALERT_API_PATH` together identify the Resend API endpoint Kilotest posts to; `ALERT_API_KEY` is a Resend-issued API key; `ALERT_FROM` is the sender address Kilotest sends as. The live values of these environment variables are set in the server's `.env` file, not its PM2 configuration (see “Setting environment variables in production” below), and are not duplicated here.

### DNS configuration for Resend

Resend authenticates outgoing mail using DKIM, and mail receivers additionally consult SPF and DMARC records for the sending domain. The `kilotest.com` DNS zone (managed at [porkbun.com](https://porkbun.com/); see the DNS Configuration section above for the full record set) currently contains the following records relevant to Resend, confirmed live on 2026-09-17 by querying DNS directly and by inspecting the full headers of a delivered alert message:

1. **DKIM (DomainKeys Identified Mail)**
   - **Record type**: TXT (not a CNAME)
   - **Host**: `resend._domainkey.kilotest.com`
   - **Value**: an RSA public key in `p=...` form, issued by Resend for this domain.

2. **SPF (Sender Policy Framework)**
   - **Record types**: MX and TXT
   - **Host**: `send.kilotest.com` (a dedicated MAIL FROM subdomain, not the root domain)
   - **Values**: MX `feedback-smtp.us-east-1.amazonses.com` (priority 10) and TXT `v=spf1 include:amazonses.com ~all`
   - This pair is what Resend’s “Enable SPF” option creates. It makes Resend send with a MAIL FROM on `send.kilotest.com`, which aligns with the `kilotest.com` From domain under relaxed DMARC alignment. Because Resend sends through Amazon SES, the include target is `amazonses.com`, not `resend.com`. The separate root-domain TXT record `v=spf1 include:_spf.porkbun.com ~all` authorizes Porkbun’s servers for mail sent as `@kilotest.com` through Porkbun; SPF is evaluated against the MAIL FROM domain, so the root record plays no role in Resend authentication and needs no Resend mechanism.

3. **DMARC (Domain-based Message Authentication, Reporting and Conformance)**
   - **Record type**: TXT
   - **Host**: `_dmarc.kilotest.com`
   - **Value**: `v=DMARC1; p=none;`
   - The `p=none` policy is monitoring-only: it asks receivers to take no special action on mail that fails alignment, rather than quarantining or rejecting it. No `rua=` reporting address is configured, so no aggregate DMARC reports are being sent anywhere.

A delivered alert message inspected on 2026-09-17 confirms this configuration end to end: `spf=pass` with `smtp.mailfrom` on `send.kilotest.com`, `dkim=pass` with `d=kilotest.com` (`s=resend`), and `dmarc=pass` at both the Porkbun forwarding hop and the final mailbox. Any future change to Resend’s configuration (for example, rotating the DKIM key, adding a `rua=` reporting address to the DMARC record, or tightening the DMARC policy from `p=none` to `p=quarantine`) should be reflected here and in the DNS Configuration section’s CSV.

### Setting environment variables in production

The deployed `pm2.config.cjs` on the server (`/opt/jpdev/kilotest/pm2.config.cjs`) does not list any of the five alert variables in its `env` object; it matches the repository's own copy of that file, which contains only `NODE_ENV`, `BASE_PATH`, and `DEMO_SSE_DELAY_MS`. Alerting is nonetheless working in production, so the five alert variables are being supplied another way.

`index.ts` calls `dotenv.config({quiet: true})` at startup, which reads a `.env` file from the process's working directory (`/opt/jpdev/kilotest/.env`) and loads its contents into `process.env`, in addition to whatever PM2 itself already set. `.env` is listed in `.gitignore`, so it is never committed and exists only on the server; this is the actual mechanism supplying `MANAGER_EMAIL`, `ALERT_API_HOST`, `ALERT_API_PATH`, `ALERT_API_KEY`, and `ALERT_FROM` to the running process. Its expected contents, including these five variables, are documented by the repository's own [env.example](../env.example) (see also the setup instructions in the project [README](../README.md)); `env.example` already records `ALERT_API_HOST=api.resend.com` and `ALERT_API_PATH=/emails` as committed values (also confirmed live: a direct request to `https://api.resend.com/emails` returns `401 Unauthorized`, i.e., a real endpoint that requires an API key, not a routing failure), while `MANAGER_EMAIL`, `ALERT_API_KEY`, and `ALERT_FROM` are left as placeholders there, to be filled in per deployment with server-side secrets not recorded in this document.

To change any of the five alert variables:

1. Edit `/opt/jpdev/kilotest/.env` on the server directly.
2. Restart PM2 so the process starts fresh and `dotenv.config()` re-reads the file:

   ```bash
   pm2 restart kilotest --time --update-env
   pm2 save
   ```

### Troubleshooting

**Alerts are not being sent**:

1. Check that all five alert environment variables are set in `/opt/jpdev/kilotest/.env` on the server (not `pm2.config.cjs`, which does not carry them): `MANAGER_EMAIL`, `ALERT_API_HOST`, `ALERT_API_PATH`, `ALERT_API_KEY`, `ALERT_FROM`.
2. Check the PM2 logs for warning or error messages: `pm2 logs kilotest | grep -i alert`.
3. Verify that the Resend API key is valid and has not been revoked in the Resend dashboard.
4. Verify that the sender email address (`ALERT_FROM`) is verified in the Resend dashboard.
5. Verify that the DNS records (DKIM, SPF, DMARC) are correctly configured for `kilotest.com`.

**Alerts are bouncing or not reaching the maintainer**:

1. Check the Resend dashboard logs for delivery errors.
2. Verify that the `MANAGER_EMAIL` address is correct and actively monitored.
3. Check the maintainer's email spam folder; some email providers filter unfamiliar senders.
4. Verify DMARC, SPF, and DKIM records are correctly configured.

## Usage metrics

Kilotest records basic counts of how it is used, so the maintainer can answer questions such as whether the web UI or the MCP server is being used, and what classes of requests are made, without needing external tooling.

### What is recorded

`recordMetric(category, name)`, in `util.ts`, increments a count for a `(category, name)` pair and writes the result to `db/metrics.json`. It is called from three places:

- The generic `.html` GET dispatch in `web/index.ts`, once per successfully served web page, recorded under the `pageViews` category by page name (for example `tutorialWeb`, `listPages`), unless the page is a manager-only page (see "Manager page activity" below), in which case it is recorded there instead.
- The home page (`/` and `/index.html`), served by its own branch in `web/index.ts` rather than through the generic `.html` dispatch, recorded under `pageViews` as `index`.
- Each of the 12 MCP tool handlers in `mcp.ts`, once per successful tool call, recorded under the `mcpToolCalls` category by tool name (for example `listPages`, `requestNewTest`).
- The `/api/*` GET and POST service dispatch in `api/index.ts`, once per call, recorded under the `apiOperations` category by operation name.
- The `/exemplars/*.html` GET branch in `index.ts`, once per successfully served file, recorded under the `pageViews` category by file path (for example `exemplars/iframes.html`).

`db/metrics.json` also stores a `since` time stamp, set when the file is first created, so the counts can be read as "since this date" rather than assumed to cover Kilotest's entire history. `getMetrics()` backfills any category absent from an existing `db/metrics.json` (for example one written before a category such as `managerActivity` existed), so an older file remains readable rather than causing every subsequent request to error.

#### Manager page activity

Every page linked from `/manage.html` (`abandonShardForm.html`, `enqueueForm.html`, `reannotateForm.html`, `pruneReportsForm.html`, `rewindReportsForm.html`, `expungeReportsForm.html`, `reregisterForm.html`, `retestShardForm.html`, `hideReportForm.html`, `showHiddenReportsForm.html`, `unhideReportForm.html`, `ai0BalanceForm.html`, `renewWCAGForm.html`, `metrics.html`), plus the POST-only action pages some of them submit to (`requestAction.html`, `reannotate.html`, `renewWCAG.html`), is excluded from `pageViews` and recorded instead under a separate `managerActivity` category, keyed by page name, with `ok` and `error` counts tracked separately.

This exclusion exists because manager pages reflect the maintainer operating Kilotest, not the usage the other three categories are meant to reveal. Tracking `ok` and `error` outcomes separately, rather than a single combined count, makes a spike of failed `authCode` submissions against a manager page visible as a possible sign of an attempted attack, a signal a combined count would hide.

#### Excluding the maintainer's own manual testing

The manager-page exclusion above only keeps the maintainer's use of manager-only pages out of `pageViews`; it does not, by itself, keep the maintainer's manual testing of *ordinary* pages (for example clicking through `tutorialWeb.html` or `listPages.html` after a deployment) from being counted as real usage. A separate mechanism addresses that: submitting a valid `authCode` on `/metrics.html` sets a cookie (`kilotestExclude`), valid for 30 days, whose value is a SHA-256 hash of `AUTH_CODE` rather than the code itself, so the secret is never placed in a long-lived browser cookie. Every subsequent request from that browser that carries a matching cookie is excluded from `pageViews` and `apiOperations` (not from `managerActivity`, which should keep counting regardless, since it exists to surface suspected abuse, including from the maintainer's own browser if its cookie were ever compromised).

A fixed or guessable cookie value was deliberately avoided: Kilotest's source is public, so anyone could otherwise read it and set the same cookie in their own browser to exclude themselves from metrics at no cost, defeating the feature. Hashing `AUTH_CODE` means only someone who has already proven they know the real code can derive the correct cookie value.

This mechanism has one known, accepted limitation: the very first request of a testing session, the one that submits the `authCode` and earns the cookie, is necessarily made before the cookie exists and so cannot itself be excluded (visible today as the `metrics` page's own `managerActivity` count, which is unaffected, since that page is a manager page regardless). This is treated as a small, one-time-per-session cost rather than something worth building retroactive correction for.

MCP tool calls are not currently covered by this cookie, since `mcp.ts`'s handlers do not receive the raw request needed to read it, and a maintainer manually driving MCP tools from a browser is a rare case; this is an explicit, narrower scope, left for a future iteration if it proves worth extending.

Requests from the periodic smoke test (`smokeTest.ts`) are not recorded: `index.ts`'s `handleRequest` intercepts any request bearing the `x-kilotest-smoke` header before any dispatch, route handler, or MCP tool call runs, so smoke-test traffic never reaches a `recordMetric` call site in the first place.

This is a small, initial feature set, not a complete observability solution: it counts requests by class and frequency, but does not record resource metrics (memory, storage, CPU; already available via `pm2 monit`, `free`, and `df`), per-event time-series data, or any caller identity (Kilotest's MCP transport is stateless and has no stable per-caller identifier).

### Viewing the metrics

The counts are displayed at `/metrics.html`, linked from `/manage.html`, as four tables: web page views, MCP tool calls, API operation calls, and manager page activity (successful and failed counts per manager page). Like the other self-submitting manager-power pages that display a form on GET (`/hideReportForm.html`, `/showHiddenReportsForm.html`, `/ai0BalanceForm.html`), a GET request always displays a form requesting an authorization code, since the maintainer following the `/manage.html` link has had no earlier opportunity to supply one; only a POST request (the form's own submission) either shows the counts, if the code matches the `AUTH_CODE` environment variable, or reports an error if it does not. This makes the data a manager-only capability for now, not because it is considered more sensitive than other manager-only data, but because it may later be made public, and starting restricted keeps that as a small, easily found reversal (dropping the `authCode` check in `web/metrics/index.ts`) rather than a rearchitecture.

A GET request's query string is never processed as a submission, even if it happens to contain a valid `authCode` (for example typed or pasted into the address bar): all 8 self-submitting manager pages (`ai0BalanceForm.html`, `expungeReportsForm.html`, `hideReportForm.html`, `metrics.html`, `pruneReportsForm.html`, `reregisterForm.html`, `rewindReportsForm.html`, `showHiddenReportsForm.html`, plus `unhideReportForm.html`) take an explicit HTTP method argument and only act on a submission when that method is POST, so the same query-string parameters that a POST body carries are inert on GET. This closes a gap found during development: 5 of these pages had omitted `method="post"` from their HTML forms and were submitting via GET, and even after adding a POST option, the pages continued to also accept the identical action via GET until this method check was added.

Every manager-facing form and action page (the 7 self-submitting pages above, plus `enqueue.ts`, `reannotate.ts`, and `renewWCAG.ts`, the separate action pages that `enqueueForm.html`, `reannotateForm.html`, and `renewWCAGForm.html` submit to) reports the same generic message, "Invalid request", for any failed submission on its own POST, whether the cause is an invalid `authCode` or something else about the request. This is deliberate: naming the authorization code specifically would confirm to an attacker which part of a guessed submission was wrong, information a generic message withholds. The real reason is still available to the maintainer, both in the server log (`serveError` always logs the full error object) and, for authCode failures specifically, as a count in `/metrics.html`'s manager page activity table.

### Protecting the hidden report list

`unhideReportForm.html` lists every hidden report by the name of the page it reports on, so that a manager can choose one to unhide, but that same list is also the information a hidden report is meant to keep out of public view. To avoid disclosing it to anyone who simply requests the URL, `unhideReportForm.html` has no GET route at all; `web/index.ts`'s generic `.html` GET dispatch excludes it explicitly via a `noDirectGetPages` set, even though its `answer()` function is otherwise a self-submitting manager page like the others. It is reachable only as the response to a valid submission of a separate gate, `showHiddenReportsForm.html`: a bare form requesting an authorization code, with no other content, whose own GET route discloses nothing about hidden reports. On a valid code, `showHiddenReportsForm`'s POST handler renders `unhideReportForm`'s own page (the hidden-report list and its unhide form) as its response; on an invalid code, it returns the same generic error response as any other manager page's failed `authCode` check. `unhideReportForm.html` keeps its own POST route, since it remains self-submitting: each unhide action re-serves the form with the updated list, so a manager can unhide several reports in one sitting without returning to `showHiddenReportsForm.html` each time. The `/manage.html` link to this flow points at `showHiddenReportsForm.html` and reads "View the list of experimental reports", naming neither "hidden" nor "declassify", so that the link text itself does not hint that a restricted list exists.

#### Clearing the counts

`/metrics.html`'s form includes a "Clear counts" checkbox. Submitting the form with it checked (and a valid `authCode`) resets all four categories, and the `since` time stamp, to empty, then renders the (now empty) result as confirmation, alongside a "Counts cleared." message.

## Performance

The Cloud Compute host, in initial testing, took about 2.5 as long to process an example job as an Apple M2 Pro MacBook Pro with 16GB of memory. After tuning, the ratio was reduced to about 1.7.

The performances of several alternative host architectures were evaluated, and it was decided to migrate the initial host to a High Frequency compute instance. Any subsequent migration is straightforward if the destination root volume is at least as large as the originating one (64GB). The process is:

- Create a snapshot of `jpdev`.
- Deploy the new host using the snapshot.

To evaluate a new host before deciding to keep it, do this after deploying it:

1. Connect to it via SSH (`ssh linuxuser@<IP address>`).
1. Add a firewall rule permitting `http` connections to port 3000 (`sudo ufw allow 3000/tcp`).
1. Navigate with a browser to `http://<IP address>:3000/`.
1. Request the sample job.
1. Observe the elapsed time reported in the result basics.

Experimentation revealed that a high-frequency instance could decrease the elapsed-time ratio (compared with the MacBook Pro) to 1.3 to 1.5, and a dedicated instance could decrease it further to about 1.2. Swapping was found eliminated with 4GB of RAM, but that elimination had no significant impact on elapsed time.

## Security

### Report protection

Jobs, reports, and the site and page registry (`db/registry.json`) are not tracked, so there are no duplicates in any other copy of the repository. Jobs are typically ephemeral, but reports typically remain in existence until deemed obsolete and useless even for historical comparison. The registry is the sole record of which sites exist and which pages belong to them, and every report since the site/page migration refers to it by identifier (see [ADR 011](decisions/011-site-page-ontology.md)). Therefore, reports and the registry risk loss unless duplicates are made externally. Other files, including application code and dependencies, are not at risk, because they can be pushed from the local repository or regenerated.

Reports and the registry on the deployed server are currently protected with an external archive at the [Cloudflare R2 object storage service](https://developers.cloudflare.com/r2/). On that service, the current Kilotest maintainer has an account, subscribes to the R2 service, has created six *buckets* (`kilotest-reports`, `kilotest-hidden-reports`, and `kilotest-registry`, each with a counterpart whose name ends with `-old`), and has created an API token in the account-management interface, scoped to those buckets with object read-write permissions, access and secret access keys for S3 clients, and a restriction to the IPv4 and IPv6 addresses of the server. Because the `rclone` configuration sets `no_check_bucket`, `rclone` does not create buckets, so each bucket must be created on R2 before it is used.

The server host uses `rclone` for file synchronization with external storage locations. Two files on the server host enable `rclone` for use by Kilotest. One file is `/home/linuxuser/.config/rclone/rclone.conf`. Its content, with secrets replaced, is:

```ini
[r2]
type = s3
provider = Cloudflare
access_key_id = <access_key_id>
secret_access_key = <secret_access_key>
endpoint = https://<account_id>.r2.cloudflarestorage.com
acl = private
no_head = true
no_check_bucket = true
```

The other file is the `crontab` configuration file for `linuxuser`, which is managed with `crontab -e`. The commands in that file (shown with `crontab -l`) are:

```crontab
11 9 * * * /usr/bin/rclone copy /opt/jpdev/kilotest/db/hiddenReports r2:kilotest-hidden-reports/ -v --backup-dir r2:kilotest-hidden-reports-old/$(date +\%F) > /home/linuxuser/kilotest-to-r2.log 2>&1
12 9 * * * /usr/bin/rclone copy /opt/jpdev/kilotest/db/reports r2:kilotest-reports/ -v --backup-dir r2:kilotest-reports-old/$(date +\%F) >> /home/linuxuser/kilotest-to-r2.log 2>&1
13 9 * * * /usr/bin/rclone copy /opt/jpdev/kilotest/db/registry.json r2:kilotest-registry/ -v --backup-dir r2:kilotest-registry-old/$(date +\%F) >> /home/linuxuser/kilotest-to-r2.log 2>&1
```

This configuration every morning (UTC) copies reports and the registry to R2 as follows:

- Files already on R2 are not copied again.
- Files not yet on R2 are copied to it.
- Files on R2 that differ from and are older than the same-name files on the server are moved to a dated directory in the corresponding `-old` bucket, and the newer files are copied to R2. Thus each day on which the registry changed leaves its previous version in `kilotest-registry-old`.
- Files on R2 that are no longer on the server (for example, reports since moved to `db/unusableReports` or deleted) remain on R2.

Each daily copy operation is logged in `/home/linuxuser/kilotest-to-r2.log`. That file is replaced with a new one each day documenting only the operation on that day.

If restoration becomes necessary, the files can be copied in the opposite direction with:

```bash
/usr/bin/rclone copy r2:kilotest-reports /opt/jpdev/kilotest/db/restored-reports -v
/usr/bin/rclone copy r2:kilotest-hidden-reports /opt/jpdev/kilotest/db/restored-hidden-reports -v
/usr/bin/rclone copy r2:kilotest-registry /opt/jpdev/kilotest/db/restored-registry -v
```

After that the maintainer can inspect the original and restored files and delete or move them as needed. No cached data needs to be deleted, because the in-memory cache of report extracts detects changed report files.

Any report restored from a copy made before the site/page migration (in a dated directory of an `-old` bucket, or in a local archive) lacks site and page identifiers. After restoring files, the maintainer runs `node scripts/migrate-sites.ts` to preview, and then `node scripts/migrate-sites.ts --apply`. The script gives identifiers only to reports that lack them, reusing those in the registry, and requires that each such report’s description be in `docs/decisions/011-site-mapping.json`. It refuses to run if a report refers to a page that is not in the registry, as happens when the restored registry is older than some reports. In that case, a newer registry version from `kilotest-registry-old` may be used, or the missing pages may be reconstructed from the site and page names recorded in those reports, as described in ADR 011.

### Testing target restrictions

A page submitted for testing need not be publicly accessible; it need only be reachable from the Testaro worker assigned the job. Without a restriction on which addresses a worker may be sent to, an arbitrary requester could induce a worker to fetch a target it has no legitimate reason to reach, such as [a private or link-local address](https://developer.mozilla.org/en-US/docs/Glossary/Private_network) on the network local to that worker, including a metadata service run by a cloud host. This class of attack is known as [server-side request forgery (SSRF)](https://developer.mozilla.org/en-US/docs/Web/Security/Attacks/SSRF).

Kilotest guards against this with the `ALLOW_INTERNAL_TARGETS` environment variable (documented in `env.example`). Left unset, a deployment restricts testing to addresses that resolve to the public address space, checked both when a URL is submitted and again against the actually visited URL of each report before that report is recorded (since a redirect could otherwise route a worker to a disallowed target after submission-time validation passed); a report on a disallowed target is kept only for diagnosis, in `db/unusableReports`, and never published. Setting it to `true` opts a deployment in to testing private, loopback, and link-local addresses, and removes this protection entirely for that Kilotest instance.

Setting `ALLOW_INTERNAL_TARGETS` to `true` is not safe merely because every Testaro worker able to poll that Kilotest instance is confined to a private network. A report on an internal page is stored and served by Kilotest itself, so if that Kilotest instance is reachable from the public Internet, anyone able to reach it, not only someone with access to the private network, can read the content of that report, including page text and, depending on job configuration, a screenshot or the HTML source of the page. Setting this variable to `true` is appropriate only for a Kilotest instance that is itself kept off the public Internet, or otherwise restricts who can request and retrieve reports, in addition to confining every one of its Testaro workers to the private network being tested.

### Possible future Testaro integration

Kilotest uses Testaro to run jobs. In previous versions of Kilotest, Testaro was a dependency. It is currently not a dependency. Instead, Testaro instances are installed on one or more other hosts, and each instance polls Kilotest to ask for jobs to run.

In case Testaro again becomes a dependency of Kilotest, the notes below on security issues will be useful.

### Browser privileges

Testaro uses Playwright to launch and control headless browsers, often `chromium`. Those browsers navigate to web pages that are tested by the rule engines that Testaro integrates.

When Playwright (or Puppeteer) launches a `chromium` browser, in most environments it is [sandboxed](https://www.geeksforgeeks.org/ethical-hacking/what-is-browser-sandboxing/). Sandboxing is a security feature that prevents the browser from accessing potentially unsafe system resources. But in the Ubuntu Linux operating system that was installed on the Vultr Cloud Compute host a sandboxed browser requires an [unprivileged user namespace](https://ubuntu.com/blog/ubuntu-23-10-restricted-unprivileged-user-namespaces), and when Ubuntu was installed its configuration disallowed such namespaces. The file `/etc/sysctl.d/99-kilotest-userns.conf` with the content `kernel.apparmor_restrict_unprivileged_userns = 1` prohibited unprivileged user namespaces and thereby made sandboxed browsers unlaunchable.

#### Potential modification

One modification to cope with this prohibition on the Vultr Cloud Compute host would be to configure Playwright and Puppeteer to launch `chromium` non-sandboxed. In both cases, launch arguments `'--no-sandbox'` and `'--disable-setuid-sandbox'` are available to specify this.

- For Playwright, `'--no-sandbox'` and `'--disable-setuid-sandbox'` would be added to the arguments of `browserOptionArgs.push` in the Testaro `run.js` file.
- For the `qualWeb` rule engine, this would be done in the Testaro `tests/qualweb.js` file, where the `qualWeb.start` method is called with an options argument. Its `args` array property would include `'--no-sandbox'` and `'--disable-setuid-sandbox'`.
- The `ibm` rule engine, too, could launch a Puppeteer `chromium` browser, if page content instead of a Playwright page were passed to the `accessibilityChecker.getCompliance` method, or if the implementation of the rule engine were changed in the future. For anticipation of such a case, the Testaro `aceconfig.js` file, of which a copy has been created at the root of the Kilotest project, would be modified. That file defines a `module.exports` object with a `puppeteerArgs` property, and, `--no-sandbox` and `--disable-setuid-sandbox` would be added to its array value.

#### Current modification

However, non-sandboxed browsers are less secure than sandboxed ones, particularly when there is no restriction on who can use the service and what web pages they can test with it. Such restrictions are currently in place, but still permit testing of arbitrary web pages and may be relaxed in the future. Therefore, the potential modification described above would introduce nontrivial risk. An alternative solution was adopted instead. In it, the `chromium` configuration was left unchanged.

This solution required configuring the operating system of the Vultr Cloud Compute host to permit a sandboxed browser to be launched. This reconfiguration was performed with:

```bash
sudo sysctl -w kernel.unprivileged_userns_clone=1
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
sudo tee /etc/sysctl.d/99-kilotest-userns.conf >/dev/null <<'EOF'
kernel.unprivileged_userns_clone = 1
kernel.apparmor_restrict_unprivileged_userns = 0
EOF
sudo sysctl --system
```
