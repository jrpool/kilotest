/*
  test/setup.ts
  Clears alert configuration env vars before any modules are required,
  so that tests calling sendAlert indirectly never trigger real email alerts.
  This file is loaded via --require before any test file runs.

  The env vars are set to empty strings rather than deleted, because
  dotenv does not override existing env vars. This prevents the .env
  file loaded by index.ts from re-arming the alert configuration.
*/

for (const key of ['MANAGER_EMAIL', 'ALERT_API_HOST', 'ALERT_API_PATH', 'ALERT_API_KEY', 'ALERT_FROM']) {
  process.env[key] = '';
}
// Allow internal targets by default, so that tests submitting an ordinary
// https://example.com/... URL for testing do not depend on real DNS/network access
// to pass the resolution check that isAllowedTarget performs. A test of that check
// itself sets this env var back to unset (or false) around the specific call being tested.
process.env.ALLOW_INTERNAL_TARGETS = 'true';
// Give every response a deterministic host. Without this, getThisHost returns
// undefined, so URL-valued response fields fail schema validation; setting it here
// rather than relying on a developer's .env keeps tests independent of the environment.
process.env.THIS_KILOTEST_HOST = 'https://kilotest.example.com';
// Blank the referral-limit env vars, so that tests of the default limits do not depend
// on a developer's .env. Tests of the limits themselves set them back around the
// specific call being tested.
for (const key of ['SITE_PAGE_REFERRAL_MIN', 'PAGE_NAME_REFERRAL_MAX', 'PAGE_DAY_TEST_MAX', 'IMMEDIATE_HOUR_MAX', 'SITE_IMMEDIATE_DAY_MAX']) {
  process.env[key] = '';
}
