#![windows_subsystem = "windows"]

use flate2::read::GzDecoder;
use std::env;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use windows::core::{w, Interface, HSTRING, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_ROUND, DWM_WINDOW_CORNER_PREFERENCE,
};
use windows::Win32::Graphics::Gdi::{
    BeginPaint, BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, CreateFontW, CreatePen,
    CreateSolidBrush, DeleteDC, DeleteObject, DrawTextW, EndPaint, FillRect, InvalidateRect,
    RoundRect, SelectObject, SetBkMode, SetTextColor, CLEARTYPE_QUALITY, CLIP_DEFAULT_PRECIS,
    DEFAULT_CHARSET, DEFAULT_PITCH, DT_CENTER, DT_LEFT, DT_SINGLELINE, DT_VCENTER, FW_BOLD,
    FW_MEDIUM, FW_NORMAL, FW_SEMIBOLD, OUT_DEFAULT_PRECIS, PAINTSTRUCT, PS_SOLID, SRCCOPY,
    TRANSPARENT,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile, CLSCTX_INPROC_SERVER,
    COINIT_APARTMENTTHREADED,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteTreeW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
    KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ,
};
use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
use windows::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, DrawIconEx, GetClientRect,
    GetMessageW, GetSystemMetrics, LoadCursorW, LoadImageW, MessageBoxW, PostMessageW,
    PostQuitMessage, RegisterClassW, SendMessageW, SetCursor, SetWindowLongPtrW,
    GetWindowLongPtrW, ShowWindow, TranslateMessage, CREATESTRUCTW, DI_NORMAL, GWLP_USERDATA,
    HICON, HTCAPTION, IDC_ARROW, IDC_HAND, IMAGE_ICON, LR_DEFAULTSIZE, LR_SHARED, MB_ICONERROR,
    MB_ICONINFORMATION, MB_OK, MSG, SM_CXSCREEN, SM_CYSCREEN, SW_SHOW, WM_APP, WM_CLOSE, WM_DESTROY,
    WM_ERASEBKGND, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEMOVE, WM_NCCREATE, WM_NCLBUTTONDOWN,
    WM_PAINT, WM_SETCURSOR, WNDCLASSW, WS_EX_APPWINDOW, WS_POPUP, WS_VISIBLE,
};

const APP_VERSION: &str = env!("LARPIFY_VERSION");
const PAYLOAD_GZ: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/larpify.exe.gz"));
const ICON_ICO: &[u8] = include_bytes!("../../src-tauri/icons/icon.ico");

const WIN_W: i32 = 440;
const WIN_H: i32 = 300;
const WM_INSTALL_UPDATE: u32 = WM_APP + 1;
const WM_INSTALL_DONE: u32 = WM_APP + 2;

// Colors (COLORREF = 0x00BBGGRR)
const fn rgb(r: u8, g: u8, b: u8) -> COLORREF {
    COLORREF((r as u32) | ((g as u32) << 8) | ((b as u32) << 16))
}

const COL_BG: COLORREF = rgb(10, 11, 14);
const COL_SURFACE: COLORREF = rgb(20, 23, 28);
const COL_BORDER: COLORREF = rgb(38, 43, 52);
const COL_ACCENT: COLORREF = rgb(181, 255, 101);
const COL_ACCENT_HOVER: COLORREF = rgb(201, 255, 138);
const COL_ACCENT_FG: COLORREF = rgb(10, 11, 13);
const COL_FG: COLORREF = rgb(243, 245, 240);
const COL_MUTED: COLORREF = rgb(156, 163, 155);
const COL_SUBTLE: COLORREF = rgb(105, 112, 108);
const COL_CLOSE_HOVER: COLORREF = rgb(220, 68, 68);
const COL_TRACK: COLORREF = rgb(32, 36, 44);

#[derive(Clone, Copy, PartialEq, Eq)]
enum HoverTarget {
    None,
    Close,
    CheckDesktop,
    CheckLaunch,
    InstallBtn,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase {
    Ready,
    Installing,
    Done,
    Failed,
}

struct SharedProgress {
    pct: AtomicU32,
    status: Mutex<String>,
    error: Mutex<Option<String>>,
    finished: AtomicBool,
}

struct AppState {
    hwnd: HWND,
    icon: HICON,
    is_update: bool,
    desktop_shortcut: bool,
    launch_after: bool,
    hover: HoverTarget,
    phase: Phase,
    progress: Arc<SharedProgress>,
    install_dir: PathBuf,
}

impl AppState {
    fn rect_close(&self) -> RECT {
        RECT { left: WIN_W - 40, top: 14, right: WIN_W - 14, bottom: 40 }
    }
    fn rect_check_desktop(&self) -> RECT {
        RECT { left: 28, top: 148, right: WIN_W - 28, bottom: 178 }
    }
    fn rect_check_launch(&self) -> RECT {
        RECT { left: 28, top: 184, right: WIN_W - 28, bottom: 214 }
    }
    fn rect_install_btn(&self) -> RECT {
        RECT { left: 28, top: 232, right: WIN_W - 28, bottom: 274 }
    }

    fn hit_test(&self, x: i32, y: i32) -> HoverTarget {
        let pt_in = |r: RECT| x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        if pt_in(self.rect_close()) {
            return HoverTarget::Close;
        }
        if self.phase == Phase::Ready {
            if pt_in(self.rect_check_desktop()) {
                return HoverTarget::CheckDesktop;
            }
            if pt_in(self.rect_check_launch()) {
                return HoverTarget::CheckLaunch;
            }
            if pt_in(self.rect_install_btn()) {
                return HoverTarget::InstallBtn;
            }
        } else if self.phase == Phase::Failed && pt_in(self.rect_install_btn()) {
            return HoverTarget::InstallBtn;
        }
        HoverTarget::None
    }
}

fn default_install_dir() -> PathBuf {
    env::var_os("LOCALAPPDATA")
        .map(|d| PathBuf::from(d).join("Larpify"))
        .unwrap_or_else(|| PathBuf::from("C:\\Larpify"))
}

fn desktop_dir() -> Option<PathBuf> {
    env::var_os("USERPROFILE").map(|d| PathBuf::from(d).join("Desktop"))
}

fn start_menu_dir() -> Option<PathBuf> {
    env::var_os("APPDATA").map(|d| {
        PathBuf::from(d)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
    })
}

fn kill_running_larpify() {
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut found = false;
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
                if name.eq_ignore_ascii_case("larpify.exe") {
                    if let Ok(h) = OpenProcess(PROCESS_TERMINATE, false, entry.th32ProcessID) {
                        let _ = TerminateProcess(h, 0);
                        let _ = CloseHandle(h);
                        found = true;
                    }
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
        if found {
            std::thread::sleep(Duration::from_millis(350));
        }
    }
}

fn create_shortcut(lnk_path: &Path, target: &Path, icon: &Path, workdir: &Path) -> io::Result<()> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let res = (|| -> windows::core::Result<()> {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            let target_h = HSTRING::from(target.as_os_str());
            let work_h = HSTRING::from(workdir.as_os_str());
            let icon_h = HSTRING::from(icon.as_os_str());
            let desc_h = HSTRING::from("Larpify — Desktop Music Player");
            link.SetPath(&target_h)?;
            link.SetWorkingDirectory(&work_h)?;
            link.SetIconLocation(&icon_h, 0)?;
            link.SetDescription(&desc_h)?;
            let pf: IPersistFile = link.cast()?;
            let lnk_h = HSTRING::from(lnk_path.as_os_str());
            pf.Save(&lnk_h, true)?;
            Ok(())
        })();
        CoUninitialize();
        res.map_err(|e| io::Error::other(e.to_string()))
    }
}

fn reg_set_str(hkey: HKEY, name: &str, value: &str) {
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let val_w: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
    let bytes = unsafe {
        std::slice::from_raw_parts(val_w.as_ptr() as *const u8, val_w.len() * 2)
    };
    unsafe {
        let _ = RegSetValueExW(hkey, PCWSTR(name_w.as_ptr()), None, REG_SZ, Some(bytes));
    }
}

fn register_uninstall(install_dir: &Path, icon_path: &Path, uninstaller_exe: &Path) {
    let subkey = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Larpify");
    unsafe {
        let mut hkey = HKEY::default();
        if RegCreateKeyExW(
            HKEY_CURRENT_USER,
            subkey,
            None,
            None,
            REG_OPTION_NON_VOLATILE,
            KEY_WRITE,
            None,
            &mut hkey,
            None,
        )
        .is_ok()
        {
            reg_set_str(hkey, "DisplayName", "Larpify");
            reg_set_str(hkey, "DisplayVersion", APP_VERSION);
            reg_set_str(hkey, "Publisher", "Larpify");
            reg_set_str(hkey, "InstallLocation", &install_dir.to_string_lossy());
            reg_set_str(hkey, "DisplayIcon", &icon_path.to_string_lossy());
            reg_set_str(
                hkey,
                "UninstallString",
                &format!("\"{}\" --uninstall", uninstaller_exe.to_string_lossy()),
            );
            let _ = RegCloseKey(hkey);
        }

        // Also register Larpify's AppUserModelID so Windows SMTC / Media Flyout always
        // identifies Larpify cleanly with its name and icon instead of Msedgewebview2.
        let mut aumid_key = HKEY::default();
        if RegCreateKeyExW(
            HKEY_CURRENT_USER,
            w!("Software\\Classes\\AppUserModelId\\app.larpify.desktop"),
            None,
            None,
            REG_OPTION_NON_VOLATILE,
            KEY_WRITE,
            None,
            &mut aumid_key,
            None,
        )
        .is_ok()
        {
            reg_set_str(aumid_key, "DisplayName", "Larpify");
            reg_set_str(aumid_key, "IconUri", &icon_path.to_string_lossy());
            reg_set_str(aumid_key, "IconBackgroundColor", "0");
            let _ = RegCloseKey(aumid_key);
        }
    }
}

fn perform_install(
    install_dir: &Path,
    desktop_shortcut: bool,
    on_progress: impl Fn(u32, &str),
) -> Result<PathBuf, String> {
    on_progress(12, "Zamykanie uruchomionego Larpify...");
    kill_running_larpify();

    on_progress(25, "Przygotowanie folderu instalacji...");
    fs::create_dir_all(install_dir).map_err(|e| format!("Nie udało się utworzyć folderu: {e}"))?;

    let target_exe = install_dir.join("larpify.exe");
    let icon_path = install_dir.join("icon.ico");
    let setup_copy = install_dir.join("Larpify-Setup.exe");

    on_progress(45, "Wypakowywanie Larpify...");
    let mut decoder = GzDecoder::new(PAYLOAD_GZ);
    let mut raw = Vec::with_capacity(8 * 1024 * 1024);
    decoder
        .read_to_end(&mut raw)
        .map_err(|e| format!("Błąd dekompresji: {e}"))?;

    // Retry briefly in case Windows Defender / OS is still releasing the old binary handle.
    let mut last_err = None;
    for _ in 0..8 {
        match File::create(&target_exe).and_then(|mut f| f.write_all(&raw)) {
            Ok(()) => {
                last_err = None;
                break;
            }
            Err(e) => {
                last_err = Some(e);
                std::thread::sleep(Duration::from_millis(180));
            }
        }
    }
    if let Some(e) = last_err {
        return Err(format!("Nie można zapisać larpify.exe: {e}"));
    }

    on_progress(75, "Zapisywanie ikony i skrótów...");
    let _ = fs::write(&icon_path, ICON_ICO);
    if let Ok(cur_exe) = env::current_exe() {
        if cur_exe != setup_copy {
            let _ = fs::copy(&cur_exe, &setup_copy);
        }
    }

    if let Some(sm) = start_menu_dir() {
        let _ = fs::create_dir_all(&sm);
        let _ = create_shortcut(&sm.join("Larpify.lnk"), &target_exe, &icon_path, install_dir);
    }
    if desktop_shortcut {
        if let Some(desk) = desktop_dir() {
            let _ = create_shortcut(&desk.join("Larpify.lnk"), &target_exe, &icon_path, install_dir);
        }
    }

    on_progress(92, "Rejestrowanie w Windows...");
    register_uninstall(install_dir, &icon_path, &setup_copy);

    on_progress(100, "Gotowe!");
    Ok(target_exe)
}

fn perform_uninstall() {
    kill_running_larpify();
    let dir = default_install_dir();
    if let Some(desk) = desktop_dir() {
        let _ = fs::remove_file(desk.join("Larpify.lnk"));
    }
    if let Some(sm) = start_menu_dir() {
        let _ = fs::remove_file(sm.join("Larpify.lnk"));
    }
    unsafe {
        let _ = RegDeleteTreeW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Larpify"),
        );
    }
    let _ = fs::remove_file(dir.join("larpify.exe"));
    let _ = fs::remove_file(dir.join("icon.ico"));
    unsafe {
        MessageBoxW(
            None,
            w!("Larpify zostało odinstalowane."),
            w!("Larpify"),
            MB_OK | MB_ICONINFORMATION,
        );
    }
}

fn make_font(height: i32, weight: i32) -> windows::Win32::Graphics::Gdi::HFONT {
    unsafe {
        CreateFontW(
            height,
            0,
            0,
            0,
            weight,
            0,
            0,
            0,
            DEFAULT_CHARSET,
            OUT_DEFAULT_PRECIS,
            CLIP_DEFAULT_PRECIS,
            CLEARTYPE_QUALITY,
            DEFAULT_PITCH.0 as u32,
            w!("Segoe UI"),
        )
    }
}

fn draw_text(
    hdc: windows::Win32::Graphics::Gdi::HDC,
    text: &str,
    mut rect: RECT,
    color: COLORREF,
    font: windows::Win32::Graphics::Gdi::HFONT,
    flags: windows::Win32::Graphics::Gdi::DRAW_TEXT_FORMAT,
) {
    unsafe {
        let old = SelectObject(hdc, font.into());
        SetTextColor(hdc, color);
        let mut wide: Vec<u16> = text.encode_utf16().collect();
        DrawTextW(hdc, &mut wide, &mut rect, flags);
        SelectObject(hdc, old);
    }
}

fn draw_rounded_box(
    hdc: windows::Win32::Graphics::Gdi::HDC,
    r: RECT,
    radius: i32,
    fill: COLORREF,
    border: Option<COLORREF>,
) {
    unsafe {
        let brush = CreateSolidBrush(fill);
        let pen = match border {
            Some(c) => CreatePen(PS_SOLID, 1, c),
            None => CreatePen(PS_SOLID, 1, fill),
        };
        let old_b = SelectObject(hdc, brush.into());
        let old_p = SelectObject(hdc, pen.into());
        let _ = RoundRect(hdc, r.left, r.top, r.right, r.bottom, radius, radius);
        SelectObject(hdc, old_b);
        SelectObject(hdc, old_p);
        let _ = DeleteObject(brush.into());
        let _ = DeleteObject(pen.into());
    }
}

fn draw_checkbox(
    hdc: windows::Win32::Graphics::Gdi::HDC,
    row: RECT,
    checked: bool,
    hovered: bool,
    label: &str,
    font: windows::Win32::Graphics::Gdi::HFONT,
) {
    let box_r = RECT {
        left: row.left,
        top: row.top + 6,
        right: row.left + 18,
        bottom: row.top + 24,
    };
    if checked {
        draw_rounded_box(hdc, box_r, 6, COL_ACCENT, Some(COL_ACCENT));
        let f_check = make_font(-13, FW_BOLD.0 as i32);
        draw_text(hdc, "✓", box_r, COL_ACCENT_FG, f_check, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        unsafe { let _ = DeleteObject(f_check.into()); }
    } else {
        draw_rounded_box(
            hdc,
            box_r,
            6,
            COL_SURFACE,
            Some(if hovered { COL_ACCENT } else { COL_BORDER }),
        );
    }
    let text_r = RECT {
        left: box_r.right + 12,
        top: row.top,
        right: row.right,
        bottom: row.bottom,
    };
    draw_text(
        hdc,
        label,
        text_r,
        if hovered { COL_FG } else { COL_MUTED },
        font,
        DT_LEFT | DT_VCENTER | DT_SINGLELINE,
    );
}

fn paint(state: &AppState) {
    unsafe {
        let mut ps = PAINTSTRUCT::default();
        let hdc = BeginPaint(state.hwnd, &mut ps);
        let mut rc = RECT::default();
        let _ = GetClientRect(state.hwnd, &mut rc);

        let mem_dc = CreateCompatibleDC(Some(hdc));
        let mem_bmp = CreateCompatibleBitmap(hdc, rc.right, rc.bottom);
        let old_bmp = SelectObject(mem_dc, mem_bmp.into());

        // Background + outer 1px border
        let bg_brush = CreateSolidBrush(COL_BG);
        FillRect(mem_dc, &rc, bg_brush);
        let _ = DeleteObject(bg_brush.into());
        draw_rounded_box(mem_dc, rc, 16, COL_BG, Some(COL_BORDER));
        SetBkMode(mem_dc, TRANSPARENT);

        let f_brand = make_font(-20, FW_BOLD.0 as i32);
        let f_title = make_font(-23, FW_BOLD.0 as i32);
        let f_body = make_font(-14, FW_NORMAL.0 as i32);
        let f_small = make_font(-12, FW_MEDIUM.0 as i32);
        let f_btn = make_font(-15, FW_SEMIBOLD.0 as i32);

        // Header: Larpify icon + brand + version pill + close button
        if !state.icon.is_invalid() {
            let _ = DrawIconEx(mem_dc, 26, 20, state.icon, 24, 24, 0, None, DI_NORMAL);
        }
        draw_text(
            mem_dc,
            "larpify",
            RECT { left: 58, top: 18, right: 140, bottom: 44 },
            COL_FG,
            f_brand,
            DT_LEFT | DT_VCENTER | DT_SINGLELINE,
        );
        draw_text(
            mem_dc,
            ".",
            RECT { left: 118, top: 18, right: 134, bottom: 44 },
            COL_ACCENT,
            f_brand,
            DT_LEFT | DT_VCENTER | DT_SINGLELINE,
        );

        let pill = RECT { left: 136, top: 22, right: 196, bottom: 42 };
        draw_rounded_box(mem_dc, pill, 10, COL_SURFACE, Some(COL_BORDER));
        draw_text(
            mem_dc,
            &format!("v{APP_VERSION}"),
            pill,
            COL_MUTED,
            f_small,
            DT_CENTER | DT_VCENTER | DT_SINGLELINE,
        );

        // Close button
        let close_r = state.rect_close();
        if state.hover == HoverTarget::Close {
            draw_rounded_box(mem_dc, close_r, 8, COL_CLOSE_HOVER, None);
        }
        draw_text(
            mem_dc,
            "✕",
            close_r,
            if state.hover == HoverTarget::Close { COL_FG } else { COL_MUTED },
            f_body,
            DT_CENTER | DT_VCENTER | DT_SINGLELINE,
        );

        // Headline & path
        let headline = match state.phase {
            Phase::Ready => if state.is_update { "Zaktualizuj Larpify" } else { "Zainstaluj Larpify" },
            Phase::Installing => "Instalowanie...",
            Phase::Done => "Gotowe!",
            Phase::Failed => "Błąd instalacji",
        };
        draw_text(
            mem_dc,
            headline,
            RECT { left: 28, top: 70, right: WIN_W - 28, bottom: 102 },
            COL_FG,
            f_title,
            DT_LEFT | DT_VCENTER | DT_SINGLELINE,
        );

        let sub = match state.phase {
            Phase::Ready => state.install_dir.to_string_lossy().into_owned(),
            Phase::Installing | Phase::Done => state.progress.status.lock().unwrap().clone(),
            Phase::Failed => state
                .progress
                .error
                .lock()
                .unwrap()
                .clone()
                .unwrap_or_else(|| "Nieznany błąd".into()),
        };
        draw_text(
            mem_dc,
            &sub,
            RECT { left: 28, top: 104, right: WIN_W - 28, bottom: 126 },
            if state.phase == Phase::Failed { COL_CLOSE_HOVER } else { COL_SUBTLE },
            f_small,
            DT_LEFT | DT_VCENTER | DT_SINGLELINE,
        );

        // Options (Ready phase)
        if state.phase == Phase::Ready {
            draw_checkbox(
                mem_dc,
                state.rect_check_desktop(),
                state.desktop_shortcut,
                state.hover == HoverTarget::CheckDesktop,
                "Skrót na Pulpicie",
                f_body,
            );
            draw_checkbox(
                mem_dc,
                state.rect_check_launch(),
                state.launch_after,
                state.hover == HoverTarget::CheckLaunch,
                "Uruchom Larpify po instalacji",
                f_body,
            );
        }

        // Bottom CTA button or sleek progress bar
        let btn_r = state.rect_install_btn();
        if state.phase == Phase::Installing || state.phase == Phase::Done {
            let bar_r = RECT {
                left: btn_r.left,
                top: btn_r.top + 16,
                right: btn_r.right,
                bottom: btn_r.top + 26,
            };
            draw_rounded_box(mem_dc, bar_r, 10, COL_TRACK, None);
            let pct = state.progress.pct.load(Ordering::Relaxed).min(100);
            let fill_w = ((bar_r.right - bar_r.left) as u32 * pct / 100) as i32;
            if fill_w > 4 {
                let fill_r = RECT {
                    left: bar_r.left,
                    top: bar_r.top,
                    right: bar_r.left + fill_w,
                    bottom: bar_r.bottom,
                };
                draw_rounded_box(mem_dc, fill_r, 10, COL_ACCENT, None);
            }
        } else {
            let fill = if state.hover == HoverTarget::InstallBtn {
                COL_ACCENT_HOVER
            } else {
                COL_ACCENT
            };
            draw_rounded_box(mem_dc, btn_r, 20, fill, None);
            let btn_label = if state.phase == Phase::Failed {
                "Spróbuj ponownie"
            } else if state.is_update {
                "Zaktualizuj teraz"
            } else {
                "Zainstaluj"
            };
            draw_text(
                mem_dc,
                btn_label,
                btn_r,
                COL_ACCENT_FG,
                f_btn,
                DT_CENTER | DT_VCENTER | DT_SINGLELINE,
            );
        }

        let _ = BitBlt(hdc, 0, 0, rc.right, rc.bottom, Some(mem_dc), 0, 0, SRCCOPY);

        let _ = DeleteObject(f_brand.into());
        let _ = DeleteObject(f_title.into());
        let _ = DeleteObject(f_body.into());
        let _ = DeleteObject(f_small.into());
        let _ = DeleteObject(f_btn.into());
        SelectObject(mem_dc, old_bmp);
        let _ = DeleteObject(mem_bmp.into());
        let _ = DeleteDC(mem_dc);
        let _ = EndPaint(state.hwnd, &ps);
    }
}

fn start_install_worker(state: &mut AppState) {
    state.phase = Phase::Installing;
    state.hover = HoverTarget::None;
    state.progress.pct.store(5, Ordering::Relaxed);
    *state.progress.status.lock().unwrap() = "Rozpoczynanie...".into();
    *state.progress.error.lock().unwrap() = None;
    state.progress.finished.store(false, Ordering::Relaxed);

    let hwnd_raw = state.hwnd.0 as usize;
    let progress = Arc::clone(&state.progress);
    let install_dir = state.install_dir.clone();
    let desktop_shortcut = state.desktop_shortcut;
    let launch_after = state.launch_after;

    std::thread::spawn(move || {
        let hwnd = HWND(hwnd_raw as *mut core::ffi::c_void);
        let res = perform_install(&install_dir, desktop_shortcut, |pct, msg| {
            progress.pct.store(pct, Ordering::Relaxed);
            *progress.status.lock().unwrap() = msg.to_string();
            unsafe {
                let _ = PostMessageW(Some(hwnd), WM_INSTALL_UPDATE, WPARAM(0), LPARAM(0));
            }
        });
        match res {
            Ok(exe_path) => {
                if launch_after {
                    let _ = Command::new(&exe_path).current_dir(&install_dir).spawn();
                }
                progress.finished.store(true, Ordering::Relaxed);
                unsafe {
                    let _ = PostMessageW(Some(hwnd), WM_INSTALL_DONE, WPARAM(1), LPARAM(0));
                }
            }
            Err(err) => {
                *progress.error.lock().unwrap() = Some(err);
                progress.finished.store(true, Ordering::Relaxed);
                unsafe {
                    let _ = PostMessageW(Some(hwnd), WM_INSTALL_DONE, WPARAM(0), LPARAM(0));
                }
            }
        }
    });
}

unsafe extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if msg == WM_NCCREATE {
        let cs = &*(lparam.0 as *const CREATESTRUCTW);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, cs.lpCreateParams as isize);
        return DefWindowProcW(hwnd, msg, wparam, lparam);
    }

    let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut AppState;
    if ptr.is_null() {
        return DefWindowProcW(hwnd, msg, wparam, lparam);
    }
    let state = &mut *ptr;

    match msg {
        WM_ERASEBKGND => LRESULT(1),
        WM_PAINT => {
            paint(state);
            LRESULT(0)
        }
        WM_MOUSEMOVE => {
            let x = (lparam.0 & 0xFFFF) as i16 as i32;
            let y = ((lparam.0 >> 16) & 0xFFFF) as i16 as i32;
            let next = state.hit_test(x, y);
            if next != state.hover {
                state.hover = next;
                let _ = InvalidateRect(Some(hwnd), None, false);
            }
            LRESULT(0)
        }
        WM_SETCURSOR => {
            let cursor_id = if state.hover != HoverTarget::None { IDC_HAND } else { IDC_ARROW };
            if let Ok(c) = LoadCursorW(None, cursor_id) {
                SetCursor(Some(c));
            }
            LRESULT(1)
        }
        WM_LBUTTONDOWN => {
            let x = (lparam.0 & 0xFFFF) as i16 as i32;
            let y = ((lparam.0 >> 16) & 0xFFFF) as i16 as i32;
            let hit = state.hit_test(x, y);
            if hit == HoverTarget::None {
                let _ = ReleaseCapture();
                SendMessageW(hwnd, WM_NCLBUTTONDOWN, Some(WPARAM(HTCAPTION as usize)), Some(LPARAM(0)));
            }
            LRESULT(0)
        }
        WM_LBUTTONUP => {
            let x = (lparam.0 & 0xFFFF) as i16 as i32;
            let y = ((lparam.0 >> 16) & 0xFFFF) as i16 as i32;
            match state.hit_test(x, y) {
                HoverTarget::Close => {
                    if state.phase != Phase::Installing {
                        let _ = DestroyWindow(hwnd);
                    }
                }
                HoverTarget::CheckDesktop => {
                    state.desktop_shortcut = !state.desktop_shortcut;
                    let _ = InvalidateRect(Some(hwnd), None, false);
                }
                HoverTarget::CheckLaunch => {
                    state.launch_after = !state.launch_after;
                    let _ = InvalidateRect(Some(hwnd), None, false);
                }
                HoverTarget::InstallBtn => {
                    start_install_worker(state);
                    let _ = InvalidateRect(Some(hwnd), None, false);
                }
                HoverTarget::None => {}
            }
            LRESULT(0)
        }
        WM_INSTALL_UPDATE => {
            let _ = InvalidateRect(Some(hwnd), None, false);
            LRESULT(0)
        }
        WM_INSTALL_DONE => {
            if wparam.0 == 1 {
                state.phase = Phase::Done;
                let _ = InvalidateRect(Some(hwnd), None, false);
                let hwnd_raw = hwnd.0 as usize;
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(450));
                    let target = HWND(hwnd_raw as *mut core::ffi::c_void);
                    let _ = PostMessageW(Some(target), WM_CLOSE, WPARAM(0), LPARAM(0));
                });
            } else {
                state.phase = Phase::Failed;
                let _ = InvalidateRect(Some(hwnd), None, false);
            }
            LRESULT(0)
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.iter().any(|a| a.eq_ignore_ascii_case("--uninstall")) {
        perform_uninstall();
        return;
    }

    let install_dir = default_install_dir();
    if args
        .iter()
        .any(|a| a.eq_ignore_ascii_case("--silent") || a.eq_ignore_ascii_case("/S"))
    {
        match perform_install(&install_dir, true, |_, _| {}) {
            Ok(exe) => {
                let _ = Command::new(&exe).current_dir(&install_dir).spawn();
            }
            Err(err) => {
                let msg = HSTRING::from(err);
                unsafe {
                    MessageBoxW(None, &msg, w!("Larpify Setup"), MB_OK | MB_ICONERROR);
                }
            }
        }
        return;
    }

    let is_update = install_dir.join("larpify.exe").exists();

    unsafe {
        let hinstance = GetModuleHandleW(None).unwrap_or_default();
        let icon = LoadImageW(
            Some(hinstance.into()),
            PCWSTR(1 as *const u16),
            IMAGE_ICON,
            32,
            32,
            LR_SHARED | LR_DEFAULTSIZE,
        )
        .map(|h| HICON(h.0))
        .unwrap_or_default();

        let class_name = w!("LarpifySetupWindow");
        let wc = WNDCLASSW {
            lpfnWndProc: Some(wnd_proc),
            hInstance: hinstance.into(),
            lpszClassName: class_name,
            hIcon: icon,
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            ..Default::default()
        };
        RegisterClassW(&wc);

        let screen_w = GetSystemMetrics(SM_CXSCREEN);
        let screen_h = GetSystemMetrics(SM_CYSCREEN);
        let x = (screen_w - WIN_W) / 2;
        let y = (screen_h - WIN_H) / 2;

        let mut state = Box::new(AppState {
            hwnd: HWND::default(),
            icon,
            is_update,
            desktop_shortcut: true,
            launch_after: true,
            hover: HoverTarget::None,
            phase: Phase::Ready,
            progress: Arc::new(SharedProgress {
                pct: AtomicU32::new(0),
                status: Mutex::new(String::new()),
                error: Mutex::new(None),
                finished: AtomicBool::new(false),
            }),
            install_dir,
        });

        let hwnd = CreateWindowExW(
            WS_EX_APPWINDOW,
            class_name,
            w!("Larpify Setup"),
            WS_POPUP | WS_VISIBLE,
            x,
            y,
            WIN_W,
            WIN_H,
            None,
            None,
            Some(hinstance.into()),
            Some((&mut *state) as *mut AppState as *const core::ffi::c_void),
        )
        .expect("failed to create installer window");

        state.hwnd = hwnd;

        // Windows 11 native rounded corners + dark mode shadow
        let dark: i32 = 1;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            (&dark as *const i32).cast(),
            std::mem::size_of::<i32>() as u32,
        );
        let corner: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&corner as *const DWM_WINDOW_CORNER_PREFERENCE).cast(),
            std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
        );

        let _ = ShowWindow(hwnd, SW_SHOW);
        let _ = InvalidateRect(Some(hwnd), None, false);

        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).into() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        let _ = POINT::default();
    }
}
