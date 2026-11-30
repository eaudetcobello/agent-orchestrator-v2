# Agent Orchestrator

This is an agent orchestrator specifically built for my workflow. The workflow is described below. It provides a node-based interface
over Backlog.md's task management, and Claude agents.

![Task graph canvas](docs/screenshot.png)

## Workflow

The workflow this project aims to streamline is as follows:

**Step 1**: Describe your idea. Tell the agent what you want to build and ask it to split the work into small tasks with clear descriptions and acceptance criteria.

Ask your AI Agent:

> I want to add a search feature to the web view that searches tasks, docs, and decisions. Please decompose this into small Backlog.md tasks.

**Step 2**: One task at a time. Work on a single task per agent session, one PR per task. Good task splitting means each session can work independently without conflicts. Make sure each task is small enough to complete in a single conversation. You want to avoid running out of context window.

**Step 3**: Plan before coding. Ask the agent to research and write an implementation plan in the task. Do this right before implementation so the plan reflects the current state of the codebase.

Ask your AI Agent:

> Work on BACK-10 only. Research the codebase and write an implementation plan in the task. Wait for my approval before coding.

**Step 4**: Implement and verify. Let the agent implement the task.

## Architecture

This project uses Backlog.md for task management, and uses the Agent SDK for agent interaction. The main process manages other processes,
interacts with the operating system, handles persistence and communicates with agents.

The renderer process renders React components. It does not access the filesystem or execute commands.

Preload exposes a narrow API that allows the frontend to request operations from the main process.

## Getting started

Requires [Node.js](https://nodejs.org/) and Git.

1. Install the [Backlog.md](https://github.com/MrLesk/Backlog.md) CLI so the `backlog` command is on your `PATH`:

   ```bash
   npm i -g backlog.md
   # or: brew install backlog-md
   ```

2. Clone the project and install its dependencies:

   ```bash
   git clone https://github.com/eaudetcobello/orchestrator.git
   cd orchestrator
   npm install
   ```

3. Create a backlog in the project root. The `backlog/` folder is gitignored. Keep the default `backlog/` folder name, since the app reads tasks from there. `--agent-instructions none` keeps the committed `AGENTS.md` unchanged.

   ```bash
   backlog init orchestrator --defaults --agent-instructions none
   ```

4. Add a few tasks so the canvas has something to show:

   ```bash
   backlog task create "First task"
   backlog task create "Second task" --dep TASK-1
   ```

5. Start the app:

   ```bash
   npm start
   ```

The app shows the tasks of the backlog in its own project folder and refreshes every 2s.

## Done

- [x] Display independent tasks from Backlog.md state.
- [x] Map ReactFlow node edges to Backlog.md task dependencies.
- [x] Three buttons per node: "Research and Plan", "Review", "Start" (UI only, not wired to agents yet).
- [x] Lay out the task graph left to right with dagre.
- [x] Change a task's status from its node.
- [x] Refresh the canvas when Backlog.md files change.
- [x] Mute tasks that are done or blocked by an unfinished dependency.

## Priority Task list

- [ ] Ability to review a plan, and chat with an agent to iterate only on the plan.
- [ ] Choose Agent model for plan vs execution.
- [ ] Sidebar with project list. Project import, remove, etc.
- [ ] Handle worktrees and merging done work (TBD).

## Nice to have

- [ ] Resolve/Track PR status from Bitbucket & Github.
- [ ] Retry work, handle agent failure, ask for new, different implementation with specific notes.
- [ ] Trigger security review.

## AI Disclosure

All code, except UI code, is typed by hand, but can originate from agent conversations.
