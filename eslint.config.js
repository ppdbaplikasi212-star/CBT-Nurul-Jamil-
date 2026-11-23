import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'src/**/*', 'worker/**/*', '*.ts', '*.tsx', '*.js'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
