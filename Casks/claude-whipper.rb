cask "claude-whipper" do
  arch arm: "arm64", intel: "x64"

  version "0.13.0"
  sha256 arm:   "b1c05a875d72a0cf6bc1aaa128222b15efe96e05772aacd988cd610f4ebb32df",
         intel: "6c53a933921f38217301c091525cd52795f85d095a43ec01d64fe203686b93cc"

  url "https://github.com/nguyenbinhanltv/whipcode/releases/download/v#{version}/claude-whipper-#{version}-mac-#{arch}.dmg"
  name "Claude Whipper"
  desc "Pixel-art desktop overlay that shows what your coding agents are doing"
  homepage "https://github.com/nguyenbinhanltv/whipcode"

  depends_on macos: :ventura

  app "Claude Whipper.app"
  binary "#{appdir}/Claude Whipper.app/Contents/Resources/bin/whipper"

  uninstall quit: "dev.claude-whipper.app"

  zap trash: "~/Library/Application Support/claude-whipper"

  caveats <<~EOS
    The app has no paid Apple certificate, so macOS stops the first launch. Open it once,
    then choose Open Anyway in System Settings > Privacy & Security.

    Before you uninstall it, disconnect your agents in its menu to remove their hooks.
  EOS
end
