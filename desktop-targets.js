'use strict';

/**
 * Resolve an Electron desktop-capture source to its Screen API display.
 *
 * DesktopCapturerSource.id contains a sequential screen source number on some
 * platforms; it is not a portable Screen.Display.id. Prefer display_id. If
 * Electron omits display_id and only one monitor exists, the sole match is
 * unambiguous. With multiple monitors, do not guess.
 */
function resolveDisplayForSource(source, displays = []) {
  const displayId = String(source?.display_id || '').trim();
  if (displayId) {
    return displays.find(display => String(display.id) === displayId) || null;
  }
  return displays.length === 1 ? displays[0] : null;
}

module.exports = { resolveDisplayForSource };
