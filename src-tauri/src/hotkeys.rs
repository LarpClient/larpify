//! Global keyboard shortcuts for Larpify desktop (zero extra dependencies).
//! On Windows uses Win32 RegisterHotKey:
//!   Ctrl+Alt+Space -> toggle
//!   Ctrl+Alt+Right -> next
//!   Ctrl+Alt+Left  -> prev
//!   Ctrl+Alt+L     -> like

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter};

static ENABLED: AtomicBool = AtomicBool::new(true);

pub fn set_enabled(v: bool) {
    ENABLED.store(v, Ordering::Relaxed);
}

#[cfg(windows)]
pub fn start(app: AppHandle) {
    use std::ptr;

    const MOD_ALT: u32 = 0x0001;
    const MOD_CONTROL: u32 = 0x0002;
    const MOD_NOREPEAT: u32 = 0x4000;
    const WM_HOTKEY: u32 = 0x0312;

    const VK_SPACE: u32 = 0x20;
    const VK_LEFT: u32 = 0x25;
    const VK_RIGHT: u32 = 0x27;
    const VK_L: u32 = 0x4C;

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct Msg {
        hwnd: isize,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        pt: Point,
        lprivate: u32,
    }

    extern "system" {
        fn RegisterHotKey(hwnd: isize, id: i32, fs_modifiers: u32, vk: u32) -> i32;
        fn GetMessageW(lp_msg: *mut Msg, hwnd: isize, min: u32, max: u32) -> i32;
    }

    std::thread::spawn(move || unsafe {
        let mods = MOD_CONTROL | MOD_ALT | MOD_NOREPEAT;
        let _ = RegisterHotKey(0, 1, mods, VK_SPACE);
        let _ = RegisterHotKey(0, 2, mods, VK_RIGHT);
        let _ = RegisterHotKey(0, 3, mods, VK_LEFT);
        let _ = RegisterHotKey(0, 4, mods, VK_L);

        let mut msg: Msg = std::mem::zeroed();
        while GetMessageW(&mut msg as *mut Msg, 0, 0, 0) > 0 {
            if msg.message == WM_HOTKEY && ENABLED.load(Ordering::Relaxed) {
                let action = match msg.wparam {
                    1 => Some("toggle"),
                    2 => Some("next"),
                    3 => Some("prev"),
                    4 => Some("like"),
                    _ => None,
                };
                if let Some(act) = action {
                    let _ = app.emit("global-shortcut", act.to_string());
                }
            }
            let _ = ptr::null::<u8>();
        }
    });
}

#[cfg(not(windows))]
pub fn start(_app: AppHandle) {}
