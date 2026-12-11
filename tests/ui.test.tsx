import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { App } from "../src/App";
import * as ipc from "../src/lib/ipc";
import { resetPreviewStore } from "../src/lib/previewFixtures";
import type { Asset, WatcherDeltaEvent } from "../src/lib/types";

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetPreviewStore();
  document.documentElement.setAttribute("data-theme", "dark");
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

describe("AssetDeck Desktop M2-M4 UI", () => {
  it("renders 3-zone desktop layout, landmarks, filters, and theme toggle", async () => {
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
      "Menampilkan 13 dari 13 aset"
    );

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

  it("scrubs VideoCard across 10 filmstrip sprite frames on horizontal pointer move", async () => {
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("tab", { name: "Video" }));

    const videoCard = await waitFor(() => {
      const el = document.querySelector(
        '[data-asset-kind="video"]'
      ) as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });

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
  });

  it("renders QuickLookModal LUT split slider and restores focus on Escape", async () => {
    render(<App />);

    await waitFor(() => {
      expect(
        screen.getAllByText("DSC04812_Senja_Pelabuhan.ARW").length
      ).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("tab", { name: "LUT" }));

    await waitFor(() => {
      expect(screen.getAllByRole("option").length).toBe(2);
    });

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

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(compareButtons[0]);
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

  it("opens SettingsModal, purges cache, and enforces anti-slop source hygiene", async () => {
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
    expect(
      screen.getByRole("dialog", { name: /Pengaturan AssetDeck/i })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Bersihkan Cache/i }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/Cache dibersihkan/i);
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
    }
  });
});
