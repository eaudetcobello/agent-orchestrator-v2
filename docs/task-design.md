# Design behind the task experience

Proposed modules for [the UX checklist](../TODO.md). The interface names below illustrate the design. They are not implemented.

**Keep four questions independent.** Who does the work? What can happen next? What did the user agree to? What can the agent actually do? A task can be assigned to Claude, approved, waiting for a sequence, and unable to access the requested account at the same time. A single task status would lose that information.

For example, suppose Gmail answers a connection check while a task has an approved plan to read mail. The check reports **Connected**. The current work run doesn't receive that connector, so access reports **Unavailable for this run**. If the plan requires it, the task offers **Review access** and explains why. Changing the account requires fresh consent even if the plan text stays identical.

## Task navigation

**Interface** — Open a task by project and task ID, close it, or focus a milestone explicitly.

Keep this local to [App](../src/App.tsx) and [TaskGraph](../src/components/TaskGraph.tsx). Reuse the existing review queue for one task or many. Opening details changes the selected task and leaves the viewport alone. Following a prerequisite should let the user return to the previous task without losing their place in a review.

Cards, prerequisite links, and Next up can all open the same task. Whether a plan exists affects what appears inside. A new navigation framework would buy little here.

## Readiness and recommendations

**Interface** — Given the current project facts, ask for a task's available actions, reasons for refusals, named prerequisites, and recommended next action. Next up groups those same results across the project.

Deepen [Readiness](../src/shared/readiness.ts) in two steps.

1. **Decide what is allowed.** Include the active plan and changes chats currently checked separately in [lifecycle](../src/main/lifecycle.ts). Return a reason with the relevant task, chat, or decision ID so callers can offer a remedy without parsing text. Recheck current facts in the main process on every command, including sequence steps.
2. **Choose what to suggest.** A waiting Ask takes priority over Stop, which stays accessible. A finished run with an unmerged branch offers View changes before another Start. Otherwise follow task ownership and review state. A completed task can have no primary action.

Resolve prerequisites against the whole project, even when a filter hides a task. Keep [dependency ordering](../src/order.ts) separate from whether a person may start an individual task. Next up ranks questions, reviews, then human steps, with running work shown separately. Include chat Asks even when their chat is open. The [progress card](../src/progress.ts) intentionally omits those chats.

**Test through the interface** — A task with an unfinished prerequisite and an active plan chat names both. Once the chat ends, the refusal clears while the prerequisite remains visible. The card and Next up agree.

## Connection checks

**Interface** — Check enabled connections and return a dated report. Reading the latest report never starts another check.

Extend [connectorCheck](../src/main/connectorCheck.ts) to compare the requested connections with the answers, including individual connectors discovered under the signed-in account. Distinguish never checked, none enabled, no results, timed out, needs sign-in, failed, and connected. Return counts and recovery actions. An empty response still completes a check. Mark a report stale when configuration changes.

[Settings](../src/components/SettingsDialog.tsx) renders this report. It should never infer success from the spinner disappearing or infer permission from a tool count.

**Test through the interface** — Two identical checks produce distinct completion times. A connection missing from the second response loses its old success indicator.

## Agent access

**Interface** — Preview access for a particular chat or run. For each attempted operation, return allow, ask, or deny with the reason and affected account.

Put the seam where [Claude options](../src/main/claude.ts) select tools and [connectors](../src/main/connectors.ts). Use the same rules to describe and restrict access. Resolve the task override or project default, falling back to Ask first. Independent work can skip prompts only within the available permissions. A required account, operation, or scope outside the approved limits pauses for a new decision. An unavailable capability stays unavailable.

Apply the rules to project chat, changes chat, and automatic sequence steps as well as single runs. Today project chat and work can run shell commands with permission prompts bypassed. Label that broad access honestly. Only offer restricted inbox work when every route to the account is constrained, including shell access. Use an adapter with read-only credentials for read-only work. If the restriction cannot be enforced, refuse that mode.

**Test through the interface** — With a mock inbox, reading succeeds. Sending, moving, deleting, and switching accounts without consent leave the inbox unchanged. Repeat through chat and a sequence. Verify the preview matches each outcome.

## Plan review

**Interface** — Read the current proposal, answer a decision, or record a Verdict against the revision shown. Starting work is a separate command.

Keep the [Backlog plan](../src/main/backlog.ts) authoritative. Derive the short proposal from that revision and retain the reviewed snapshot for comparison. The [Verdict](../src/main/verdict.ts) already stores a plan hash. A hash can detect a change but cannot explain it. Show the difference from the reviewed snapshot, and discard summaries generated for older revisions.

Use [Asks](../src/main/asks.ts) to deliver live questions. Save consequential answers with the task because an Ask expires with its run or chat. Unresolved decisions about scope, risk, or outcome prevent approval. Request changes records the existing disapproved Verdict and opens the plan conversation.

Keep consent to an account and specific operations separate from the Verdict. Immediately before starting, compare the reviewed revision and access preview with current facts. Show expected effects and reversibility, including uncertainty. Revisit only the decision that changed.

**Test through the interface** — Approving starts zero runs. Editing the plan in another window invalidates the old review. Changing only the account preserves the plan Verdict but prevents reuse of the old account consent.

## Task ownership and progress

**Interface** — Read the next step, record progress, change who does the work, or finish a task. None of these commands implicitly starts an agent.

Keep status, acceptance criteria, and notes in Backlog. Store the chosen mode and resumable guidance by project and task. Use stable step IDs so edits and reordering preserve confirmed work. Manual mode exposes the checklist. Guided mode presents one instruction and its verification, waits for confirmation, and resumes at the first unfinished step. A chat answer alone never checks a step.

Changing mode preserves decisions and completed steps. If work is active, require it to finish or stop before switching. Retain any pending changes for review. [Sequences](../src/main/sequence.ts) must respect ownership at each step, including after a mode change. Pause at an unfinished human prerequisite before proceeding to its dependents.

Completion counts toward project progress regardless of who finished. [Milestone actions](../src/components/milestoneActions.tsx) currently infer a merge from any Done task. Use a recorded merge into the milestone or actual branch evidence to decide whether to offer a pull request.

**Test through the interface** — Complete one guided step, restart, switch to manual, and finish. The dependent task sees completion. No agent, branch, merge, or pull request appears.

## Run history

**Interface** — Follow a specific attempt, request a stop, or read its outcome later.

Give each attempt a stable identity at [run creation](../src/main/runs.ts), before the agent supplies a session ID. Connect its live activity and [Work log](../src/main/worklog.ts) entries to that identity. A late stop request must never cancel a retry. Distinguish a requested stop from a confirmed end.

Report confirmed effects, remaining work, unknown effects, and available recovery actions. Use recorded tool outcomes, commits, and changes as evidence. A last agent message or an earlier attempt's final summary cannot prove what this attempt changed. Keep the outcome readable after the live progress line disappears.

**Test through the interface** — Stop after one confirmed change and one operation with no response. History shows the first change and the second as unknown. Retrying leaves that record intact.

## What to build first

Start with Readiness and the connection report. Both remove guesswork from existing screens without changing who can act. Then separate plan review from access before adding sensitive operations. Introduce manual completion before guided steps so both use the same progress rules.

Keep presentation choices such as checkmarks, readable titles, button labels, and overflow menus in the renderer. They need no additional module. The [usability test](../TODO.md#usability-test--organize-my-inbox) checks whether people understand the behavior that the module tests verify.
