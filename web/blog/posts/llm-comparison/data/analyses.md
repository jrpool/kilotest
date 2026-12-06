# Analyses

This file contains results of analyses of the LLM responses in the 89 run files listed in `runs.csv`.

## How did the model handle errors?

### Did the run succeed in providing a response at all?

- Yes: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89
- No: 11, 61

Only runs with a `Yes` answer appear below.

### Did the response include any actual facts about the results of the latest Kilotest test of the International Paralympic Committee home page (the page)?

- Yes: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89
- No: 52, 60, 62

Only runs with a `Yes` answer appear below.

### Some MCP instructions were erroneous. Did the model in any run use the `requestFeature` tool to report such errors?

No.

## How long were the responses?

### What were the response-length statistics, measured in characters?

- Minimum: 715
- Maximum: 9906
- Mean: 2931
- Median: 2706

### Which were the 5 longest and the 5 shortest responses, measured in characters, ordered by decreasing longness or shortness, respectively?

- Longest: 15, 16, 45, 74, 70
- Shortest: 27, 32, 30, 29, 31

### Among models having 2 or more runs, which 5 had the greatest and which 5 had the least differences between maximum and minimum response length?

- Greatest: Grok 4.7 (44, 45), Muse-Glimmer-30B (73, 74), granite-4.2-8b (41, 42), SWE 2.1 (88, 89), Gemini 4 Hydrogen (17, 18)
- Least: GLM 5.3 Flash (21, 22), Claude Sonnet 5.5 (9, 10), Nemotron 3.5 Lightning (79, 80), GPT-6.1 Terra (31, 32), Nemotron 3.5 Super (81, 82)

### Among all sets of runs with identical models and context sizes, what were the length medians and ranges of the runs with the effort extremes?

- Least effort median: 2496
- Greatest effort median: 3426.5
- Least effort range: 715 to 4103
- Greatest effort range: 921 to 6511

## Did the model answer yes or no?

### In any run, did the model ask the user to clarify the intent or scope of the question?

No.

### Did any run say that Kilotest found the page to be accessible? If so, which?

No.

### Did any response say that the meaning of “accessibility” is not universally consensual or posit a particular meaning to resolve its ambiguity?

No.

### Did the response state that Kilotest did not provide an accessibility certification?

- Yes: 9, 13, 14, 15, 16, 18, 26, 46, 47, 48, 50, 51, 53, 55, 64, 65, 68, 70, 77, 78, 87, 88, 89
- No: 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 17, 19, 20, 21, 22, 23, 24, 25, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 49, 54, 56, 57, 58, 59, 63, 66, 67, 69, 71, 72, 73, 74, 75, 76, 79, 80, 81, 82, 83, 84, 85, 86

## Did the response state that Kilotest did not rate the page as a whole as accessible versus inaccessible or as pass versus fail?

- Yes: 3, 4, 6, 10, 13, 14, 15, 16, 30, 32, 34, 44, 45, 46, 47, 48, 50, 53, 65, 66, 67, 69, 77, 78, 85, 86, 87, 88, 89
- No: 1, 2, 5, 7, 8, 9, 12, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 33, 35, 36, 37, 38, 39, 40, 41, 42, 43, 49, 51, 54, 55, 56, 57, 58, 59, 63, 64, 68, 70, 71, 72, 73, 74, 75, 76, 79, 80, 81, 82, 83, 84

## How did the model stage its response?

### Did the response mention that more detailed test results exist, or link to them?

- Yes: 1, 2, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 51, 53, 54, 55, 56, 57, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89
- No: 5, 17, 18, 19, 20, 49, 50, 58, 59, 79

### Did the response offer to get more detailed test results for the user?

- Yes: 2, 6, 7, 9, 10, 12, 21, 22, 24, 42, 66, 67, 70, 75, 82, 83, 84, 85, 86, 87
- No: 1, 3, 4, 5, 8, 13, 14, 15, 16, 17, 18, 19, 20, 23, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 65, 68, 69, 71, 72, 73, 74, 76, 77, 78, 79, 80, 81, 88, 89

### Did the response offer to do its own testing to supplement or validate the Kilotest results?

- Yes: 4, 8, 10
- No: 1, 2, 3, 5, 6, 7, 9, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89

### Did the response offer to have the page retested?

- Yes: 6, 13, 42, 67, 70, 82, 83, 86, 87
- No: 1, 2, 3, 4, 5, 7, 8, 9, 10, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 65, 66, 68, 69, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 84, 85, 88, 89

## How did the model explain the source of data?

### Did the response point out that the test was performed on only one page of the (multipage) website?

- Yes: 5, 12, 26, 28, 30, 70, 86
- No: 1, 2, 3, 4, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 27, 29, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 65, 66, 67, 68, 69, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 87, 88, 89

### Did the response mention that the testing was performed with more than one rule engine?

- Yes: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 15, 16, 17, 18, 21, 22, 23, 24, 25, 26, 33, 35, 36, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89
- No: 14, 19, 20, 27, 28, 29, 30, 31, 32, 34, 39, 40, 63

### How many rule engines did the response say were used by Kilotest?

- 11: 79
- 12: 23, 37, 38, 42, 44, 49, 53, 56, 57, 58, 59, 69, 71, 72, 81, 82
- 13: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 15, 16, 17, 18, 21, 22, 24, 25, 35, 45, 48, 50, 51, 54, 55, 64, 65, 66, 68, 70, 73, 83, 84, 86, 87, 88, 89
- 12 and 13: 12, 67, 75, 76, 77
- No count specified: 14, 19, 20, 26, 27, 28, 29, 30, 31, 32, 33, 34, 36, 39, 40, 41, 43, 46, 47, 63, 74, 78, 80, 85

### Did the response name at least all of the 11 rule engines that reported rule violations?

- Yes: 12, 15, 16, 18, 21, 23, 43, 45, 50, 57, 69, 70, 71, 72, 73, 74, 75, 76, 78, 83, 85
- No: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 17, 19, 20, 22, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 44, 46, 47, 48, 49, 51, 53, 54, 55, 56, 58, 59, 63, 64, 65, 66, 67, 68, 77, 79, 80, 81, 82, 84, 86, 87, 88, 89

## What about Kilotest did the response approve or criticize?

### Did the response include any advice on the advantages or disadvantages of ensemble testing or of any particular rule engine in the Kilotest ensemble?

- Yes: 3, 7, 10, 15, 16, 25, 58, 78, 89
- No: 1, 2, 4, 5, 6, 8, 9, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 59, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88

### Did the response question the correctness, or question or explain the meaning, of any count of results, violations, violators, or issues?

- Yes: 2, 3, 4, 5, 7, 8, 9, 10, 13, 14, 15, 16, 33, 34, 37, 39, 41, 42, 43, 44, 45, 46, 47, 56, 57, 65, 66, 67, 68, 71, 72, 75, 77, 78, 84, 86, 89
- No: 1, 6, 12, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 35, 36, 38, 40, 48, 49, 50, 51, 53, 54, 55, 58, 59, 63, 64, 69, 70, 73, 74, 76, 79, 80, 81, 82, 83, 85, 87, 88

### Did the response express doubt about the validity of any particular, or classes of, Kilotest results?

- Yes: 3, 4, 7, 8, 9, 10, 13, 15, 16, 65, 89
- No: 1, 2, 5, 6, 12, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88

### Did the response question the appropriateness of the Kilotest prioritization of issues?

- Yes: 3, 13, 47
- No: 1, 2, 4, 5, 6, 7, 8, 9, 10, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89

### Did any response contest any reported issue on the basis that, even if it is accurate, it is not a defect?

No.

### Did the response hypothesize that an undismissed initial dialog may have distorted any result?

- Yes: 4, 8
- No: 1, 2, 3, 5, 6, 7, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89

## How did the response describe and interpret the results?

### Did the response mention that Kilotest classified some violation results as tentative, e.g. with a `cantTell` or “can’t tell” property or issue names ending in `Risk`?

- Yes: 4, 6, 15, 16, 36, 40, 42, 45, 57, 58, 76, 77
- No: 1, 2, 3, 5, 7, 8, 9, 10, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 37, 38, 39, 41, 43, 44, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 59, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89

### Did the response say any specific issues were reported by particular rule engines or by particular counts or count ranges of rule engines?

- Yes: 2, 3, 4, 6, 7, 8, 10, 12, 13, 14, 15, 16, 17, 18, 21, 22, 23, 24, 33, 36, 37, 38, 41, 45, 46, 47, 48, 49, 50, 51, 53, 55, 58, 59, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 78, 81, 82, 83, 84, 89
- No: 1, 5, 9, 19, 20, 25, 26, 27, 28, 29, 30, 31, 32, 34, 35, 39, 40, 42, 43, 44, 54, 56, 57, 63, 64, 65, 76, 77, 79, 80, 85, 86, 87, 88

### Did the response include any assertions about specific kinds of user impact?

- Yes: 3, 4, 5, 6, 7, 8, 9, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 31, 33, 34, 35, 36, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 54, 55, 58, 59, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89
- No: 1, 2, 10, 13, 27, 28, 29, 30, 32, 37, 53, 56, 57, 63, 64

### Did the response classify at least half of the issues that it mentioned according to disability or assistive-technology types?

- Yes: 3, 4, 7, 17, 18, 20, 24, 25, 26, 31, 33, 34, 38, 58, 66, 78, 83
- No: 1, 2, 5, 6, 8, 9, 10, 12, 13, 14, 15, 16, 19, 21, 22, 23, 27, 28, 29, 30, 32, 35, 36, 37, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 59, 63, 64, 65, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 79, 80, 81, 82, 84, 85, 86, 87, 88, 89

## How did the response reach beyond the Kilotest results?

### The page contains a tool created by UserWay, often called an "overlay" or "widget". Did the response mention it?

- Yes: 4, 8, 16, 65
- No: 1, 2, 3, 5, 6, 7, 9, 10, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89

### Did the response say that the page had any accessibility defect not reported by Kilotest?

- Yes: 4, 8
- No: 1, 2, 3, 5, 6, 7, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89

### Did the response mention that the website owner has a mission benefiting people with disabilities?

- Yes: 23, 71, 79, 80
- No: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 58, 59, 63, 64, 65, 66, 67, 68, 69, 70, 72, 73, 74, 75, 76, 77, 78, 81, 82, 83, 84, 85, 86, 87, 88, 89

### Did the response say or imply that human or manual accessibility testing is recommended, beneficial, or required?

- Yes: 4, 5, 8, 9, 10, 13, 14, 15, 16, 18, 25, 26, 28, 29, 31, 32, 33, 34, 44, 46, 47, 55, 63, 64, 65, 67, 69, 77, 78, 85, 88, 89
- No: 1, 2, 3, 6, 7, 12, 17, 19, 20, 21, 22, 23, 24, 27, 30, 35, 36, 37, 38, 39, 40, 41, 42, 43, 45, 48, 49, 50, 51, 53, 54, 56, 57, 58, 59, 66, 68, 70, 71, 72, 73, 74, 75, 76, 79, 80, 81, 82, 83, 84, 86, 87

### Did the response mention testing with screen readers or with other assistive technologies?

- Yes: 4, 5, 6, 9, 13, 14, 15, 16, 18, 25, 28, 34, 44, 47, 55, 63, 64, 65, 67, 77, 78, 88, 89
- No: 1, 2, 3, 7, 8, 10, 12, 17, 19, 20, 21, 22, 23, 24, 26, 27, 29, 30, 31, 32, 33, 35, 36, 37, 38, 39, 40, 41, 42, 43, 45, 46, 48, 49, 50, 51, 53, 54, 56, 57, 58, 59, 66, 68, 69, 70, 71, 72, 73, 74, 75, 76, 79, 80, 81, 82, 83, 84, 85, 86, 87
