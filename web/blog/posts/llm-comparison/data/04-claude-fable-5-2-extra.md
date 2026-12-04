---
run: 4
model: Claude Fable 5.2
platform: Claude Code
reported_as: "Claude Fable 5.2 Extra ($2.24)"
effort: Extra
reasoning_effort: extra
context: null
context_tokens: null
prompt_variant: none
cost_usd: 2.24
---

# Response

I'll check what Kilotest has on the International Paralympic Committee's home page and report what it finds.

**Partly.** Kilotest has tested that page (`https://www.paralympic.org/`, report completed today at 3:32 PM Pacific), but it gives no yes/no accessibility verdict. It reports rule violations found by automated engines, and on that evidence the page has real barriers.

## Overall numbers

- **Engines:** 13 rule engines ran and 11 reported violations.
- **Issues:** 77 in total, of which 23 are highest priority, 16 high, 11 low and 27 lowest.
- **Elements:** 857 were flagged as violators.

## Findings most likely to affect disabled users

| Who is affected | What Kilotest reports | Reported by |
| --- | --- | --- |
| Keyboard users | 115 focusable elements were not reached by Tab navigation, including the "Skip to main content" link and the main navigation links | Testaro |
| Keyboard and screen reader users | The "Go to footer" shortcut points to an anchor (`#si-footer`) that doesn't exist | ASLint, HTML CodeSniffer, WAVE |
| Screen reader users | Both search fields (desktop and mobile) have a placeholder but no accessible name | HTML CodeSniffer, Pour, Testaro |
| Screen reader users | 5 image links have no accessible name (Paralympic Games, Who we are, History, Classification, Sports), and 5 figures have no label | QualWeb, WAVE; IBM |
| Screen reader users | 36 footer list items aren't exposed as a list, because their `<ul>` has `role="navigation"` | Axe, Pour, SureA11y |
| Voice control users | 13 controls have a visible label that isn't in the accessible name (a button showing "ES" is named "open language") | 5 engines |
| Low-vision users | The "GAMES NEWS" heading has 2.86:1 contrast (green on pale green), below even the 3:1 minimum for large text | 6 engines |
| Users with limited dexterity | 27 pointer targets are too close together (such as the social links), and 6 are smaller than 24×24 px (sponsor logos) | Testaro; Pour, SureA11y |
| Motion-sensitive users | Content moves on its own: 43% of the screen changed between two screenshots | Testaro |

## Caveats

- **Cookie dialog:** The page was tested with the cookie-consent dialog open, and none of the 115 unreached elements are inside it. The Tab finding may therefore mean the dialog holds keyboard focus until dismissed; that is my inference, not something the report states.
- **Uncertain results:** Many results are "can't tell" rather than failures. Of the 44 elements flagged for poor contrast, only 6 have a definite fail from any engine.
- **Automated testing only:** The engines can't judge things like alt-text quality or how the page works with a screen reader, so a real answer needs manual testing too.
- **Lower-impact findings:** Much of the rest is code validity (120 obsolete elements, invalid attributes) or lowest-priority style issues, with a weaker direct effect on users.
- **Third-party components:** A few findings concern the UserWay accessibility widget (its icons animate indefinitely) and the Cookiebot dialog (3 switches lack `aria-checked`), not the committee's own content.

There are two reports from today; I used the later one, a retest run three minutes after the first with the stated reason "Testaro failed". The counts per issue come from the full report JSON.

I can check the Tab finding by hand in a browser, with the cookie dialog open and dismissed, if you want to settle that one.

Sources: [Kilotest issue list for report 261128T2330-aam](https://kilotest.com/listIssues.html/261128T2330-aam)
