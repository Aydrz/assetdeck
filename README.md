<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand-assets/final/assetdeck-lockup-white.svg" />
    <source media="(prefers-color-scheme: light)" srcset="brand-assets/final/assetdeck-lockup.svg" />
    <img src="brand-assets/final/assetdeck-lockup.svg" alt="AssetDeck Desktop" width="320" />
  </picture>

  <p>Local-first, non-destructive creative asset library for Windows built with Rust and Tauri v2.</p>

  <p>
    <a href="https://github.com/Aydrz/assetdeck/releases/tag/v0.1.0">Download v0.1.0 (Early Preview)</a> &middot;
    <a href="#promo-video">Watch Promo Video</a> &middot;
    <a href="#features-and-supported-formats">Features</a> &middot;
    <a href="#building-from-source">Build from Source</a> &middot;
    <a href="LICENSE">MIT License</a>
  </p>
</div>

> **Early preview (v0.1.0):** AssetDeck is actively in development and not yet production-ready. Expect rough edges and breaking changes across preview builds.

AssetDeck indexes creative assets already stored across your folders and external drives without copying, moving, or renaming original files. It stores its SQLite WAL index, WebP thumbnails, audio waveforms, video filmstrips, and trimmed WAV clips separately under `%LOCALAPPDATA%\AssetDeck\`, then lets you search, preview, compare, organize, tag, and drag files natively (`CF_HDROP`) into CapCut Desktop, DaVinci Resolve, Adobe Photoshop, Figma, and Windows Explorer.

The app runs 100% offline as a single portable `10.20 MB` Windows executable (`x64`) with bilingual Bahasa Indonesia (`ID`) and English (`EN`) UI, no accounts, no cloud sync, and no telemetry.

## Promo video

<p align="center">
  <a href="https://github.com/Aydrz/assetdeck/releases/download/v0.1.0/assetdeck-promo.mp4">
    <img src="docs/media/assetdeck-promo.gif" alt="AssetDeck Desktop v0.1.0 animated walkthrough preview (click to play full 1080p HD video with audio)" width="880" />
  </a>
</p>

Click the animated preview above to watch or download the full 44.5-second 1080p HD walkthrough with stereo audio (`8.89 MB`, H.264 + AAC): [direct repository copy](docs/media/assetdeck-promo.mp4) or [GitHub Releases v0.1.0](https://github.com/Aydrz/assetdeck/releases/tag/v0.1.0).

## Visual tour

| Darkroom Mode with Real Photo Previews | LUT & Preset Comparison Wall (2 to 6 Side-by-Side) |
| :---: | :---: |
| ![AssetDeck Darkroom Mode](docs/media/assetdeck-dark.png) | ![AssetDeck LUT and Preset Comparison Wall](docs/media/assetdeck-lut-compare.png) |

| Guided Library Organizer (Dry-Run & 1-Click Undo) | Optional Structured Library Onboarding |
| :---: | :---: |
| ![AssetDeck Guided Library Organizer](docs/media/assetdeck-organizer.png) | ![AssetDeck Onboarding Wizard](docs/media/assetdeck-onboarding.png) |

| Cloud Light Mode | 3D LUT `.cube` & `.xmp` Before/After Split |
| :---: | :---: |
| ![AssetDeck Cloud Light Mode](docs/media/assetdeck-light.png) | ![AssetDeck 3D LUT Before/After Split](docs/media/assetdeck-lut-split.png) |

## Non-destructive library model

Video timelines in CapCut, DaVinci Resolve, and Premiere rely on original folder paths. Copying files into a proprietary vault doubles disk usage and breaks linked media. AssetDeck reads watched folders in read-only mode instead, while offering an optional guided organizer with dry-run preview and 1-click undo when you explicitly want to tidy messy downloads.

| Capability | AssetDeck Desktop | Windows File Explorer | Eagle.cool |
| :--- | :--- | :--- | :--- |
| Storage model | Non-destructive index (original paths stay untouched) | Direct folder browsing | Copies every asset into a closed `.library` folder |
| Instant previews | Real photo `.cube` Log/Rec.709 & `.xmp` grades, side-by-side LUT wall, **2x2 mosaic visual folder cards**, 96-bar audio waveform + quick trim, 10-frame video scrub, live fonts, RAW/PSD | Basic image thumbnails and OS icons | Broad previews, no built-in `.cube` Log/Rec.709 split or `.xmp` live photo grading |
| Search and organization | SQLite FTS5, hierarchical category/subfolder/pack tree, visual folder preview browser, tags, manual and smart collections, CIE Lab color search, BLAKE3 duplicate finder | Slow across thousands of files, no cross-folder tags or color search | Fast with tags and color search |
| Editor handoff | Native Windows OLE `CF_HDROP` drag-out (`DROPEFFECT_COPY`), trimmed WAV drag-out, and clipboard file copy | Native drag-out | Native drag-out from copied library files |
| Offline and license | Free, 100% offline, MIT License | Bundled with Windows | Paid per-device license |

## Features and supported formats

| Category | Extensions | How AssetDeck handles them |
| :--- | :--- | :--- |
| Images and vectors | `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`, `.tif`, `.tiff`, `.ico`, `.svg` | Decodes 8-bit/16-bit/CMYK raster images and `.ico` with format sniffing, rasterizes `.svg` offline via `resvg` + `tiny-skia`, detects transparency (`has_alpha`), and extracts `480 px` WebP thumbnails plus 5 dominant CIE Lab colors. |
| Camera RAW and PSD | `.arw`, `.cr2`, `.cr3`, `.nef`, `.dng`, `.raf`, `.psd` | Extracts the largest embedded JPEG preview without full demosaicing (little/big-endian TIFF/EXIF + `SubIFD` `0x014A` for ARW/CR2/NEF/DNG, ISOBMFF `PRVW`/`THMB` for CR3, fixed `0x54` header for RAF, and `8BIM` ID `1036`/`1033` for PSD). |
| Audio SFX, BGM, and Ambience | `.mp3`, `.wav`, `.flac`, `.ogg`, `.m4a`, `.aac` | Streams audio in pure Rust with `symphonia` to extract duration, sample rate, channels, 96-bar normalized peak waveform, and onset-autocorrelation BPM (`60` to `180 BPM` on tracks `>= 15 s`). Auto-tags `sfx` vs `bgm`, plays on hover, and lets you set `In`/`Out` handles in Quick Look to loop, export a 16-bit PCM WAV clip, and drag or copy the trim straight into your NLE. |
| Video footage | `.mp4`, `.mov`, `.webm`, `.mkv` | Detects `ffmpeg.exe` and `ffprobe.exe` from Settings, a local `bin/` folder, or `PATH` (with built-in FFmpeg diagnostics). Generates a `480 px` WebP poster, flags alpha pixel formats (`yuva`/`rgba`/`gbrap`), clamps timestamps safely for ultra-short `< 1 s` clips, and builds a horizontal 10-frame filmstrip sprite (`3200x180`) for hover-scrubbing. |
| 3D LUT color grades | `.cube` (sizes `2` to `65`) | Parses Adobe/Iridas 3D LUTs and runs parallel trilinear interpolation with `rayon` on bundled real photographs (Daylight and Dusk pairs in both Rec.709 and true Sony S-Log3 encoding, or your own custom Rec.709 and Log photos). Classifies `LOG` vs `REC.709` automatically using a 2-layer keyword + 3D curve/chroma detector, supports 1-click space toggle, Before/After split slider (`0%` to `100%`), and a 2 to 6 tile Comparison Wall. |
| Lightroom and Camera Raw presets | `.xmp` | Parses native `.xmp` XML settings (Exposure, Contrast, Highlights/Shadows/Whites/Blacks, WB/Tint, Vibrance/Saturation, monotonic cubic Tone Curves, 8-channel HSL, Split Toning/Color Grading, Vignette, and Grain) and renders real graded photo thumbnails, Before/After splits, and side-by-side comparisons offline. |
| Typography fonts | `.ttf`, `.otf`, `.woff2` | Reads font family and style in pure Rust (`ttf-parser` plus `brotli-decompressor` for WOFF2 `name` and `OS/2` tables). Type custom sample text in the top bar to update every font card live, with an LRU cap (`<= 36` active `FontFace` instances) to keep WebView2 memory flat. |

### Creator workflow tools

- **Optional First-Run Onboarding & Structured Library Scaffold:** Create a ready-made numbered folder layout (`01. Audio` through `05. Gambar & Desain`, 16 standardized subfolders) or link existing folders read-only without moving a single file.
- **Hierarchical Category, Subfolder, and Pack Tree:** Collapsible sidebar tree with live counts, automatic subfolder tagging (`sfx`, `bgm`, `ambience`, `b-roll`, `overlay`, `lut-log`, `lut-rec709`, `preset-xmp`, `raw`, `svg`), and pack chips.
- **Visual 2x2 Mosaic Folder Preview Browser:** Switch between `Grid` and `Folders` mode (or jump straight from an asset's Inspector via `Preview Folder`) to browse any watched root or subfolder as rich `2x2` visual contact cards (image/video/RAW/PSD/LUT/Preset/SVG waveform & `"Aa"` font tiles) with category headers, breadcrumb navigation, `Open in Grid` (`exact_dir_only` filter), and one-click Windows Explorer reveal.
- **Guided Library Organizer with Dry-Run & 1-Click Undo:** Scan a messy folder, preview exact destination subfolder classifications (`LUT Log` vs `LUT Rec709`, `Preset Lightroom`, `SFX` vs `BGM`) and standardized filenames (`LUT-LOG_<Pack>_<Name>.cube`, `XMP_<Pack>_<Name>.xmp`, `SFX_<Name>.wav`) with automatic `_02` collision handling, run in safe Copy or Move mode, and revert any batch from the Undo History tab.
- **Smart BLAKE3 Duplicate Finder:** Groups assets by exact file size first, hashes only size collisions using streaming `64 KiB` BLAKE3, protects the last surviving copy of every group, and sends confirmed duplicates exclusively to the Windows Recycle Bin (`SHFileOperationW` `FOF_ALLOWUNDO`, never permanent delete).
- **Resilient Indexing & Bilingual UI:** Two-phase viewport-priority worker queue, real-time `notify` watcher (`500 ms` debounce) with Offline drive status preservation, idempotent SQLite schema migration, atomic cache writes, and instant `ID` / `EN` language switching.

## Measured local benchmarks

These figures come directly from the automated test suite on Windows 11 x64 (`rustc 1.100.0`, `x86_64-pc-windows-gnu`):

- Portable release binary (`AssetDeck.exe`): `10.20 MB` (`10,698,240 bytes`) with embedded `WebView2Loader.dll` shim, 4 bundled real photographic LUT/XMP calibration samples, and zero external DLL imports beyond standard Windows/UCRT libraries.
- SQLite FTS5 search across 10,000 synthetic assets (unoptimized debug test build): `p95 = 10.65 ms` (target under `30 ms`).
- Parallel 3D LUT `33x33x33` render at `720 px` on real daylight photograph (`rayon`, release build): `11.43 ms` (target under `25 ms`).
- Automated test coverage: `63` Rust unit and integration tests (covering 2-layer Log/Rec.709 classification, `.xmp` parsing and rendering, audio BPM and WAV trim export, BLAKE3 duplicate safety, folder preview hierarchy and exact-directory queries, organizer dry-run/move/undo, SQLite schema migration, live `notify` watcher, and real FFmpeg short-clip + 10-frame sprite extraction) plus `18` frontend Vitest tests across `2` suites.

## Keyboard shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+K` or `/` | Focus search input |
| `Space` | Open or close Quick Look modal |
| `Arrow keys` | Move selection across the grid |
| `T` | Focus quick tag input in the inspector |
| `F` | Toggle favorite on selected assets |
| `1` through `5` (`0` clears) | Set star rating |
| `Ctrl+C` | Copy selected files to the Windows clipboard (`CF_HDROP`) |
| `Ctrl+Shift+C` | Copy selected file paths |
| `Ctrl+Enter` | Reveal file in Windows File Explorer |
| `Ctrl+A` / `Esc` | Select all visible cards or close modals and clear selection |

## Building from source

### Prerequisites (Windows 10/11 x64)

- Rust stable with the GNU target (`rustup target add x86_64-pc-windows-gnu`)
- MinGW-W64 GCC (`gcc`, `ar`, `windres`) on `PATH`
- Node.js 22+ and `npm`
- Optional for video thumbnails and sprites: `ffmpeg.exe` and `ffprobe.exe` on `PATH`, in a `bin/` folder next to `AssetDeck.exe`, or configured in Settings (all other asset types work without FFmpeg)

### Build commands

If your checkout path contains spaces, point `CARGO_TARGET_DIR` to a space-free directory so MinGW `windres` runs reliably:

```powershell
$env:CARGO_TARGET_DIR = "C:\temp\assetdeck-target"

# Install frontend dependencies
npm.cmd install

# Run Rust and frontend test suites
cargo test --workspace
npm.cmd test

# Build the portable release executable and SHA256SUMS.txt
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\build-release.ps1
```

## Project layout

- `crates/assetdeck-core/`: Pure Rust core library (SQLite WAL/FTS5 with idempotent migrations, CIE Lab color search, non-destructive scanner with subfolder/pack inference, `notify` live watcher, priority worker pool, real-photo 3D LUT Log/Rec.709 engine, native `.xmp` preset renderer, image/SVG/RAW/PSD/audio BPM & trim/video/font extractors, library organizer with undo journals, BLAKE3 duplicate finder, and atomic cache store).
- `src-tauri/`: Tauri v2 desktop shell (40 IPC commands including `list_folder_children` and `reveal_folder_in_explorer`), asynchronous `admedia://` (`http://admedia.localhost/`) protocol with HTTP `206 Partial Content` streaming and `/lut-sample/{rec709|log}` endpoints, Win32 OLE `CF_HDROP` drag-out and clipboard integration, and `native/webview2_loader_shim.c` for single-file portability.
- `src/`, `public/samples/`, and `tests/`: React 19 + TypeScript + Tailwind CSS v4 bilingual (`ID`/`EN`) interface (Set A Dek Slate darkroom and light themes), `@tanstack/react-virtual` grid, Folder Preview (`FolderPreviewView.tsx`) 2x2 mosaic browser, single-instance audio controller with Quick Trim, LRU font loader, LUT/Preset Comparison Wall, Onboarding Wizard, Guided Organizer, Duplicate Finder, and Vitest suite.
- `scripts/build-release.ps1`: End-to-end test, frontend build, release link, and SHA-256 checksum script.

## License

Released under the [MIT License](LICENSE).
