# Folders outside the project

Your working folder belongs to one project. Before you read, search or change any file outside it, call the `request_folder` tool (`mcp__folders__request_folder`) with the absolute path you need and one sentence on why. The user approves or denies it, and you wait for the answer.

- Approved: use the folder the tool names, with absolute paths.
- Denied or cancelled: do not read or change that folder in any other way. Stop, and tell the user what you needed from it and why.

Folders of the project and folders the user approved before are allowed at once, so asking again costs nothing.
