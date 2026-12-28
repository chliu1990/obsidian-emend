# Installing Emend

Emend is a desktop-only Obsidian plugin. Mobile Obsidian is not supported.

## Requirements

- Desktop Obsidian **1.11.4 or newer**.
- Node.js **24** and npm if building from source.
- A DeepSeek, Kimi, or other OpenAI-compatible provider with an API key and available model. A local endpoint also works when it permits requests from Obsidian.
- A separately installed **Track Changes** companion if you want to review Emend edits: the upstream community plugin for legacy prose/safe-cell review, or the declared fork prerelease for enhanced structural-card review.

> **Separate review plugin:** Emend validates edits and writes CriticMarkup. A separate Track Changes plugin visualizes that markup and supplies Accept/Reject controls. Chat does not require Track Changes. Emend does not bundle or automatically install other plugins. Choose the companion for your edit review needs under [Install Track Changes for edit review](#install-track-changes-for-edit-review).

Before installing BRAT or Track Changes, open **Settings → Community plugins** and turn off **Restricted mode** if it is enabled. Community plugins cannot be installed or enabled while Restricted mode is on.

## Install with BRAT

**BRAT — Beta Reviewers Auto-update Tool** installs and updates plugins directly from GitHub releases.

1. Open **Settings → Community plugins → Browse**, search for **BRAT — Beta Reviewers Auto-update Tool**, then install and enable it.
2. Open the BRAT settings and choose **Add beta plugin**.
3. Enter the Emend repository URL:

   ```text
   https://github.com/chliu1990/obsidian-emend
   ```

4. Select the latest release if BRAT asks for a specific version.
5. After BRAT installs Emend, continue with [Enable Emend and prepare edit review](#enable-emend-and-prepare-edit-review). BRAT installs Emend only, not Track Changes.

For updates, use BRAT's update check and review the release notes first. Provider credentials remain in Obsidian SecretStorage, and saved chats remain in the vault. See the [official BRAT documentation](https://tfthacker.com/BRAT) for more options.

## Install from the release ZIP

1. Open the [GitHub releases page](https://github.com/chliu1990/obsidian-emend/releases) and download `emend-<version>.zip` for the current release.
2. Extract the ZIP into `<Vault>/.obsidian/plugins/`. The archive already contains a top-level `emend/` folder.
3. Confirm that `main.js`, `manifest.json`, and `styles.css` are directly inside `<Vault>/.obsidian/plugins/emend/`.
4. Continue with [Enable Emend and prepare edit review](#enable-emend-and-prepare-edit-review).

Do not extract into `<Vault>/.obsidian/plugins/emend/`; that would create an incorrect nested `emend/emend/` folder.

## Build from source

For a new clone of the public repository:

```bash
git clone https://github.com/chliu1990/obsidian-emend.git
cd obsidian-emend
npm ci
npm run build
```

If this repository is already on your machine:

```bash
cd /path/to/obsidian-emend
git fetch origin
git switch main
git pull --ff-only
npm ci
npm run build
```

The build creates `main.js` in the repository root. The required plugin files are:

- `main.js`
- `manifest.json`
- `styles.css`

Optional verification before installing:

```bash
npm test
npm run lint
```

## Install into a vault

Replace `/path/to/your/vault` with the vault you want to use, then run:

```bash
VAULT="/path/to/your/vault"
mkdir -p "$VAULT/.obsidian/plugins/emend"
cp main.js manifest.json styles.css "$VAULT/.obsidian/plugins/emend/"
```

The resulting layout must be:

```text
your-vault/
└── .obsidian/
    └── plugins/
        └── emend/
            ├── main.js
            ├── manifest.json
            └── styles.css
```

On Windows, create the same folder and copy the three files with Explorer. Do not put the files in a nested `emend/emend/` folder.

## Install Track Changes for edit review

Install only one Track Changes companion configuration. Emend neither bundles nor automatically installs either option.

### Legacy prose and safe-cell review

For prose edits and minimized edits within one safe table cell, open **Settings → Community plugins → Browse**, then install and enable the upstream [Track Changes community plugin](https://github.com/philphilphil/obsidian-track-changes). Released Track Changes 2.3.0 is the tested baseline for bare and `author="Emend"` markup on that surface. Upstream structural-card compatibility is not verified.

### Enhanced structural-card review

For the exercised structural row, per-row column, delimiter, and same-row cross-cell review cards, the only verified companion is `chliu1990/obsidian-track-changes` prerelease **`2.4.0-emend.1`**. Install it separately with BRAT:

1. Under **Settings → Community plugins**, disable the official Track Changes copy first. The official plugin and this fork both use plugin ID `track-changes`; do not enable or run both.
2. Open the BRAT settings and choose **Add beta plugin**.
3. Enter the fork repository URL:

   ```text
   https://github.com/chliu1990/obsidian-track-changes
   ```

4. Select prerelease **`2.4.0-emend.1`**; do not substitute another version.
5. Enable the fork's **Track Changes** plugin, then reload plugins or restart Obsidian.

This declares no structural-card compatibility with upstream Track Changes, other fork versions, or later releases. BRAT manages the separately installed companion; Emend does not install or update it.

Structural verification used Linux, official Obsidian 1.15.0, Xvfb/CDP, the default theme, synthetic notes, a loopback mock provider, and dummy credentials. Windows, macOS, mobile, other Obsidian or companion versions, non-default themes, physical input, screen readers, real providers or accounts, and paid calls were not exercised. Network observations do not cover unobserved native interfaces, and mock-DOM lifecycle checks do not establish physical host disconnect behavior.

Overall `presentationCompatible=false`. Source Mode shows raw markup; Live Preview can expose raw delimiters with the cursor inside markup and in the cross-cell host table widget with the cursor outside; Reading was not accepted-equivalent for most observed cases. Per-row cards can require adjacent/token-touching cursor positions, and formatter variants do not establish universal or top-level host presentation. CRLF companion evidence is closed-file-only: open-editor CRLF divergence fails closed and preserves raw disk bytes. See [Editing and review](docs/guides/editing-and-review.md#emend-and-track-changes) for behavior and limitations.

## Enable Emend and prepare edit review

1. If you will edit notes, complete [Install Track Changes for edit review](#install-track-changes-for-edit-review) before enabling Emend. Skip this step if you will use only Chat.
2. Select **Reload plugins** or restart Obsidian, then enable **Emend**.
3. Open **Settings → Emend** and configure a provider as described in the [Quick Start](QUICK_START.md#2-configure-a-provider).

If Emend was already enabled, use **Reload app without saving** from the Command Palette after replacing its files. Track Changes is required only for edit review; its absence never changes Chat's read-only behavior.

## Update a source installation

From the repository, replace `/path/to/your/vault` with the vault you want to update, then run:

```bash
git pull --ff-only
npm ci
npm run build
VAULT="/path/to/your/vault"
cp main.js manifest.json styles.css "$VAULT/.obsidian/plugins/emend/"
```

Confirm that the three files are directly inside `"$VAULT/.obsidian/plugins/emend/"` before reloading Obsidian. Provider settings and saved conversations remain local to the vault.

## Remove Emend

Disabling Emend preserves its settings, credentials, and saved chats. Remove each kind of data separately when you want a complete cleanup.

### API keys

Clear each provider's API key in **Settings → Emend** before removing the plugin if you also want to remove its credential. API keys live separately in Obsidian SecretStorage under `emend-api-key-deepseek`, `emend-api-key-kimi`, and `emend-api-key-custom`. Removing the plugin folder alone does not clear those secrets.

### Plugin settings and files

1. Disable **Emend** under **Settings → Community plugins**.
2. Remove `<Vault>/.obsidian/plugins/emend/` from the vault.

Removing that folder removes Emend's `data.json` and non-secret provider settings. Do not share this folder or its settings with untrusted recipients.

### Saved chats

Saved conversations remain under `<Vault>/.obsidian/emend/`. Remove that directory separately if you want to delete them. Deleting a note does not automatically delete its saved chat aggregate.

## Troubleshooting

- **Emend does not appear:** Confirm that `manifest.json` is directly inside `.obsidian/plugins/emend/`, the manifest ID is `emend`, and you reloaded plugins.
- **Emend does not load:** Use desktop Obsidian 1.11.4 or newer and confirm that all three required files came from the same build.
- **Emend still does not appear after extraction:** Check for an incorrect nested `emend/emend/` directory and move the complete inner `emend/` folder into `.obsidian/plugins/`.
- **No review cards appear after an Edit:** Install and enable the separate companion for your review surface under [Install Track Changes for edit review](#install-track-changes-for-edit-review), then review the note again. Structural cards require fork prerelease `2.4.0-emend.1`; keep the official copy disabled. Chat never edits notes and does not produce review cards.
- **An update does not appear in Obsidian:** Confirm that BRAT updated the release or that the three manually copied files came from the new build. Reload plugins or restart Obsidian.

For provider configuration, see the [settings reference](docs/guides/settings-reference.md#configure-a-provider). For Edit and review problems, see [Editing and review](docs/guides/editing-and-review.md). For research-specific behavior, see [Web research](docs/guides/web-research.md).
