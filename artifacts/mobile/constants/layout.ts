// Shared bottom-chrome geometry. The tab bar, the Home Log/SOS dock and
// the AI bubble must agree on these numbers: when each hardcoded its own
// offset, the dock could slide under the tab bar / system navigation
// area on phones with gesture bars and look cut off, with a white strip
// below it. Everything bottom-anchored derives from the safe-area inset
// plus these constants.
export const TAB_BAR_BASE_HEIGHT = 60;
export const HOME_DOCK_HEIGHT = 56;
export const BOTTOM_CHROME_GAP = 12;

/** Total tab bar height including the bottom safe-area inset. */
export function tabBarHeight(insetBottom: number): number {
  return TAB_BAR_BASE_HEIGHT + insetBottom;
}

/** Distance from screen bottom to the Home Log/SOS dock's bottom edge. */
export function homeDockBottom(insetBottom: number): number {
  return tabBarHeight(insetBottom) + BOTTOM_CHROME_GAP;
}

/** Distance from screen bottom to the AI bubble's bottom edge (above dock). */
export function aiBubbleBottom(insetBottom: number): number {
  return homeDockBottom(insetBottom) + HOME_DOCK_HEIGHT + BOTTOM_CHROME_GAP;
}

/** Scroll content bottom padding so nothing hides behind the tab bar. */
export function tabScrollPaddingBottom(insetBottom: number): number {
  return tabBarHeight(insetBottom) + 24;
}

/** Home scroll padding: clears tab bar + dock + gap. */
export function homeScrollPaddingBottom(insetBottom: number): number {
  return homeDockBottom(insetBottom) + HOME_DOCK_HEIGHT + 24;
}
