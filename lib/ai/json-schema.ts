import { z } from "zod";

/** JSON Schema for a zod schema with every object closed and every property required. */
export function toStrictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: "draft-2020-12" }) as Record<string, unknown>;
  delete json.$schema;
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    if (obj.type === "object" && obj.properties && typeof obj.properties === "object") {
      obj.additionalProperties = false;
      obj.required = Object.keys(obj.properties as object);
    }
    Object.values(obj).forEach(visit);
  };
  visit(json);
  return json;
}

/** Instruction appended to the system prompt in "prompt" JSON mode (schemas too big for strict mode). */
export function jsonInstruction(schema: z.ZodType): string {
  return (
    "\n\nReply with ONLY one JSON object: no prose, no markdown, no code fences. " +
    "It must validate against this JSON Schema (every property is required; use \"\", [] or false when absent):\n" +
    JSON.stringify(toStrictJsonSchema(schema))
  );
}

/** Pulls the JSON object out of a reply, tolerating stray code fences or text around it. */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new SyntaxError("no JSON object in reply");
  return JSON.parse(text.slice(start, end + 1));
}
