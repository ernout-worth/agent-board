# Security baselines

<!--
The board reads this file: check it with "node team.mjs baselines <project> <this file>". It is a check on the threat
model, not a seal and not a score. The dates, outcomes and numbers below only show the form: put your own. The newest
edition or version of each baseline, on the day you compare. A project that chose to use no baseline has only the line "None."

A baseline
- One heading each, with its link and its edition or version. Right under it only what applies:
  "Compared: <YYYY-MM-DD>, by the security specialist." Without it the date at the top of this file holds.
  "Not compared yet." for one that fits and is still to be done. "Not compared: <reason>" for one that does not fit.
  "Replaces: edition <year>." or "Replaces: <name>, version <number>." under a newer edition. The old one stays in the file, and
  counts until the new one is compared.
  "No longer used since: <YYYY-MM-DD>." for one the project dropped. What was compared stays in the file.
- Groups, when the source has them: "### <name>". Then every item stands in one.

What may be copied
- OWASP: only a code, a name and a link. No text.
- A paid standard, and every list that takes over text of one: the code, a link and a name in your own words. No text, also not the title.
- Any other source: read its licence first. In doubt: the code, a link and your own words, and ask the lead.

An item
- One line for every item, and for ASVS for every chapter (never per requirement). The lines below are examples: add the
  others. An item you did not look at stays in the list, as "not looked at".
- The code is that of the source, such as A01, S6.1 or 5.01.01.
- An outcome is one of: covered, partly, gap, does not apply (with the reason), not looked at, arranged elsewhere (with the place).
- After it only what it hangs on: "Risk <number>" of docs/security.md, a decision, a ticket, a file of the project between backticks,
  or nothing. Something covered has proof: a file with its test, a decision or a risk.
- "arranged elsewhere. <where>. Until: <YYYY-MM-DD>." The same place is written the same every time. Has the source no end
  date? Then "Check again:" in its place.
- Last, only when it applies: "Checked: <YYYY-MM-DD>." when it was checked on another day than the baseline, and
  "Check again: every <n> months, <reason>." when it gets old by itself.

A question for the user, and their answer
- What the code and the documents don't say, and the user or the organisation may know, is a question at its item. The item keeps its
  outcome: nobody looked and it is not settled, so it stays "not looked at".
- Each is a comment of its own, on one line right under the item: the sign that opens a comment, a space, one of the lines below, a
  space, and the sign that closes it. The example is under A09.
    Question: <the question, about one thing> Why: <why the code and the documents don't say it>
    Answered by the user, <YYYY-MM-DD>: “<their words>”
    Answered by the user, <YYYY-MM-DD>. The answer is not in this file.
- At most one question and one answer per item. The last of the two decides: a question last waits for an answer, an answer last is
  answered. Asked again later? The question then stands under the old answer.
- Never one of the two comment signs in a question or an answer, and nothing behind the comment on its line. An answer is no proof.

A gap
- Every item with "gap" is named under "Gaps". There only items that are "gap" or "partly".
- Is a code in this file more than once? Then the name of the baseline stands before it, and the edition when that name is there
  twice: "Items: A05, OWASP Top 10 2021 A05".
- "Follow-up: the organisation." for a gap that is not for the software. Then no risk and no ticket stands next to it.
-->
Compared: 2000-01-01, by the security specialist.

## [OWASP Top 10](https://top10.owasp.org/2025/), edition 2025
- A01 [Broken Access Control](https://top10.owasp.org/2025/A01_2025-Broken_Access_Control/): covered. Risk 1, `src/<file>`, `test/<file>`
- A02 [Security Misconfiguration](https://top10.owasp.org/2025/A02_2025-Security_Misconfiguration/): partly. Decision 1
- A03 [Software Supply Chain Failures](https://top10.owasp.org/2025/A03_2025-Software_Supply_Chain_Failures/): covered. Decision 2. Check again: every 6 months, <why it gets old by itself>.
- A05 [Injection](https://top10.owasp.org/2025/A05_2025-Injection/): gap
- A09 [Security Logging and Alerting Failures](https://top10.owasp.org/2025/A09_2025-Security_Logging_and_Alerting_Failures/): not looked at
  <!-- Question: <who reads the warning when signing in fails many times>? Why: <the code writes it down and nothing here says who reads it>. -->

## [OWASP API Security Top 10](https://api-security.owasp.org/), edition 2023
Not compared: <why this list does not fit, such as: the project has no API>.

## [OWASP Top 10 for LLM Applications](https://genai.owasp.org/top-10-for-llm-applications-2026/), edition 2026
Not compared yet.

## [OWASP ASVS](https://asvs.owasp.org/), version 5.0.0
- V6 [Authentication](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x15-V6-Authentication.md): partly. Risk 1. Checked: 2000-01-03.
- V17 [WebRTC](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x26-V17-WebRTC.md): does not apply. <The reason.>

## [<Another baseline that this project uses>](https://example.org/), version 1.0
Compared: 2000-01-02, by the security specialist.

### <The first group>
- 5.01.01 [<In your own words>](https://example.org/5.01.01): arranged elsewhere. <The document that says so>. Until: 2001-01-01.
- 5.01.02 [<In your own words>](https://example.org/5.01.02): gap

### <The next group>
- 5.02.01 [<In your own words>](https://example.org/5.02.01): not looked at

## Gaps
- <What is missing, in plain words.> Items: A05. Follow-up: no risk yet
- <What is missing at the organisation.> Items: 5.01.02. Follow-up: the organisation.
