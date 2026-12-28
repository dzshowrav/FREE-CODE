export interface McpUiDiagnostic {
  isEnvShebangError: boolean;
  isAuthError: boolean;
  isNeedsAuth: boolean;
  cleanedError: string;
  hint?: string;
}

export function diagnoseMcpUiError(rawError?: string, status?: string): McpUiDiagnostic {
  const raw = String(rawError || "").trim();
  const st = String(status || "").trim().toLowerCase();

  const cleanedError = raw
    .split(/\r?\n/)
    .filter((line) => !/^\s*npm notice\b/i.test(line))
    .join(" ")
    .replace(/\s*npm notice\s+run\s+'[^']*'\s*(?:\.\s*)?/gi, " ")
    .replace(/\s*npm notice\s+run\s+\S+\s+npx\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const isNeedsAuth =
    st === "needs_auth" ||
    /\bneeds_auth\b/i.test(raw) ||
    /oauth.*required|sign\s*in\s*required|authentication\s+required/i.test(raw);

  const isEnvShebangError =
    /exit(?:ed)?\s+with\s+code\s+127\b/i.test(raw) ||
    /bad interpreter/i.test(raw) ||
    /\/usr\/bin\/env/i.test(raw) ||
    /sh:\s*\d+:.*:\s*not found/i.test(raw);

  const isAuthError =
    /\b401\b/.test(raw) ||
    /\b403\b/.test(raw) ||
    /\bunauthorized\b/i.test(raw) ||
    /invalid\s+(?:api[\s_-]?key|token|bearer)/i.test(raw) ||
    /missing\s+(?:api[\s_-]?key|token|auth)/i.test(raw);

  if (isNeedsAuth) {
    return {
      isEnvShebangError: false,
      isAuthError: true,
      isNeedsAuth: true,
      cleanedError: cleanedError || "Sign in required",
      hint: "Sign in required — tap Authenticate to complete OAuth.",
    };
  }

  if (isEnvShebangError) {
    return {
      isEnvShebangError: true,
      isAuthError: false,
      isNeedsAuth: false,
      cleanedError: cleanedError || "MCP server exited with code 127",
      hint: "Android is missing /usr/bin/env for npx binaries — tap Repair to switch to direct Node launch.",
    };
  }

  if (isAuthError) {
    return {
      isEnvShebangError: false,
      isAuthError: true,
      isNeedsAuth: false,
      cleanedError: cleanedError || "Authentication failed",
      hint: "Missing or invalid API key — tap Keys to configure.",
    };
  }

  return {
    isEnvShebangError: false,
    isAuthError: false,
    isNeedsAuth: false,
    cleanedError: cleanedError || raw,
  };
}
