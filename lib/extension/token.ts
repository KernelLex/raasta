import { createHash, randomBytes } from "node:crypto";
import { EXTENSION_TOKEN_PREFIX } from "./contract";

/** Extension tokens (BUILD.md §12.3): shown once, only the SHA-256 hash is stored. */
export function generateExtensionToken() {
  const token = `${EXTENSION_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashExtensionToken(token) };
}

export const hashExtensionToken = (token: string) => createHash("sha256").update(token).digest("hex");
