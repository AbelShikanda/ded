#!/usr/bin/env bash
# Installs/refreshes the "Digital Executive Diary" desktop shortcut and app-menu entry.
set -eu
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DESKTOP_DIR="${XDG_DESKTOP_DIR:-$HOME/Desktop}"
APPS_DIR="$HOME/.local/share/applications"
mkdir -p "$APPS_DIR" "$DESKTOP_DIR"
ICON="$ROOT/apps/web/public/icons/icon-512.png"
[ -f "$ICON" ] || ICON="$ROOT/apps/web/public/favicon.svg"
write_entry() {
cat > "$1" <<DESKTOP
[Desktop Entry]
Type=Application
Version=1.0
Name=Digital Executive Diary
Comment=Open the app and start the API (8400) and web (5173) servers
Exec=/usr/bin/env bash "$ROOT/scripts/ded-launcher.sh"
Icon=$ICON
Terminal=false
Categories=Office;Utility;
StartupNotify=true
Actions=no-browser;

[Desktop Action no-browser]
Name=Start servers only (no browser)
Exec=/usr/bin/env bash "$ROOT/scripts/ded-launcher.sh" --no-open
DESKTOP
chmod +x "$1"
}
write_entry "$DESKTOP_DIR/Digital Executive Diary.desktop"
write_entry "$APPS_DIR/digital-executive-diary.desktop"
# Mark the Desktop launcher trusted where supported (GNOME).
command -v gio >/dev/null 2>&1 && gio set "$DESKTOP_DIR/Digital Executive Diary.desktop" metadata::trusted true >/dev/null 2>&1 || true
echo "Installed shortcut: $DESKTOP_DIR/Digital Executive Diary.desktop"
echo "Also added to the application menu: Digital Executive Diary"
