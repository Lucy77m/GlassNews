export default {
  ignore: {
    files: [
      '.agents/**',
      'scripts/**',
      'tests/**',
      // Stage A4 W6: src/components/liquid-glass/** is a frozen desktop optics directory with a
      // strict 0-diff red line; its pre-existing diagnostics stay out of the mobile A4 score gate.
      'src/components/liquid-glass/**',
    ],
  },
}
