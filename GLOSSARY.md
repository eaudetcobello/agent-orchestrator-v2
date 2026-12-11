# Glossary

Domain terms of the app. Code, UI text and docs use these words with these meanings.

**Plan**: the implementation plan section of a task's file in the backlog. It is the only plan: the canvas, the plan view and the approval all read this section, never the CLI's `implementationPlan` text.

**Verdict**: the user's approve or disapprove decision on a plan. It is stored with the hash of the plan text it was given on, and counts only while the plan still has that hash. Editing the plan clears it.

**Readiness**: whether each action on a task (research, start, merge) is allowed now, and the reason when it is not. It is computed from the task, its verdict and its last run by one shared rule that both the main process and the renderer use. Dependencies do not affect readiness: they only set the order of sequences and the layout.

**Work log**: the record of what happened to the tasks of a project, whoever caused it: the user through the UI, or a sequence. Each entry names its task (or milestone) and its error, if any. A task's history is its work log entries.

**Task branch**: the git branch a work run changes for a task, checked out in the task's worktree under `.worktrees/`. It starts from the task's milestone branch, or from the project's `HEAD` without a milestone, and Merge merges it back there, then removes it. TaskBranches (`src/main/taskBranches.ts`) owns these rules. Not to be confused with a checkout, the folder where a branch is checked out.

**Ask**: a question an agent waits on the user to answer: a folder request from `request_folder`, or the questions of AskUserQuestion. Each ask belongs to the run or chat of its agent, shows there and in the progress card, and ends with the user's answer, the stop of the run, or the end of the chat answer. The ask layer (`src/main/asks.ts`) holds every waiting ask.

**Approved folder**: a folder outside a project that the user let the agents of that project use, after an agent asked for it with `request_folder`. It is the top folder of a git repository, or a folder that is not in one, and it covers everything inside it. Approvals are saved per project until removed in Approved folders; a deny is never saved. FolderAccess (`src/main/folderAccess.ts`) owns these rules.
