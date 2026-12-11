# Agent Orchestrator



[![CI](https://github.com/eaudetcobello/agent-orchestrator-v2/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/eaudetcobello/agent-orchestrator-v2/actions/workflows/ci.yml)
[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey)
[![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Claude Agent SDK](https://img.shields.io/badge/Claude-Agent%20SDK-D97757?logo=anthropic&logoColor=white)](https://docs.claude.com/en/api/agent-sdk/overview)
[![Backlog.md](https://img.shields.io/badge/tasks-Backlog.md-black)](https://github.com/MrLesk/Backlog.md)

This is an agent orchestrator specifically built for my workflow. The workflow is described below. It provides a node-based interface
over Backlog.md's task management, and Claude agents.

https://github.com/user-attachments/assets/6f7be100-7455-485b-b91e-777dcd598d79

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
Each IPC operation and event is declared once, in the `Invokes` and `Events` types of `src/shared/ipc.ts`. Its name is its channel, the preload script builds `window.electronAPI` from the name lists, and the type checker fails when a main process handler is missing or does not match its declaration. The payload types are in `src/shared/types.ts`.

Main process modules (`src/main/`):

- `slackImport.ts`: Import from Slack, with its prompt in `prompts/slack-import.md`.
- `projects.ts` and `db.ts`: the imported projects, the selected project, the task sessions, the model choices of tasks and chats, the plan reviews, the work log and the chat messages, in a SQLite database in the app's user data folder.
- `settings.ts`: the app settings, shared by every project, and the model a task uses for each kind.
- `backlog.ts`: task reads and edits through the `backlog` CLI, and the file watcher of the selected project.
- `runs.ts`: the agent run of each task, with its state and last step. Runs keep going when another project is selected. The last run of each task is saved, and the work log records how each run ended. A run the app quit or crash cut short shows as failed, with its last step.
- `lifecycle.ts`: when a research or work run may start, what a done run must leave behind, and the merge of a done work run.
- `worktree.ts`: the git worktree and branch of each work run.
- `sequence.ts`: research or work runs on a list of tasks, one after another.
- `chat.ts`: the chat of each task, each milestone and the project, streamed to the renderer.
- `changes.ts`: the label and agent context of a changes chat message, rebuilt with `gitdiff-parser` from the diff of the changes the renderer names.
- `worklog.ts`, `taskEvent.ts` and `recap.ts`: the work log of what happened to the tasks, from the user or a sequence, and its AI daily recap. `lifecycle.ts` logs research, start and merge itself, with their cause and, for a merge, its commit.
- `claude.ts` and `prompts/`: the Agent SDK options and prompts of each kind of agent.
- `asks.ts`: the ask layer, which holds every question an agent waits on the user for, of any kind, shows it on its run or chat and settles it on the user's answer, or when the run stops or the chat answer ends. `askTools.ts` gives every run and chat the two ways to ask built on it: the `request_folder` tool of `folders.ts` and the AskUserQuestion handler of `questions.ts`.
- `folderAccess.ts`: FolderAccess, which decides whether an agent of a project may use a folder outside it, and keeps the approved folders of each project.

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

3. Create a backlog in the project root. The `backlog/` folder is gitignored. `--agent-instructions none` keeps the committed `AGENTS.md` unchanged.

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

6. Press the `+` next to Projects in the sidebar and choose the project folder.

Run the unit tests with `npm test`.

## Features

### Projects

- The sidebar lists the imported projects. A project is a folder that holds `backlog/` or `.backlog/` with a `config.yml`. Importing another folder shows an error under the list.
- The + button of the sidebar opens a menu: Import folder imports a folder as above. Import from Slack asks for a Slack thread link, then for a parent folder. Claude reads the thread through the claude.ai Slack connector (read tools only), names the project with a short slug and splits the work into small tasks with acceptance criteria and dependencies. The app then creates the folder `<parent>/<slug>` as a git repository with a backlog, creates the tasks, commits them and imports the project. The agent uses the default research model.
- The ⋯ button of a project opens a menu. Folders and connectors lists approved folders and remembered connector operations. Change folder points the project at another folder, for example after the folder moved, and renames the project after it. The folder must hold a backlog, and no other project may use it. The project keeps its chats, models and work log: the app copies the Claude Code transcripts of its chats to the new folder so the chats resume. Change folder is refused while an agent or a sequence of the project runs. Remove from the list forgets the project.
- Selecting a project shows its tasks and watches its backlog files, so the canvas follows every change. The app selects it again at the next start.
- Removing a project forgets its chats and model choices and stops its agents. The folder stays on disk.

### Canvas

- The tasks are laid out left to right with dagre. An arrow goes from a task to each task that depends on it. The Graph layout setting chooses whether an arrow may cross other cards or follows the path dagre keeps around them.
- A node shows the task id, its status (a dropdown that changes it), its title, the state of its agent run and one button for the next step: Create plan, Review plan or Start work. Stop, Answer and the changes of finished work show in the run's status line instead, and a Done task shows no button. The overflow menu (`...`) holds every action and the models. A green check next to the id marks a Done task. Hover over a disabled button or focus it with the keyboard to see why it’s unavailable.
- In task details, click an unfinished prerequisite to open it, even when the graph hides it. Use **Back** to return to the previous task and resume a milestone review where you left off.
- Right-click a node to chat about the task or its milestone, to archive the task, or to hide every task that depends on it. A folded node shows how many tasks it hides, and its menu shows them again.
- Chat about this task opens a task chat in a modal. Its agent has its own session, separate from the plan chat, uses the task's research model (the default task chat model when Default), and keeps to that task. Chat about this milestone opens the milestone chat, and is disabled for a task without a milestone.
- The Filter button shows all tasks or the tasks of one milestone, and Color by milestone gives the tasks of each milestone the same border color.
- Click a task to open its details, even before it has a plan. Close the dialog to return to the same spot in the graph. In **All tasks**, right-click a task and choose **Focus milestone** to show and fit that milestone's tasks.

### Agent runs

![The changes view of a done work run, before its merge](docs/screenshots/changes.png)

- Research starts a research run: the agent reads the project (Read, Glob, Grep), the backlog and Loom, can ask you questions (see Agent questions), and writes the implementation plan into the task. It has no shell and cannot edit files. A run that ends without a new plan fails. Research is refused while a done work run of the task is not merged.
- Start requires an approved plan and becomes available when the task has no active run and neither the plan chat nor the changes chat is answering. Unfinished dependencies do not block it: they only set the order of sequences. It starts a work run in the git worktree `<project>/.worktrees/<task id>` on the branch `<task id>-<title slug>`. A task in a milestone starts from its milestone branch, `<milestone id>-<title slug>`, which is created from the current `HEAD` when it does not exist. A task without a milestone starts from the current `HEAD`. The agent has every tool with no permission prompts, commits in the worktree and writes the task's final summary, leaving it In Progress. Backlog edits go to the main checkout, so the canvas shows them live. A run that leaves uncommitted changes or no final summary fails. Once the work is done, or the task is Done, Start shows a check and stays clickable to work on the task again. Before it adds a worktree, the app adds `.worktrees/` to the project's `.gitignore` unless git already ignores it.
- While a run is active, the node shows the last step of the agent and a Stop button. Hovering the step shows when the run started. Stop names that run, so a late click never stops a later run of the task. After Stop, the node shows Stopping until the agent ends (the SDK ends it within 7 s; the app marks it stopped after 10 s at most), and Start and Research stay unavailable meanwhile. Stopping ends the agent: the changes it made so far stay. A finished run shows done, failed (with the error) or stopped.
- A done work run with an unmerged branch shows Merge. While the changes chat answers, the button reads View changes and the merge must wait. Both labels open the changes view: the commits of the task branch and the diff of every file it changed since it left its merge target, side by side or in one column. The Merge button of the view merges the task branch into its merge target, sets the task Done, then removes the worktree and the branch. The merge target of a task in a milestone is its milestone branch, so each milestone collects its tasks for one pull request; the target of a task without a milestone is the project's current branch. Hovering Merge shows the target, and the view's description and the node's Merge button name it. A merge into a milestone branch runs where that branch is checked out: the project root when it has it, otherwise the worktree `<project>/.worktrees/milestones/<branch>`, created on the first merge and kept for the next ones, so the root checkout never changes. A failed merge shows its error in the view. Merge stays available after an app restart: the app saves the last run of each task.
- The changes view has a chat sidebar, which the Chat button of its header shows or hides. Drag in the line-number margin of a file to select lines: a toast offers Chat about these changes, which opens the chat with those lines attached to your next message. The Chat about these changes button of the header attaches all the changes of the branch instead. The attachment shows above the text box until it is sent or removed, and the sent message starts with what it was about. The renderer sends which changes the view shows (the unmerged branch or a merge) and what was picked, by file path and line numbers; the main process reads the diff again and gives the agent the picked part, with the diff of all the changes cut at 200,000 characters. Every message tells the agent which changes it is about and where their files are: the task's worktree for an unmerged branch, the project for a merge. On an unmerged branch the agent can also edit files and run commands: it changes files in the task's worktree only and commits each change on the task branch, and the diff of the view is read again after each of its tool calls and when its answer ends, so its edits show as it works. A message to it is refused while a run works on the task, and Start and Merge are refused while it answers. On a merge it only reads the project. It uses the task's research model (the default task chat model when Default). Each task has one changes chat, with its own session, kept across restarts.
- A merge always makes a merge commit, `Merge TASK-x: title`, and the app records it. Show changes, in the context menu of a task, opens the changes view of its last merge without the Merge button, at any later time. It needs the merge commit in the repository, so a rewrite of the branch's history loses it. Tasks merged before the app recorded merges have no changes to show.
- View history, in the context menu of a task, and the History button of the plan view open the history of the task: its work log entries, newest first, from your actions or a sequence. View changes on a merge opens the changes view of that merge. The open history adds new entries as they happen.
- Quitting the app stops every agent.

### Folders outside the project

- Research runs, work runs and every chat have the tool `request_folder({ path, reason })`. Their system prompt (`prompts/folder-access.md`) tells the agent to call it before it reads, searches or changes files outside its folder, and to stop and say what it needed when it is denied.
- The tool resolves the path to the top folder of its git repository, or to the folder itself outside a repository. A folder of the project, or inside a folder approved before, is allowed at once. Any other folder is asked to the user, and the agent waits for the answer as long as it takes, up to one day.
- The request is an agent question (see Agent questions). A run shows it on the task node status line (Asks for `<folder>`, with the folder and the reason as tooltip) and on its line of the progress card, with the reason, each with Approve and Deny. A chat shows a card under the agent's last message with the folder, the reason, Approve and Deny.
- Approve saves the folder for the project, so later requests of any agent of the project for it are allowed without asking, and the agent goes on. Deny saves nothing: the agent stops and says what it needed.
- Folders and connectors in the project menu lists approved folders with their date and a Remove button.

### Project connector access

- Chats and runs can request an enabled connector operation. Review the reason and arguments, then choose Allow once or Deny. For a verified account, Always allow for this project covers that operation with any arguments across all tasks and chats in this project.
- The app can verify the official GitHub HTTP connector when its authenticated `get_me` response includes a login and numeric ID. Other connectors, including unverified inbox accounts, ask every time. A connection check grants no access.
- Open the project menu and choose Folders and connectors to revoke an operation. Revocation affects future calls. Removing the project deletes its approvals.
- These approvals govern calls through the connector request tool. Work runs and project chat can still run shell commands with local credentials. Opening milestone pull requests uses the enabled connectors directly. Slack import has its own read tools.
- This is not a sandbox. The read tools of research runs and chats reach any path, and work runs and the project chat run every tool with no permission prompts, so an agent that ignores the rule can still use any folder. An approved folder is used as it is: a work run gets no branch or worktree in it.

### Agent questions

- An agent asks you something in two ways: `request_folder` for a folder outside the project (see Folders outside the project), and the built-in AskUserQuestion tool, with one to four questions of two to four options each. Research runs, work runs and every chat have both. The agent waits for your answer as long as it takes.
- A chat shows the questions under the agent's last message: each with its options, one at a time or several for a multi select question, and a field for another answer. Send is enabled once every question has an answer.
- A run shows Asks: `<question>` on the task node status line with an Answer button, which opens the questions in a dialog. The dialog closes once you answer or the question ends.
- Every question of a run, and of a chat whose dialog or view is closed, shows on its progress card line with a question icon, and that line never fades. Clicking the line of a run with questions opens their dialog; clicking a chat line opens the chat. A folder request keeps Approve and Deny on the line.
- Stopping the run, or the end of the chat answer, ends a waiting question, and the agent stops and says what it needed. Closing a chat dialog, the plan view or the changes view keeps its question waiting in the progress card.

### Models

- The overflow menu of a node chooses the research model and the work model of the task: Default, Opus, Sonnet or Haiku. The research model is also used by the task's chats. Default uses the default models of the settings.
- A change applies to the next run. The choices are saved per project.

### Settings

- The Settings button at the bottom of the sidebar opens the settings of the app, shared by every project. Its sidebar lists the sections, and the chosen section shows on the right. Each change saves at once.
- General: Graph layout. Overlap allowed (the default) draws each arrow straight from card to card, so it can cross the cards between them. No overlap draws each arrow around the cards, along the path dagre lays out.
- Models: the default model of each agent. Research and Work apply to the runs of tasks left on Default. Task chat applies to the plan, task and changes chats of tasks whose research model is Default. Milestone chat, Project chat and Work log summary apply to those agents. Claude Code default leaves the model to Claude Code. The work log summary always has a model, Sonnet until changed.
- Connectors: the MCP servers available for project requests and directly for Open milestone PR: each server of the user scope of `~/.claude.json`, then one row for the claude.ai connectors of the signed-in account. Every connector is on until turned off with its checkbox. Check connections starts a Claude Code session with the connectors turned on, sends it no message, and shows how each server answered: connected with its tool count, needs sign-in (sign in with `/mcp` in Claude Code), or failed with its error. The claude.ai row lists each of its connectors after a check. Servers are added and removed with `claude mcp add` and `claude mcp remove`.

### Review and chat

![The plan view with its plan chat](docs/screenshots/plan-review.png)

- Review opens the plan view: the description, the acceptance criteria and the implementation plan, rendered as markdown, and the model that wrote the plan. It follows edits of the task file while it is open.
- Approve and Disapprove sit under the plan. Approve records the approval of the plan as it is now, then opens the next plan of a milestone review. The view stays open on the last or only plan. A plan changed afterwards, by new research or a chat edit, is no longer approved. Disapprove marks the plan disapproved, which removes its approval, and puts the cursor in the chat, to ask for changes. A task without a plan shows a Research button there instead, which starts a research run; the plan shows in the view once written. The Review button shows a green check on an approved plan and a red cross on a disapproved one; a plan changed since loses either mark.
- The right side is the plan chat of the task, in a sidebar that the Chat button of the header shows or hides. A hidden chat keeps its conversation. The agent resumes the session of the research run, so it remembers its research. It reads and edits tasks through the backlog tools, and creates, archives and restores tasks when asked. It cannot edit source files. Enter sends, Shift+Enter makes a new line. The answer streams as it is written, and the conversation is kept across restarts. Closing the plan view, or moving to the next plan of a review, while the agent answers puts the plan chat in the progress card, like a closed chat dialog; the changes view does the same with its changes chat.
- Every chat scrolls to its newest message while it is scrolled to the end. Scrolling up stops that until you scroll back down.
- Every chat has a model button (a chip icon) next to its send button. Its menu chooses the model of that chat's next messages: Default, which names the model it resolves to, Opus, Sonnet or Haiku. Default takes the model the chat would use otherwise, from the task or the settings. Each chat stores the model it last used or was given, across restarts, and keeps it when the defaults change later. Picking Default again takes the current default at the next message. A change while the agent answers applies to the next message.
- Send `/clear` in any chat to start over: the conversation empties, in every window, and the next message starts a new agent session with no memory of the old one. The chat keeps its model. A cleared plan chat no longer resumes the research session, until the next research run of its task. `/clear` is refused while the agent answers.
- The Project chat button, left of the action bar, opens a chat in the project's root folder. Its agent has every Claude Code tool with no permission prompts, so it edits files and runs shell commands directly in the project checkout, not in a worktree. It has its own session, uses the default project chat model of the settings, and its conversation is kept across restarts.

### Work log

![The work log of a project](docs/screenshots/work-log.png)

- The Work log button at the right of the title bar opens a modal with what happened in the selected project, newest first: research, start, stop, merge, approve and disapprove a plan, status change, archive, model change, chat message, and the start and stop of a sequence. A sequence logs the research, start and merge of each task it acts on, like the buttons do. The end of every run is logged too, so a stop shows twice: the request, then the confirmed end. Each line shows the time, the task, what was done and, for a failed action, its error. The log is kept across restarts, holds the last 500 actions on screen, and the open modal adds new actions as they happen. Clicking the task or milestone of a line closes the log and shows it on the canvas: a task like a line of the progress card, a milestone like the filter. A task or milestone no longer on the canvas is not clickable. A successful merge has a View changes button that opens the changes view of that merge. A merge logged before the work log stored merge commits has none.
- The sparkle button right of the Work log button in the title bar opens the work log and asks for the recap at once. The sparkle button next to the Work log title asks again. Either asks Claude (the work log summary model of the settings, no tools) for a daily recap of your work, ready for a standup. It covers today and the last earlier day with actions, so a Monday recap includes Friday. It groups the work by objective or milestone and lists what is done, what is in progress and what failed, using the tasks' titles, milestones and descriptions. The recap shows above the log with a Copy button. The app stores one recap per project and day, so opening it again the same day shows the stored one; Regenerate asks Claude for a new one and replaces it.

### Milestones and sequences

![A milestone on the canvas with its action bar](docs/screenshots/milestone.png)

![The chat of a milestone](docs/screenshots/milestone-chat.png)

- An action bar shows at the bottom of the canvas. With all tasks shown it has no buttons. With a milestone chosen, in the filter or by clicking one of its tasks, it has five icon buttons on the right, each named in a tooltip on hover. The three run buttons take the tasks of the milestone that are not Done, in dependency order.
  - Chat opens a milestone chat in a modal. Its header shows a "Milestone chat" badge with the milestone's title. The badge is a menu that switches the modal to the project chat and back at once; each chat keeps its own conversation. The project chat's badge is the same menu: it switches to the chat of the milestone shown on the canvas, and its Milestone chat item is disabled with all tasks shown. The agent finds the milestone's tasks through the backlog tools and changes them when asked. A milestone chat has its own agent session and uses the default milestone chat model of the settings, and the conversation is kept across restarts.
  - Research this milestone researches the tasks without a plan, one after another.
  - Review this milestone opens the plan view of each task with a plan, with Previous and Next.
  - Work on this milestone works on every task one after another, and merges each done run before the next one starts. A task with a done run not merged yet is merged without running the agent again. The button checks Merge for tasks with pending work and Start for the rest. It stays disabled while any of those steps is unavailable. Its tooltip names the tasks and explains why.
  - Open milestone PR (the merge icon) asks the milestone chat to open the pull request of the milestone branch, and opens that chat to show the answer. The agent runs in the project root with every tool and the user's MCP servers. It pushes the branch, writes a Why, What, How description from the commits, the diff and the milestone's tasks, and opens the pull request through the Bitbucket tools of the Atlassian MCP server, or updates the open one. It targets the branch the instruction files name for pull requests, otherwise the project's current branch. Without the Atlassian tools it gives the prefilled URL and the description instead. The button is disabled until a task of the milestone is Done.
- A card at the top right shows the progress of the sequence (`Researching task 2/5 · TASK-3`) with a Stop button, then how the sequence ended. A failed or stopped run ends the sequence.
- The card also lists every run, started by a sequence or by a task card, with a Stop button while it runs and how it ended after.
- Closing a chat dialog while its agent answers puts the chat in the card, with what the agent is doing. Clicking the line opens the chat again. The line stays, without the spinner, when the answer ends or the dialog opens again. Several closed chats show at once.
- The card lists its lines newest first. The newest line is fully opaque and each older line fades more, by its place in the list. The Clear button at the top removes the lines that no longer run.
- The card's lines are stored per project in the app database, so they stay across project switches and restarts. A line still running when the app quits shows as stopped at the next start.
- Hovering a task with a milestone, or a link between two tasks of one milestone, fades the tasks of other milestones and makes the tasks of its milestone glow blue.
- A task an agent works on (a running research or work, or an answering chat about the task, its plan or its changes whose dialog is closed) has a blue border with a soft light running around it.

## Nice to have

- [ ] Read the task statuses from the project's Backlog.md config.
- [ ] Resolve/Track PR status from Bitbucket & Github.
- [ ] Retry work, handle agent failure, ask for new, different implementation with specific notes.
- [ ] Trigger security review.
