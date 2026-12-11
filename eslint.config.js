import antfu from '@antfu/eslint-config'

export default antfu(
  {
    typescript: true,
    ignores: ['**/dist/**'],
  },
  {
    rules: {
      'antfu/reasonable-newline': 'off',
    },
  },
)
