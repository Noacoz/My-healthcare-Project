import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import { defineConfig, globalIgnores } from "eslint/config";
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
    files: [
      "app/admin/reports/page.tsx",
      "app/doctor/page.tsx",
      "app/patients/[userId]/dashboard/page.tsx",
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
  ]),
]);

export default eslintConfig;
