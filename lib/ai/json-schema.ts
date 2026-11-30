import { jsonrepair } from "jsonrepair";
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

type JsonSchemaNode = {
  type?: string;
  maxItems?: number;
  items?: JsonSchemaNode;
  properties?: Record<string, JsonSchemaNode>;
  anyOf?: JsonSchemaNode[];
};
const schemaCache = new WeakMap<z.ZodType, JsonSchemaNode>();

/**
 * Structured outputs state maxItems to the model but don't enforce it, so a reply can have 18 skills
 * where the schema allows 15. Trim over-long arrays to the schema's limits before zod validation.
 */
export function trimArraysToSchema(value: unknown, schema: z.ZodType): unknown {
  let root = schemaCache.get(schema);
  if (!root) {
    root = z.toJSONSchema(schema, { target: "draft-2020-12" }) as JsonSchemaNode;
    schemaCache.set(schema, root);
  }
  const walk = (v: unknown, s: JsonSchemaNode | undefined): unknown => {
    if (!s) return v;
    if (s.anyOf) {
      const branch = s.anyOf.find((b) => (Array.isArray(v) ? b.type === "array" : v !== null && typeof v === "object" ? b.type === "object" : false));
      return branch ? walk(v, branch) : v;
    }
    if (Array.isArray(v) && s.type === "array") {
      const kept = s.maxItems !== undefined ? v.slice(0, s.maxItems) : v;
      return kept.map((x) => walk(x, s.items));
    }
    if (v !== null && typeof v === "object" && !Array.isArray(v) && s.properties) {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v)) out[k] = walk(val, s.properties[k]);
      return out;
    }
    return v;
  };
  return walk(value, root);
}

/** Pulls the JSON object out of a reply, tolerating stray code fences or text around it. */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new SyntaxError("no JSON object in reply");
  const raw = text.slice(start, end + 1);
  try {
    return JSON.parse(raw);
  } catch {
    // Long replies sometimes carry one small slip (an unescaped quote, a trailing comma). Repairing it is far
    // cheaper than a whole new attempt (a long resume takes ~20 s). runAI still validates the result against the
    // zod schema, and never repairs a reply that was cut off. Throws if it is beyond repair (runAI then retries).
    return JSON.parse(jsonrepair(raw));
  }
}
