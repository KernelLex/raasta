interface ImportMetaEnv {
  /** Raasta web app origin the extension talks to (default http://localhost:3000). */
  readonly WXT_APP_URL?: string;
  /** "true" turns on Workday support (Phase 6b, best effort). */
  readonly WXT_WORKDAY?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
