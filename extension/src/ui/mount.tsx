import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

/** Mounts an extension page, following the device's light/dark setting. */
export function mount(node: ReactNode) {
  const dark = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = () => document.documentElement.classList.toggle("dark", dark.matches);
  apply();
  dark.addEventListener("change", apply);
  createRoot(document.getElementById("root")!).render(<StrictMode>{node}</StrictMode>);
}
