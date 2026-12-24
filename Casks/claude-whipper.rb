cask "claude-whipper" do
  version "0.6.0"
  sha256 "ee25c1f9f7428f77e5ead4c0879e27a870c122a364eae8bde87a2165a8f7e1f8"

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
