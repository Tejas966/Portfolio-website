import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dist-ssr', 'node_modules', 'docs'] },
  ...tseslint.configs.recommended,
);
