# Connect an agent

Use the Agents panel to work inside Hyperflow. Set up external access when you want to start the conversation in another app.

## Use the panel

1. Install and sign in to your preferred coding agent according to its own instructions. Make sure the command works in a terminal under your user account.
2. In Hyperflow, open a file, press [[Ctrl J]] and open **Manage agents**.
3. Rescan for agents. If the program is missing, specify its executable path. For a custom ACP program, include the arguments it needs to start its ACP server.
4. Choose a model in the selector below the prompt. Send a small request in a test file.

The panel discovers tools such as Claude Code, Codex, Gemini CLI, OpenCode and compatible ACP programs. Muse Code uses `muse acp` and Google Antigravity uses `agy acp`. Some programs require a separate adapter, such as `pi-acp` or `amp-acp`. An ACP agent needs HTTP MCP support to use Hyperflow tools.

## Check model discovery

An ACP agent may start an empty session while Hyperflow asks for its model list and effort levels. The list can stay cached for ten minutes. Refresh it after changing accounts. When a provider does not expose its list, choose its default model or configure one in the agent itself.

## Connect an external client

1. Open **Settings → External access** and choose **Connect** beside the client you trust.
2. Restart the client so it reads the new MCP configuration. Keep Hyperflow open.
3. Ask the client to list the Hyperflow files it can see. Check that it has tools such as `list_files` and `read_file` before requesting an edit.

For a different MCP client, copy the command under **Manual MCP setup**. Add it as a local stdio server in your client. See [MCP](/docs/mcp) for details.

> Connecting an external client gives it access to the entire local workspace. The panel already connects its own tools. You can use it without adding a separate external connection.

## Remove a connection

Choose **Disconnect** under **External access** and restart the affected client. For a manual connection, remove the entry in that client's MCP configuration as well.
