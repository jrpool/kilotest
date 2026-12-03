---
run: 20
model: gemma-4-31B-it
platform: Hugging Face
reported_as: "gemma-4-31B-it"
effort: null
reasoning_effort: null
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes, Kilotest has tested the home page of the International Paralympic Committee (IPC), and it reports significant accessibility issues.

According to the latest report (dated November 28, 2026), the home page (`https://www.paralympic.org/`) has **857 elements** reported as violators of accessibility and web standard rules.

## Summary of Findings:

The report identifies a wide range of issues categorized by priority:

*   **Highest Priority:** 23 issues
*   **High Priority:** 16 issues
*   **Low Priority:** 11 issues
*   **Lowest Priority:** 27 issues

## Key Accessibility Issues Reported:

The report lists numerous issues that impact users with disabilities, including:

*   **Visual & Contrast:** "Contrast poor" (Highest priority), "Font small" (High), and "Text distortion" (Lowest).
*   **Keyboard & Navigation:** "Focusable element hidden" (Highest), "Element focusability and operability conflict" (High), and "Tab-focusable elements wrong" (Highest).
*   **Screen Reader & ARIA:** "Aria attribute missing" (Highest), "Control not named" (Highest), "Figure not named" (Highest), and "Image link not named" (Highest).
*   **Interactivity:** "Target very small" (High) and "Targets near" (High), which can make it difficult for users with motor impairments to reliably select items.
*   **Structure:** "Heading structure illogical" (Low) and "Landmarks not distinctly named" (High).

In short, Kilotest indicates that the IPC home page currently has many failures that would hinder accessibility for users relying on screen readers, keyboard-only navigation, or those with visual impairments.
