import next from "eslint-config-next";

export default [
  ...next,
  {
    rules: {
      // react-hooks v6 rules are too aggressive for the current codebase
      // (they flag canonical shadcn/ui patterns). Downgraded to warnings;
      // errors stay enabled for everything else.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/static-components": "warn",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
];
