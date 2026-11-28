import { browser } from "wxt/browser";
import type { z } from "zod";
import { apiErrorSchema } from "@/lib/extension/contract";
import { APP_URL } from "./config";

/**
 * Client for /api/extension/* (BUILD.md §12.3). The token lives in chrome.storage.local and is sent as a
 * Bearer header. Every response is validated with the same zod contract the server uses.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function getToken(): Promise<string | null> {
  const { token } = await browser.storage.local.get("token");
  return typeof token === "string" ? token : null;
}

export const setToken = (token: string | null) => (token ? browser.storage.local.set({ token }) : browser.storage.local.remove("token"));

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getToken();
  if (!token) throw new ApiError("Connect the extension first.", 401);
  let res: Response;
  try {
    res = await fetch(`${APP_URL}/api/extension/${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError("Can't reach Raasta. Check your connection.", 0);
  }
  if (!res.ok) {
    const body = apiErrorSchema.safeParse(await res.json().catch(() => null));
    throw new ApiError(body.success ? body.data.error : "Something went wrong. Please try again.", res.status);
  }
  return res;
}

export async function api<T extends z.ZodType>(path: string, schema: T, body?: unknown): Promise<z.infer<T>> {
  const res = await call(path, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success) throw new ApiError("Raasta sent something unexpected. Update the extension.", 500);
  return parsed.data;
}

export async function apiBytes(path: string): Promise<{ bytes: ArrayBuffer; name: string }> {
  const res = await call(path);
  const name = res.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "Resume.pdf";
  return { bytes: await res.arrayBuffer(), name };
}
