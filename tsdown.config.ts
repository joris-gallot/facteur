import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: { facteur: 'src/facteur.ts' },
  format: ['esm'],
  platform: 'node',
  dts: false,
})
