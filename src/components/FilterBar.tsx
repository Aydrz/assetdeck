import { RotateCcw, Star, X } from "lucide-react";
import { formatCount } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type {
  MissingFilter,
  OrientationFilter,
  SearchQuery,
  SortBy,
  TagMatchMode,
  TagSummary,
} from "../lib/types";

const QUICK_SWATCHES = [
  "#3A5578",
  "#0F766E",
  "#C97B52",
  "#E09F5A",
  "#61493C",
  "#46394E",
  "#94A3B8",
  "#181C22",
];

type DurationPreset = "any" | "short" | "medium" | "long" | "extended";

function durationPresetFromQuery(query: SearchQuery): DurationPreset {
  const min = query.duration_min_ms ?? null;
  const max = query.duration_max_ms ?? null;
  if (min === null && max === 5000) return "short";
  if (min === 5000 && max === 30000) return "medium";
  if (min === 30000 && max === 120000) return "long";
  if (min === 120000 && max === null) return "extended";
  return "any";
}

function durationBoundsForPreset(preset: DurationPreset): {
  min: number | null;
  max: number | null;
} {
  switch (preset) {
    case "short":
      return { min: null, max: 5000 };
    case "medium":
      return { min: 5000, max: 30000 };
    case "long":
      return { min: 30000, max: 120000 };
    case "extended":
      return { min: 120000, max: null };
    default:
      return { min: null, max: null };
  }
}

export interface FilterBarProps {
  open: boolean;
  hideFolderChip?: boolean;
  query: SearchQuery;
  tags: TagSummary[];
  totalResults: number;
  onPatchQuery: (patch: Partial<SearchQuery>) => void;
  onResetFilters: () => void;
}

export function FilterBar({
  open,
  hideFolderChip = false,
  query,
  tags,
  totalResults,
  onPatchQuery,
  onResetFilters,
}: FilterBarProps) {
  const { lang, t } = useI18n();
  const activeTagIds = query.tag_ids ?? [];
  const durationPreset = durationPresetFromQuery(query);
  const colorTol = query.color_tolerance ?? 28;

  const chips: Array<{ key: string; label: string; onRemove: () => void }> = [];

  if (query.rel_path_prefix && !hideFolderChip) {
    const shortName =
      query.rel_path_prefix.split(/[\\/]/).filter(Boolean).pop() ??
      query.rel_path_prefix;
    chips.push({
      key: "subfolder",
      label: `${t.subfolderChipPrefix}: ${shortName}`,
      onRemove: () => onPatchQuery({ rel_path_prefix: null }),
    });
  }

  if (query.pack_name) {
    chips.push({
      key: "pack",
      label: `${t.packChipPrefix}: ${query.pack_name}`,
      onRemove: () => onPatchQuery({ pack_name: null }),
    });
  }

  if (query.color_hex) {
    chips.push({
      key: "color",
      label: `${t.colorLabel} ${query.color_hex.toUpperCase()} (dE ${colorTol})`,
      onRemove: () =>
        onPatchQuery({
          color_hex: null,
          sort_by:
            query.sort_by === "color_distance" ? "mtime_desc" : query.sort_by,
        }),
    });
  }

  if (durationPreset !== "any") {
    const labels: Record<DurationPreset, string> = {
      any: "",
      short: t.durationChipShort,
      medium: t.durationChipMedium,
      long: t.durationChipLong,
      extended: t.durationChipExtended,
    };
    chips.push({
      key: "duration",
      label: labels[durationPreset],
      onRemove: () =>
        onPatchQuery({ duration_min_ms: null, duration_max_ms: null }),
    });
  }

  if (query.orientation) {
    const orientMap: Record<OrientationFilter, string> = {
      landscape: t.orientationLandscape,
      portrait: t.orientationPortrait,
      square: t.orientationSquare,
      four_k: t.orientationChip4k,
    };
    chips.push({
      key: "orientation",
      label: orientMap[query.orientation],
      onRemove: () => onPatchQuery({ orientation: null }),
    });
  }

  if (query.min_rating && query.min_rating > 0) {
    chips.push({
      key: "rating",
      label: `${t.ratingLabel} >= ${query.min_rating}`,
      onRemove: () => onPatchQuery({ min_rating: null }),
    });
  }

  if (query.missing_filter && query.missing_filter !== "available_only") {
    chips.push({
      key: "missing",
      label:
        query.missing_filter === "missing_only"
          ? t.statusChipOffline
          : t.statusChipAll,
      onRemove: () => onPatchQuery({ missing_filter: "available_only" }),
    });
  }

  for (const tid of activeTagIds) {
    const tag = tags.find((item) => item.id === tid);
    if (!tag) continue;
    chips.push({
      key: `tag-${tid}`,
      label: `#${tag.name}`,
      onRemove: () =>
        onPatchQuery({
          tag_ids: activeTagIds.filter((id) => id !== tid),
        }),
    });
  }

  if (!open && chips.length === 0) {
    return null;
  }

  return (
    <section
      aria-label={t.filterSectionAria}
      className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-rail)] px-4 py-2.5"
    >
      {open && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pb-2">
          <div className="flex items-center gap-2">
            <label
              htmlFor="filter-color-picker"
              className="text-xs font-medium text-[var(--text-secondary)]"
            >
              {t.colorLabel}
            </label>
            <input
              id="filter-color-picker"
              type="color"
              value={query.color_hex ?? "#405881"}
              onChange={(e) =>
                onPatchQuery({
                  color_hex: e.target.value.toUpperCase(),
                  color_tolerance: colorTol,
                  sort_by: "color_distance",
                })
              }
              className="h-7 w-7 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-transparent p-0.5"
            />
            <div className="flex items-center gap-1">
              {QUICK_SWATCHES.map((hex) => {
                const selected =
                  query.color_hex?.toUpperCase() === hex.toUpperCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={t.colorFilterAria(hex)}
                    aria-pressed={selected}
                    onClick={() =>
                      onPatchQuery({
                        color_hex: selected ? null : hex,
                        color_tolerance: colorTol,
                        sort_by: selected ? "mtime_desc" : "color_distance",
                      })
                    }
                    className={[
                      "h-5 w-5 rounded-full border transition-colors",
                      selected
                        ? "border-[var(--text-primary)] ring-2 ring-[var(--accent-ink)] ring-offset-1 ring-offset-[var(--bg-rail)]"
                        : "border-[var(--border-hairline)] hover:border-[var(--text-primary)]",
                    ].join(" ")}
                    style={{ backgroundColor: hex }}
                  />
                );
              })}
            </div>
            {query.color_hex && (
              <div className="flex items-center gap-1.5 pl-1">
                <label
                  htmlFor="color-tolerance-slider"
                  className="text-[11px] text-[var(--text-muted)]"
                >
                  {t.toleranceLabel}
                </label>
                <input
                  id="color-tolerance-slider"
                  type="range"
                  min={8}
                  max={60}
                  step={2}
                  value={colorTol}
                  onChange={(e) =>
                    onPatchQuery({ color_tolerance: Number(e.target.value) })
                  }
                  className="ad-range w-20"
                />
                <span className="font-mono-tabular w-6 text-[11px] text-[var(--text-muted)]">
                  {colorTol}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="filter-duration"
              className="text-xs text-[var(--text-secondary)]"
            >
              {t.durationLabel}
            </label>
            <select
              id="filter-duration"
              value={durationPreset}
              onChange={(e) => {
                const bounds = durationBoundsForPreset(
                  e.target.value as DurationPreset
                );
                onPatchQuery({
                  duration_min_ms: bounds.min,
                  duration_max_ms: bounds.max,
                });
              }}
              className="h-8 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
            >
              <option value="any">{t.durationAll}</option>
              <option value="short">{t.durationShort}</option>
              <option value="medium">{t.durationMedium}</option>
              <option value="long">{t.durationLong}</option>
              <option value="extended">{t.durationExtended}</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="filter-orientation"
              className="text-xs text-[var(--text-secondary)]"
            >
              {t.orientationLabel}
            </label>
            <select
              id="filter-orientation"
              value={query.orientation ?? ""}
              onChange={(e) =>
                onPatchQuery({
                  orientation: (e.target.value ||
                    null) as OrientationFilter | null,
                })
              }
              className="h-8 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">{t.orientationAll}</option>
              <option value="landscape">{t.orientationLandscape}</option>
              <option value="portrait">{t.orientationPortrait}</option>
              <option value="square">{t.orientationSquare}</option>
              <option value="four_k">{t.orientation4k}</option>
            </select>
          </div>

          <div className="flex items-center gap-1">
            <span className="mr-1 text-xs text-[var(--text-secondary)]">
              {t.ratingLabel}
            </span>
            {[1, 2, 3, 4, 5].map((star) => {
              const active = (query.min_rating ?? 0) >= star;
              return (
                <button
                  key={star}
                  type="button"
                  aria-label={t.minRatingAria(star)}
                  aria-pressed={query.min_rating === star}
                  onClick={() =>
                    onPatchQuery({
                      min_rating: query.min_rating === star ? null : star,
                    })
                  }
                  className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <Star
                    size={14}
                    strokeWidth={1.5}
                    fill={active ? "currentColor" : "none"}
                    className={active ? "text-[var(--status-warn)]" : ""}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="filter-status"
              className="text-xs text-[var(--text-secondary)]"
            >
              {t.statusLabel}
            </label>
            <select
              id="filter-status"
              value={query.missing_filter ?? "available_only"}
              onChange={(e) =>
                onPatchQuery({
                  missing_filter: e.target.value as MissingFilter,
                })
              }
              className="h-8 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
            >
              <option value="available_only">{t.statusAvailable}</option>
              <option value="missing_only">{t.statusOffline}</option>
              <option value="all">{t.statusAll}</option>
            </select>
          </div>

          {activeTagIds.length >= 2 && (
            <div className="flex items-center gap-1">
              <span className="text-xs text-[var(--text-secondary)]">
                {t.tagModeLabel}
              </span>
              {(["and", "or"] as TagMatchMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={(query.tag_mode ?? "and") === mode}
                  onClick={() => onPatchQuery({ tag_mode: mode })}
                  className={[
                    "h-7 rounded-[var(--radius-control)] border px-2 text-[11px] font-medium uppercase transition-colors",
                    (query.tag_mode ?? "and") === mode
                      ? "border-[var(--accent-ink)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)]",
                  ].join(" ")}
                >
                  {mode}
                </button>
              ))}
            </div>
          )}

          <div className="ml-auto flex items-center gap-2">
            <label
              htmlFor="filter-sort"
              className="text-xs text-[var(--text-secondary)]"
            >
              {t.sortLabel}
            </label>
            <select
              id="filter-sort"
              value={query.sort_by ?? "mtime_desc"}
              onChange={(e) =>
                onPatchQuery({ sort_by: e.target.value as SortBy })
              }
              className="h-8 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
            >
              <option value="mtime_desc">{t.sortNewest}</option>
              <option value="mtime_asc">{t.sortOldest}</option>
              <option value="name_asc">{t.sortNameAsc}</option>
              <option value="name_desc">{t.sortNameDesc}</option>
              <option value="size_desc">{t.sortSizeDesc}</option>
              <option value="rating_desc">{t.sortRatingDesc}</option>
              <option value="duration_desc">{t.sortDurationDesc}</option>
              <option value="relevance">{t.sortRelevance}</option>
              <option value="color_distance">{t.sortColor}</option>
            </select>
          </div>
        </div>
      )}

      {chips.length > 0 && (
        <div
          className={[
            "flex flex-wrap items-center gap-1.5",
            open ? "border-t border-[var(--border-subtle)] pt-2" : "",
          ].join(" ")}
        >
          <span className="font-mono-tabular mr-1 text-[11px] text-[var(--text-muted)]">
            {t.resultsCount(formatCount(totalResults, lang))}
          </span>
          {chips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex h-6 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] pr-1.5 pl-2.5 text-[11px] font-medium text-[var(--text-primary)]"
            >
              <span>{chip.label}</span>
              <button
                type="button"
                aria-label={t.removeFilterAria(chip.label)}
                onClick={chip.onRemove}
                className="flex h-4 w-4 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                <X size={11} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={onResetFilters}
            className="ml-1 inline-flex h-6 items-center gap-1 rounded-[var(--radius-control)] px-2 text-[11px] font-medium text-[var(--accent-ink)] hover:bg-[var(--bg-elevated)]"
          >
            <RotateCcw size={11} strokeWidth={1.5} aria-hidden="true" />
            <span>{t.resetFilters}</span>
          </button>
        </div>
      )}
    </section>
  );
}
