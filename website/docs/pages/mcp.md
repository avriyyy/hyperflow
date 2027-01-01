# MCP

Model Context Protocol (MCP) gives an agent a set of named tools for working with files. Hyperflow serves them through its running desktop app.

## How a request reaches the editor

In the panel, Hyperflow starts the agent you select and connects the MCP tools for the task. A supported external client starts a small local connector over standard input and output. The connector talks to the app on the same computer.

There is no Hyperflow login, public MCP endpoint or separate Hyperflow CLI to install.

## Configure a client by hand

1. Open **Settings → External access → Manual MCP setup**.
2. Copy the command shown by this installation. If the client asks for a command and arguments separately, put the executable path in the command field and each following argument in its own entry.
3. Use stdio transport. Restart the client and keep Hyperflow open.
4. Ask it to call `list_files`. Pick one test file and ask it to `read_file` before making a small change.

The executable location can change when you move a portable build. Copy the current command again if necessary. If you set `HYPERFLOW_HOME`, the client must use the same folder as the desktop.

## Scope and privacy

An external connection can read and edit the whole workspace. Only configure clients you trust. Do not share the app's private launch URL, runtime files or MCP credentials. An agent may send content to its model provider.

## Next steps

Read [Tools for agents](/docs/mcp-tools) for the edit workflow, or use [Troubleshooting](/docs/troubleshooting) if the tools do not appear.
