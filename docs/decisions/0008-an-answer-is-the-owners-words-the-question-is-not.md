# 0008. An answer is the owner's words, the question is not

Status: accepted
Date: 2026-12-24
Paths: bin/cycle, bin/lib.sh, bin/dashboard.py, dashboard/index.html
Keywords: cycle, question, answer, needs human, untrusted, prompt injection, resume

## What was chosen

When the purser or the shipwright cannot go on without a decision, its question is kept in the cycle record. The owner answers with `qtdeck cycle --answer <id> "<text>"` or the Answer button, and the same cycle goes on from the stage that asked. Finished stages are not repeated.

- **The answer is an instruction.** It stands in every later prompt of that cycle between BEGIN OWNER ANSWER and END OWNER ANSWER, as the owner's decision, within the project's hard rules.
- **The question is data.** A model wrote it after reading an issue anyone may have written, so it goes through `untrusted()` like the issue itself.
- **The dashboard can answer because it can already start a cycle.** Same pairing, same tab token, same yes, same daily budget. An answer changes no permission, path rule or limit.
- **Only a question the model asked is a question.** A stop the harness made (no turns left, no API key) needs a fix, not an answer.
- **2000 characters at most.** A longer answer is refused, never cut short.

## Options rejected, and what each costs

- **Put the answer in the ticket or the issue:** on a public repository anyone can write there, so an agent could not tell the owner's words from a stranger's.
- **Start a new cycle after answering:** the finished stages are paid for twice.

## What is hard to reverse

- Nothing. `question` and `answers` are extra fields in the record.

## What would make this wrong

- A question worded to talk the owner into a harmful answer. The page shows it as plain text and names the agent that asked, and the gates on the build stay the same whatever the answer says.
