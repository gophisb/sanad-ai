/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "warn",
      comment: "Report circular dependencies for review; do not block the build during the baseline phase.",
      from: {},
      to: { circular: true },
    },
    {
      name: "not-to-unresolvable",
      severity: "warn",
      comment: "Report imports that dependency-cruiser cannot resolve; aliases and framework conventions must be reviewed.",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "client-components-no-direct-server-imports",
      severity: "warn",
      comment: "Client components must not directly import database, authentication, session, engine, gate, policy, tools, audit, or boot modules.",
      from: { path: "^src/components/" },
      to: {
        path: "^src/(db/|lib/(auth|session|engine|gate|policy|tools|audit|boot)(/|\\.))",
      },
    },
    {
      name: "tools-do-not-import-engine",
      severity: "warn",
      comment: "Tool implementations should not depend back on the engine.",
      from: { path: "^src/lib/tools/" },
      to: { path: "^src/lib/engine(\\.|/|$)" },
    },
    {
      name: "database-does-not-depend-on-application",
      severity: "warn",
      comment: "Database infrastructure must not depend on application, UI, or orchestration layers.",
      from: { path: "^src/db/" },
      to: { path: "^src/(app/|components/|lib/(engine|planner|tools)(/|\\.|$))" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
  },
};
