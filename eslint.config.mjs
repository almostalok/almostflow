import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/.expo/**",
    "**/.next/**",
    "**/dist/**",
    "**/dist-foundation/**",
    "**/target/**",
  ]),
  {
    files: ["apps/**/*.{ts,tsx}", "packages/**/*.{ts,tsx}"],
    ignores: ["**/next-env.d.ts"],
    extends: tseslint.configs.recommended,
  },
);
