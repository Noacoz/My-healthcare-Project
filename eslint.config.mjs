import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";
import importX from "eslint-plugin-import-x";

const importOrderRule = [
  "error",
  {
    groups: ["builtin", "external", "internal", "parent", "sibling", "index"],
    "newlines-between": "always",
    pathGroups: [
      { pattern: "@/**", group: "internal", position: "before" },
    ],
    pathGroupsExcludedImportTypes: ["builtin"],
    alphabetize: {
      order: "asc",
      caseInsensitive: true,
    },
  },
];

const eslintConfig = defineConfig([
  ...nextCoreWebVitals,
  ...nextTypeScript,
  {
    plugins: {
      "import-x": importX,
    },
    rules: {
      "no-undef": "off",
      "import-x/order": importOrderRule,
    },
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
        setTimeout: "readonly",
      },
    },
    rules: {
      "no-undef": "error",
    },
  },
  {
    files: [
      "app/admin/reports/page.tsx",
      "app/doctor/page.tsx",
      "app/patients/**/dashboard/page.tsx",
    ],
    rules: {
      // These are request-scoped Server Components, not client render functions.
      "react-hooks/purity": "off",
    },
  },
  prettier,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "node_modules/**",
    "next-env.d.ts",
    // Local recovery/audit archives are not application source and must not be linted.
    ".appwrite-fix-backup/**",
    ".appwrite-fix-audit/**",
  ]),
]);

export default eslintConfig;
