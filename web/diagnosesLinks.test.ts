/*
  diagnosesLinks.test.ts
  Unit tests for web/diagnosesLinks.ts.
*/

// IMPORTS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  getAddressKey,
  getLinkSegment,
  getServableDiagnosesTail,
  isExemptAgent,
  isValidLinkSegment,
  linkMaxAgeSeconds
} from './diagnosesLinks.ts';

// CONSTANTS

const issueID = 'linkNoText';
const reportID = '260101T0000-mix';
const catalogIndex = '0';
const addressKey = '203.0.113.7';
// A fake request. getAddressKey and getServableDiagnosesTail read only the
// user-agent and x-forwarded-for headers and the socket address.
const fakeRequest = (headers: Record<string, any>, remoteAddress?: string) => ({
  headers,
  socket: {remoteAddress}
}) as any;

// TESTS

test('getAddressKey returns a full IPv4 address', () => {
  const request = fakeRequest({'x-forwarded-for': '203.0.113.7'});
  assert.equal(getAddressKey(request), '203.0.113.7');
});

test('getAddressKey returns the first address of a forwarded-for list', () => {
  const request = fakeRequest({'x-forwarded-for': '203.0.113.7, 10.0.0.1'});
  assert.equal(getAddressKey(request), '203.0.113.7');
});

test('getAddressKey returns the first element of an array-valued header', () => {
  const request = fakeRequest({'x-forwarded-for': ['203.0.113.7', '10.0.0.1']});
  assert.equal(getAddressKey(request), '203.0.113.7');
});

test('getAddressKey reduces an IPv6 address to its 64-bit prefix', () => {
  const request = fakeRequest({remoteAddress: undefined, 'x-forwarded-for': '2001:db8:85a3::8a2e:370:7334'});
  assert.equal(getAddressKey(request), '2001:db8:85a3:0::');
  // Another address in the same 64-bit network gets the same key.
  const rotated = fakeRequest({'x-forwarded-for': '2001:db8:85a3:0:1111:2222:3333:4444'});
  assert.equal(getAddressKey(rotated), '2001:db8:85a3:0::');
  // An address in a different network gets a different key.
  const other = fakeRequest({'x-forwarded-for': '2001:db8:85a4::1'});
  assert.equal(getAddressKey(other), '2001:db8:85a4:0::');
});

test('getAddressKey uses the socket address without a forwarded-for header', () => {
  const request = fakeRequest({}, '198.51.100.9');
  assert.equal(getAddressKey(request), '198.51.100.9');
});

test('getAddressKey returns an unrecognizable address unchanged', () => {
  const request = fakeRequest({'x-forwarded-for': 'not-an-ip'});
  assert.equal(getAddressKey(request), 'not-an-ip');
});

test('getAddressKey returns unknown for a request with no address', () => {
  assert.equal(getAddressKey(fakeRequest({})), 'unknown');
  assert.equal(getAddressKey(fakeRequest({'x-forwarded-for': []})), 'unknown');
});

test('a segment is issued and accepted for the same page, time, and address', () => {
  const segment = getLinkSegment(addressKey, issueID, reportID, catalogIndex);
  assert.match(segment, /^[0-9a-z]+-[0-9A-Za-z_-]{16}$/);
  assert.ok(isValidLinkSegment(addressKey, issueID, reportID, catalogIndex, segment));
});

test('a segment signed for another page element is refused', () => {
  const segment = getLinkSegment(addressKey, issueID, reportID, '1');
  assert.ok(!isValidLinkSegment(addressKey, issueID, reportID, catalogIndex, segment));
});

test('a segment signed for another address is refused', () => {
  const segment = getLinkSegment('198.51.100.9', issueID, reportID, catalogIndex);
  assert.ok(!isValidLinkSegment(addressKey, issueID, reportID, catalogIndex, segment));
});

test('a tampered signature is refused', () => {
  const segment = getLinkSegment(addressKey, issueID, reportID, catalogIndex);
  const tampered = `${segment.slice(0, -1)}${segment.endsWith('a') ? 'b' : 'a'}`;
  assert.ok(!isValidLinkSegment(addressKey, issueID, reportID, catalogIndex, tampered));
});

test('an expired segment is refused', () => {
  const then = Date.now() - 1000 * (linkMaxAgeSeconds + 1);
  const segment = getLinkSegment(addressKey, issueID, reportID, catalogIndex, then);
  assert.ok(!isValidLinkSegment(addressKey, issueID, reportID, catalogIndex, segment));
});

test('a segment dated in the future is refused', () => {
  const segment = getLinkSegment(addressKey, issueID, reportID, catalogIndex, Date.now() + 10000);
  assert.ok(!isValidLinkSegment(addressKey, issueID, reportID, catalogIndex, segment));
});

test('a malformed or missing segment is refused', () => {
  for (const segment of [undefined, '', 'nonsense', 'abc-123', 'abc-thisoneistoolongtobevalid']) {
    assert.ok(!isValidLinkSegment(addressKey, issueID, reportID, catalogIndex, segment));
  }
});

test('the signature depends on AUTH_CODE', () => {
  process.env.AUTH_CODE = 'code-one';
  const one = getLinkSegment(addressKey, issueID, reportID, catalogIndex);
  process.env.AUTH_CODE = 'code-two';
  const two = getLinkSegment(addressKey, issueID, reportID, catalogIndex);
  delete process.env.AUTH_CODE;
  const none = getLinkSegment(addressKey, issueID, reportID, catalogIndex);
  assert.notEqual(one, two);
  assert.notEqual(one, none);
});

test('isExemptAgent recognizes user-driven agents only', () => {
  assert.ok(isExemptAgent('Claude-User'));
  assert.ok(isExemptAgent('ChatGPT-User'));
  assert.ok(isExemptAgent('Perplexity-User'));
  assert.ok(!isExemptAgent('Mozilla/5.0 (compatible; ClaudeBot/1.0)'));
  assert.ok(!isExemptAgent(undefined));
});

test('getServableDiagnosesTail passes malformed tails through to the handler', () => {
  for (
    const tail of [
      '',
      'nonexistentIssue/260101T0000-mix/0',
      'linkNoText/not-a-report-id/0',
      'linkNoText/260101T0000-mix',
      'linkNoText'
    ]
  ) {
    const request = fakeRequest({'user-agent': 'Mozilla/5.0'});
    assert.equal(getServableDiagnosesTail(request, tail), tail);
  }
});

test('getServableDiagnosesTail serves a request with a valid segment', () => {
  const segment = getLinkSegment(addressKey, issueID, reportID, catalogIndex);
  const tail = `${issueID}/${reportID}/${catalogIndex}/${segment}`;
  const request = fakeRequest({'x-forwarded-for': addressKey});
  assert.equal(getServableDiagnosesTail(request, tail), `${issueID}/${reportID}/${catalogIndex}`);
});

test('getServableDiagnosesTail serves an exempt agent without a segment', () => {
  const request = fakeRequest({'user-agent': 'Claude-User'});
  assert.equal(
    getServableDiagnosesTail(request, `${issueID}/${reportID}/${catalogIndex}`),
    `${issueID}/${reportID}/${catalogIndex}`
  );
});

test('getServableDiagnosesTail refuses a plain diagnoses URL', () => {
  const request = fakeRequest({'user-agent': 'Mozilla/5.0', 'x-forwarded-for': addressKey});
  assert.equal(
    getServableDiagnosesTail(request, `${issueID}/${reportID}/${catalogIndex}`),
    null
  );
});

test('getServableDiagnosesTail refuses a segment signed for another address', () => {
  const segment = getLinkSegment('198.51.100.9', issueID, reportID, catalogIndex);
  const request = fakeRequest({'x-forwarded-for': addressKey});
  assert.equal(
    getServableDiagnosesTail(request, `${issueID}/${reportID}/${catalogIndex}/${segment}`),
    null
  );
});

test('getServableDiagnosesTail refuses a tail with extra segments', () => {
  const segment = getLinkSegment(addressKey, issueID, reportID, catalogIndex);
  const request = fakeRequest({'x-forwarded-for': addressKey});
  assert.equal(
    getServableDiagnosesTail(request, `${issueID}/${reportID}/${catalogIndex}/${segment}/extra`),
    null
  );
});
