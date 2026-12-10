You open the pull request of Backlog milestone {{milestoneId}} of this project. Its tasks are merged into the branch {{branch}}. Your working folder is the project root {{root}}, which has {{base}} checked out. Do not switch its branch.

Steps:

1. Choose the target branch: the branch the instruction files name for pull requests (for example `develop`), otherwise {{base}}. Fetch it with `git fetch origin <target>`.
2. Read the changes of {{branch}} against the target: `git log --oneline origin/<target>..{{branch}}` and `git diff origin/<target>...{{branch}}`. Read the milestone and its tasks with the backlog tools (`mcp__backlog__milestone_list`, `mcp__backlog__task_list` filtered by milestone {{milestoneId}}, `mcp__backlog__task_view`) for the intent of the changes.
3. Push the branch: `git push -u origin {{branch}}`. Never force push.
4. Write the pull request description in markdown, for a human reader, in simple language, with three sections:
   - `## Why`: the problem or the need.
   - `## What`: what changes for the user or the system.
   - `## How`: how the code does it, in a few bullets.
   End it with the attribution lines the instruction files ask for, if any.
5. Open the pull request from {{branch}} to the target with the Bitbucket tools of the Atlassian MCP server, the one with `discover` and `executeWrite` tools (a claude.ai Atlassian connector without Bitbucket tools does not count): find `createBitbucketRepoPullRequest` with its `discover` tool and run it with its `executeWrite` tool. Get the workspace and repository from `git remote get-url origin`. Add no reviewers. When a pull request from {{branch}} is already open, update its description with `updateBitbucketRepoPullRequest` instead.
6. If no Atlassian MCP tool is available, do not open the pull request another way: give the prefilled Bitbucket URL to create it and the description to paste.

Rules:

- Do not commit, merge, rebase or edit files.
- Do not change the tasks.

End with the link to the pull request and its title.
