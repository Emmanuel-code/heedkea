// @ts-nocheck — run with node --experimental-strip-types; node:test types are not in the mobile tsconfig.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TAB_BAR_BASE_HEIGHT,
  HOME_DOCK_HEIGHT,
  tabBarHeight,
  homeDockBottom,
  aiBubbleBottom,
  tabScrollPaddingBottom,
  homeScrollPaddingBottom,
} from "../../constants/layout.ts";

test("bottom chrome clears tab bar + safe area on gesture and button nav", () => {
  for (const inset of [0, 24, 34, 48]) {
    // Tab bar fills the safe area exactly.
    assert.equal(tabBarHeight(inset), TAB_BAR_BASE_HEIGHT + inset);
    // Home Log/SOS dock sits fully above the tab bar (never cut off).
    assert.ok(homeDockBottom(inset) >= tabBarHeight(inset) + 8);
    // AI bubble sits fully above the dock.
    assert.ok(aiBubbleBottom(inset) >= homeDockBottom(inset) + HOME_DOCK_HEIGHT + 8);
    // Scroll padding clears the chrome so last cards are reachable.
    assert.ok(tabScrollPaddingBottom(inset) > tabBarHeight(inset));
    assert.ok(
      homeScrollPaddingBottom(inset) >=
        homeDockBottom(inset) + HOME_DOCK_HEIGHT,
    );
  }
});
