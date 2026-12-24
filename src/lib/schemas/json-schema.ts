import { z, type ZodType } from "zod";

type JsonSchemaNode = Record<string, unknown>;

function enforceStrictObjectRules(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(enforceStrictObjectRules);
  }
  if (typeof node !== "object" || node === null) {
    return node;
  }

  const record = { ...(node as JsonSchemaNode) };
  delete record.$schema;

  if (record.properties && typeof record.properties === "object") {
    const props = record.properties as JsonSchemaNode;
    const normalizedProps: JsonSchemaNode = {};
    for (const [key, val] of Object.entries(props)) {
      normalizedProps[key] = enforceStrictObjectRules(val);
    }
    record.properties = normalizedProps;
    record.required = Object.keys(normalizedProps);
    record.additionalProperties = false;
  }

  if (record.items !== undefined) {
    record.items = enforceStrictObjectRules(record.items);
  }

  for (const combiner of ["anyOf", "oneOf", "allOf"] as const) {
    if (Array.isArray(record[combiner])) {
      record[combiner] = (record[combiner] as unknown[]).map(
        enforceStrictObjectRules,
      );
    }
  }

  if (record.$defs && typeof record.$defs === "object") {
    const defs: JsonSchemaNode = {};
    for (const [key, val] of Object.entries(record.$defs as JsonSchemaNode)) {
      defs[key] = enforceStrictObjectRules(val);
    }
    record.$defs = defs;
  }

  return record;
}

export interface StrictJsonSchemaFormat {
  name: string;
  strict: true;
  schema: Record<string, unknown>;
}

/**
 * Convert a Zod v4 schema into an OpenAI / Volcengine Ark strict JSON Schema payload.
 */
export function zodToStrictJsonSchema(
  zodSchema: ZodType,
  name: string,
): StrictJsonSchemaFormat {
  const raw = z.toJSONSchema(zodSchema, { target: "draft-7" });
  const normalized = enforceStrictObjectRules(raw) as Record<string, unknown>;
  return {
    name,
    strict: true,
    schema: normalized,
  };
}
