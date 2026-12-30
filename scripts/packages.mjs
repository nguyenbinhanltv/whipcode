// Writes the Homebrew cask and the winget manifests for a version that is already released.
// Run it as: node scripts/packages.mjs 0.5.0
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const REPO = 'nguyenbinhanltv/whipcode';
const HOME = `https://github.com/${REPO}`;
const WINGET_ID = 'nguyenbinhanltv.ClaudeWhipper';
const ABOUT = 'Pixel-art desktop overlay that shows what your coding agents are doing';

const version = process.argv[2] ?? '';
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Usage: node scripts/packages.mjs <version>');

// Building an old release again must not take anyone back to it.
const written = await readFile('Casks/claude-whipper.rb', 'utf8').catch(() => '');
const newest = /^ {2}version "(.+)"$/m.exec(written)?.[1] ?? version;
if (newest.localeCompare(version, 'en', { numeric: true }) > 0) {
  console.log(`The package files already point to ${newest}`);
  process.exit();
}

const token = process.env.GH_TOKEN;
const response = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/v${version}`, {
  headers: token ? { Authorization: `Bearer ${token}` } : {},
});
if (!response.ok) throw new Error(`GitHub answered ${response.status} for v${version}`);
const release = await response.json();

/** GitHub works out the SHA-256 of every file it stores. */
function sha256(name) {
  const digest = release.assets.find((asset) => asset.name === name)?.digest ?? '';
  if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`v${version} has no ${name} yet`);
  return digest.slice('sha256:'.length);
}

const dmg = (arch) => sha256(`claude-whipper-${version}-mac-${arch}.dmg`);

const cask = `cask "claude-whipper" do
  arch arm: "arm64", intel: "x64"

  version "${version}"
  sha256 arm:   "${dmg('arm64')}",
         intel: "${dmg('x64')}"

  url "${HOME}/releases/download/v#{version}/claude-whipper-#{version}-mac-#{arch}.dmg"
  name "Claude Whipper"
  desc "${ABOUT}"
  homepage "${HOME}"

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
`;

const manifest = (type, body) => `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.1.10.0.schema.json
PackageIdentifier: ${WINGET_ID}
PackageVersion: ${version}
${body}ManifestType: ${type}
ManifestVersion: 1.10.0
`;

const exe = `claude-whipper-${version}-win-x64.exe`;
const winget = {
  [`${WINGET_ID}.yaml`]: manifest('version', 'DefaultLocale: en-US\n'),
  [`${WINGET_ID}.installer.yaml`]: manifest(
    'installer',
    `InstallerType: nullsoft
Scope: user
UpgradeBehavior: install
ReleaseDate: ${release.published_at.slice(0, 10)}
Installers:
- Architecture: x64
  InstallerUrl: ${HOME}/releases/download/v${version}/${exe}
  InstallerSha256: ${sha256(exe).toUpperCase()}
`,
  ),
  [`${WINGET_ID}.locale.en-US.yaml`]: manifest(
    'defaultLocale',
    `PackageLocale: en-US
Publisher: nguyenbinhanltv
PublisherUrl: https://github.com/nguyenbinhanltv
PublisherSupportUrl: ${HOME}/issues
PackageName: Claude Whipper
PackageUrl: ${HOME}
License: Apache-2.0
LicenseUrl: ${HOME}/blob/main/LICENSE
ShortDescription: ${ABOUT}
Tags:
- claude-code
- codex
- overlay
- pixel-art
ReleaseNotesUrl: ${HOME}/releases/tag/v${version}
`,
  ),
};

await mkdir('Casks', { recursive: true });
await mkdir('packaging/winget', { recursive: true });
await writeFile('Casks/claude-whipper.rb', cask);
for (const [name, text] of Object.entries(winget)) await writeFile(`packaging/winget/${name}`, text);
console.log(`Wrote the Homebrew cask and the winget manifests for ${version}`);
