# Synced from verified GitHub Release SHA256SUMS.txt via scripts/sync-packaging-manifests.mjs.
# Builds are currently unsigned and not notarized; see docs/CODE_SIGNING.md before upstream submission.
cask "glassnews" do
  version "0.2.0"
  sha256 arm:   "7f0cbbea110bd6160cb240f3b25156dfc531bbfb897675401178d5396987ca5c",
         intel: "c57aad6836db7c3dc64d5e3e10c1e66dfba94742390f9a21db83fa59f0df5e2a"

  url "https://github.com/Lucy77m/GlassNews/releases/download/v#{version}/GlassNews-#{version}-#{Hardware::CPU.arm? ? "arm64" : "x64"}.dmg"
  name "GlassNews"
  desc "Desktop newspaper for live headlines, RSS and GitHub"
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
