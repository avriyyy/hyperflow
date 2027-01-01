# Control what an agent can do

Check the selected file, project and edit permissions before you send a request. Use a small test project when you try a new agent.

## Work in the panel

Open the file and check **Sees**. The panel scopes Hyperflow tools to the current task. If you change tabs during a conversation, verify the new target before the next prompt. Review the permission control in the agent picker and choose a more restrictive mode when appropriate.

## External access

A client connected under **Settings → External access** can read and edit your whole local workspace. Disconnect clients you no longer need and restart them. Remove manual connections in their own settings.

## Protect your work

- Select a design layer and press [[Ctrl Shift L]] to lock it.
- Use [project rules](/docs/recipes-and-rules) to describe conventions and request suggestions where supported.
- Check the provider's permissions and privacy settings. A model may run remotely, and a coding agent can have tools of its own outside Hyperflow.
- Keep [backups](/docs/share-and-sync) before large changes.

## Check a change

Open **Comments and history** to inspect changes. In the panel, use **Stop** to interrupt a running request and **Undo all** to reverse edits when available. Stopping does not automatically reverse completed edits.
