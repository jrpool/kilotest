---
run: 19
model: gemma-4-26B-A4B-it
platform: Hugging Face
reported_as: "gemma-4-26B-A4B-it"
effort: null
reasoning_effort: null
context: null
context_tokens: null
prompt_variant: none
cost_usd: null
---

# Response

Yes, Kilotest can answer this question. It has previously tested the home page of the International Paralympic Committee and generated a report.

According to the latest report (dated November 28, 2026), the home page of the International Paralympic Committee (`https://www.paralympic.org/`) has several accessibility issues.

## **Summary of Findings**

The report identifies a total of **857 elements** as violators across various issues. The issues are categorized by priority as follows:

*   **Highest Priority:** 23 issues
*   **High Priority:** 16 issues
*   **Low Priority:** 11 issues
*   **Lowest Priority:** 27 issues

## **Key Accessibility Issues Reported**

The report highlights several significant problems that could impact users with disabilities:

*   **High/Highest Impact Issues:**
    *   **ARIA Violations:** Invalid (`ariaAttributeBad`), missing (`ariaMissing`), and redundant (`ariaRedundant`) ARIA attributes.
    *   **Navigation & Interaction:** Elements with a focusability and operability conflict (`focusableOperable`), and elements that are focusable but hidden (`focusableHidden`), which can prevent keyboard-only users from navigating properly.
    *   **Form & Control Issues:** Controls that are not named (`controlNoText`, `inputNoText`) or have invalid attributes (`attributeBad`, `attributeValueBad`), making it difficult for users to operate forms.
    *   **Content Clarity:** Poor color contrast (`contrastAA`), which makes content difficult to understand, and images/links that lack descriptive text (`imageLinkNoText`, `linkNoText`).
    *   **Structure:** Illogical heading structures (`h1Not1`) and landmark-related issues that can confuse the page organization.

*   **Other Notable Issues:**
    *   **Visual/Readability:** Problems with font size (`fontSmall`), text contrast, and text distortion.
    *   **Technical/Code Errors:** Invalid HTML/CSS attributes and code-level errors (`parseError`) that might prevent assistive technologies from working correctly.
    *   **User Experience:** Small targets that are hard to click (`targetTiny`, `targetsNear`) and potential issues with animations (`animationLong`).

In short, while the page has been audited, the report indicates several high-priority accessibility barriers that could significantly hinder users with various disabilities.
