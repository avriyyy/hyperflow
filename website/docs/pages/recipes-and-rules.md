# Recipes and rules

Tell your agents something once instead of in every chat. Rules say what is always true in a project. A recipe keeps a way of working that comes back.

## Rules of a project

1. Open a project. **Rules for agents** is below **Style**.
2. Write what an agent has to know, in a few short lines. It saves when you leave the field.

```
Prices without decimals.
Say guests, not customers.
Never change the numbers in Budget 2026.
```

Every agent gets these rules with its first answer about a file of that project. Agents read them but cannot change them. Switch on **Agents may change these rules** to let them.

Rules guide an agent. They do not limit it. To limit it, use suggestions below, or [give it less access](/docs/control-an-agent).

## Agents only suggest

Switch on **Agents only suggest** in the rules of a project. Edits to slides, documents, sheets, diagrams and motion then wait in **Comments and history** until you accept them. In a design an agent can only comment, because designs have no suggestions.

Before you send a prompt, check the permission control in the agent picker.

A file that the agent made itself, and that nobody else has changed yet, it still edits directly.

## Use a recipe

A recipe is a ready-made task for your agent, such as a weekly report from a sheet or slides from a document.

1. Open **Recipes** in the sidebar and choose one.
2. Fill in what it needs, such as the sheet to read.
3. Press **Start**. Hyperflow opens the file with your agent next to it, and the agent begins.

**Show the steps** has the words the agent gets. In the panel you can also ask for a recipe by its name. The agent then asks you for what is missing:

```
Use the recipe weekly report.
```

## Write your own

1. Choose **New recipe**, or open one and choose **Make my own copy**.
2. Give it a title. The recipe gets its short name from it.
3. Write the steps. Put what differs each time in double brackets, such as `{{sheet}}`.
4. Say in a few words what each input is, then choose **Save recipe**.

After good work you can also tell your agent "Keep this as a recipe." It appears in the list with the name of the agent. An agent can change recipes that agents wrote, but not yours.
