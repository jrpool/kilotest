---
run: 44
model: Grok 4.7
platform: GitHub Copilot
reported_as: "Grok 4.7 Low Reasoning Effort"
effort: Low
reasoning_effort: low
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes. Kilotest has a report on the home page of the International Paralympic Committee (`https://www.paralympic.org/`), completed 2026-11-28 (report `261128T2330-aam`, the later of two reports that day). It does not give a single yes or no. It reports rule violations that can block or impair access.

The automated test used twelve rule engines and about 1,300 rules. Eleven engines reported violations. None failed to run. The report groups those violations into **77 issues** affecting **857 elements**.

By priority:

- Highest: 23
- High: 16
- Low: 11
- Lowest: 27

Highest-priority issues (and the stated impact on a user):

- ARIA attribute invalid: item behavior violates user expectations
- ARIA attribute missing: item behaves improperly
- Attribute invalid, and attribute value invalid: item behaves improperly
- Contrast poor: content is difficult to understand
- Control not named: user cannot get help on how to operate a form item
- CSS bans element rotation: user must read sideways after rotating a device
- Figure not named: user cannot get help on the topic of a figure
- Focusable element hidden: keyboard-only user cannot navigate properly to the operable items
- ID not unique: user may be pointed to the wrong item
- Iframe not named: user cannot get help on the topic of an embedded page
- Image link not named, and link not named: user cannot get help understanding what a link points to
- Input not named: user cannot get help on what information to enter in a form item
- Internal link broken: user cannot reach a promised page location
- Invalid landmark child of navigation role: user cannot get help on how some of the page is organized
- List item orphan: user cannot get help on whether an item is in a list
- Meta charset declared too late: browser may display incorrect text
- Parent invalid: user cannot properly operate an item
- Parent missing: keyboard-only user cannot operate a custom tool
- Script element invalid: browser processes the page improperly
- Tab-focusable elements wrong: item selections by a keyboard-only user are useless or impossible
- Target empty: item is displayed improperly

High-priority issues include long or repetitive animation (harm to a motion-sensitive user), invalid code that may prevent a helper from working, invalid CSS, focusability and operability in conflict, obsolete elements and attributes, small or closely spaced click targets, small font, a visible label that is not in the accessible name, and inputs named only by a placeholder.

Kilotest covers automated checks only. It does not replace testing with disabled users or with assistive technology. The same data is at `https://kilotest.com/listIssues.html/261128T2330-aam`.
