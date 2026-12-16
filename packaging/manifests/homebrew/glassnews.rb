# TEMPLATE ONLY — do not submit until v0.1.1 is formally released, signed/notarized (or documented as unsigned)
# and the arm64 / x64 DMG SHA-256 values are filled in.
cask "glassnews" do
  version "0.1.1"
  sha256 arm:   "TO_BE_FILLED_AT_v0.1.1_RELEASE_ARM64",
         intel: "TO_BE_FILLED_AT_v0.1.1_RELEASE_X64"

  url "https://github.com/Lucy77m/GlassNews/releases/download/v#{version}/GlassNews-#{version}-#{Hardware::CPU.arm? ? "arm64" : "x64"}.dmg"
  name "GlassNews"
  desc "Zero-AI First, 100% Local-First bright broadsheet desktop news reader"
  homepage "https://github.com/Lucy77m/GlassNews"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "GlassNews.app"

  # Development-line builds are unsigned and not notarized; see docs/CODE_SIGNING.md.
  caveats <<~EOS
    GlassNews #{version} is an unsigned development-line build.
    On first launch you may need to run:
      xattr -dr com.apple.quarantine /Applications/GlassNews.app
  EOS
end
