import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,

  // Project-wide CLAUDE.md rules (Code Quality + TypeScript sections).
  {
    rules: {
      "no-console": ["error", { allow: ["warn", "error"] }],
      "no-empty": ["error", { allowEmptyCatch: false }],
      "@typescript-eslint/no-explicit-any": "error",
      // Next 16 enables React Compiler lint rules by default. The current
      // codebase predates those rules and has many benign local-state effects
      // and event-time Date/Math calls. Keep the compiler checks out of the
      // deploy gate until they can be migrated deliberately.
      "react-hooks/purity": "off",
      "react-hooks/set-state-in-effect": "off",
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.property.name='forEach'] > :function[async=true]",
          message:
            "async callback in forEach does not await — use for...of or Promise.all.",
        },
      ],
    },
  },

  // Test files, CLI scripts, and migration entrypoints may legitimately use
  // console.log for operator-visible terminal output.
  {
    files: ["**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}", "scripts/**", "**/cli/**", "src/lib/db/migrate.ts"],
    rules: {
      "no-console": "off",
    },
  },

  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".venv/**",
    "out/**",
    "build/**",
    "scratch/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
