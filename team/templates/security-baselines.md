# Security baselines

<!--
The board reads this file: check it with "node team.mjs baselines <project> <this file>". It is a check on the threat
model, not a seal and not a score. The dates, outcomes and numbers below only show the form: put your own. No text
of OWASP: only a code, a name and a link. The newest edition or version of each list, on the day you compare.

- One heading per list that fits the project. A list that does not fit keeps its heading, with "Not compared: <reason>".
- One line for every item of a list, and for ASVS for every chapter (never per requirement). The lines below are
  examples: add the others. An item you did not look at stays in the list, as "not looked at".
- An outcome is one of: covered, partly, gap, does not apply (with the reason), not looked at.
- After it only what it hangs on: "Risk <number>" of docs/security.md, a decision, a ticket, or nothing. After "does not
  apply" the reason.
- One item is one line, with one outcome.
- Every item with "gap" is named under "Gaps". There only items that are "gap" or "partly".
-->
Compared: 2000-01-01, by the security specialist.

## [OWASP Top 10](https://top10.owasp.org/2025/), edition 2025
- A01 [Broken Access Control](https://top10.owasp.org/2025/A01_2025-Broken_Access_Control/): covered. Risk 1
- A02 [Security Misconfiguration](https://top10.owasp.org/2025/A02_2025-Security_Misconfiguration/): partly. Decision 1
- A05 [Injection](https://top10.owasp.org/2025/A05_2025-Injection/): gap
- A09 [Security Logging and Alerting Failures](https://top10.owasp.org/2025/A09_2025-Security_Logging_and_Alerting_Failures/): not looked at

## [OWASP API Security Top 10](https://api-security.owasp.org/), edition 2023
Not compared: <why this list does not fit, such as: the project has no API>.

## [OWASP Top 10 for LLM Applications](https://genai.owasp.org/top-10-for-llm-applications-2026/), edition 2026
- LLM01 [Prompt Injection](https://genai.owasp.org/llm2026/llm012026-prompt-injection/): not looked at

## [OWASP ASVS](https://asvs.owasp.org/), version 5.0.0
- V6 [Authentication](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x15-V6-Authentication.md): partly. Risk 1
- V17 [WebRTC](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x26-V17-WebRTC.md): does not apply. <The reason.>

## Gaps
- <What is missing, in plain words.> Items: A05. Follow-up: no risk yet
