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

> **Early preview (v0.1.0):** AssetDeck is actively in development and not yet production-ready. Expect rough edges and breaking changes across previews.

AssetDeck indexes creative assets already stored across your folders and external drives without copying, moving, or renaming original files. It stores its SQLite WAL index, WebP thumbnails, audio waveforms, and video filmstrips separately under `%LOCALAPPDATA%\AssetDeck\`, then lets you search, preview, tag, and drag files natively (`CF_HDROP`) into CapCut Desktop, DaVinci Resolve, Adobe Photoshop, Figma, and Windows Explorer.

The app runs 100% offline as a single portable `9.32 MB` Windows executable (`x64`) with no accounts, no cloud sync, and no telemetry.

## Promo video

<p align="center">
  <a href="https://github.com/Aydrz/assetdeck/releases/download/v0.1.0/assetdeck-promo.mp4">
    <img src="docs/media/promo-poster.png" alt="Watch the AssetDeck Desktop product walkthrough video (1080p, 44.5 seconds)" width="880" />
  </a>
</p>

Click the poster above to play or download the 44.5-second 1080p walkthrough (`6.83 MB`, H.264 + AAC stereo): [direct repository copy](docs/media/assetdeck-promo.mp4) or [GitHub Releases v0.1.0](https://github.com/Aydrz/assetdeck/releases/tag/v0.1.0).

## Visual tour

| Darkroom Mode (Default) | Cloud Light Mode |
| :---: | :---: |
| ![AssetDeck Darkroom Mode](docs/media/assetdeck-dark.png) | ![AssetDeck Cloud Light Mode](docs/media/assetdeck-light.png) |

| 3D LUT `.cube` Before/After Split | Settings and Cache Management |
| :---: | :---: |
| ![AssetDeck 3D LUT Before/After Split](docs/media/assetdeck-lut-split.png) | ![AssetDeck Settings Modal](docs/media/assetdeck-settings.png) |

## Non-destructive library model

Video timelines in CapCut, DaVinci Resolve, and Premiere rely on original folder paths. Copying files into a proprietary vault doubles disk usage and breaks linked media. AssetDeck reads source folders in read-only mode instead.

| Capability | AssetDeck Desktop | Windows File Explorer | Eagle.cool |
| :--- | :--- | :--- | :--- |
| Storage model | Non-destructive index (original paths stay untouched) | Direct folder browsing | Copies every asset into a closed `.library` folder |
| Instant previews | Audio 96-bar waveform hover-play, 10-frame video scrub, `.cube` LUT split, live fonts, RAW/PSD | Basic image thumbnails and OS icons | Broad previews, no built-in `.cube` LUT Before/After split |
| Search and filters | SQLite FTS5, tags, manual and smart collections, CIE Lab color distance, duration, resolution | Slow across thousands of files, no cross-folder tags or color search | Fast with tags and color search |
| Editor handoff | Native Windows OLE `CF_HDROP` drag-out (`DROPEFFECT_COPY`) and clipboard file copy | Native drag-out | Native drag-out from copied library files |
| Offline and license | Free, 100% offline, MIT License | Bundled with Windows | Paid per-device license |

## Features and supported formats

| Category | Extensions | How AssetDeck handles them |
| :--- | :--- | :--- |
| Images and vectors | `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`, `.tif`, `.tiff`, `.svg` | Decodes raster images with `image` and rasterizes `.svg` offline via `resvg` + `tiny-skia` into `480 px` WebP thumbnails, checkerboard transparency preview, and 5 dominant CIE Lab colors. |
| Camera RAW and PSD | `.arw`, `.cr2`, `.cr3`, `.nef`, `.dng`, `.raf`, `.psd` | Extracts embedded JPEG previews without full demosaicing or rasterization (TIFF/EXIF IFD for ARW/CR2/NEF/DNG, ISOBMFF `PRVW`/`THMB` for CR3, fixed `0x54` header for RAF, and `8BIM` ID `1036`/`1033` for PSD). |
| Audio SFX and BGM | `.mp3`, `.wav`, `.flac`, `.ogg`, `.m4a`, `.aac` | Streams audio in pure Rust with `symphonia` to extract duration, sample rate, channels, and a 96-bar normalized peak waveform. Hover over any card to audition audio and scrub directly along the waveform. |
| Video footage | `.mp4`, `.mov`, `.webm`, `.mkv` | Detects `ffmpeg.exe` and `ffprobe.exe` from `PATH`, a local `bin/` folder, or Settings. Generates a `480 px` WebP poster and a horizontal 10-frame filmstrip sprite (`3200x180`) for hover-scrubbing, plus an in-app Quick Look player. |
| 3D LUT color grades | `.cube` (sizes `17`, `33`, `65`) | Parses Adobe/Iridas 3D LUTs and runs parallel trilinear interpolation with `rayon`. Grid cards show graded previews, and Quick Look opens an interactive Before/After split slider with intensity (`0%` to `100%`) and custom sample photo support. |
| Typography fonts | `.ttf`, `.otf`, `.woff2` | Reads font family and style in pure Rust (`ttf-parser` plus `brotli-decompressor` for WOFF2 `name` and `OS/2` tables). Type custom sample text in the top bar to update every font card live, with an LRU cap (`<= 36` active `FontFace` instances) to keep WebView2 memory flat. |

Additional workflow features include two-phase indexing with a viewport priority queue, real-time filesystem watching (`notify`, `500 ms` debounce) that marks unplugged external drives as Offline without losing tags or collections, incremental virtual-grid pagination (`@tanstack/react-virtual`), bulk tagging, manual and Smart Collections, and atomic cache writes (`.assetdeck.tmp` followed by rename).

## Measured local benchmarks

These figures come directly from the automated test suite on Windows 11 x64 (`rustc 1.100.0`, `x86_64-pc-windows-gnu`):

- Portable release binary (`AssetDeck.exe`): `9.32 MB` (`9,774,592 bytes`) with embedded `WebView2Loader.dll` shim and zero external DLL imports beyond standard Windows/UCRT libraries.
- SQLite FTS5 search across 10,000 synthetic assets (unoptimized debug test build): `p95 = 8.75 ms` to `9.40 ms` (target under `30 ms`).
- Parallel 3D LUT `33x33x33` render at `720 px` (`rayon`, release build): `8.44 ms` to `8.52 ms` (target under `25 ms`).
- Automated test coverage: `49` Rust unit and integration tests (including live `notify` watcher create/rename/delete and real FFmpeg 10-frame sprite generation) plus `13` frontend Vitest suites.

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
- Optional for video thumbnails and sprites: `ffmpeg.exe` and `ffprobe.exe` on `PATH` or placed in a `bin/` folder next to `AssetDeck.exe` (all other asset types work without FFmpeg)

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

- `crates/assetdeck-core/`: Pure Rust core library (SQLite WAL/FTS5, CIE Lab color search, non-destructive scanner, `notify` live watcher, priority worker pool, image/SVG/RAW/PSD/audio/video/LUT/font extractors, and atomic cache store).
- `src-tauri/`: Tauri v2 desktop shell, asynchronous `admedia://` (`http://admedia.localhost/`) protocol with HTTP `206 Partial Content` streaming, Win32 OLE `CF_HDROP` drag-out and clipboard integration, and `native/webview2_loader_shim.c` for single-file portability.
- `src/` and `tests/`: React 19 + TypeScript + Tailwind CSS v4 interface (Set A Dek Slate darkroom and light themes), `@tanstack/react-virtual` grid, single-instance audio controller, LRU font loader, and Vitest suite.
- `scripts/build-release.ps1`: End-to-end test, frontend build, release link, and SHA-256 checksum script.

## License

Released under the [MIT License](LICENSE).
