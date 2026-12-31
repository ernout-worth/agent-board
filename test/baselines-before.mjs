// The form of docs/security-baselines.md from before AB-306, kept as it was: the template and the comparison of the invented
// demo shop, each with what the board read from it then. A file in that form has to read the same for ever, so nothing here changes.

export const TEMPLATE = [
  '# Security baselines',
  '',
  '<!--',
  'The board reads this file: check it with "node team.mjs baselines <project> <this file>". It is a check on the threat',
  'model, not a seal and not a score. The dates, outcomes and numbers below only show the form: put your own. No text',
  'of OWASP: only a code, a name and a link. The newest edition or version of each list, on the day you compare.',
  '',
  '- One heading per list that fits the project. A list that does not fit keeps its heading, with "Not compared: <reason>".',
  '- One line for every item of a list, and for ASVS for every chapter (never per requirement). The lines below are',
  '  examples: add the others. An item you did not look at stays in the list, as "not looked at".',
  '- An outcome is one of: covered, partly, gap, does not apply (with the reason), not looked at.',
  '- After it only what it hangs on: "Risk <number>" of docs/security.md, a decision, a ticket, or nothing. After "does not',
  '  apply" the reason.',
  '- One item is one line, with one outcome.',
  '- Every item with "gap" is named under "Gaps". There only items that are "gap" or "partly".',
  '-->',
  'Compared: 2000-01-01, by the security specialist.',
  '',
  '## [OWASP Top 10](https://top10.owasp.org/2025/), edition 2025',
  '- A01 [Broken Access Control](https://top10.owasp.org/2025/A01_2025-Broken_Access_Control/): covered. Risk 1',
  '- A02 [Security Misconfiguration](https://top10.owasp.org/2025/A02_2025-Security_Misconfiguration/): partly. Decision 1',
  '- A05 [Injection](https://top10.owasp.org/2025/A05_2025-Injection/): gap',
  '- A09 [Security Logging and Alerting Failures](https://top10.owasp.org/2025/A09_2025-Security_Logging_and_Alerting_Failures/): not looked at',
  '',
  '## [OWASP API Security Top 10](https://api-security.owasp.org/), edition 2023',
  'Not compared: <why this list does not fit, such as: the project has no API>.',
  '',
  '## [OWASP Top 10 for LLM Applications](https://genai.owasp.org/top-10-for-llm-applications-2026/), edition 2026',
  '- LLM01 [Prompt Injection](https://genai.owasp.org/llm2026/llm012026-prompt-injection/): not looked at',
  '',
  '## [OWASP ASVS](https://asvs.owasp.org/), version 5.0.0',
  '- V6 [Authentication](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x15-V6-Authentication.md): partly. Risk 1',
  '- V17 [WebRTC](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x26-V17-WebRTC.md): does not apply. <The reason.>',
  '',
  '## Gaps',
  '- <What is missing, in plain words.> Items: A05. Follow-up: no risk yet',
  '',
].join('\n');

export const TEMPLATE_READ = {
  "state": "compared",
  "compared": "2000-01-01",
  "by": "the security specialist",
  "problems": [],
  "lists": [
    [
      "OWASP Top 10",
      "2025",
      null,
      "A01 | covered | Risk 1 | 1",
      "A02 | partly | Decision 1",
      "A05 | gap | ",
      "A09 | not looked at | "
    ],
    [
      "OWASP API Security Top 10",
      "2023",
      "<why this list does not fit, such as: the project has no API>."
    ],
    [
      "OWASP Top 10 for LLM Applications",
      "2026",
      null,
      "LLM01 | not looked at | "
    ],
    [
      "OWASP ASVS",
      "5.0.0",
      null,
      "V6 | partly | Risk 1 | 1",
      "V17 | does not apply | <The reason.>"
    ]
  ],
  "gaps": [
    [
      "<What is missing, in plain words.>",
      "A05",
      "",
      ""
    ]
  ]
};

export const DEMO = [
  '# Security baselines of the demo shop',
  '',
  'Compared: 2026-12-12, by the security specialist.',
  '',
  '## [OWASP Top 10](https://top10.owasp.org/2025/), edition 2025',
  '- A01 [Broken Access Control](https://top10.owasp.org/2025/A01_2025-Broken_Access_Control/): covered. Risk 2',
  '- A02 [Security Misconfiguration](https://top10.owasp.org/2025/A02_2025-Security_Misconfiguration/): partly. ADR-0006',
  '- A03 [Software Supply Chain Failures](https://top10.owasp.org/2025/A03_2025-Software_Supply_Chain_Failures/): not looked at',
  '- A04 [Cryptographic Failures](https://top10.owasp.org/2025/A04_2025-Cryptographic_Failures/): covered. Risk 3',
  '- A05 [Injection](https://top10.owasp.org/2025/A05_2025-Injection/): covered. Risk 6',
  '- A06 [Insecure Design](https://top10.owasp.org/2025/A06_2025-Insecure_Design/): partly. Risk 1, ticket #3',
  '- A07 [Authentication Failures](https://top10.owasp.org/2025/A07_2025-Authentication_Failures/): gap. Risk 4',
  '- A08 [Software or Data Integrity Failures](https://top10.owasp.org/2025/A08_2025-Software_or_Data_Integrity_Failures/): covered. ADR-0005',
  '- A09 [Security Logging and Alerting Failures](https://top10.owasp.org/2025/A09_2025-Security_Logging_and_Alerting_Failures/): gap',
  '- A10 [Mishandling of Exceptional Conditions](https://top10.owasp.org/2025/A10_2025-Mishandling_of_Exceptional_Conditions/): partly. Risk 5, ticket #2',
  '',
  '## [OWASP API Security Top 10](https://api-security.owasp.org/editions/2023/en/0x11-t10/), edition 2023',
  '- API1 [Broken Object Level Authorization](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/): covered. Risk 2',
  '- API2 [Broken Authentication](https://api-security.owasp.org/editions/2023/en/0xa2-broken-authentication/): gap. Risk 4',
  '- API3 [Broken Object Property Level Authorization](https://api-security.owasp.org/editions/2023/en/0xa3-broken-object-property-level-authorization/): covered. Risk 1',
  '- API4 [Unrestricted Resource Consumption](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/): gap. Ticket #2',
  '- API5 [Broken Function Level Authorization](https://api-security.owasp.org/editions/2023/en/0xa5-broken-function-level-authorization/): partly. Risk 9',
  '- API6 [Unrestricted Access to Sensitive Business Flows](https://api-security.owasp.org/editions/2023/en/0xa6-unrestricted-access-to-sensitive-business-flows/): partly. Risk 5',
  '- API7 [Server Side Request Forgery](https://api-security.owasp.org/editions/2023/en/0xa7-server-side-request-forgery/): does not apply. The shop fetches no address that a visitor gives.',
  '- API8 [Security Misconfiguration](https://api-security.owasp.org/editions/2023/en/0xa8-security-misconfiguration/): partly. ADR-0006',
  '- API9 [Improper Inventory Management](https://api-security.owasp.org/editions/2023/en/0xa9-improper-inventory-management/): not looked at',
  '- API10 [Unsafe Consumption of APIs](https://api-security.owasp.org/editions/2023/en/0xaa-unsafe-consumption-of-apis/): covered. Risk 3',
  '',
  '## [OWASP Top 10 for LLM Applications](https://genai.owasp.org/top-10-for-llm-applications-2026/), edition 2026',
  'Not compared: the shop works with no AI model, so this list does not fit.',
  '',
  '## [OWASP ASVS](https://asvs.owasp.org/), version 5.0.0',
  '- V1 [Encoding and Sanitization](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x10-V1-Encoding-and-Sanitization.md): covered',
  '- V2 [Validation and Business Logic](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x11-V2-Validation-and-Business-Logic.md): partly',
  '- V3 [Web Frontend Security](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x12-V3-Web-Frontend-Security.md): covered',
  '- V4 [API and Web Service](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x13-V4-API-and-Web-Service.md): covered',
  '- V5 [File Handling](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x14-V5-File-Handling.md): does not apply. Nobody uploads a file.',
  '- V6 [Authentication](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x15-V6-Authentication.md): gap. Risk 4',
  '- V7 [Session Management](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x16-V7-Session-Management.md): partly',
  '- V8 [Authorization](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x17-V8-Authorization.md): covered',
  '- V9 [Self-contained Tokens](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x18-V9-Self-contained-Tokens.md): does not apply. The shop uses none.',
  '- V10 [OAuth and OIDC](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x19-V10-OAuth-and-OIDC.md): does not apply. Nobody signs in through another service.',
  '- V11 [Cryptography](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x20-V11-Cryptography.md): covered',
  '- V12 [Secure Communication](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x21-V12-Secure-Communication.md): covered',
  '- V13 [Configuration](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x22-V13-Configuration.md): not looked at',
  '- V14 [Data Protection](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x23-V14-Data-Protection.md): covered',
  '- V15 [Secure Coding and Architecture](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x24-V15-Secure-Coding-and-Architecture.md): not looked at',
  '- V16 [Security Logging and Error Handling](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x25-V16-Security-Logging-and-Error-Handling.md): gap',
  '- V17 [WebRTC](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x26-V17-WebRTC.md): does not apply. The shop has no calls.',
  '',
  '## Gaps',
  '- Shop staff log in with a password only. Items: A07, API2, V6. Follow-up: Risk 4',
  '- Nothing limits how often someone can try to sign in. Items: API4. Follow-up: ticket #2',
  '- Nobody is warned when signing in or paying fails many times in a row. Items: A09, V16. Follow-up: no risk yet',
  '',
].join('\n');

export const DEMO_READ = {
  "state": "compared",
  "compared": "2026-12-12",
  "by": "the security specialist",
  "problems": [],
  "lists": [
    [
      "OWASP Top 10",
      "2025",
      null,
      "A01 | covered | Risk 2 | 2",
      "A02 | partly | ADR-0006",
      "A03 | not looked at | ",
      "A04 | covered | Risk 3 | 3",
      "A05 | covered | Risk 6 | 6",
      "A06 | partly | Risk 1, ticket #3 | 1",
      "A07 | gap | Risk 4 | 4",
      "A08 | covered | ADR-0005",
      "A09 | gap | ",
      "A10 | partly | Risk 5, ticket #2 | 5"
    ],
    [
      "OWASP API Security Top 10",
      "2023",
      null,
      "API1 | covered | Risk 2 | 2",
      "API2 | gap | Risk 4 | 4",
      "API3 | covered | Risk 1 | 1",
      "API4 | gap | Ticket #2",
      "API5 | partly | Risk 9 | 9",
      "API6 | partly | Risk 5 | 5",
      "API7 | does not apply | The shop fetches no address that a visitor gives.",
      "API8 | partly | ADR-0006",
      "API9 | not looked at | ",
      "API10 | covered | Risk 3 | 3"
    ],
    [
      "OWASP Top 10 for LLM Applications",
      "2026",
      "the shop works with no AI model, so this list does not fit."
    ],
    [
      "OWASP ASVS",
      "5.0.0",
      null,
      "V1 | covered | ",
      "V2 | partly | ",
      "V3 | covered | ",
      "V4 | covered | ",
      "V5 | does not apply | Nobody uploads a file.",
      "V6 | gap | Risk 4 | 4",
      "V7 | partly | ",
      "V8 | covered | ",
      "V9 | does not apply | The shop uses none.",
      "V10 | does not apply | Nobody signs in through another service.",
      "V11 | covered | ",
      "V12 | covered | ",
      "V13 | not looked at | ",
      "V14 | covered | ",
      "V15 | not looked at | ",
      "V16 | gap | ",
      "V17 | does not apply | The shop has no calls."
    ]
  ],
  "gaps": [
    [
      "Shop staff log in with a password only.",
      "A07,API2,V6",
      "4",
      ""
    ],
    [
      "Nothing limits how often someone can try to sign in.",
      "API4",
      "",
      "2"
    ],
    [
      "Nobody is warned when signing in or paying fails many times in a row.",
      "A09,V16",
      "",
      ""
    ]
  ]
};
