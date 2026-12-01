
<!-- Required. -->

- **Problem or goal:** for a bug, what the user sees and on which platform; for a feature or chore, what we want and who it's for.
- **Cause:** bugs only. What actually goes wrong; point to the evidence (log line, code path).
- **Change:** what this PR does, in one or two lines.
- **What it is:** size, files or modules, the API it adds, platforms it affects.

## Why this approach

<!-- Optional. Skip it when the fix or feature is the obvious one. Fill it in when there was a real choice to make. -->

- **Why here:** what makes it the right place or tool.
- **<Option not taken>:** why it wasn't chosen. Include the strongest counter-option, not only easy ones.

## Blast radius

<!-- Optional. Fill it in when a mistake here could reach users beyond the change itself. -->

- **What could break:** screens, flows or data that depend on this change, beyond the one it targets.
- **Who is affected:** platforms, app versions, languages, or users with existing downloads or saved data.
- **How to back out:** revert, config or server change, or a new store release.

## Costs

<!-- Optional. -->

- **<Cost>:** release steps (store declarations, config), limits, follow-on changes, maintenance.
  Say when a claim comes from documentation rather than testing.

## Also in this PR

<!-- Optional. -->

- **<Change>:** smaller changes that ride along.

## Testing

<!-- Optional. -->

- Commands run and the test count (`tsc`, `pnpm test`, lint, format).
- **<Device> (<OS version>), <build type>:** what was checked and what happened.
- **Not yet tested:** anything a reviewer might assume was checked.
