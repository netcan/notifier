import tseslint from "typescript-eslint";

export default tseslint.config({
  ignores: ["dist/"],
  rules: {
    "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
  },
}, ...tseslint.configs.recommended);
