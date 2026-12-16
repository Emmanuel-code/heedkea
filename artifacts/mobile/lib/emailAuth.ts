/**
 * Email + password auth helpers (pure, unit-tested).
 *
 * HEEDKEA account sign-in has three doors into the same Supabase account
 * system: email/password, phone OTP, and private/local (no account).
 * Everything here is decision logic only — no network, no storage — so the
 * auth screen can never drift into fake-success states:
 *  - sign-up with email confirmation ON returns a user but NO session:
 *    that is "check your inbox", never "you're signed in".
 *  - sign-up for an already-registered email (confirmation ON) returns a
 *    user with an empty identities array and no error (Supabase
 *    anti-enumeration): that is "already registered", not a new account.
 *  - errors map to honest, specific copy (wrong password vs unconfirmed
 *    vs weak password vs rate limit vs offline).
 */

export const MIN_PASSWORD_LENGTH = 8;

export function normalizeEmail(raw: string): string {
  return (raw ?? "").trim().toLowerCase();
}

/** Pragmatic email shape check; Supabase remains the final authority. */
export function validateEmail(raw: string): string | null {
  const email = normalizeEmail(raw);
  if (!email) return "Enter your email address.";
  if (email.length > 254) return "That email address is too long.";
  // local@domain.tld, no spaces, exactly one @, dot in domain, no
  // leading/trailing dot or hyphen tricks in the domain labels.
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) &&
    !email.startsWith(".") &&
    !email.includes("..") &&
    !email.split("@")[1].startsWith("-") &&
    !email.split("@")[1].startsWith(".");
  if (!ok) return "That email address doesn't look right. Check it and try again.";
  return null;
}

/** Password rule for NEW passwords (sign-up / reset). Sign-in never blocks
 *  on this — an existing password may predate the rule. */
export function validateNewPassword(password: string): string | null {
  if (!password) return "Choose a password.";
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must include at least one letter and one number.";
  }
  return null;
}

export function validatePasswordPair(password: string, confirm: string): string | null {
  const base = validateNewPassword(password);
  if (base) return base;
  if (password !== confirm) return "Passwords don't match. Enter the same password twice.";
  return null;
}

export type EmailAuthErrorCode =
  | "invalid_credentials"
  | "unconfirmed"
  | "weak_password"
  | "already_registered"
  | "rate_limit"
  | "provider_disabled"
  | "network"
  | "expired_link"
  | "unknown";

export interface MappedEmailAuthError {
  code: EmailAuthErrorCode;
  message: string;
}

/**
 * Map a Supabase Auth error (or a thrown fetch error) to honest copy.
 * `context` only tweaks wording where the same server error means
 * different things to the user.
 */
export function mapEmailAuthError(
  error: { message?: string; code?: string; status?: number } | null | undefined,
  context: "sign_in" | "sign_up" | "reset" | "resend" | "update_password" = "sign_in"
): MappedEmailAuthError {
  const msg = (error?.message ?? "").toLowerCase();
  const code = (error?.code ?? "").toLowerCase();

  if (
    code === "email_not_confirmed" ||
    msg.includes("email not confirmed") ||
    msg.includes("not confirmed")
  ) {
    return {
      code: "unconfirmed",
      message:
        "Your email isn't confirmed yet. Open the confirmation link we sent to your inbox, then sign in. You can resend it below.",
    };
  }
  if (
    code === "invalid_credentials" ||
    msg.includes("invalid login credentials") ||
    msg.includes("invalid credentials")
  ) {
    return {
      code: "invalid_credentials",
      message:
        "Wrong email or password. Check both and try again — or use “Forgot password?” if you can't remember it.",
    };
  }
  if (
    code === "weak_password" ||
    msg.includes("password should be") ||
    msg.includes("password is too weak") ||
    msg.includes("weak password")
  ) {
    return {
      code: "weak_password",
      message: `That password is too weak. Use at least ${MIN_PASSWORD_LENGTH} characters with a letter and a number.`,
    };
  }
  if (
    code === "user_already_exists" ||
    code === "email_exists" ||
    msg.includes("already registered") ||
    msg.includes("already exists")
  ) {
    return {
      code: "already_registered",
      message:
        "An account with this email already exists. Sign in instead — or use “Forgot password?” if you can't remember the password.",
    };
  }
  if (
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit" ||
    error?.status === 429 ||
    msg.includes("rate limit") ||
    msg.includes("too many")
  ) {
    return {
      code: "rate_limit",
      message: "Too many attempts. Please wait a few minutes and try again.",
    };
  }
  if (
    code === "email_provider_disabled" ||
    code === "signup_disabled" ||
    msg.includes("signups not allowed") ||
    msg.includes("provider is disabled") ||
    msg.includes("not enabled")
  ) {
    return {
      code: "provider_disabled",
      message:
        "Email sign-in isn't available right now. You can use phone sign-in, or keep HEEDKEA private on this device, and try email again later.",
    };
  }
  if (
    msg.includes("expired") ||
    msg.includes("invalid token") ||
    msg.includes("token has expired") ||
    code === "otp_expired"
  ) {
    return {
      code: "expired_link",
      message:
        context === "update_password"
          ? "That reset link has expired or was already used. Request a new one from “Forgot password?” and open the newest email."
          : "That link has expired or was already used. Request a new one and open the newest email.",
    };
  }
  if (
    msg.includes("network") ||
    msg.includes("fetch") ||
    msg.includes("failed to fetch") ||
    msg.includes("timeout") ||
    msg.includes("offline")
  ) {
    return {
      code: "network",
      message: "No connection. Check your internet and try again — nothing was changed.",
    };
  }
  return {
    code: "unknown",
    message:
      context === "sign_up"
        ? "We couldn't create your account. Check your connection and details, then try again."
        : context === "reset" || context === "resend"
          ? "We couldn't send that email. Check your connection and the address, then try again."
          : "Something went wrong. Check your connection and try again.",
  };
}

export type SignUpOutcome = "session" | "confirm_email" | "already_registered";

/**
 * Decide what a signUp() result actually means.
 *  - session present          -> signed in now (confirmation OFF)
 *  - user, identities = []    -> email already registered (Supabase hides
 *                                this behind a fake success; we don't)
 *  - user, no session         -> confirmation email sent; NOT signed in
 */
export function signUpOutcome(data: {
  session?: unknown | null;
  user?: { identities?: unknown[] | null } | null;
} | null | undefined): SignUpOutcome {
  if (data?.session) return "session";
  const identities = data?.user?.identities;
  if (Array.isArray(identities) && identities.length === 0) return "already_registered";
  return "confirm_email";
}

/**
 * Local-data preservation on first account sign-in.
 *
 * restoreFromCloud() replaces local lists with the cloud copies (empty
 * cloud = empty lists, deliberately, so deletions don't resurrect). For a
 * person who tracked privately on this phone and now creates/signs into
 * their FIRST account here, that would wipe their readings. So when this
 * device has never had a cloud account (no stored cloudUserId) and holds
 * local records, push local data up first, then restore the merged result.
 *
 * When a different account was on this device before (storedCloudUserId
 * set), never push: that data may belong to the previous person.
 */
export function shouldPreserveLocalData(input: {
  storedCloudUserId: string | null | undefined;
  localRecordCount: number;
}): boolean {
  return !input.storedCloudUserId && input.localRecordCount > 0;
}

export interface AuthDeepLink {
  /** Supabase link type: recovery | signup | email | email_change | magiclink | invite */
  type: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  /** PKCE authorization code (?code=), exchanged for a session. */
  code: string | null;
  errorDescription: string | null;
}

/**
 * Parse a Supabase auth redirect deep link, e.g.
 *   heedkea://auth-callback#access_token=…&refresh_token=…&type=recovery
 *   heedkea://auth-callback?code=…           (PKCE)
 *   heedkea://auth-callback#error=access_denied&error_description=…
 *
 * SECURITY (audit P0): ONLY the exact app scheme + callback host/path is
 * accepted — `heedkea://auth-callback` with an optional trailing slash.
 * Any other URL (https://…, another app's scheme, heedkea://other-path,
 * userinfo/port tricks, a path merely CONTAINING "auth-callback") returns
 * null, so a crafted link can never inject attacker tokens/a PKCE code
 * into the session. Note: Expo Go dev redirects (exp://…/--/auth-callback)
 * are deliberately rejected too; auth email links must use the production
 * scheme (Supabase redirect allow-list should contain only
 * heedkea://auth-callback).
 */
const AUTH_CALLBACK_RE = /^heedkea:\/\/auth-callback\/?(?:[?#].*)?$/i;
const AUTH_LINK_TYPES = new Set([
  "recovery", "signup", "email", "email_change", "magiclink", "invite",
]);

export function parseAuthDeepLink(url: string | null | undefined): AuthDeepLink | null {
  if (!url || typeof url !== "string") return null;
  if (url.length > 4096 || !AUTH_CALLBACK_RE.test(url.trim())) return null;
  const trimmed = url.trim();
  const hashIndex = trimmed.indexOf("#");
  const queryIndex = trimmed.indexOf("?");
  const params = new URLSearchParams();
  const collect = (s: string) => {
    for (const [k, v] of new URLSearchParams(s)) params.set(k, v);
  };
  if (queryIndex >= 0) collect(trimmed.slice(queryIndex + 1, hashIndex > queryIndex ? hashIndex : undefined));
  if (hashIndex >= 0) collect(trimmed.slice(hashIndex + 1));

  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  const code = params.get("code");
  const errorDescription =
    params.get("error_description") || params.get("error") || null;
  const type = params.get("type");

  if (type && !AUTH_LINK_TYPES.has(type)) return null;
  if (!accessToken && !code && !errorDescription) return null;
  // A session payload must be complete: access+refresh together, and never
  // mixed with a PKCE code (ambiguous payload = crafted link).
  if (accessToken && (!refreshToken || code)) return null;
  if (refreshToken && !accessToken) return null;

  return { type, accessToken, refreshToken, code, errorDescription };
}

export function isRecoveryLink(link: AuthDeepLink | null): boolean {
  return !!link && link.type === "recovery";
}
