---
run: 48
model: Hy4-Flash
platform: Hugging Face
reported_as: "Hy4-Flash"
effort: null
reasoning_effort: null
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes. Kilotest has tested the International Paralympic Committee’s [home page](https://www.paralympic.org/). Its latest [report](https://kilotest.com/listIssues.html/261128T2330-aam) was completed on November 28, 2026, and is not a simple pass/fail accessibility certification; it lists detected front-end violations and their effects on users.

The report found:

- **857 elements** flagged as violators.
- **77 issue types**, distributed as:
  - **23 highest priority**
  - **16 high priority**
  - **11 low priority**
  - **27 lowest priority**
- **11 of 13 rule engines** reported violations.

Notable findings include:

- **Poor contrast**—reported by seven engines.
- **Unnamed or poorly named controls, links, images, figures, and iframes**, which can prevent assistive-technology users from understanding their purpose.
- **Keyboard-navigation problems**, including hidden focusable elements, focus/operability conflicts, and focusable elements that cannot be operated correctly.
- **Invalid or missing ARIA attributes**, duplicate IDs, invalid roles, and other code errors.
- **Motion and targeting problems**, including long animations, spontaneous movement, and small or closely spaced targets.
- **Readability and structure problems**, such as small text, all-capital or italic text, illogical heading structure, and poor link or button styling.

**Bottom line:** Kilotest indicates that the page has substantial accessibility problems and therefore does not support a claim that it is fully accessible. Its answer is a detailed violation report rather than a blanket determination that every disabled user will or will not be able to use the page.
