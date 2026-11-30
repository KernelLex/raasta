/**
 * Shown the moment a link is clicked, while the page renders on the server. With it, Next.js prefetches this shell
 * for every dynamic page, so navigation answers instantly instead of waiting for the whole render.
 */
export default function Loading() {
  const block = "rounded-card bg-muted motion-safe:animate-pulse";
  return (
    <div className="flex flex-col gap-8" aria-busy="true" aria-label="Loading">
      <div className="flex flex-col gap-2">
        <div className={`h-7 w-56 ${block}`} />
        <div className={`h-4 w-80 max-w-full ${block}`} />
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={`h-24 ${block}`} />
        ))}
      </div>
    </div>
  );
}
