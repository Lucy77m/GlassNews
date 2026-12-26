# Synced from verified GitHub Release SHA256SUMS.txt via scripts/sync-packaging-manifests.mjs.
# Builds are currently unsigned and not notarized; see docs/CODE_SIGNING.md before upstream submission.
cask "glassnews" do
  version "0.1.2"
  sha256 arm:   "e2d50675ad6c15824b51252fbbbaa5510dea5eb230882549f6cdbe3d3bad2559",
         intel: "65ac3ec32384e26ab5a82c97d9b36833e41d96e44a99195e0c7cfde51ec165e0"

  url "https://github.com/Lucy77m/GlassNews/releases/download/v#{version}/GlassNews-#{version}-#{Hardware::CPU.arm? ? "arm64" : "x64"}.dmg"
  name "GlassNews"
  desc "Zero-AI First, 100% Local-First bright broadsheet desktop news reader"
  homepage "https://github.com/Lucy77m/GlassNews"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "GlassNews.app"

  # Current desktop releases are unsigned and not notarized; see docs/CODE_SIGNING.md.
  caveats <<~EOS
    GlassNews #{version} is currently unsigned and not notarized.
    On first launch you may need to run:
      xattr -dr com.apple.quarantine /Applications/GlassNews.app
  EOS
end
