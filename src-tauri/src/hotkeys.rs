//! Global keyboard shortcuts for Larpify desktop (zero extra dependencies).
//! On Windows uses Win32 RegisterHotKey:
//!   Ctrl+Alt+Space -> toggle
//!   Ctrl+Alt+Right -> next
//!   Ctrl+Alt+Left  -> prev
//!   Ctrl+Alt+L     -> like
//!   Custom user-bound key (id 5) -> multitap (1x toggle, 2x next, 3x prev)
//!   VK_MEDIA_NEXT_TRACK (id 6)   -> next (also sent by SteelSeries 2x media button)
//!   VK_MEDIA_PREV_TRACK (id 7)   -> prev (also sent by SteelSeries 3x media button)

use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use tauri::{AppHandle, Emitter};

static ENABLED: AtomicBool = AtomicBool::new(true);
/// Packed `(mods << 32) | vk` for the user-bound multi-tap key (vk == 0 means unbound).
static MULTITAP_KEY: AtomicU64 = AtomicU64::new(0);
#[cfg(windows)]
static HOTKEY_TID: AtomicU32 = AtomicU32::new(0);

#[cfg(windows)]
const WM_APP_REBIND: u32 = 0x8001;

#[cfg(windows)]
fn post_rebind() {
    let tid = HOTKEY_TID.load(Ordering::Relaxed);
    if tid != 0 {
        extern "system" {
            fn PostThreadMessageW(id_thread: u32, msg: u32, wparam: usize, lparam: isize) -> i32;
        }
        unsafe {
            let _ = PostThreadMessageW(tid, WM_APP_REBIND, 0, 0);
        }
    }
}

pub fn set_enabled(v: bool) {
    ENABLED.store(v, Ordering::Relaxed);
    #[cfg(windows)]
    post_rebind();
}

#[cfg(windows)]
pub fn set_multitap_hotkey(mods: u32, vk: u32) {
    let packed = ((mods as u64) << 32) | (vk as u64);
    MULTITAP_KEY.store(packed, Ordering::Relaxed);
    post_rebind();
}

#[cfg(not(windows))]
pub fn set_multitap_hotkey(mods: u32, vk: u32) {
    let packed = ((mods as u64) << 32) | (vk as u64);
    MULTITAP_KEY.store(packed, Ordering::Relaxed);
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
    const VK_MEDIA_NEXT_TRACK: u32 = 0xB0;
    const VK_MEDIA_PREV_TRACK: u32 = 0xB1;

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
        fn UnregisterHotKey(hwnd: isize, id: i32) -> i32;
        fn GetMessageW(lp_msg: *mut Msg, hwnd: isize, min: u32, max: u32) -> i32;
        fn GetCurrentThreadId() -> u32;
    }

    std::thread::spawn(move || unsafe {
        HOTKEY_TID.store(GetCurrentThreadId(), Ordering::Relaxed);

        let mods = MOD_CONTROL | MOD_ALT | MOD_NOREPEAT;
        let _ = RegisterHotKey(0, 1, mods, VK_SPACE);
        let _ = RegisterHotKey(0, 2, mods, VK_RIGHT);
        let _ = RegisterHotKey(0, 3, mods, VK_LEFT);
        let _ = RegisterHotKey(0, 4, mods, VK_L);

        let apply_dynamic = || {
            let _ = UnregisterHotKey(0, 5);
            let _ = UnregisterHotKey(0, 6);
            let _ = UnregisterHotKey(0, 7);
            if ENABLED.load(Ordering::Relaxed) {
                let packed = MULTITAP_KEY.load(Ordering::Relaxed);
                let c_mods = (packed >> 32) as u32;
                let c_vk = (packed & 0xFFFF_FFFF) as u32;
                if c_vk != 0 {
                    let _ = RegisterHotKey(0, 5, c_mods | MOD_NOREPEAT, c_vk);
                }
                // Always capture hardware Media Next / Prev keys (e.g. SteelSeries 2x/3x tap)
                // when global shortcuts are enabled so Spotify iframe doesn't swallow them.
                let _ = RegisterHotKey(0, 6, MOD_NOREPEAT, VK_MEDIA_NEXT_TRACK);
                let _ = RegisterHotKey(0, 7, MOD_NOREPEAT, VK_MEDIA_PREV_TRACK);
            }
        };
        apply_dynamic();

        let mut msg: Msg = std::mem::zeroed();
        while GetMessageW(&mut msg as *mut Msg, 0, 0, 0) > 0 {
            if msg.message == WM_APP_REBIND {
                apply_dynamic();
            } else if msg.message == WM_HOTKEY && ENABLED.load(Ordering::Relaxed) {
                let action = match msg.wparam {
                    1 => Some("toggle"),
                    2 | 6 => Some("next"),
                    3 | 7 => Some("prev"),
                    4 => Some("like"),
                    5 => Some("multitap"),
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
