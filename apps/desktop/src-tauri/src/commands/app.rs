// Facts about this install that only the shell can know.

/// Whether this copy of Cord may replace its own files.
///
/// Tauri's Linux updater can only swap out an AppImage; .deb, .rpm and AUR
/// installs belong to the package manager. Tauri sets `APPIMAGE` when started
/// from an AppImage, so that variable is the whole test. Windows and macOS
/// installers are always updatable.
#[tauri::command]
pub fn app_updater_supported() -> bool {
    if cfg!(target_os = "linux") {
        std::env::var_os("APPIMAGE").is_some()
    } else {
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The command reads process-wide state, so these two cases cannot be
    // asserted independently in one run without racing. Assert the invariant
    // that actually matters: on Linux the answer tracks APPIMAGE, and
    // elsewhere it is unconditionally true.
    #[test]
    fn tracks_the_appimage_environment_on_linux() {
        let appimage = std::env::var_os("APPIMAGE").is_some();
        if cfg!(target_os = "linux") {
            assert_eq!(app_updater_supported(), appimage);
        } else {
            assert!(app_updater_supported());
        }
    }
}
