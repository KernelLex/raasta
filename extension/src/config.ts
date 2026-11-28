/** Build-time settings (wxt.config.ts). */
export const APP_URL = (import.meta.env.WXT_APP_URL || "http://localhost:3000").replace(/\/$/, "");
export const WORKDAY = import.meta.env.WXT_WORKDAY === "true";
