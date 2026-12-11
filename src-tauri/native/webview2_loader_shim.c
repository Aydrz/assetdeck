#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include "webview2_dll_bytes.h"

typedef HRESULT (WINAPI *PFN_CompareBrowserVersions)(PCWSTR, PCWSTR, int *);
typedef HRESULT (WINAPI *PFN_CreateCoreWebView2Environment)(void *);
typedef HRESULT (WINAPI *PFN_CreateCoreWebView2EnvironmentWithOptions)(PCWSTR, PCWSTR, void *, void *);
typedef HRESULT (WINAPI *PFN_GetAvailableCoreWebView2BrowserVersionString)(PCWSTR, LPWSTR *);
typedef HRESULT (WINAPI *PFN_GetAvailableCoreWebView2BrowserVersionStringWithOptions)(PCWSTR, void *, LPWSTR *);

static INIT_ONCE g_init_once = INIT_ONCE_STATIC_INIT;
static HMODULE g_wv2_module = NULL;
static PFN_CompareBrowserVersions g_compare = NULL;
static PFN_CreateCoreWebView2Environment g_create_env = NULL;
static PFN_CreateCoreWebView2EnvironmentWithOptions g_create_env_opts = NULL;
static PFN_GetAvailableCoreWebView2BrowserVersionString g_get_ver = NULL;
static PFN_GetAvailableCoreWebView2BrowserVersionStringWithOptions g_get_ver_opts = NULL;

static BOOL write_all_bytes(HANDLE hFile, const unsigned char *data, size_t len) {
    size_t written_total = 0;
    while (written_total < len) {
        DWORD chunk = (DWORD)((len - written_total) > 65536 ? 65536 : (len - written_total));
        DWORD written = 0;
        if (!WriteFile(hFile, data + written_total, chunk, &written, NULL) || written == 0) {
            return FALSE;
        }
        written_total += (size_t)written;
    }
    return TRUE;
}

static BOOL file_matches_embedded_size(const wchar_t *path) {
    WIN32_FILE_ATTRIBUTE_DATA attr;
    if (!GetFileAttributesExW(path, GetFileExInfoStandard, &attr)) {
        return FALSE;
    }
    if (attr.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
        return FALSE;
    }
    uint64_t size = ((uint64_t)attr.nFileSizeHigh << 32) | (uint64_t)attr.nFileSizeLow;
    return size == (uint64_t)WEBVIEW2_LOADER_DLL_LEN;
}

static BOOL CALLBACK init_webview2_loader(PINIT_ONCE once, PVOID param, PVOID *ctx) {
    (void)once;
    (void)param;
    (void)ctx;

    wchar_t base_dir[MAX_PATH];
    DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", base_dir, MAX_PATH);
    if (n == 0 || n >= MAX_PATH - 96) {
        n = GetTempPathW(MAX_PATH - 96, base_dir);
        if (n == 0) {
            return TRUE;
        }
    }
    while (n > 0 && (base_dir[n - 1] == L'\\' || base_dir[n - 1] == L'/')) {
        base_dir[--n] = L'\0';
    }

    wchar_t app_dir[MAX_PATH];
    wchar_t runtime_dir[MAX_PATH];
    wchar_t dll_path[MAX_PATH];
    wchar_t tmp_path[MAX_PATH];

    _snwprintf(app_dir, MAX_PATH, L"%ls\\AssetDeck", base_dir);
    app_dir[MAX_PATH - 1] = L'\0';
    CreateDirectoryW(app_dir, NULL);

    _snwprintf(runtime_dir, MAX_PATH, L"%ls\\runtime", app_dir);
    runtime_dir[MAX_PATH - 1] = L'\0';
    CreateDirectoryW(runtime_dir, NULL);

    _snwprintf(
        dll_path,
        MAX_PATH,
        L"%ls\\WebView2Loader_%08x.dll",
        runtime_dir,
        (unsigned int)WEBVIEW2_LOADER_DLL_HASH
    );
    dll_path[MAX_PATH - 1] = L'\0';

    if (!file_matches_embedded_size(dll_path)) {
        _snwprintf(
            tmp_path,
            MAX_PATH,
            L"%ls\\WebView2Loader_%08x_%lu.tmp",
            runtime_dir,
            (unsigned int)WEBVIEW2_LOADER_DLL_HASH,
            (unsigned long)GetCurrentProcessId()
        );
        tmp_path[MAX_PATH - 1] = L'\0';

        HANDLE h = CreateFileW(
            tmp_path,
            GENERIC_WRITE,
            0,
            NULL,
            CREATE_ALWAYS,
            FILE_ATTRIBUTE_NORMAL,
            NULL
        );
        if (h != INVALID_HANDLE_VALUE) {
            BOOL ok = write_all_bytes(h, WEBVIEW2_LOADER_DLL, WEBVIEW2_LOADER_DLL_LEN);
            CloseHandle(h);
            if (ok) {
                if (!MoveFileExW(tmp_path, dll_path, MOVEFILE_REPLACE_EXISTING)) {
                    DeleteFileW(tmp_path);
                }
            } else {
                DeleteFileW(tmp_path);
            }
        }
    }

    g_wv2_module = LoadLibraryW(dll_path);
    if (!g_wv2_module) {
        g_wv2_module = LoadLibraryW(L"WebView2Loader.dll");
    }
    if (g_wv2_module) {
        g_compare = (PFN_CompareBrowserVersions)GetProcAddress(
            g_wv2_module, "CompareBrowserVersions"
        );
        g_create_env = (PFN_CreateCoreWebView2Environment)GetProcAddress(
            g_wv2_module, "CreateCoreWebView2Environment"
        );
        g_create_env_opts = (PFN_CreateCoreWebView2EnvironmentWithOptions)GetProcAddress(
            g_wv2_module, "CreateCoreWebView2EnvironmentWithOptions"
        );
        g_get_ver = (PFN_GetAvailableCoreWebView2BrowserVersionString)GetProcAddress(
            g_wv2_module, "GetAvailableCoreWebView2BrowserVersionString"
        );
        g_get_ver_opts = (PFN_GetAvailableCoreWebView2BrowserVersionStringWithOptions)GetProcAddress(
            g_wv2_module, "GetAvailableCoreWebView2BrowserVersionStringWithOptions"
        );
    }
    return TRUE;
}

static void ensure_loaded(void) {
    InitOnceExecuteOnce(&g_init_once, init_webview2_loader, NULL, NULL);
}

HRESULT WINAPI CompareBrowserVersions(PCWSTR version1, PCWSTR version2, int *result) {
    ensure_loaded();
    if (!g_compare) return E_FAIL;
    return g_compare(version1, version2, result);
}

HRESULT WINAPI CreateCoreWebView2Environment(void *handler) {
    ensure_loaded();
    if (!g_create_env) return E_FAIL;
    return g_create_env(handler);
}

HRESULT WINAPI CreateCoreWebView2EnvironmentWithOptions(
    PCWSTR browserExecutableFolder,
    PCWSTR userDataFolder,
    void *environmentOptions,
    void *handler
) {
    ensure_loaded();
    if (!g_create_env_opts) return E_FAIL;
    return g_create_env_opts(browserExecutableFolder, userDataFolder, environmentOptions, handler);
}

HRESULT WINAPI GetAvailableCoreWebView2BrowserVersionString(
    PCWSTR browserExecutableFolder,
    LPWSTR *versionInfo
) {
    ensure_loaded();
    if (!g_get_ver) return E_FAIL;
    return g_get_ver(browserExecutableFolder, versionInfo);
}

HRESULT WINAPI GetAvailableCoreWebView2BrowserVersionStringWithOptions(
    PCWSTR browserExecutableFolder,
    void *environmentOptions,
    LPWSTR *versionInfo
) {
    ensure_loaded();
    if (!g_get_ver_opts) return E_FAIL;
    return g_get_ver_opts(browserExecutableFolder, environmentOptions, versionInfo);
}

/* Provide __imp_* thunks for GNU dllimport references so ld never imports WebView2Loader.dll */
void *__imp_CompareBrowserVersions = (void *)CompareBrowserVersions;
void *__imp_CreateCoreWebView2Environment = (void *)CreateCoreWebView2Environment;
void *__imp_CreateCoreWebView2EnvironmentWithOptions = (void *)CreateCoreWebView2EnvironmentWithOptions;
void *__imp_GetAvailableCoreWebView2BrowserVersionString = (void *)GetAvailableCoreWebView2BrowserVersionString;
void *__imp_GetAvailableCoreWebView2BrowserVersionStringWithOptions = (void *)GetAvailableCoreWebView2BrowserVersionStringWithOptions;
