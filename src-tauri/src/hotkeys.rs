//! Global keyboard shortcuts for Larpify desktop (zero extra dependencies).
//! On Windows uses Win32 RegisterHotKey with user-customizable bindings:
//!   id 1 -> toggle (default Ctrl+Alt+Space)
//!   id 2 -> next   (default Ctrl+Alt+Right)
//!   id 3 -> prev   (default Ctrl+Alt+Left)
//!   id 4 -> like   (default Ctrl+Alt+H — avoids AltGr+L = 'ł' on Polish layouts)
//!   id 5 -> custom multi-tap media button (1x toggle, 2x next, 3x prev)
//!   id 6 -> VK_MEDIA_NEXT_TRACK (hardware / SteelSeries 2x media button)
//!   id 7 -> VK_MEDIA_PREV_TRACK (hardware / SteelSeries 3x media button)

use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use tauri::{AppHandle, Emitter};

const DEFAULT_MODS: u64 = 0x0001 | 0x0002; // MOD_ALT | MOD_CONTROL

const fn pack(mods: u64, vk: u64) -> u64 {
    (mods << 32) | vk
}

static ENABLED: AtomicBool = AtomicBool::new(true);
static KEY_TOGGLE: AtomicU64 = AtomicU64::new(pack(DEFAULT_MODS, 0x20)); // Ctrl+Alt+Space
static KEY_NEXT: AtomicU64 = AtomicU64::new(pack(DEFAULT_MODS, 0x27));   // Ctrl+Alt+Right
static KEY_PREV: AtomicU64 = AtomicU64::new(pack(DEFAULT_MODS, 0x25));   // Ctrl+Alt+Left
static KEY_LIKE: AtomicU64 = AtomicU64::new(pack(DEFAULT_MODS, 0x48));   // Ctrl+Alt+H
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

pub fn set_action_hotkey(action: &str, mods: u32, vk: u32) {
    let packed = pack(mods as u64, vk as u64);
    match action {
        "toggle" => KEY_TOGGLE.store(packed, Ordering::Relaxed),
        "next" => KEY_NEXT.store(packed, Ordering::Relaxed),
        "prev" => KEY_PREV.store(packed, Ordering::Relaxed),
        "like" => KEY_LIKE.store(packed, Ordering::Relaxed),
        "multitap" => MULTITAP_KEY.store(packed, Ordering::Relaxed),
        _ => return,
    }
    #[cfg(windows)]
    post_rebind();
}

pub fn set_multitap_hotkey(mods: u32, vk: u32) {
    set_action_hotkey("multitap", mods, vk);
}

#[cfg(windows)]
pub fn start(app: AppHandle) {
    use std::ptr;

    const MOD_NOREPEAT: u32 = 0x4000;
    const WM_HOTKEY: u32 = 0x0312;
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

        let register_slot = |id: i32, slot: &AtomicU64| {
            let packed = slot.load(Ordering::Relaxed);
            let mods = (packed >> 32) as u32;
            let vk = (packed & 0xFFFF_FFFF) as u32;
            if vk != 0 {
                let _ = RegisterHotKey(0, id, mods | MOD_NOREPEAT, vk);
            }
        };

        let apply_dynamic = || {
            for id in 1..=7 {
                let _ = UnregisterHotKey(0, id);
            }
            if ENABLED.load(Ordering::Relaxed) {
                register_slot(1, &KEY_TOGGLE);
                register_slot(2, &KEY_NEXT);
                register_slot(3, &KEY_PREV);
                register_slot(4, &KEY_LIKE);
                register_slot(5, &MULTITAP_KEY);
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
