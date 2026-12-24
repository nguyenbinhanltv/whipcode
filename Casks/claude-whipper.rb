cask "claude-whipper" do
  arch arm: "arm64", intel: "x64"

  version "0.13.1"
  sha256 arm:   "09213fb36ba457cd0370e9bf951cf3f314c474caa5628842b5dc8dbe77a4061f",
         intel: "af119b3e52f87fe09dfa2c4a8f8369b472d4cf66df609f333cdf67809baed688"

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
