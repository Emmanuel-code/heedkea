// Contrast (WCAG, checked 2026-12-12): light tokens darkened so normal
// text passes >=4.5:1 — white on primary was 2.77:1 (#0EA5E9), now
// 5.93:1 (#0369A1); accent 2.49->5.47, success 2.54->5.48, warning
// 2.15->5.02, destructive 3.76->6.47, mutedForeground on muted
// 4.26->6.78. Dark palette pairs already pass (>=5.8:1) and are
// unchanged. Keep new light tokens at >=4.5:1 against both white
// (foreground-on-token) and background/card (token-as-text).
const colors = {
  light: {
    text: "#0d1b2a",
    tint: "#0369A1",

    background: "#F0F7FF",
    foreground: "#0d1b2a",

    card: "#FFFFFF",
    cardForeground: "#0d1b2a",

    primary: "#0369A1",
    primaryForeground: "#FFFFFF",

    secondary: "#E0F2FE",
    secondaryForeground: "#0d1b2a",

    muted: "#E8F4FD",
    mutedForeground: "#475569",

    accent: "#0F766E",
    accentForeground: "#FFFFFF",

    destructive: "#B91C1C",
    destructiveForeground: "#FFFFFF",

    border: "#BFDBFE",
    input: "#DBEAFE",

    success: "#047857",
    successForeground: "#FFFFFF",

    warning: "#B45309",
    warningForeground: "#FFFFFF",

    critical: "#B91C1C",
    criticalForeground: "#FFFFFF",

    gradientStart: "#0369A1",
    gradientEnd: "#0F766E",

    surfaceElevated: "#FFFFFF",
    surfaceSunken: "#E0F2FE",
  },

  dark: {
    text: "#F0F9FF",
    tint: "#38BDF8",

    background: "#0A1628",
    foreground: "#F0F9FF",

    card: "#0F2137",
    cardForeground: "#F0F9FF",

    primary: "#38BDF8",
    primaryForeground: "#0A1628",

    secondary: "#1E3A5F",
    secondaryForeground: "#F0F9FF",

    muted: "#1A2F4A",
    mutedForeground: "#94A3B8",

    accent: "#2DD4BF",
    accentForeground: "#0A1628",

    destructive: "#F87171",
    destructiveForeground: "#0A1628",

    border: "#1E3A5F",
    input: "#162A45",

    success: "#34D399",
    successForeground: "#0A1628",

    warning: "#FBBF24",
    warningForeground: "#0A1628",

    critical: "#F87171",
    criticalForeground: "#0A1628",

    gradientStart: "#38BDF8",
    gradientEnd: "#2DD4BF",

    surfaceElevated: "#0F2137",
    surfaceSunken: "#071120",
  },

  radius: 16,
};

export default colors;
