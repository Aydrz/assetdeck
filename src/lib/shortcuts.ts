export interface ShortcutHandlers {
  onFocusSearch: () => void;
  onToggleQuickLook: () => void;
  onNavigateGrid: (direction: "up" | "down" | "left" | "right") => void;
  onFocusTagInput: () => void;
  onToggleFavorite: () => void;
  onSetRating: (rating: number) => void;
  onCopyFiles: () => void;
  onCopyPath: () => void;
  onRevealExplorer: () => void;
  onSelectAll: () => void;
  onEscape: () => void;
  isModalOpen: () => boolean;
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return target.isContentEditable;
}

export function handleGlobalKeyDown(
  event: KeyboardEvent,
  handlers: ShortcutHandlers
): boolean {
  const key = event.key;
  const lower = key.toLowerCase();
  const ctrlOrMeta = event.ctrlKey || event.metaKey;
  const editing = isEditableElement(event.target);
  const modalOpen = handlers.isModalOpen();

  if (key === "Escape") {
    event.preventDefault();
    handlers.onEscape();
    return true;
  }

  if (ctrlOrMeta && lower === "k") {
    event.preventDefault();
    handlers.onFocusSearch();
    return true;
  }

  if (editing) {
    return false;
  }

  if (key === "/" && !ctrlOrMeta && !event.altKey) {
    event.preventDefault();
    handlers.onFocusSearch();
    return true;
  }

  if (key === " " && !ctrlOrMeta && !event.altKey) {
    event.preventDefault();
    handlers.onToggleQuickLook();
    return true;
  }

  if (modalOpen) {
    return false;
  }

  if (ctrlOrMeta && lower === "a") {
    event.preventDefault();
    handlers.onSelectAll();
    return true;
  }

  if (ctrlOrMeta && event.shiftKey && lower === "c") {
    event.preventDefault();
    handlers.onCopyPath();
    return true;
  }

  if (ctrlOrMeta && !event.shiftKey && lower === "c") {
    event.preventDefault();
    handlers.onCopyFiles();
    return true;
  }

  if (ctrlOrMeta && key === "Enter") {
    event.preventDefault();
    handlers.onRevealExplorer();
    return true;
  }

  if (!ctrlOrMeta && !event.altKey) {
    switch (key) {
      case "ArrowUp":
        event.preventDefault();
        handlers.onNavigateGrid("up");
        return true;
      case "ArrowDown":
        event.preventDefault();
        handlers.onNavigateGrid("down");
        return true;
      case "ArrowLeft":
        event.preventDefault();
        handlers.onNavigateGrid("left");
        return true;
      case "ArrowRight":
        event.preventDefault();
        handlers.onNavigateGrid("right");
        return true;
      case "t":
      case "T":
        event.preventDefault();
        handlers.onFocusTagInput();
        return true;
      case "f":
      case "F":
        event.preventDefault();
        handlers.onToggleFavorite();
        return true;
      case "0":
      case "1":
      case "2":
      case "3":
      case "4":
      case "5":
        event.preventDefault();
        handlers.onSetRating(Number(key));
        return true;
      default:
        return false;
    }
  }

  return false;
}
