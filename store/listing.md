# Snapvane 0.3.1

All features are free. No payment or account is required.

## English

**Snapvane – Screenshot & Screen Recorder**

Take full-page screenshots, select an area, annotate images and record your screen with optional audio. Save locally in Chrome.

### Store description

All features are free and open source. Save a long article as one image, point out a detail in a design, or record a walkthrough. Snapvane keeps your captures in a searchable library in your current Chrome profile. No account or cloud upload is needed.

- Capture the visible area, drag to select a region, or let Snapvane scroll and stitch a full page. Use a delay to prepare the view.
- Add arrows, boxes, text, highlights, freehand marks and numbered steps. Crop the image or cover sensitive details with an opaque rectangle. Save an edited copy, copy to the clipboard, or download PNG or JPEG.
- Choose “Record current tab” in the toolbar to start without a source picker. Switching tabs keeps recording the original tab, including new pages you open in it.
- Use “Window or screen” to choose a source in Chrome. Add a countdown, microphone or shared audio where supported. Pause, resume or stop from the toolbar or recorder tab.
- Preview a recording and save a trimmed clip. Download either one as WebM or, on supported devices, MP4. Conversion runs locally and can be canceled. Oversized recordings scale down if needed to fit the device encoder.
- Open or paste a PNG, JPEG or WebP image to edit it. Find files by name or type. Switch between English and Simplified Chinese in the popup.

Keep the recorder tab open until the video is saved. Some protected pages restrict capture. Scrolling uses the page's initial extent, and very large images may be scaled. Original images remain in the library when you make edited copies. Export important files before clearing extension data or removing Snapvane.

## 简体中文

**Snapvane 网页截图与录屏**

截取可见区域、选定区域或滚动长图，裁剪和标注图片，录制屏幕与声音。文件保存在本机浏览器中。

### 商店详细介绍

全部功能免费，源代码开放。把长文章存成一张图，给设计稿标出修改位置，或录制一段操作演示。Snapvane 将文件保存在当前 Chrome 个人资料的本地图库中，无需注册账号或上传到云端。

- 截取可见区域、拖动框选局部，或自动滚动拼接整页长图。需要准备画面时，可设置延时截图。
- 添加箭头、矩形、文字、荧光笔、手绘和编号步骤。支持裁剪和实色遮挡。编辑后可保存副本、复制到剪贴板，或下载 PNG、JPEG 图片。
- 在工具栏打开插件，点击「录屏」中的「录制当前标签页」，无需再次选择来源。切换到其他标签页后，仍会录制原标签页，包括在其中打开的新页面。
- 要录制窗口或整个屏幕，请点击「窗口或屏幕」，再通过 Chrome 选择共享来源。可按需设置倒计时、麦克风及共享音频，音频选项取决于系统和录制来源。可在工具栏或录屏标签页暂停、继续或停止录制。
- 预览视频，拖动时间轴或输入起止时间，另存剪辑片段。录屏和片段都可下载为 WebM，支持本机转码的设备还可下载 MP4。超出本机编码能力的视频会按比例缩小，转码过程中可随时取消。
- 支持打开或粘贴 PNG、JPEG、WebP 图片，按名称搜索或按类型筛选。可在弹窗内切换简体中文和英语。

请保持录屏标签页打开，直到视频保存完成。部分受保护页面会限制截图。滚动截图以开始时的页面范围为准，超大图片将按比例缩小。编辑后的副本会与原图分别保留。清除插件数据或卸载前，请先下载重要文件。

## Dashboard notes

- Category: Tools. Pricing: free. Support: https://github.com/baocang/snapvane/issues
- Single purpose — create, edit and export local visual captures of material the user selects.
- `activeTab` provides temporary access to a tab when the user invokes the extension. It enables a screenshot of that tab without standing access to every website.
- `tabCapture` streams video and optional tab audio from the tab the user chose by clicking Record current tab in the toolbar. The recorder stays attached to that tab through navigation. Capture ends when the user stops recording or closes the source tab.
- `scripting` draws the region selector, measures the active document, scrolls for full-page capture, suppresses repeated fixed elements and restores the view. The code runs locally on demand.
- `storage` keeps the language choice available to shortcuts and maintains the recorder's tab ID, timer, controls and transient capture errors during the session. Files stay in extension IndexedDB. No Chrome sync storage is used.
- The Window or screen flow uses Chrome's sharing chooser. Direct tab capture skips that chooser. Microphone use is opt-in and Chrome can request permission separately. There are no persistent host permissions, remotely loaded scripts, telemetry or account services.
- Privacy answers must disclose handling of website content and any applicable user-provided images, video, microphone and shared audio, even when processed locally. No sale, advertising, unrelated use, credit scoring or external transfer by the extension. Review the actual dashboard categories against the final build.
- Use the verified extension ZIP in `artifacts`, the 128 px icon in `dist/icons`, localized 1280 × 800 PNGs in `store/screenshots`, and optional promotional artwork in `store/promo`. The lighthouse example is original fictional test content from `tests/sample.html`.
- Verify the [public privacy policy](https://github.com/baocang/snapvane/blob/main/PRIVACY.md) without sign-in before each submission.

## Reviewer steps

No account is required.

1. Open an ordinary HTTPS article. Invoke the toolbar action, choose Full page, wait for the editor and download a PNG. Try Select area and drag across the page.
2. Return to the article, open the toolbar popup and choose Record. Leave the microphone off and click Record current tab. The recording starts without a source chooser after any enabled countdown.
3. Scroll the article, switch to another tab and stop from the toolbar. Keep the recorder tab open to preview the saved WebM. Check that the video stayed on the article.
4. Choose Download MP4 in the preview. Keep the tab open while the video converts, then play the downloaded file. If your device lacks a required encoder, choose Download WebM.
5. Save a trimmed clip and use its download icon in Library to choose a video format. Check that the original recording is still available.
6. To check the alternate flow, choose Window or screen and click Choose source and record. Chrome opens its sharing chooser. Cancel to return to setup.
7. In Library, search for a saved item and delete it with the trash button.

## Chrome references

- [Package requirements](https://developer.chrome.com/docs/webstore/prepare)
- [Icons, screenshots and promotional artwork](https://developer.chrome.com/docs/webstore/images)
- [Local data disclosures](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
- [Direct tab capture](https://developer.chrome.com/docs/extensions/reference/api/tabCapture)
- [Upload, review and publishing workflow](https://developer.chrome.com/docs/webstore/publish)
