cask "claude-whipper" do
  version "0.9.0"
  sha256 "e3ced593b3d63f431f7c2ead007ce6b44cde00d37894de55d7ebbd83c8ad1cbe"

  url "https://github.com/nguyenbinhanltv/whipcode/releases/download/v#{version}/claude-whipper-#{version}-mac-arm64.dmg"
  name "Claude Whipper"
  desc "Pixel-art desktop overlay that shows what your coding agents are doing"
  homepage "https://github.com/nguyenbinhanltv/whipcode"

  depends_on arch: :arm64
  depends_on macos: :ventura

  app "Claude Whipper.app"

  uninstall quit: "dev.claude-whipper.app"

  zap trash: "~/Library/Application Support/claude-whipper"

  caveats <<~EOS
    The app has no paid Apple certificate, so macOS stops the first launch. Open it once,
    then choose Open Anyway in System Settings > Privacy & Security.

    Before you uninstall it, disconnect your agents in its menu to remove their hooks.
  EOS
end
