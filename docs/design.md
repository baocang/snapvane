# Snapvane 0.3.1

Keep the most common actions in the toolbar popup. A separate tab handles recording, so closing the popup leaves the recording running. The extension stores settings and captures locally and uses temporary session state for controls. No accounts, remote assets or tracking.

## Visual plan

Use ink #17233d, secondary slate #60708a, cobalt #315bef, mist #f2f5fa, white #ffffff and recording red #dc354b. System sans runs throughout with tabular time readouts and bilingual labels. The mark places a shutter dot inside two diagonal viewfinder corners. Match the blue viewfinder to the selection overlay and editing tools. Give icon-only actions circular targets. Respect reduced motion and keyboard focus.

A grid of generic action tiles would make the three capture areas harder to distinguish. Use a single left-aligned list with three tiny illustrations of the same landscape viewed through different frames. The right edge carries keyboard hints. Let the captures themselves provide the color on later screens.

    Snapvane                   Language    Shortcuts
    [ Screenshot          |         Record     ]
    [view]    Visible area            Shortcut
    [crop]    Select area             Shortcut
    [scroll]  Full page               Shortcut
    Library                          Open image

    [ Screenshot          |         Record     ]
    Microphone / shared audio / countdown
    Record current tab
    Window or screen

    Brand   |  Library               Import image
    Count and filters                Search
    Preview / name / details        File actions

    Brand   |  Editor        Undo   Copy   Export
    Tools   |        scrollable canvas
    Options |                      Fit and zoom

    Brand   |  Recorder                 Library
               Source and sound options
                Start / pause / stop
                Playback and export

## Recording behavior

**Record current tab** uses Chrome's [tabCapture API](https://developer.chrome.com/docs/extensions/reference/api/tabCapture). The user's click selects the original tab as the source. Keep that tab in front while the recorder starts in a separate tab, except when microphone permission needs attention. Keep the source fixed when the user switches tabs and continue through navigation in the recorded tab. Closing the source ends capture. Keep the recorder open to save the video.

**Window or screen** opens the recorder, where [Chrome's sharing chooser](https://developer.chrome.com/docs/extensions/how-to/web-platform/screen-capture) lets the user select a source. Keep both recording paths explicit. If direct capture fails, tell the user what happened before they choose another source.

## Video downloads

Offer MP4 and WebM in the video preview and from each recording's download icon in Library. Keep recordings and saved clips as WebM in the library. Send WebM directly to the browser for download. Convert to MP4 on this device only when requested, using H.264 video and AAC for any recorded sound. Probe the device encoder at the native resolution, then try smaller even dimensions at the original aspect ratio. Show progress, display the output dimensions when scaled and allow cancellation. If the required encoders are unavailable, explain how to download WebM. Keep the saved recording unchanged on success, cancellation or failure.

## Release checks

1. Install the minimum scoped extension permissions and implement popup and shortcuts.
2. Integrate area selection, page stitching, image edits, and screen recording in dedicated tabs.
3. Save and manage originals and edited copies locally. Test cancel, restore, error and export paths.
4. Verify the unpacked build and ZIP with isolated Chrome test profiles. Prepare bilingual listing materials and privacy text.
5. Match the release archive to the source tag and review public screenshots, permissions and the privacy policy before submission.
