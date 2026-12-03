---
run: 49
model: Inkling
platform: Hugging Face
reported_as: "Inkling"
effort: null
reasoning_effort: null
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes — Kilotest does answer that question. It has tested the home page of the **International Paralympic Committee** (`https://www.paralympic.org/`) and published a report (`261128T2330-aam`, completed2026-11-28).

**What it reports:** The page has significant accessibility barriers. Key findings include:

- **23 highest-priority issues**, **16 high**, **11 low**, and **27 lowest** — with **857 violating elements** reported by11 of the12 rule engines.
- Critical accessibility problems include:
 - **Poor contrast** (`contrastAA`) — content is difficult to understand (reported by7 engines including Axe, WAVE, and HTML CodeSniffer).
 - **Controls not named** (`controlNoText`, `inputNoText`, `linkNoText`) — keyboard users cannot understand how to operate items.
 - **Invalid ARIA and HTML attributes** (`ariaAttributeBad`, `attributeBad`, `attributeValueBad`) — items behave improperly.
 - **Broken internal links** (`internalLinkBroken`) and **duplicate IDs** (`duplicateID`) — navigation failures.
 - **Hidden focusable elements** (`focusableHidden`), **focus discrepancies** (`focusDiscrepancy`), and **operability conflicts** (`focusableOperable`, `activeEmbedding`) — keyboard-only users are blocked.
 - **Figure not named** (`figureNoText`), **iframe not named** (`iframeTitleBad`), and **image links without text** (`imageLinkNoText`) — users cannot understand content purpose.
 - **Landmark confusion** (`landmarkConfusion`) and **content beyond landmarks** (`contentBeyondLandmarks`) — page organization is unclear.
 - **Small or very small targets** (`targetTiny`, `targetsNear`) — users with motor difficulties cannot reliably click/tap.

In short, Kilotest reports that the International Paralympic Committee home page is **not fully accessible** to users with disabilities; it has numerous violations across contrast, naming, keyboard operability, landmarks, links, and code validity.
