use crate::state::AppState;
use assetdeck_core::path_util::normalize_path_str;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::atomic::Ordering;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DragResult {
    pub status: String,
    pub dragged_count: usize,
    pub skipped_missing: usize,
}

/// Validates assets, strips `\\?\`, guards against self-drop, and runs Win32 OLE `DoDragDrop`
/// (`CF_HDROP` + `DROPEFFECT_COPY`) on the STA UI main thread.
pub async fn start_native_drag_for_assets(
    app: &AppHandle,
    state: &AppState,
    asset_ids: Vec<i64>,
) -> Result<DragResult, String> {
    if asset_ids.is_empty() {
        return Ok(DragResult {
            status: "no_valid_files".to_string(),
            dragged_count: 0,
            skipped_missing: 0,
        });
    }

    let resolved = state
        .db
        .get_available_asset_paths(&asset_ids)
        .map_err(|e| format!("failed to resolve assets: {e}"))?;

    let raw_paths: Vec<String> = resolved.into_iter().map(|(_, p)| p).collect();
    let skipped_db = asset_ids.len().saturating_sub(raw_paths.len());
    let mut res = start_native_drag_for_paths(app, state, raw_paths).await?;
    res.skipped_missing = res.skipped_missing.saturating_add(skipped_db);
    Ok(res)
}

/// Validates direct file paths (e.g. trimmed audio WAV clips), strips `\\?\`, guards against self-drop,
/// and runs Win32 OLE `DoDragDrop` (`CF_HDROP` + `DROPEFFECT_COPY`) on the STA UI main thread.
pub async fn start_native_drag_for_paths(
    app: &AppHandle,
    state: &AppState,
    paths: Vec<String>,
) -> Result<DragResult, String> {
    if paths.is_empty() {
        return Ok(DragResult {
            status: "no_valid_files".to_string(),
            dragged_count: 0,
            skipped_missing: 0,
        });
    }

    let total_req = paths.len();
    let mut valid_paths = Vec::with_capacity(total_req);
    for raw_path in paths {
        let clean = normalize_path_str(&raw_path);
        if Path::new(&clean).is_file() {
            valid_paths.push(clean);
        }
    }

    let skipped_missing = total_req.saturating_sub(valid_paths.len());
    if valid_paths.is_empty() {
        return Ok(DragResult {
            status: "no_valid_files".to_string(),
            dragged_count: 0,
            skipped_missing,
        });
    }

    let dragged_count = valid_paths.len();
    let drag_flag = state.internal_drag_active.clone();

    #[cfg(windows)]
    {
        struct DragFlagGuard(std::sync::Arc<std::sync::atomic::AtomicBool>);
        impl Drop for DragFlagGuard {
            fn drop(&mut self) {
                self.0.store(false, Ordering::SeqCst);
            }
        }

        let (tx, rx) = tokio::sync::oneshot::channel::<Result<&'static str, String>>();
        app.run_on_main_thread(move || {
            drag_flag.store(true, Ordering::SeqCst);
            let _flag_guard = DragFlagGuard(drag_flag);
            let outcome = win32_ole::run_ole_hdrop_drag(&valid_paths);
            let _ = tx.send(outcome);
        })
        .map_err(|e| format!("failed to schedule drag on STA main thread: {e}"))?;

        let status = rx
            .await
            .map_err(|_| "drag channel closed unexpectedly".to_string())??;

        Ok(DragResult {
            status: status.to_string(),
            dragged_count,
            skipped_missing,
        })
    }

    #[cfg(not(windows))]
    {
        let _ = (app, drag_flag);
        Ok(DragResult {
            status: "cancelled".to_string(),
            dragged_count,
            skipped_missing,
        })
    }
}

/// Copies selected available assets to the Windows clipboard as `CF_HDROP`
/// with `Preferred DropEffect = DROPEFFECT_COPY` (`Ctrl+C` fallback).
pub fn copy_assets_to_clipboard_sync(
    state: &AppState,
    asset_ids: &[i64],
) -> Result<u64, String> {
    let resolved = state
        .db
        .get_available_asset_paths(asset_ids)
        .map_err(|e| format!("failed to resolve assets: {e}"))?;

    let raw_paths: Vec<String> = resolved.into_iter().map(|(_, p)| p).collect();
    copy_paths_to_clipboard_sync(&raw_paths)
}

pub fn copy_paths_to_clipboard_sync(paths: &[String]) -> Result<u64, String> {
    let valid_paths: Vec<String> = paths
        .iter()
        .map(|p| normalize_path_str(p))
        .filter(|p| Path::new(p).is_file())
        .collect();

    if valid_paths.is_empty() {
        return Ok(0);
    }

    #[cfg(windows)]
    {
        win32_ole::copy_files_to_clipboard(&valid_paths)?;
        Ok(valid_paths.len() as u64)
    }

    #[cfg(not(windows))]
    {
        Ok(valid_paths.len() as u64)
    }
}

#[cfg(windows)]
mod win32_ole {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;
    use std::sync::atomic::{AtomicU32, Ordering};

    const CF_HDROP: u16 = 15;
    const GMEM_MOVEABLE: u32 = 0x0002;
    const GMEM_ZEROINIT: u32 = 0x0040;
    const TYMED_HGLOBAL: u32 = 1;
    const DVASPECT_CONTENT: u32 = 1;
    const DROPEFFECT_COPY: u32 = 1;
    const MK_LBUTTON: u32 = 0x0001;

    const S_OK: i32 = 0;
    const S_FALSE: i32 = 1;
    const DRAGDROP_S_DROP: i32 = 0x0004_0100;
    const DRAGDROP_S_CANCEL: i32 = 0x0004_0101;
    const DRAGDROP_S_USEDEFAULTCURSORS: i32 = 0x0004_0102;
    const E_NOINTERFACE: i32 = 0x8000_4002u32 as i32;
    const E_NOTIMPL: i32 = 0x8000_4001u32 as i32;
    const E_POINTER: i32 = 0x8000_4003u32 as i32;
    const E_OUTOFMEMORY: i32 = 0x8007_000Eu32 as i32;
    const DV_E_FORMATETC: i32 = 0x8004_0064u32 as i32;
    const OLE_E_ADVISENOTSUPPORTED: i32 = 0x8004_0003u32 as i32;
    const DATA_S_SAMEFORMATETC: i32 = 0x0004_0130;

    #[repr(C)]
    #[derive(Clone, Copy, PartialEq, Eq)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    const IID_IUNKNOWN: Guid = Guid {
        data1: 0x0000_0000,
        data2: 0x0000,
        data3: 0x0000,
        data4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
    };
    const IID_IDATAOBJECT: Guid = Guid {
        data1: 0x0000_010E,
        data2: 0x0000,
        data3: 0x0000,
        data4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
    };
    const IID_IDROPSOURCE: Guid = Guid {
        data1: 0x0000_0121,
        data2: 0x0000,
        data3: 0x0000,
        data4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
    };
    const IID_IENUMFORMATETC: Guid = Guid {
        data1: 0x0000_0103,
        data2: 0x0000,
        data3: 0x0000,
        data4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
    };

    #[repr(C)]
    struct DropFiles {
        p_files: u32,
        pt_x: i32,
        pt_y: i32,
        f_nc: i32,
        f_wide: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct FormatEtc {
        cf_format: u16,
        ptd: *mut c_void,
        dw_aspect: u32,
        lindex: i32,
        tymed: u32,
    }

    #[repr(C)]
    struct StgMedium {
        tymed: u32,
        hglobal: *mut c_void,
        p_unk_for_release: *mut c_void,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(u_flags: u32, dw_bytes: usize) -> *mut c_void;
        fn GlobalLock(h_mem: *mut c_void) -> *mut c_void;
        fn GlobalUnlock(h_mem: *mut c_void) -> i32;
        fn GlobalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(hwnd_new_owner: *mut c_void) -> i32;
        fn EmptyClipboard() -> i32;
        fn SetClipboardData(u_format: u32, h_mem: *mut c_void) -> *mut c_void;
        fn CloseClipboard() -> i32;
        fn RegisterClipboardFormatW(lpsz_format: *const u16) -> u32;
    }

    #[link(name = "ole32")]
    extern "system" {
        fn OleInitialize(pv_reserved: *mut c_void) -> i32;
        fn OleUninitialize();
        fn DoDragDrop(
            p_data_obj: *mut c_void,
            p_drop_source: *mut c_void,
            dw_ok_effects: u32,
            pdw_effect: *mut u32,
        ) -> i32;
    }

    struct OleInitGuard;
    impl Drop for OleInitGuard {
        fn drop(&mut self) {
            unsafe {
                OleUninitialize();
            }
        }
    }

    fn preferred_drop_effect_format() -> u16 {
        let name: Vec<u16> = "Preferred DropEffect\0".encode_utf16().collect();
        unsafe { RegisterClipboardFormatW(name.as_ptr()) as u16 }
    }

    fn build_hdrop_hglobal(paths: &[String]) -> Option<*mut c_void> {
        let mut wide_chars: Vec<u16> = Vec::new();
        for p in paths {
            wide_chars.extend(std::ffi::OsStr::new(p).encode_wide());
            wide_chars.push(0);
        }
        wide_chars.push(0);

        let header_size = std::mem::size_of::<DropFiles>();
        let payload_bytes = wide_chars.len() * std::mem::size_of::<u16>();
        let total_bytes = header_size + payload_bytes;

        unsafe {
            let hmem = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, total_bytes);
            if hmem.is_null() {
                return None;
            }
            let ptr_mem = GlobalLock(hmem) as *mut u8;
            if ptr_mem.is_null() {
                GlobalFree(hmem);
                return None;
            }
            let df = DropFiles {
                p_files: header_size as u32,
                pt_x: 0,
                pt_y: 0,
                f_nc: 0,
                f_wide: 1,
            };
            ptr::write(ptr_mem as *mut DropFiles, df);
            ptr::copy_nonoverlapping(
                wide_chars.as_ptr() as *const u8,
                ptr_mem.add(header_size),
                payload_bytes,
            );
            GlobalUnlock(hmem);
            Some(hmem)
        }
    }

    fn build_drop_effect_hglobal(effect: u32) -> Option<*mut c_void> {
        unsafe {
            let hmem = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, std::mem::size_of::<u32>());
            if hmem.is_null() {
                return None;
            }
            let ptr_mem = GlobalLock(hmem) as *mut u32;
            if ptr_mem.is_null() {
                GlobalFree(hmem);
                return None;
            }
            *ptr_mem = effect;
            GlobalUnlock(hmem);
            Some(hmem)
        }
    }

    pub fn copy_files_to_clipboard(paths: &[String]) -> Result<(), String> {
        let hdrop = build_hdrop_hglobal(paths)
            .ok_or_else(|| "failed to allocate CF_HDROP buffer".to_string())?;
        let heffect = build_drop_effect_hglobal(DROPEFFECT_COPY);
        let cf_pref = preferred_drop_effect_format();

        unsafe {
            if OpenClipboard(ptr::null_mut()) == 0 {
                GlobalFree(hdrop);
                if let Some(he) = heffect {
                    GlobalFree(he);
                }
                return Err("failed to open Windows clipboard".to_string());
            }
            EmptyClipboard();
            let set_res = SetClipboardData(CF_HDROP as u32, hdrop);
            if set_res.is_null() {
                GlobalFree(hdrop);
                if let Some(he) = heffect {
                    GlobalFree(he);
                }
                CloseClipboard();
                return Err("SetClipboardData(CF_HDROP) failed".to_string());
            }
            if let Some(he) = heffect {
                if cf_pref != 0 {
                    if SetClipboardData(cf_pref as u32, he).is_null() {
                        GlobalFree(he);
                    }
                } else {
                    GlobalFree(he);
                }
            }
            CloseClipboard();
        }
        Ok(())
    }

    #[repr(C)]
    struct DropSourceVtbl {
        query_interface: unsafe extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> i32,
        add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
        release: unsafe extern "system" fn(*mut c_void) -> u32,
        query_continue_drag: unsafe extern "system" fn(*mut c_void, i32, u32) -> i32,
        give_feedback: unsafe extern "system" fn(*mut c_void, u32) -> i32,
    }

    #[repr(C)]
    struct DropSourceObj {
        vtbl: *const DropSourceVtbl,
        refs: AtomicU32,
    }

    static DROP_SOURCE_VTBL: DropSourceVtbl = DropSourceVtbl {
        query_interface: ds_qi,
        add_ref: ds_add_ref,
        release: ds_release,
        query_continue_drag: ds_query_continue,
        give_feedback: ds_give_feedback,
    };

    unsafe extern "system" fn ds_qi(
        this: *mut c_void,
        riid: *const Guid,
        ppv: *mut *mut c_void,
    ) -> i32 {
        if ppv.is_null() || riid.is_null() {
            return E_POINTER;
        }
        let iid = *riid;
        if iid == IID_IUNKNOWN || iid == IID_IDROPSOURCE {
            *ppv = this;
            ds_add_ref(this);
            S_OK
        } else {
            *ppv = ptr::null_mut();
            E_NOINTERFACE
        }
    }

    unsafe extern "system" fn ds_add_ref(this: *mut c_void) -> u32 {
        (*(this as *mut DropSourceObj))
            .refs
            .fetch_add(1, Ordering::Relaxed)
            + 1
    }

    unsafe extern "system" fn ds_release(this: *mut c_void) -> u32 {
        let prev = (*(this as *mut DropSourceObj))
            .refs
            .fetch_sub(1, Ordering::Release);
        if prev == 1 {
            std::sync::atomic::fence(Ordering::Acquire);
            drop(Box::from_raw(this as *mut DropSourceObj));
            0
        } else {
            prev - 1
        }
    }

    unsafe extern "system" fn ds_query_continue(
        _this: *mut c_void,
        f_escape_pressed: i32,
        grf_key_state: u32,
    ) -> i32 {
        if f_escape_pressed != 0 {
            DRAGDROP_S_CANCEL
        } else if (grf_key_state & MK_LBUTTON) == 0 {
            DRAGDROP_S_DROP
        } else {
            S_OK
        }
    }

    unsafe extern "system" fn ds_give_feedback(_this: *mut c_void, _dw_effect: u32) -> i32 {
        DRAGDROP_S_USEDEFAULTCURSORS
    }

    #[repr(C)]
    struct EnumFormatEtcVtbl {
        query_interface: unsafe extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> i32,
        add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
        release: unsafe extern "system" fn(*mut c_void) -> u32,
        next: unsafe extern "system" fn(*mut c_void, u32, *mut FormatEtc, *mut u32) -> i32,
        skip: unsafe extern "system" fn(*mut c_void, u32) -> i32,
        reset: unsafe extern "system" fn(*mut c_void) -> i32,
        clone: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> i32,
    }

    #[repr(C)]
    struct EnumFormatEtcObj {
        vtbl: *const EnumFormatEtcVtbl,
        refs: AtomicU32,
        formats: Vec<FormatEtc>,
        index: usize,
    }

    static ENUM_FMT_VTBL: EnumFormatEtcVtbl = EnumFormatEtcVtbl {
        query_interface: ef_qi,
        add_ref: ef_add_ref,
        release: ef_release,
        next: ef_next,
        skip: ef_skip,
        reset: ef_reset,
        clone: ef_clone,
    };

    unsafe extern "system" fn ef_qi(
        this: *mut c_void,
        riid: *const Guid,
        ppv: *mut *mut c_void,
    ) -> i32 {
        if ppv.is_null() || riid.is_null() {
            return E_POINTER;
        }
        let iid = *riid;
        if iid == IID_IUNKNOWN || iid == IID_IENUMFORMATETC {
            *ppv = this;
            ef_add_ref(this);
            S_OK
        } else {
            *ppv = ptr::null_mut();
            E_NOINTERFACE
        }
    }

    unsafe extern "system" fn ef_add_ref(this: *mut c_void) -> u32 {
        (*(this as *mut EnumFormatEtcObj))
            .refs
            .fetch_add(1, Ordering::Relaxed)
            + 1
    }

    unsafe extern "system" fn ef_release(this: *mut c_void) -> u32 {
        let prev = (*(this as *mut EnumFormatEtcObj))
            .refs
            .fetch_sub(1, Ordering::Release);
        if prev == 1 {
            std::sync::atomic::fence(Ordering::Acquire);
            drop(Box::from_raw(this as *mut EnumFormatEtcObj));
            0
        } else {
            prev - 1
        }
    }

    unsafe extern "system" fn ef_next(
        this: *mut c_void,
        celt: u32,
        rgelt: *mut FormatEtc,
        pcelt_fetched: *mut u32,
    ) -> i32 {
        if rgelt.is_null() {
            return E_POINTER;
        }
        let obj = &mut *(this as *mut EnumFormatEtcObj);
        let mut fetched = 0u32;
        while fetched < celt && obj.index < obj.formats.len() {
            *rgelt.add(fetched as usize) = obj.formats[obj.index];
            obj.index += 1;
            fetched += 1;
        }
        if !pcelt_fetched.is_null() {
            *pcelt_fetched = fetched;
        }
        if fetched == celt {
            S_OK
        } else {
            S_FALSE
        }
    }

    unsafe extern "system" fn ef_skip(this: *mut c_void, celt: u32) -> i32 {
        let obj = &mut *(this as *mut EnumFormatEtcObj);
        let next = obj.index.saturating_add(celt as usize);
        if next <= obj.formats.len() {
            obj.index = next;
            S_OK
        } else {
            obj.index = obj.formats.len();
            S_FALSE
        }
    }

    unsafe extern "system" fn ef_reset(this: *mut c_void) -> i32 {
        (*(this as *mut EnumFormatEtcObj)).index = 0;
        S_OK
    }

    unsafe extern "system" fn ef_clone(this: *mut c_void, ppenum: *mut *mut c_void) -> i32 {
        if ppenum.is_null() {
            return E_POINTER;
        }
        let obj = &*(this as *mut EnumFormatEtcObj);
        let cloned = Box::new(EnumFormatEtcObj {
            vtbl: &ENUM_FMT_VTBL,
            refs: AtomicU32::new(1),
            formats: obj.formats.clone(),
            index: obj.index,
        });
        *ppenum = Box::into_raw(cloned) as *mut c_void;
        S_OK
    }

    #[repr(C)]
    struct DataObjectVtbl {
        query_interface: unsafe extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> i32,
        add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
        release: unsafe extern "system" fn(*mut c_void) -> u32,
        get_data: unsafe extern "system" fn(*mut c_void, *const FormatEtc, *mut StgMedium) -> i32,
        get_data_here: unsafe extern "system" fn(*mut c_void, *const FormatEtc, *mut StgMedium) -> i32,
        query_get_data: unsafe extern "system" fn(*mut c_void, *const FormatEtc) -> i32,
        get_canonical_format_etc:
            unsafe extern "system" fn(*mut c_void, *const FormatEtc, *mut FormatEtc) -> i32,
        set_data: unsafe extern "system" fn(*mut c_void, *const FormatEtc, *const StgMedium, i32) -> i32,
        enum_format_etc: unsafe extern "system" fn(*mut c_void, u32, *mut *mut c_void) -> i32,
        d_advise: unsafe extern "system" fn(*mut c_void, *const FormatEtc, u32, *mut c_void, *mut u32) -> i32,
        d_unadvise: unsafe extern "system" fn(*mut c_void, u32) -> i32,
        enum_d_advise: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> i32,
    }

    #[repr(C)]
    struct DataObjectObj {
        vtbl: *const DataObjectVtbl,
        refs: AtomicU32,
        paths: Vec<String>,
        cf_preferred: u16,
    }

    static DATA_OBJ_VTBL: DataObjectVtbl = DataObjectVtbl {
        query_interface: do_qi,
        add_ref: do_add_ref,
        release: do_release,
        get_data: do_get_data,
        get_data_here: do_get_data_here,
        query_get_data: do_query_get_data,
        get_canonical_format_etc: do_get_canonical,
        set_data: do_set_data,
        enum_format_etc: do_enum_format_etc,
        d_advise: do_d_advise,
        d_unadvise: do_d_unadvise,
        enum_d_advise: do_enum_d_advise,
    };

    fn is_supported_format(obj: &DataObjectObj, fmt: &FormatEtc) -> bool {
        let ok_cf = fmt.cf_format == CF_HDROP
            || (obj.cf_preferred != 0 && fmt.cf_format == obj.cf_preferred);
        ok_cf && (fmt.tymed & TYMED_HGLOBAL) != 0 && (fmt.dw_aspect & DVASPECT_CONTENT) != 0
    }

    unsafe extern "system" fn do_qi(
        this: *mut c_void,
        riid: *const Guid,
        ppv: *mut *mut c_void,
    ) -> i32 {
        if ppv.is_null() || riid.is_null() {
            return E_POINTER;
        }
        let iid = *riid;
        if iid == IID_IUNKNOWN || iid == IID_IDATAOBJECT {
            *ppv = this;
            do_add_ref(this);
            S_OK
        } else {
            *ppv = ptr::null_mut();
            E_NOINTERFACE
        }
    }

    unsafe extern "system" fn do_add_ref(this: *mut c_void) -> u32 {
        (*(this as *mut DataObjectObj))
            .refs
            .fetch_add(1, Ordering::Relaxed)
            + 1
    }

    unsafe extern "system" fn do_release(this: *mut c_void) -> u32 {
        let prev = (*(this as *mut DataObjectObj))
            .refs
            .fetch_sub(1, Ordering::Release);
        if prev == 1 {
            std::sync::atomic::fence(Ordering::Acquire);
            drop(Box::from_raw(this as *mut DataObjectObj));
            0
        } else {
            prev - 1
        }
    }

    unsafe extern "system" fn do_query_get_data(this: *mut c_void, pfmt: *const FormatEtc) -> i32 {
        if pfmt.is_null() {
            return E_POINTER;
        }
        let obj = &*(this as *mut DataObjectObj);
        if is_supported_format(obj, &*pfmt) {
            S_OK
        } else {
            DV_E_FORMATETC
        }
    }

    unsafe extern "system" fn do_get_data(
        this: *mut c_void,
        pfmt: *const FormatEtc,
        pmed: *mut StgMedium,
    ) -> i32 {
        if pfmt.is_null() || pmed.is_null() {
            return E_POINTER;
        }
        let obj = &*(this as *mut DataObjectObj);
        let fmt = &*pfmt;
        if !is_supported_format(obj, fmt) {
            return DV_E_FORMATETC;
        }

        let hmem = if fmt.cf_format == CF_HDROP {
            build_hdrop_hglobal(&obj.paths)
        } else {
            build_drop_effect_hglobal(DROPEFFECT_COPY)
        };

        let Some(hglobal) = hmem else {
            return E_OUTOFMEMORY;
        };
        *pmed = StgMedium {
            tymed: TYMED_HGLOBAL,
            hglobal,
            p_unk_for_release: ptr::null_mut(),
        };
        S_OK
    }

    unsafe extern "system" fn do_get_data_here(
        _this: *mut c_void,
        _pfmt: *const FormatEtc,
        _pmed: *mut StgMedium,
    ) -> i32 {
        E_NOTIMPL
    }

    unsafe extern "system" fn do_get_canonical(
        _this: *mut c_void,
        pfmt_in: *const FormatEtc,
        pfmt_out: *mut FormatEtc,
    ) -> i32 {
        if pfmt_in.is_null() || pfmt_out.is_null() {
            return E_POINTER;
        }
        *pfmt_out = *pfmt_in;
        (*pfmt_out).ptd = ptr::null_mut();
        DATA_S_SAMEFORMATETC
    }

    unsafe extern "system" fn do_set_data(
        _this: *mut c_void,
        _pfmt: *const FormatEtc,
        _pmed: *const StgMedium,
        _f_release: i32,
    ) -> i32 {
        E_NOTIMPL
    }

    unsafe extern "system" fn do_enum_format_etc(
        this: *mut c_void,
        dw_direction: u32,
        ppenum: *mut *mut c_void,
    ) -> i32 {
        if ppenum.is_null() {
            return E_POINTER;
        }
        if dw_direction != 1 {
            // DATADIR_GET = 1
            *ppenum = ptr::null_mut();
            return E_NOTIMPL;
        }
        let obj = &*(this as *mut DataObjectObj);
        let mut formats = vec![FormatEtc {
            cf_format: CF_HDROP,
            ptd: ptr::null_mut(),
            dw_aspect: DVASPECT_CONTENT,
            lindex: -1,
            tymed: TYMED_HGLOBAL,
        }];
        if obj.cf_preferred != 0 {
            formats.push(FormatEtc {
                cf_format: obj.cf_preferred,
                ptd: ptr::null_mut(),
                dw_aspect: DVASPECT_CONTENT,
                lindex: -1,
                tymed: TYMED_HGLOBAL,
            });
        }
        let enumerator = Box::new(EnumFormatEtcObj {
            vtbl: &ENUM_FMT_VTBL,
            refs: AtomicU32::new(1),
            formats,
            index: 0,
        });
        *ppenum = Box::into_raw(enumerator) as *mut c_void;
        S_OK
    }

    unsafe extern "system" fn do_d_advise(
        _this: *mut c_void,
        _pfmt: *const FormatEtc,
        _advf: u32,
        _p_adv_sink: *mut c_void,
        _pdw_conn: *mut u32,
    ) -> i32 {
        OLE_E_ADVISENOTSUPPORTED
    }

    unsafe extern "system" fn do_d_unadvise(_this: *mut c_void, _dw_conn: u32) -> i32 {
        OLE_E_ADVISENOTSUPPORTED
    }

    unsafe extern "system" fn do_enum_d_advise(
        _this: *mut c_void,
        ppenum: *mut *mut c_void,
    ) -> i32 {
        if !ppenum.is_null() {
            *ppenum = ptr::null_mut();
        }
        OLE_E_ADVISENOTSUPPORTED
    }

    pub fn run_ole_hdrop_drag(paths: &[String]) -> Result<&'static str, String> {
        unsafe {
            let hr_init = OleInitialize(ptr::null_mut());
            if hr_init < 0 {
                return Err(format!("OleInitialize failed (HRESULT=0x{:08x})", hr_init as u32));
            }
            // Balances every successful OleInitialize (S_OK / S_FALSE) with OleUninitialize on drop.
            let _ole_guard = OleInitGuard;

            let data_obj = Box::into_raw(Box::new(DataObjectObj {
                vtbl: &DATA_OBJ_VTBL,
                refs: AtomicU32::new(1),
                paths: paths.to_vec(),
                cf_preferred: preferred_drop_effect_format(),
            })) as *mut c_void;

            let drop_src = Box::into_raw(Box::new(DropSourceObj {
                vtbl: &DROP_SOURCE_VTBL,
                refs: AtomicU32::new(1),
            })) as *mut c_void;

            let mut effect: u32 = 0;
            let hr = DoDragDrop(data_obj, drop_src, DROPEFFECT_COPY, &mut effect);

            // Release COM objects strictly before _ole_guard invokes OleUninitialize.
            do_release(data_obj);
            ds_release(drop_src);

            match hr {
                DRAGDROP_S_DROP if effect != 0 => Ok("dropped"),
                DRAGDROP_S_DROP | DRAGDROP_S_CANCEL => Ok("cancelled"),
                other => Err(format!("DoDragDrop returned HRESULT=0x{:08x}", other as u32)),
            }
        }
    }
}
