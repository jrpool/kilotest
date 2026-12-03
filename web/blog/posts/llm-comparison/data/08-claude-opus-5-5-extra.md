---
run: 8
model: Claude Opus 5.5
platform: Claude Code
reported_as: "Claude Opus 5.5 Extra Effort"
effort: Extra
reasoning_effort: extra
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

I'll check what Kilotest has on the International Paralympic Committee's home page.

Kilotest tested this page earlier today (latest report 261128T2330-aam). I'll check a few of the highest-priority issues to see how widespread they are.

Kilotest does answer this, though not with a yes or no. It doesn't rate a page as "accessible" or "not accessible." It lists rule violations, groups them into issues, and ranks each issue by priority. Its evidence points to many real barriers on the page.

**The report:** The IPC home page (paralympic.org) was tested today. The latest report, 261128T2330-aam, finished at 3:32 PM Pacific. All 13 rule engines ran, and 11 of them found violations:

- **77 issues:** 23 highest priority, 16 high, 11 low and 27 lowest.
- **857 page elements** flagged.

## What matters most for people with disabilities:

- **Keyboard use:** Testaro says 115 focusable elements were never reached by pressing Tab. That covers nearly every link and control on the page: the skip link, the main menu, search, the news stories and the footer. If that's accurate, someone using only a keyboard can't move around the page. A separate rule (ASLint) also flagged the skip links as focusable but hidden.
- **Contrast:** Six engines agree the large "GAMES NEWS" heading is too faint: green #00a651 on #e6f6ed, about 2.86:1. The minimum for large text is 3:1. The skip links were flagged for contrast too.
- **Links with no name:** Five image links in the "About" tiles, plus a header image link, have no text a screen reader can announce.
- **Other highest-priority issues:**
  - Unnamed iframe and unnamed input field
  - Duplicate IDs (four engines agree)
  - List items outside a list (three engines)
  - Broken links within the page
  - Elements that rotate with CSS
- **Lower-priority issues:** animation that runs long or repeats, motion that starts on its own, tap targets that are small or too close together, and text that is too small.

## Two caveats:

- **The keyboard result needs checking.** When almost everything is missed, including the very first skip link, something near the start of the page may be holding focus, like a cookie banner or an overlay. That could be a real barrier or a side effect of how the test ran. It's worth tabbing through the page yourself before quoting that finding.
- **The page seems to run an add-on accessibility tool.** Attributes like `data-uw-rm-heading` suggest the UserWay widget is installed. The problems above show up anyway.

**Bottom line:** Based on Kilotest's results, the page has significant barriers, especially for keyboard-only users, screen-reader users and people with low vision. Automated tests only catch part of the picture, so a clean report wouldn't have proven it accessible either.

I can tab through the page in the browser to check whether the keyboard finding holds up, and file a `questionDiagnosis` if it turns out to be a test artifact.

Sources:

- [Kilotest issues list for report 261128T2330-aam](https://kilotest.com/listIssues.html/261128T2330-aam)
- [Kilotest: keyboard focus (focusDiscrepancy) results](https://kilotest.com/listViolators.html/focusDiscrepancy/261128T2330-aam)
- [Kilotest: contrast diagnoses for the "GAMES NEWS" heading](https://kilotest.com/listDiagnoses.html/contrastAA/261128T2330-aam/1347)
