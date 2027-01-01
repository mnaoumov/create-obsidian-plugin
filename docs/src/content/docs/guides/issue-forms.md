---
title: Issue forms and community commands
description: The GitHub issue forms the Bug & Feature answer adds, and the commands that open them prefilled.
sidebar:
  order: 8
---

The **`GitHub` issue templates** question (`--gitHubIssueTemplates=bug-and-feature`) gives your plugin's repository `GitHub` issue forms instead of blank issues.

## The forms

`.github/ISSUE_TEMPLATE/` gets three files:

- `bug_report.yml`, the **Bug report** form, titled `[BUG] ...` and labelled `bug`. It asks for a description, the steps to reproduce, the expected and actual behavior, the plugin version, the Obsidian version, the operating system and environment, attachments, a video, a sample vault and a bug isolation check, and ends with confirmations. The video and the sample vault are strongly encouraged but optional, because a form that demands both loses reports from people who will not record and package one;
- `feature_request.yml`, the **Feature request** form, titled `[FR] ...` and labelled `enhancement`. It asks for a description, the details, the desired and current behavior, an optional plugin version and optional attachments, with its own confirmations. The version input has id `plugin-version` so `obsidian-lib`'s `OpenFeatureRequestCommandHandler` can prefill it; environment dumps belong only to bug reports;
- `config.yml`, which turns blank issues off and sends questions to the repository's Discussions instead.

Both forms ask for the report in English, even when it concerns another language or a translation; examples and attachments that show a problem with non-English text are excepted. If you accept reports in other languages, delete that sentence from both files.

The README and `CONTRIBUTING.md` each get a **Filing an issue (for AI agents and humans)** section that points at the forms. See [Notes for AI agents](/create-obsidian-plugin/guides/ai-agents/).

## The community commands

On the framework presets, the forms come with three commands. `src/plugin.ts` overrides `getGitHubRepo()`, and [obsidian-lib](https://mnaoumov.dev/obsidian-lib/)'s `PluginBase` registers them:

1. `Report a bug` opens the bug form with the plugin version, the Obsidian version and the operating system already filled in.
2. `Request a feature` opens the feature request form with the plugin version filled in.
3. `Start a discussion` opens a new question in the repository's Discussions.

A new `GitHub` repository has Discussions turned off. Turn them on in the repository's settings, because `config.yml` links them too, or override `hasDiscussions()` to return `false` to leave the third command out. See [Community Commands](https://mnaoumov.dev/obsidian-lib/guides/community-commands/) for the other options.

A user can hide any of the commands in the plugin's settings tab.

The README tells your users about them:

> To report a bug from inside Obsidian, run the `My Tool: Report a bug` command. It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in. `My Tool: Request a feature` opens the feature request form with the plugin version filled in, and `My Tool: Start a discussion` opens a new question in the repository's Discussions.

`src/plugin.test.ts` gets a case that loads the plugin and checks the commands are registered.

The Standalone preset has no `obsidian-lib`, so it gets the forms but not the commands.
