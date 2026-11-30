"use client";

import { RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { createClient } from "@/lib/supabase/client";

export type TaskSnapshot = {
  id: string;
  status: string;
  progress: number | null;
  message: string | null;
  result?: unknown;
};

/** How often to re-read the task when Realtime is silent (blocked WebSockets: some networks, VPNs, browser shields). */
const POLL_MS = 3_000;
const finished = (status: string) => status === "done" || status === "failed";

/**
 * Live progress for a `tasks` row via Supabase Realtime (BUILD.md §6), with polling as a fallback so the screen
 * still moves on when Realtime can't connect. Thin bar + plain step line; on failure a one-line reason and Retry (§3A.4).
 */
export function TaskProgress({
  initial,
  onRetry,
  onDone,
}: {
  initial: TaskSnapshot;
  onRetry?: () => void;
  onDone?: (task: TaskSnapshot) => void;
}) {
  const [task, setTask] = useState(initial);
  const doneFired = useRef(false);
  const isFinished = useRef(finished(initial.status));

  useEffect(() => {
    isFinished.current = finished(task.status);
    if (task.status === "done" && !doneFired.current) {
      doneFired.current = true;
      onDone?.(task);
    }
  }, [task, onDone]);

  useEffect(() => {
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;

    const refetch = async () => {
      if (cancelled || isFinished.current) return;
      const { data } = await supabase.from("tasks").select("id, status, progress, message, result").eq("id", initial.id).maybeSingle();
      if (data && !cancelled) setTask(data);
    };

    // Fallback: Realtime needs a WebSocket, which some networks and browser shields block. Polling keeps the
    // screen honest either way; when Realtime works, its events simply arrive first.
    const poll = setInterval(() => void refetch(), POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refetch();
    };
    document.addEventListener("visibilitychange", onVisible);

    void (async () => {
      // Join Realtime as the signed-in user, or RLS hides the row and no events arrive.
      const { data } = await supabase.auth.getSession();
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
      if (cancelled) return;
      channel = supabase
        .channel(`task:${initial.id}`)
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "tasks", filter: `id=eq.${initial.id}` },
          (payload) => setTask(payload.new as TaskSnapshot),
        )
        .subscribe((status) => {
          // Catch anything that changed before the subscription was live.
          if (status === "SUBSCRIBED") void refetch();
        });
    })();

    return () => {
      cancelled = true;
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [initial.id]);

  if (task.status === "failed") {
    return (
      <div className="flex items-center justify-between gap-4" role="status">
        <p className="text-body text-destructive">{task.message ?? "Something went wrong."}</p>
        {onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            <RotateCcw /> Retry
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2" role="status" aria-live="polite">
      <Progress value={task.progress ?? 0} label={task.message ?? "Working"} />
      <p className="text-meta text-muted-foreground">{task.status === "done" ? "Done" : (task.message ?? "Working…")}</p>
    </div>
  );
}
