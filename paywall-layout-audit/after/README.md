# After-fix layout mocks — PremiumModal + paywall

Same method as `../AUDIT.md` (faithful static HTML from exact
StyleSheet values, real Inter/Ionicons fonts, insets 390x844
top 47/bottom 34, 360x740 top 24/bottom 16). Regenerate:
`python3 generate_after_mocks.py` (writes PNGs, `html/`, and
`measurements.json`).

12 PNGs: premium {plans, unavailable} + paywall plans, each
{light, dark} x {390x844, 360x740}. Paywall is dark in both themes
by design (hard-coded `#0A0F1E`).

## Measured proof (from measurements.json)

PremiumModal (was: features 0-17px visible, footer/legal clipped
77-217px off-screen):

| state | size | feature list visible (scrollable) | footer bottom | legal row |
|---|---|---|---|---|
| plans | 390x844 | 248px of 575 | 844 = viewport | 766-810, on screen |
| plans | 360x740 | 139px of 643 | 740 = viewport | 680-724, on screen |
| unavailable | 390x844 | 227px of 575 | 844 = viewport | 766-810, on screen |
| unavailable | 360x740 | 118px of 643 | 740 = viewport | 680-724, on screen |

All 6 features reachable by scrolling the list (scroll indicator
shown); price, subscribe, restore, disclaimer, and Terms/Privacy
are always fully on screen in the fixed footer with safe-area
bottom padding.

Paywall (was: annual card at y=1250/1290, ~1.6 screens down, close
scrolled away): sticky header with 48px close; price summary at
y=251-291 (360x740) / 274-314 (390x844); annual card y=307-415 /
330-438 and monthly card y=427-533 / 450-556 — both plans fully on
the first screen at both sizes.
