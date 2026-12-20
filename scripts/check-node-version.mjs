if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error(`GlassNews Android requires Node.js >= 24 (running ${process.version}).`)
  process.exit(1)
}
