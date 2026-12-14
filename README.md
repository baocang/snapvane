# Snapvane

Free, open-source screenshots and screen recording for Chrome. Capture a page, annotate it, or record a walkthrough and trim it on your device. No account, server, analytics or paid features. The interface is available in English and Simplified Chinese.

![Snapvane screenshot editor showing a fictional trail guide](store/screenshots/en/01-editor.png)

## Install

1. Download the extension ZIP from [Releases](https://github.com/baocang/snapvane/releases) and extract it to a folder you plan to keep. Choose the Snapvane ZIP under Assets. GitHub’s source archives require a build.
2. In Chrome 120 or later open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json`.
3. Pin Snapvane from Chrome’s extensions menu. Open an ordinary web page and click its toolbar icon.

To update an unpacked installation, finish any recording or edit first. Replace the files in the same folder and click **Reload** on the extension card. Export important files before switching installations or uninstalling. A store installation and an unpacked copy have separate libraries.

## Capture and edit

| Action | Controls |
| --- | --- |
| Visible area | Click **Visible area** or press Alt+Shift+V. |
| Selected region | Click **Select area** or press Alt+Shift+A, then drag. |
| Long screenshot | Click **Full page** or press Alt+Shift+F. Stay on the page while it scrolls. |
| Annotate | Add arrows, text, numbered markers and shapes, crop, draw or cover private details. Save a copy or export PNG or JPEG. |
| Record a tab | Choose **Record → Record current tab**. Switching tabs keeps recording the original, including new pages opened there. |
| Record another source | Choose **Window or screen** and select what to share in Chrome. |
| Export | Use **Download MP4** or **Download WebM** in the preview, or click a recording’s download icon in **Library**. |
| Trim | Drag the handles or enter timecodes. Download the selected range as MP4 or save it as a separate clip. |

On macOS use Option for Alt. Shortcut assignments can be changed at `chrome://extensions/shortcuts`. Press Escape to cancel selection or scrolling. Enable microphone, shared audio and the countdown independently. Keep the recorder tab open until the recording is saved. Pause, resume and stop from the toolbar or recorder tab.

![Video preview and trim controls](store/screenshots/en/04-trim.png)

## Privacy and limits

- The library lives in this Chrome profile. Export a copy before clearing local data. If the library cannot save a recording, confirm that the downloaded file is on disk before dismissing the warning.
- Edits and trims leave the original in the library. Share the exported copy when you need to remove private information. Saved images are flattened.
- The extension uses `activeTab`, `scripting`, `storage` and `tabCapture`. It has no persistent host permissions and is disabled in Incognito. Read the [privacy policy in English and Chinese](PRIVACY.md).
- The original video stays in WebM. MP4 conversion uses local H.264 and, when sound is present, AAC. It preserves the native resolution when the encoder supports it and scales down proportionally when needed. WebM remains available on devices without the required codecs.
- Protected pages, virtualized content and infinite feeds can restrict capture. Full-page capture stops at 240 tiles and scales output above 32,000 pixels per side or 80 megapixels. Long recordings depend on available memory and storage. Closing the recorder tab mid-session can lose the current recording.

## Build and test

Use Node.js 22.13 or later, npm and a recent Chrome for Testing. Run the following in the repository root.

```sh
npm ci
npm run build
npx playwright install chromium --no-shell
npm test
npm run package
npm run check-release
```

Load the generated `dist` folder in Chrome. The build replaces that folder. The package command writes a ZIP and SHA-256 checksum to `artifacts`. The release check verifies the archive against the build, validates store screenshots and runs the installed extension in a disposable profile.

The full suite is tested on macOS and needs local H.264 and AAC encoding support. Browser tests use synthetic pages and sound. They cover real Chrome tab capture, export, cancellation, storage failures, image stitching, editing and both interface languages. Hardware microphone and operating system permissions require hands-on testing.

- Run `npm run preview` after building to try a fictional page in a separate Chrome for Testing profile. On macOS, double-clicking `Preview.command` does the same. Keep the profile and its downloads out of Git.
- Run `npm run listing` and `npm run package` before opening `Review.html` to generate its local media and ZIP. The listing command also updates the screenshots under `store/screenshots`.
- Run `node scripts/promo.mjs` to regenerate the original store artwork.

## Support and license

[Report an issue](https://github.com/baocang/snapvane/issues) with your Chrome version and steps to reproduce it. Keep private recordings, screenshots, URLs and credentials out of public reports.

Snapvane is licensed under the [MIT License](LICENSE). Bundled libraries retain their own licenses. The package includes their notices and source links in `NOTICE.txt`.
