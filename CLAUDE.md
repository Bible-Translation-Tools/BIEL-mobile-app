# CLAUDE.md

## React

- React Compiler is enabled, so only add `useMemo`, `useCallback` or `React.memo` when necessary, not by
  convention.

## Pull requests

- Follow `.github/pull_request_template.md` for the title and description. Keep the description short and
  straightforward: describe the changes, skip optional sections.
- If `gh pr edit` fails with a "Projects (classic)" error, use
  `gh api -X PATCH repos/{owner}/{repo}/pulls/<n>` instead.

## Formatting

- Format with `pnpm format` (oxfmt), not Prettier.
