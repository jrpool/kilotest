/*
  signedLinks.ts
  Proof that a request for a gated page follows navigation through a page that
  linked to it. Every link that Kilotest emits to a listDiagnoses or
  fullReport.json resource ends with a segment this module issued: the time the
  linking page was built, signed with the resource's identity and the client's
  address. The dispatcher serves such a resource only when the request's
  segment is a fresh, valid signature, or when the client is an exempt
  user-driven agent, so clients replaying stored links without visiting a
  linking page are refused without the report being read. See
  docs/decisions/017-link-gate.md.
*/

// IMPORTS

import crypto from 'node:crypto';
import ipaddr from 'ipaddr.js';
import type {IncomingMessage} from 'node:http';
import {getRequestIP} from '../requestKit.ts';
import {isReportID} from '../util.ts';
import {issues as issueSpecs} from 'testaro-issues';

// CONSTANTS

// The longest interval, in seconds, between a linking page being built and a
// link from it being followed, that still counts as navigation.
export const linkMaxAgeSeconds = 7200;
// User agents of user-driven agents: fetches that an AI platform makes on a
// user's behalf in answer to that user's request. They are exempt from the
// link requirement, since they are themselves user navigation, and they fetch
// deep links written for them (in llms.txt and elsewhere) rather than
// navigating down from a linking page.
const exemptAgentPattern = /^(?:Claude-User|ChatGPT-User|Perplexity-User)/;
// The shape of a link segment: a base-36 time stamp, a hyphen, and a
// 16-character signature.
const segmentPattern = /^([0-9a-z]+)-([0-9A-Za-z_-]{16})$/;

// FUNCTIONS

// Returns the address the request is attributed to, reduced for IPv6 to the
// 64-bit network prefix, because privacy extensions rotate only the interface
// half of an address.
export const getAddressKey = (request: IncomingMessage): string => {
  const raw = getRequestIP(request);
  const first = (Array.isArray(raw) ? raw[0] : raw) ?? 'unknown';
  const address = first.split(',')[0]!.trim();
  try {
    const parsed = ipaddr.parse(address);
    if (parsed.kind() === 'ipv6') {
      const prefix = (parsed as ipaddr.IPv6).parts
        .slice(0, 4)
        .map(part => part.toString(16))
        .join(':');
      return `${prefix}::`;
    }
    return parsed.toNormalizedString();
  }
  catch {
    // An unrecognizable value is still a consistent key.
    return address;
  }
};
// Returns the signing key, derived from AUTH_CODE under a distinct label so it
// differs from the other value derived from AUTH_CODE (the metrics-exclusion
// cookie value, a plain hash of AUTH_CODE).
const getSigningKey = (): Buffer => crypto
  .createHash('sha256')
  .update(`signedLinks:${process.env.AUTH_CODE ?? ''}`)
  .digest();
// Returns the signature binding a link segment to a resource, a time, and an
// address key. The resource identifier names the gated resource without its
// segment: listDiagnoses/{issueID}/{reportID}/{catalogIndex} or
// fullReport.json/{reportID}.
const getSignature = (addressKey: string, resourceID: string, time: number): string => crypto
  .createHmac('sha256', getSigningKey())
  .update([resourceID, String(time), addressKey].join('/'))
  .digest('base64url')
  .slice(0, 16);
// Returns the final path segment proving that this server issued a link to the
// given resource for a client with the given address key.
export const getLinkSegment = (addressKey: string, resourceID: string, now = Date.now()): string => {
  const time = Math.floor(now / 1000);
  return `${time.toString(36)}-${getSignature(addressKey, resourceID, time)}`;
};
// Returns whether a segment is a fresh, valid link segment for the given
// resource and address key.
export const isValidLinkSegment = (
  addressKey: string,
  resourceID: string,
  segment: string | undefined,
  now = Date.now()
): boolean => {
  const match = segmentPattern.exec(segment ?? '');
  if (!match) {
    return false;
  }
  const time = Number.parseInt(match[1]!, 36);
  const ageSeconds = Math.floor(now / 1000) - time;
  if (ageSeconds < 0 || ageSeconds >= linkMaxAgeSeconds) {
    return false;
  }
  const expected = getSignature(addressKey, resourceID, time);
  // Compare in constant time, so a signature-probing request cannot infer the
  // signature byte by byte from response timing.
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(match[2]!));
};
// Returns whether a user agent is a user-driven agent, exempt from the link
// requirement.
export const isExemptAgent = (userAgent: string | undefined): boolean =>
  !!userAgent && exemptAgentPattern.test(userAgent);
// Returns the tail to pass to the listDiagnoses answer handler, or null if the
// request must be refused. A tail that cannot be a real diagnoses-page URL is
// returned unchanged, so the handler answers it with its own error as it did
// before the gate existed; only a well-formed diagnoses URL is gated.
export const getServableDiagnosesTail = (
  request: IncomingMessage, pathTail: string
): string | null => {
  const segments = pathTail.split('/');
  const [issueID, reportID, catalogIndex] = segments;
  if (
    !issueID
    || !issueSpecs[issueID]
    || reportID === undefined
    || !isReportID(reportID)
    || catalogIndex === undefined
  ) {
    return pathTail;
  }
  if (
    isExemptAgent(request.headers['user-agent'])
    || (
      segments.length === 4
      && isValidLinkSegment(
        getAddressKey(request),
        `listDiagnoses/${issueID}/${reportID}/${catalogIndex}`,
        segments[3]
      )
    )
  ) {
    return segments.slice(0, 3).join('/');
  }
  return null;
};
// Returns the report identifier to pass to the fullReport.json handler, or
// null if the request must be refused. A tail that cannot be a real report
// download URL is returned unchanged, so the handler answers it with its own
// error as it did before the gate existed; only a well-formed download URL is
// gated.
export const getServableFullReportTail = (
  request: IncomingMessage, pathTail: string
): string | null => {
  const segments = pathTail.split('/');
  const [reportID] = segments;
  if (reportID === undefined || !isReportID(reportID)) {
    return pathTail;
  }
  if (
    isExemptAgent(request.headers['user-agent'])
    || (
      segments.length === 2
      && isValidLinkSegment(getAddressKey(request), `fullReport.json/${reportID}`, segments[1])
    )
  ) {
    return reportID;
  }
  return null;
};
