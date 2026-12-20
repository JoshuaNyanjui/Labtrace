# Workspace Rules

- Always preserve the `app:` block in `manifest.yml`.
- After every file batch, run `forge lint` and fix any schema/scope warnings before finishing.
- Never add dependencies outside `@forge/api`, `@forge/resolver`, `@forge/react`, `@forge/bridge`.
