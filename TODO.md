# UI and UX improvements

**Goal** — A first-time user can find the next step, predict what a click will do, and decide how much work to delegate.

**Use progressive disclosure on task nodes.** Keep the title, current state, and next action easy to scan. Most controls and explanations can stay hidden until they’re relevant. Give users clear cues, such as a clickable title or a visible overflow menu, to discover more actions and details.

These priorities are proposals based on one first-time user's experience with an inbox project. Test the changes against the same scenario while preserving the graph and shortcuts for experienced users.

See [Design behind the task experience](docs/task-design.md) for the proposed modules, their interfaces, and how to test them. Each item links to its design notes.

## P0 — Make the current workflow understandable

### Opening a task

- [x] Open task details with a single click, even when there's no plan. Move **Focus milestone** to the task's right-click menu. Keep the graph in place when the user closes the task. — [Task navigation](docs/task-design.md#task-navigation)
- [x] Keep task titles readable. Give completed tasks a checkmark and show unfinished prerequisites by name with a link to open them. — [Readiness and recommendations](docs/task-design.md#readiness-and-recommendations)
- [x] Explain why an action is unavailable and what to do next. A tooltip on hover or keyboard focus is enough. For example, **Start** can show “Approve the plan before starting work.” Unfinished prerequisites set the sequence order and still allow individual runs. — [Readiness and recommendations](docs/task-design.md#readiness-and-recommendations)

### Feedback and trust

- [x] Always show a result after **Check connections**, even when the list is empty or unchanged. Include the last check time, counts, and a next step for sign-in, timeout, failure, or no connectors found. — [Connection checks](docs/task-design.md#connection-checks)
- [x] Let agents request connector operations inline. Remember verified approvals per project and operation, ask each time for unverified accounts, and let users revoke access from the project menu. — [Agent access](docs/task-design.md#agent-access)
- [ ] *(Postponed)* Mark chats and runs that can edit files or run commands with an icon, without explanatory text. Show it only where that access applies: project chat, changes chat on an unmerged branch, and work runs. Read-only chats and research get no marker. — [Agent access](docs/task-design.md#agent-access)
- [ ] Show when work starts, what it's doing, and how to stop it. After completion, failure, or cancellation, summarize what changed, what remains, and what the user can do next. Distinguish stopping from undoing. — [Run history](docs/task-design.md#run-history)

## P1 — Make each decision easier

### Task cards

- [ ] Show one primary action for the current state. Move model selection and less common actions into the overflow menu. — [Readiness and recommendations](docs/task-design.md#readiness-and-recommendations)

| Task state | Primary action |
| --- | --- |
| No plan yet | Create plan |
| Claude needs input | Answer question |
| Plan ready | Review plan |
| Plan approved | Start work, named for the action when possible |
| Running | Stop |
| Work ready for review | View changes |

### Plan review

- [ ] Lead with a short proposal covering the intended outcome, steps, assumptions, open decisions, and what success looks like. Keep the full implementation plan expandable. — [Plan review](docs/task-design.md#plan-review)
- [ ] Use the existing question UI to ask about choices that affect scope, risk, or outcome. For an inbox project, ask which account to use and which messages should stay visible. Surface these questions before approval. — [Plan review](docs/task-design.md#plan-review)
- [ ] Replace **Disapprove** with **Request changes** and open the conversation. When the proposal changes, highlight what changed and ask for approval again. — [Plan review](docs/task-design.md#plan-review)
- [ ] Explain that approving a plan leaves it ready to run. Before consequential work starts, show the affected account, scope, expected changes, and whether they can be undone. — [Plan review](docs/task-design.md#plan-review) · [Agent access](docs/task-design.md#agent-access)

### Human-owned tasks

- [ ] Offer **I'll do it myself** alongside **Do it for me**. Let users keep notes, follow a checklist, and mark a task done without research or an agent run. Completion should count toward project progress and satisfy dependencies. — [Task ownership and progress](docs/task-design.md#task-ownership-and-progress)

## P2 — Expand how people work with Claude

- [ ] Add **Guide me**. Give one instruction at a time, explain how to check the result, and wait for the user to continue. Allow questions and resuming later. — [Task ownership and progress](docs/task-design.md#task-ownership-and-progress)
- [ ] Let users switch how a task is handled without losing decisions or progress. Switching should never launch work automatically. — [Task ownership and progress](docs/task-design.md#task-ownership-and-progress)
- [ ] Add a **Next up** view alongside the graph. Prioritize unanswered questions, proposals awaiting review, and the user's next task. Show running work separately. — [Readiness and recommendations](docs/task-design.md#readiness-and-recommendations)
- [ ] Explore project defaults with per-task overrides for **Ask first**, **Work within my approval**, and **Work independently**. Default new users to **Ask first**. — [Agent access](docs/task-design.md#agent-access)

**Before enabling sensitive account actions**, enforce the displayed limits in the application. Verify that a read-only inbox task cannot move, delete, or send email, even if Claude attempts it. Pause for approval when the requested scope changes. — [Agent access](docs/task-design.md#agent-access)

## Usability test — Organize my inbox

Use a mock inbox with sample messages. Give a first-time user the goal and let them work without coaching. Before key clicks, ask “What do you expect will happen?”

- [ ] Can they open a task and identify the next step without a hint? — [Task navigation](docs/task-design.md#task-navigation) · [Readiness and recommendations](docs/task-design.md#readiness-and-recommendations)
- [ ] Can they explain why a task is waiting and find its prerequisite? — [Readiness and recommendations](docs/task-design.md#readiness-and-recommendations)
- [ ] Can they tell whether the connection check succeeded and whether this task can use the account? — [Connection checks](docs/task-design.md#connection-checks) · [Agent access](docs/task-design.md#agent-access)
- [ ] Can they correct an assumption and explain what approval permits before starting work? — [Plan review](docs/task-design.md#plan-review) · [Agent access](docs/task-design.md#agent-access)
- [ ] Can they finish a task themselves or get step-by-step help without delegating it? — [Task ownership and progress](docs/task-design.md#task-ownership-and-progress)
- [ ] Can they stop a run and tell what already changed? — [Run history](docs/task-design.md#run-history)

Record the first point of hesitation, any mismatches between predictions and outcomes, and where the user needed help. Retest those moments after each round of changes.
