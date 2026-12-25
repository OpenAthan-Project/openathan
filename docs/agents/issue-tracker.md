# GitHub Issues

Track specs and tickets in [OpenAthan Issues](https://github.com/OpenAthan-Project/openathan/issues).
Use `gh` from this checkout. Before writing, check that
`gh repo view --json nameWithOwner` identifies `OpenAthan-Project/openathan`.
Follow the [private reporting process](../../SECURITY.md) for vulnerabilities.

## Specs and tickets

- Search existing work with `gh issue list --state open`. Read the full discussion
  with `gh issue view <number> --json number,title,body,labels,comments`.
- For major features, cover the [contributor questions](../../CONTRIBUTING.md#before-implementing-a-major-feature)
  about hardware, cost, setup, optionality and standalone operation.
- When asked to publish, create each issue with `gh issue create --title "..." --body-file -`
  and pass the Markdown body on stdin. Omit `ready-for-agent` from specs and tickets.

## Ticket relationships

Create blockers first. In the commands below, use issue numbers in the URL
and numeric database IDs in the request body. Get an ID with
`gh api repos/{owner}/{repo}/issues/<number> --jq .id`.

- Add a ticket to its spec with `gh api --method POST repos/{owner}/{repo}/issues/<parent>/sub_issues -F sub_issue_id=<child-id>`.
- Record a blocker with `gh api --method POST repos/{owner}/{repo}/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-id>`.
- If a relationship is unavailable, include `Part of #<parent>` or
  `Blocked by: #<blocker>` in the ticket body.
