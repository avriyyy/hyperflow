# Troubleshooting

Start with the symptom. Keep a backup before changing the data folder, replacing an installation or attempting a recovery.

## The window is blank or a project will not open

Wait for the app to finish starting. If the window stays blank, quit and reopen the installed app. Check available disk space and whether the [data folder](/docs/share-and-sync) is writable. If you see “Open Hyperflow from its window”, reopen Hyperflow from the desktop launcher. A saved browser address can refer to an expired session.

## A new file is missing

An untouched blank tab is temporary. Type, draw, rename or move the file to keep it. Check **Drafts**, the selected project and organization, **All files** and **Trash**. If you started another build with a different `HYPERFLOW_HOME`, check the original data folder before creating new files.

## An agent or model is missing

Open **Manage agents**, rescan and check the executable path. Launch the program in your terminal to verify that it is installed and signed in. If the provider reports no models, try its configured default. Reasoning options appear only for models that report them.

## An agent cannot see a file

Check the name beside **Sees** before sending a request in the panel. For an external client, keep the desktop app open and restart the client after you [connect it](/docs/connect-an-agent). Remove obsolete MCP commands that point to an old installation. Try listing files before requesting an edit.

## A circuit will not start

Open **Build**. The first run can require simulator tools, board support and libraries. Allow the setup to finish. Use the first error to find the affected source line. Warnings can appear alongside the actual cause. [Circuits](/docs/circuits) explains how to test an input and compare it to Serial.

## Sounds or fonts are unavailable

Check system volume and output device. Try a different sound from **Library**. A font that is not on this computer may need a download. If an asset repeatedly fails, include the asset name in your report.

## Get help

Open [Support](/support). Include your operating system, version and a short sequence that reproduces the issue. Do not publish private files, access tokens, local session addresses or full database backups.
