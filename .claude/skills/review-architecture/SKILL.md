---
name: review-architecture
description: Review a BIEL change (current diff, a branch, or a PR) for where code lives and how it is shaped under the app's pragmatic layered architecture — layer placement, import direction, feature capability boundaries, the fetch/load/get verb rule, thin hooks, row-only db, server shapes kept in api/graphql, naming, and file size. Use when asked to review architecture, structure, organization, or "clean code" of a change, before opening a PR, or when unsure which folder new code belongs in. Not a bug hunt (use /code-review) and not a runtime check (use verify-biel).
---

The full skill lives in `.agents/skills/review-architecture/`. Read `.agents/skills/review-architecture/SKILL.md`
and follow it. This is a plain file, not a symlink, so the skill is still found when the repo is checked out on
Windows.
