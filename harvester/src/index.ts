// The harvester runs inside the app as Inngest functions (lib/harvester, inngest/functions/harvester.ts), not as a
// separate server: that keeps it free (DECISIONS.md D-024). This package is kept as the place for an always-on
// version if the free design is ever outgrown. Run one cycle by hand with `pnpm harvest`.
export {};
