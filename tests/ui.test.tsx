import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { App } from "../src/App";
import * as ipc from "../src/lib/ipc";
import { resetPreviewStore } from "../src/lib/previewFixtures";
import type { Asset, WatcherDeltaEvent } from "../src/lib/types";

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
  resetPreviewStore();
  document.documentElement.setAttribute("data-theme", "dark");
  document.documentElement.setAttribute("lang", "id");
});

function makeSyntheticAsset(id: number): Asset {
  return {
    id,
    folder_id: 1,
    path: `D:\\Aset\\Item_${id}.png`,
    rel_path: `Item_${id}.png`,
    filename: `Item_${id}.png`,
    ext: "png",
    kind: "image",
    size_bytes: 1024 * id,
    mtime_ms: 1765420000000 - id * 1000,
    width: 1920,
    height: 1080,
    duration_ms: null,
    sample_rate: null,
    channels: null,
    font_family: null,
    font_style: null,
    lut_size: null,
    lut_space: null,
    pack_name: null,
    audio_bpm: null,
    content_hash: null,
    has_alpha: false,
    dominant_hex: "#405881",
    thumb_key: null,
    sprite_frames: 0,
    waveform_peaks: null,
    rating: 0,
    is_favorite: false,
    notes: "",
    is_missing: false,
    index_status: "ready",
    error_msg: null,
    created_at: 1765420000000,
    updated_at: 1765420000000,
  };
}

describe("AssetDeck Desktop v0.1.0 UI", () => {
  it("renders 3-zone desktop layout, landmarks, filters, theme toggle, and bilingual ID/EN toggle", async () => {
    render(<App />);

    expect(screen.getByTestId("browser-preview-badge")).toHaveTextContent(
      "Mode Pratinjau Browser"
    );
    expect(document.querySelectorAll("h1").length).toBe(1);
    expect(document.querySelector("main")).not.toBeNull();
    expect(document.querySelector("header")).not.toBeNull();

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    expect(screen.getByTestId("grid-pagination-status")).toHaveTextContent(
      "Menampilkan 19 dari 19 aset"
    );

    const langBtn = screen.getByTestId("language-toggle");
    expect(langBtn).toHaveTextContent("ID");
    fireEvent.click(langBtn);

    await waitFor(() => {
      expect(langBtn).toHaveTextContent("EN");
      expect(document.documentElement.getAttribute("lang")).toBe("en");
      expect(screen.getByRole("tab", { name: "Presets" })).toBeInTheDocument();
      expect(screen.getByTestId("grid-pagination-status")).toHaveTextContent(
        "Showing 19 of 19 assets"
      );
    });

    fireEvent.click(langBtn);
    await waitFor(() => {
      expect(langBtn).toHaveTextContent("ID");
      expect(document.documentElement.getAttribute("lang")).toBe("id");
    });

    const themeBtn = screen.getByRole("button", { name: /Ganti ke mode terang/i });
    fireEvent.click(themeBtn);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    fireEvent.click(screen.getByRole("button", { name: /filter lanjutan/i }));
    const swatchBtn = screen.getByRole("button", {
      name: /Filter warna #0F766E/i,
    });
    fireEvent.click(swatchBtn);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Reset Filter/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Reset Filter/i }));
    await waitFor(() => {
      expect(
        screen.getAllByText("Whoosh_Cepat_Transisi.wav").length
      ).toBeGreaterThanOrEqual(1);
    });
  });

  it("supports multi-select, Win32 OLE drag gesture hint, and BatchActionBar", async () => {
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    const cards = screen.getAllByRole("option");
    expect(cards.length).toBeGreaterThanOrEqual(3);

    fireEvent.click(cards[0]);
    fireEvent.click(cards[1], { ctrlKey: true });

    const toolbar = await screen.findByRole("toolbar", {
      name: /Aksi massal/i,
    });
    expect(toolbar).toHaveTextContent("2 terpilih");

    const dragButtons = screen.getAllByRole("button", {
      name: /Seret Keluar/i,
    });
    const batchDragBtn = dragButtons[dragButtons.length - 1];
    fireEvent.pointerDown(batchDragBtn, {
      button: 0,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerUp(window, { clientX: 101, clientY: 100 });
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/Tahan dan seret/i);
    });

    const tagMassalButtons = screen.getAllByRole("button", {
      name: /Tag Massal/i,
    });
    fireEvent.click(tagMassalButtons[tagMassalButtons.length - 1]);
    expect(
      screen.getByRole("dialog", { name: /Tambah tag massal/i })
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: /Tambah tag massal/i })
    ).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("toolbar", { name: /Aksi massal/i })
    ).not.toBeInTheDocument();
  });

  it("updates FontCard live specimen instantly when editing TopBar Teks Sampel", async () => {
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("tab", { name: "Font" }));

    const sampleInput = await screen.findByLabelText("Teks Sampel");
    fireEvent.change(sampleInput, {
      target: { value: "FESTIVAL DESAIN 2026" },
    });

    await waitFor(() => {
      const previews = screen.getAllByTestId("font-sample-preview");
      expect(previews.length).toBeGreaterThanOrEqual(2);
      for (const el of previews) {
        expect(el).toHaveTextContent("FESTIVAL DESAIN 2026");
      }
    });
  });

  it("scrubs VideoCard across 10 filmstrip sprite frames and shows ALPHA badge & error_msg", async () => {
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("tab", { name: "Video" }));

    await waitFor(() => {
      expect(screen.getByTestId("grid-pagination-status")).toHaveTextContent(
        "Menampilkan 3 dari 3 aset"
      );
    });

    const videoCard = document.querySelector(
      '[data-asset-kind="video"]'
    ) as HTMLElement;
    expect(videoCard).not.toBeNull();

    expect(screen.getByTestId("video-alpha-badge")).toHaveTextContent("ALPHA");

    const posterContainer = videoCard.firstElementChild as HTMLElement;
    posterContainer.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 300,
        height: 169,
        right: 300,
        bottom: 169,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    fireEvent.pointerMove(posterContainer, { clientX: 225, clientY: 80 });
    expect(videoCard.getAttribute("data-scrub-frame")).toBe("7");
    expect(screen.getByTestId("video-sprite-layer")).toBeInTheDocument();

    fireEvent.pointerLeave(posterContainer);
    expect(videoCard.getAttribute("data-scrub-frame")).toBeNull();

    // Selecting errored video shows real error_msg box in InspectorPanel.
    const errorCard = screen
      .getAllByRole("option")
      .find((el) => el.textContent?.includes("Clip_Header_Rusak.mov"));
    expect(errorCard).toBeDefined();
    fireEvent.click(errorCard!);
    const errorBox = await screen.findByTestId("inspector-error-box");
    expect(errorBox).toHaveTextContent(/moov atom/i);
  });

  it("supports LUT Log/Rec.709 toggle, .xmp Preset tab, sample switcher, and LUT Comparison Wall", async () => {
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    // Test image -> set as Rec.709 LUT sample button in Inspector.
    fireEvent.click(
      screen.getByRole("button", { name: "Jadikan Sampel Rec.709" })
    );
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /Foto sampel Rec\.709 diperbarui/i
      );
    });

    // Switch to Preset tab (.xmp).
    fireEvent.click(screen.getByRole("tab", { name: "Preset" }));
    await waitFor(() => {
      const presetCards = screen.getAllByRole("option");
      expect(presetCards.length).toBe(2);
      expect(presetCards[0]).toHaveTextContent("XMP");
    });

    // Switch to LUT tab (.cube), verify LOG/REC.709 badges & Inspector 1-click toggle.
    fireEvent.click(screen.getByRole("tab", { name: "LUT" }));
    await waitFor(() => {
      expect(screen.getAllByRole("option").length).toBe(3);
    });

    const lutCards = screen.getAllByRole("option");
    fireEvent.click(lutCards[0]);

    const spaceBox = await screen.findByTestId("inspector-lut-space-toggle");
    const rec709Toggle = within(spaceBox).getByRole("button", {
      name: "REC.709",
    });
    fireEvent.click(rec709Toggle);
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/REC\.709/i);
    });

    // Open QuickLook on first LUT, verify split slider, intensity, sample switcher, and Escape focus restore.
    const compareButtons = await screen.findAllByRole("button", {
      name: /Bandingkan Sebelum dan Sesudah/i,
    });
    compareButtons[0].focus();
    fireEvent.click(compareButtons[0]);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(screen.getByTestId("lut-split-stage")).toBeInTheDocument();

    const splitSlider = screen.getByLabelText(
      "Posisi pembelah Sebelum dan Sesudah"
    );
    fireEvent.change(splitSlider, { target: { value: "30" } });
    expect(screen.getByTestId("lut-before-clip")).toHaveStyle({
      clipPath: "inset(0 70% 0 0)",
    });

    const intensitySlider = screen.getByLabelText("Intensitas LUT");
    fireEvent.change(intensitySlider, { target: { value: "65" } });
    expect(screen.getByTestId("lut-intensity-value")).toHaveTextContent("65%");

    fireEvent.click(screen.getByRole("button", { name: "Senja" }));
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(compareButtons[0]);

    // Multi-select 3 LUTs and launch LUT Comparison Wall.
    const refreshedLuts = screen.getAllByRole("option");
    fireEvent.click(refreshedLuts[0]);
    fireEvent.click(refreshedLuts[1], { ctrlKey: true });
    fireEvent.click(refreshedLuts[2], { ctrlKey: true });

    const compareWallButtons = await screen.findAllByRole("button", {
      name: /Bandingkan \(3\)/i,
    });
    fireEvent.click(compareWallButtons[compareWallButtons.length - 1]);

    const wallDialog = await screen.findByRole("dialog", {
      name: /Dinding Perbandingan LUT dan Preset/i,
    });
    expect(wallDialog).toBeInTheDocument();

    const wallIntensity = within(wallDialog).getByLabelText("Intensitas LUT");
    fireEvent.change(wallIntensity, { target: { value: "75" } });
    expect(screen.getByTestId("compare-intensity-value")).toHaveTextContent(
      "75%"
    );

    const holdBtn = within(wallDialog).getByRole("button", {
      name: /Tahan: Sebelum/i,
    });
    fireEvent.pointerDown(holdBtn);
    expect(holdBtn).toHaveTextContent("Menampilkan Sebelum");
    fireEvent.pointerUp(holdBtn);
    expect(holdBtn).toHaveTextContent("Tahan: Sebelum");

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", {
          name: /Dinding Perbandingan LUT dan Preset/i,
        })
      ).not.toBeInTheDocument();
    });
  });

  it("supports Audio Quick Trim handles, BPM badge, Copy Trim, and Drag Trim in QuickLook", async () => {
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("tab", { name: "Audio" }));
    await waitFor(() => {
      expect(screen.getByTestId("audio-bpm-badge")).toHaveTextContent("122 BPM");
    });

    const audioCards = screen.getAllByRole("option");
    fireEvent.doubleClick(audioCards[0]);

    const panel = await screen.findByTestId("audio-quicklook-panel");
    expect(panel).toBeInTheDocument();

    const inSlider = within(panel).getByLabelText("Masuk");
    const outSlider = within(panel).getByLabelText("Keluar");
    fireEvent.change(inSlider, { target: { value: "20" } });
    fireEvent.change(outSlider, { target: { value: "70" } });

    const loopBtn = within(panel).getByRole("button", {
      name: "Ulang Potongan",
    });
    fireEvent.click(loopBtn);
    expect(loopBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(
      within(panel).getByRole("button", { name: "Salin Potongan" })
    );
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /Potongan audio .* disalin ke clipboard/i
      );
    });

    const dragTrimBtn = within(panel).getByRole("button", {
      name: "Seret Potongan",
    });
    fireEvent.pointerDown(dragTrimBtn, { button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 70, clientY: 50 });
    fireEvent.pointerUp(window, { clientX: 70, clientY: 50 });

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /Potongan audio .* siap diseret/i
      );
    });
  });

  it("navigates Sidebar Category -> Subfolder -> Pack tree and runs Organizer Dry-Run + Undo", async () => {
    render(<App />);

    const tree = await screen.findByTestId("sidebar-category-tree");
    expect(tree).toBeInTheDocument();

    // LUT & Preset branch starts expanded: click LUT Log subfolder.
    fireEvent.click(within(tree).getByRole("button", { name: /LUT Log/i }));
    await waitFor(() => {
      expect(screen.getByTestId("grid-pagination-status")).toHaveTextContent(
        "Menampilkan 2 dari 2 aset"
      );
    });

    // Click Reset Filter, then filter by Pack chip.
    fireEvent.click(screen.getByRole("button", { name: /Reset Filter/i }));
    fireEvent.click(
      within(tree).getByRole("button", { name: /EditorialPack/i })
    );
    await waitFor(() => {
      expect(screen.getByTestId("grid-pagination-status")).toHaveTextContent(
        "Menampilkan 2 dari 2 aset"
      );
    });

    // Open OrganizerModal -> Dry-Run -> Execute -> Undo History -> Undo Batch.
    fireEvent.click(screen.getByRole("button", { name: "Susun Pustaka" }));
    const orgDialog = await screen.findByRole("dialog", {
      name: /Susun Pustaka dan Seragamkan Nama/i,
    });

    fireEvent.click(
      within(orgDialog).getByRole("button", { name: "Pratinjau Dry-Run" })
    );
    const table = await within(orgDialog).findByTestId(
      "organizer-dryrun-table"
    );
    expect(table).toHaveTextContent("LUT Log");
    expect(table).toHaveTextContent("Preset Lightroom");
    expect(table).toHaveTextContent("LUT-LOG_CinemaPack_Teal_Amber.cube");

    fireEvent.click(
      within(orgDialog).getByRole("button", { name: /Jalankan Salin/i })
    );
    await waitFor(() => {
      expect(within(orgDialog).getByRole("status")).toHaveTextContent(
        /6 berkas selesai/i
      );
    });

    fireEvent.click(
      within(orgDialog).getByRole("tab", { name: /Riwayat Undo/i })
    );
    const undoButtons = await within(orgDialog).findAllByRole("button", {
      name: "Batalkan Batch",
    });
    fireEvent.click(undoButtons[0]);
    await waitFor(() => {
      expect(within(orgDialog).getByRole("status")).toHaveTextContent(
        /dikembalikan seperti semula/i
      );
    });
  });

  it("finds BLAKE3 duplicates, protects last copy, and sends duplicates to Recycle Bin", async () => {
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("button", { name: "Cari Duplikat" }));
    const dupDialog = await screen.findByRole("dialog", {
      name: /Pencari Duplikat Cerdas/i,
    });

    await waitFor(() => {
      expect(dupDialog).toHaveTextContent("2 grup, 2 salinan berlebih");
    });

    fireEvent.click(
      within(dupDialog).getByRole("button", { name: "Pilih Duplikat" })
    );
    fireEvent.click(
      within(dupDialog).getByRole("button", {
        name: /Kirim ke Recycle Bin \(2\)/i,
      })
    );

    const confirmBtn = await within(dupDialog).findByRole("button", {
      name: "Konfirmasi Recycle Bin",
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(dupDialog).toHaveTextContent("Tidak ada berkas duplikat");
    });
  });

  it("auto-opens OnboardingModal when no folders exist and scaffolds structured library", async () => {
    window.history.replaceState({}, "", "/?preview=empty");
    resetPreviewStore();
    render(<App />);

    const dialog = await screen.findByRole("dialog", {
      name: /Wizard Pustaka AssetDeck/i,
    });
    expect(dialog).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Buat Pustaka" })
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: /Wizard Pustaka AssetDeck/i })
      ).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent(
        /Pustaka AssetDeck Library siap digunakan/i
      );
    });
  });

  it("handles incremental pagination (> 500 assets) and live watcher:delta events", async () => {
    let watcherCallback: ((delta: WatcherDeltaEvent) => void) | null = null;
    vi.spyOn(ipc, "listenWatcherDelta").mockImplementation(async (cb) => {
      watcherCallback = cb;
      return () => {
        watcherCallback = null;
      };
    });

    const page1Items = Array.from({ length: 500 }, (_, i) =>
      makeSyntheticAsset(i + 1)
    );
    const page2Items = Array.from({ length: 120 }, (_, i) =>
      makeSyntheticAsset(501 + i)
    );

    const searchSpy = vi
      .spyOn(ipc, "searchAssets")
      .mockImplementation(async (query) => {
        const offset = query.offset ?? 0;
        const items = offset === 0 ? page1Items : page2Items;
        return {
          items,
          total: 620,
          facets: {
            by_kind: { image: 620 },
            untagged_count: 620,
            favorite_count: 0,
            missing_count: 0,
          },
        };
      });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("grid-pagination-status")).toHaveTextContent(
        "Menampilkan 500 dari 620 aset"
      );
    });

    const loadMoreBtn = screen.getByRole("button", { name: "Muat Lagi" });
    fireEvent.click(loadMoreBtn);

    await waitFor(() => {
      expect(screen.getByTestId("grid-pagination-status")).toHaveTextContent(
        "Menampilkan 620 dari 620 aset"
      );
    });
    expect(
      screen.queryByRole("button", { name: "Muat Lagi" })
    ).not.toBeInTheDocument();

    const callsBeforeDelta = searchSpy.mock.calls.length;
    expect(watcherCallback).not.toBeNull();
    watcherCallback!({ added: 2, modified: 1, missing: 0 });

    await waitFor(() => {
      expect(searchSpy.mock.calls.length).toBeGreaterThan(callsBeforeDelta);
      expect(screen.getByRole("status")).toHaveTextContent(
        "Sinkron folder: +2 baru, 1 diubah"
      );
    });
  });

  it("opens SettingsModal with FFmpeg diagnostics & sample pickers, purges cache, and enforces anti-slop hygiene", async () => {
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    const buttons = screen.getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(10);
    for (const btn of buttons) {
      const name =
        btn.getAttribute("aria-label") || btn.textContent?.trim() || "";
      expect(name.length).toBeGreaterThan(0);
    }

    fireEvent.click(screen.getByRole("button", { name: /Buka pengaturan/i }));
    const settingsDialog = screen.getByRole("dialog", {
      name: /Pengaturan AssetDeck/i,
    });
    expect(settingsDialog).toBeInTheDocument();
    expect(settingsDialog).toHaveTextContent("Foto Sampel Rec.709");
    expect(settingsDialog).toHaveTextContent("Foto Sampel Log");
    expect(settingsDialog).toHaveTextContent("Diagnostik FFmpeg");

    fireEvent.click(
      within(settingsDialog).getByRole("button", { name: "Cek Ulang" })
    );
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/FFmpeg siap/i);
    });

    fireEvent.click(
      within(settingsDialog).getByRole("button", { name: /Bersihkan Cache/i })
    );
    await waitFor(() => {
      expect(within(settingsDialog).getByRole("status")).toHaveTextContent(
        /Cache dibersihkan/i
      );
    });

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).not.toContain("\u2014");
    expect(bodyText).not.toContain("\u2013");
    expect(bodyText).not.toContain("!");

    const srcRoot = path.resolve(process.cwd(), "src");
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (/\.(ts|tsx|css)$/.test(entry.name)) out.push(full);
      }
      return out;
    };
    for (const file of walk(srcRoot)) {
      const content = fs.readFileSync(file, "utf8");
      expect(content, `Em-dash found in ${file}`).not.toContain("\u2014");
      expect(content, `En-dash found in ${file}`).not.toContain("\u2013");
      expect(content, `hover:scale slop found in ${file}`).not.toContain(
        "hover:scale"
      );
      expect(content, `animate-pulse slop found in ${file}`).not.toContain(
        "animate-pulse"
      );
      expect(content, `Decorative banner comment in ${file}`).not.toMatch(
        /\/\/\s*={3,}|\/\/\s*-{4,}/
      );
      expect(content, `TODO placeholder in ${file}`).not.toMatch(/\/\/\s*TODO/i);
    }

    // Ensure previewFixtures.ts has ZERO inline SVG clip-art placeholders.
    const fixturesSrc = fs.readFileSync(
      path.join(srcRoot, "lib", "previewFixtures.ts"),
      "utf8"
    );
    expect(fixturesSrc).not.toContain("<svg");
    expect(fixturesSrc).not.toContain("data:image/svg+xml");
  });

  it("navigates visual Folder Preview cards per category, drills down to direct assets, and jumps from Inspector", async () => {
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    // Jump straight from InspectorPanel "Preview Folder" on the selected asset.
    const previewFolderBtn = screen.getByRole("button", {
      name: /Buka pratinjau folder 05\. Gambar & Desain\/RAW & PSD\/SonyA7/i,
    });
    fireEvent.click(previewFolderBtn);

    const folderSection = await screen.findByTestId("folder-preview-section");
    expect(folderSection).toHaveTextContent("SonyA7");
    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    // Navigate back to root folders to inspect all 5 asset category cards.
    fireEvent.click(
      within(folderSection).getByRole("button", { name: "Semua Folder" })
    );

    const audioCard = await screen.findByTestId("folder-card-01. Audio");
    expect(audioCard).toHaveTextContent("01. Audio");
    expect(
      screen.getByTestId("folder-card-03. LUT & Preset")
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("folder-card-05. Gambar & Desain")
    ).toBeInTheDocument();

    // Drill down into 03. LUT & Preset -> LUT Log -> CinemaPack leaf.
    fireEvent.click(
      within(screen.getByTestId("folder-card-03. LUT & Preset")).getByRole(
        "button",
        { name: /Buka pratinjau folder 03\. LUT & Preset/i }
      )
    );
    const lutLogCard = await screen.findByTestId(
      "folder-card-03. LUT & Preset/LUT Log"
    );
    expect(lutLogCard).toHaveTextContent("LUT Log");

    fireEvent.click(
      within(lutLogCard).getByRole("button", {
        name: /Buka pratinjau folder LUT Log/i,
      })
    );
    const cinemaCard = await screen.findByTestId(
      "folder-card-03. LUT & Preset/LUT Log/CinemaPack"
    );
    fireEvent.click(
      within(cinemaCard).getByRole("button", {
        name: /Buka pratinjau folder CinemaPack/i,
      })
    );

    await waitFor(() => {
      expect(
        screen.getAllByText("SLog3_Teal_Amber_Konser.cube").length
      ).toBeGreaterThanOrEqual(1);
    });

    // Switch cleanly back to flat Grid for that folder.
    fireEvent.click(
      within(screen.getByTestId("folder-preview-section")).getByRole(
        "button",
        { name: "Buka di Grid" }
      )
    );
    await waitFor(() => {
      expect(
        screen.queryByTestId("folder-preview-section")
      ).not.toBeInTheDocument();
      expect(
        screen.getAllByText("SLog3_Teal_Amber_Konser.cube").length
      ).toBeGreaterThanOrEqual(1);
    });
  });
});
