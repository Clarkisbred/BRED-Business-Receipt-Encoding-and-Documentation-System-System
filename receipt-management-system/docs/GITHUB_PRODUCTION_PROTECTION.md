# GitHub production protection

Repository administrators should configure these settings in GitHub:

1. Protect `main`.
2. Require pull requests before merging.
3. Require at least one approval.
4. Dismiss stale approvals after new commits.
5. Require conversation resolution.
6. Require the `CI / validate` status check.
7. Require branch history to be current.
8. Prevent force pushes and branch deletion.
9. Restrict who can merge release commits.

Create a GitHub Environment named `production` with:

- Required reviewers.
- A deployment branch policy limited to `main`.
- Supabase deployment credentials stored as environment secrets.
- No secrets committed to repository files.

Before a production deployment, CI must pass:

- Java tests
- React tests and build
- Deno tests
- npm audit
- PostgreSQL migration validation
- Trivy dependency scan

Production deployments must use an intentional release workflow and traceable commit/tag. Never deploy
from an untested pull request or feature branch. Existing migration history must be reviewed and only
pending migrations may be pushed.
