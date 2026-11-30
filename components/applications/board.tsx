"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { CalendarClock, ChevronDown, FileText, GripVertical, MessagesSquare, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { deleteApplication, moveApplication, updateApplication } from "@/app/(app)/applications/actions";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { CLOSED, COLUMNS, STATUSES, STATUS_LABEL, trackerStats, type Status } from "@/lib/applications/statuses";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format/date";

export type BoardCard = {
  id: string;
  status: Status;
  company: string;
  role: string;
  appliedAt: string | null;
  versionId: string | null;
  atsScore: number | null;
  nextActionAt: string | null;
  notes: string;
  jobId: string | null;
  jobUrl: string | null;
};

/** Drop into the column under the pointer; keyboard drags fall back to overlap. */
const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};
const colOf = (s: Status) => (CLOSED.includes(s) ? "closed" : s);
const shortDate = (iso: string | null) => formatDate(iso);

/** Kanban tracker (BUILD.md §12.2). Drag to move; every card also has a status menu for keyboard users. */
export function Board({ initial }: { initial: BoardCard[] }) {
  const [cards, setCards] = useState(initial);
  const [now] = useState(() => Date.now());
  const [, start] = useTransition();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const move = (id: string, to: Status) => {
    setCards((cs) =>
      cs.map((c) =>
        c.id === id
          ? {
              ...c,
              status: to,
              appliedAt: to === "applied" && !c.appliedAt ? new Date().toISOString() : c.appliedAt,
            }
          : c,
      ),
    );
    start(() => moveApplication(id, to));
  };

  const onDragEnd = (e: DragEndEvent) => {
    const card = cards.find((c) => c.id === e.active.id);
    const col = e.over?.id as string | undefined;
    if (!card || !col || colOf(card.status) === col) return;
    move(card.id, col === "closed" ? "rejected" : (col as Status));
  };

  const stats = trackerStats(
    cards.map((c) => ({ status: c.status, applied_at: c.appliedAt })),
    now,
  );

  return (
    <>
      <dl className="flex flex-wrap gap-x-10 gap-y-2">
        <div>
          <dt className="text-meta text-muted-foreground">Applied this week</dt>
          <dd className="text-title font-medium tabular-nums">{stats.appliedThisWeek}</dd>
        </div>
        <div>
          <dt className="text-meta text-muted-foreground">Response rate</dt>
          <dd className="text-title font-medium tabular-nums">{stats.responseRate === null ? "–" : `${stats.responseRate}%`}</dd>
        </div>
        <div>
          <dt className="text-meta text-muted-foreground">Interviews</dt>
          <dd className="text-title font-medium tabular-nums">{stats.interviews}</dd>
        </div>
      </dl>
      <DndContext id="tracker" sensors={sensors} collisionDetection={underPointer} onDragEnd={onDragEnd}>
        <div className="-mx-5 overflow-x-auto px-5 pb-4 md:mx-0 md:px-0">
          {/* Columns share the width (at least 13rem each); the board scrolls sideways only when they cannot fit. */}
          <div className="grid auto-cols-[minmax(13rem,1fr)] grid-flow-col gap-3">
            {COLUMNS.map((col) => (
              <Column key={col.key} id={col.key} label={col.label} cards={cards.filter((c) => colOf(c.status) === col.key)}>
                {cards
                  .filter((c) => colOf(c.status) === col.key)
                  .map((c) => (
                    <Card
                      key={c.id}
                      card={c}
                      now={now}
                      onMove={move}
                      onChange={(patch) => setCards((cs) => cs.map((x) => (x.id === c.id ? { ...x, ...patch } : x)))}
                      onDelete={() => {
                        setCards((cs) => cs.filter((x) => x.id !== c.id));
                        start(() => deleteApplication(c.id));
                      }}
                    />
                  ))}
              </Column>
            ))}
          </div>
        </div>
      </DndContext>
    </>
  );
}

function Column({ id, label, cards, children }: { id: string; label: string; cards: BoardCard[]; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section ref={setNodeRef} aria-label={label} className={cn("flex min-w-0 flex-col gap-2 rounded-card p-2 transition-colors", isOver && "bg-muted")}>
      <h2 className="flex items-baseline justify-between px-1 text-meta font-medium">
        {label} <span className="text-muted-foreground tabular-nums">{cards.length}</span>
      </h2>
      <ul className="flex min-h-24 flex-col gap-2">{children}</ul>
    </section>
  );
}

function Card({ card, now, onMove, onChange, onDelete }: { card: BoardCard; now: number; onMove: (id: string, s: Status) => void; onChange: (p: Partial<BoardCard>) => void; onDelete: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: card.id });
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState(card.notes);
  const [, start] = useTransition();
  const due = card.nextActionAt && new Date(card.nextActionAt).getTime() < now + 86_400_000;

  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform) }} className={cn("group rounded-control border border-border bg-card p-3", isDragging && "z-10 shadow-pop")}>
      <div className="flex items-start gap-1.5">
        <button
          type="button"
          aria-label={`Drag ${card.role} at ${card.company}`}
          className="mt-0.5 cursor-grab text-muted-foreground opacity-100 md:opacity-0 md:group-hover:opacity-100"
          {...listeners}
          {...attributes}
        >
          <GripVertical className="size-4 stroke-[1.5]" />
        </button>
        <div className="min-w-0 flex-1">
          {card.jobId ? (
            <Link href={`/jobs/${card.jobId}`} className="block truncate text-meta font-medium hover:underline">
              {card.role}
            </Link>
          ) : (
            <p className="truncate text-meta font-medium">{card.role}</p>
          )}
          <p className="truncate text-meta text-muted-foreground">
            {card.company}
            {card.appliedAt ? ` · ${shortDate(card.appliedAt)}` : ""}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta">
            {card.versionId ? (
              <Link href={`/tailor/${card.versionId}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                <FileText className="size-3.5 stroke-[1.5]" aria-hidden /> Resume{card.atsScore !== null ? ` · ${card.atsScore}` : ""}
              </Link>
            ) : null}
            {card.jobId && (card.status === "interview" || card.status === "assessment") ? (
              <Link href={`/jobs/${card.jobId}/prep`} className="inline-flex items-center gap-1 text-primary hover:underline">
                <MessagesSquare className="size-3.5 stroke-[1.5]" aria-hidden /> Prep
              </Link>
            ) : null}
            {card.nextActionAt ? (
              <span className={cn("inline-flex items-center gap-1", due ? "text-warning" : "text-muted-foreground")}>
                <CalendarClock className="size-3.5 stroke-[1.5]" aria-hidden /> {shortDate(card.nextActionAt)}
              </span>
            ) : null}
          </div>
        </div>
        <button type="button" aria-label="Details" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="text-muted-foreground hover:text-foreground">
          <ChevronDown className={cn("size-4 stroke-[1.5] transition-transform", open && "rotate-180")} />
        </button>
      </div>
      {open ? (
        <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
          <label className="flex flex-col gap-1 text-meta">
            Status
            <select value={card.status} onChange={(e) => onMove(card.id, e.target.value as Status)} className="h-8 rounded-control border border-input bg-card px-2 text-meta">
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-meta">
            Follow up on
            <Input
              type="date"
              className="h-8 text-meta"
              defaultValue={card.nextActionAt?.slice(0, 10) ?? ""}
              onChange={(e) => {
                const v = e.target.value || null;
                onChange({ nextActionAt: v });
                start(() => updateApplication({ id: card.id, next_action_at: v }));
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-meta">
            Notes
            <Textarea
              className="min-h-16 text-meta"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => {
                onChange({ notes });
                start(() => updateApplication({ id: card.id, notes }));
              }}
            />
          </label>
          <Button variant="destructive" size="sm" className="self-start" onClick={onDelete}>
            <Trash2 /> Remove
          </Button>
        </div>
      ) : null}
    </li>
  );
}
