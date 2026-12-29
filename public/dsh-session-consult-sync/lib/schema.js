/**
 * Tool parameter schemas: the one place that decides what a tool sends.
 *
 * A tool's `parameters` is not an internal authoring shape — it is shipped to
 * the model provider verbatim as the function's JSON Schema. DSH's authoring
 * convenience (`{ required: true }` per property, an implicit object root) is
 * only sugar, and the raw registration path does not compile it.
 *
 * That asymmetry is exactly how 2026-11-30 broke every native-tool session:
 * `handoff_start` declared a property literally named `title`, the bare
 * properties map reached the provider as a schema document, `title` was read as
 * the JSON Schema annotation keyword (which must be a string), and the provider
 * answered 400 for the whole request:
 *
 *   Invalid schema for function 'handoff_start': at '/title':
 *   {"type":"string","required":true,...} is not of type "string"
 *
 * Nothing failed locally because the harness validates a tool's *output* schema
 * at registration but not its *parameters*; unknown schema keys are ignored as
 * annotations, so the shape stayed harmless until a property name collided.
 * One bad function definition invalidates the entire tools array, so a plugin
 * edit became an outage for every session that had the tool list.
 *
 * The compiler below emits a real object root (collisions disappear, because
 * `properties.title` is just a property) and validates the result, so a bad
 * schema fails loudly at plugin load instead of silently at request time.
 */

const TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object', 'null'])

/** Thrown at plugin load when a tool parameter schema is not wire-valid. */
export class ToolSchemaError extends Error {
  constructor(label, violations) {
    super(`tool "${label}" parameter schema is invalid: ${violations.join('; ')}`)
    this.name = 'ToolSchemaError'
    this.violations = violations
  }
}

const isPlainRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

const scalarMatchesType = (value, type) => {
  if (type === 'string') return typeof value === 'string'
  if (type === 'number' || type === 'integer') return typeof value === 'number'
  if (type === 'boolean') return typeof value === 'boolean'
  if (type === 'null') return value === null
  return true
}

function inspectProperty(path, spec, violations) {
  if (!isPlainRecord(spec)) {
    violations.push(`${path}: property schema must be an object`)
    return
  }
  if (typeof spec.required === 'boolean') {
    violations.push(`${path}: "required" belongs to the property map, not to a compiled schema (nested "required: true" is meaningless)`)
  }
  if (typeof spec.type !== 'string' || !TYPES.has(spec.type)) {
    violations.push(`${path}: type must be one of ${[...TYPES].join('/')} (got ${JSON.stringify(spec.type)})`)
    return
  }
  if (spec.enum !== undefined) {
    if (!Array.isArray(spec.enum) || spec.enum.length === 0) {
      violations.push(`${path}.enum: must be a non-empty array`)
    } else {
      for (const value of spec.enum) {
        if (!scalarMatchesType(value, spec.type)) {
          violations.push(`${path}.enum: value ${JSON.stringify(value)} does not match type "${spec.type}"`)
        }
      }
    }
  }
  if (spec.items !== undefined) {
    if (spec.type !== 'array') {
      violations.push(`${path}.items: only allowed on type "array"`)
    } else {
      inspectProperty(`${path}.items`, spec.items, violations)
    }
  }
  if (spec.type === 'object' && spec.properties !== undefined && !isPlainRecord(spec.properties)) {
    violations.push(`${path}.properties: must be an object`)
  }
}

/**
 * Assert one tool parameter schema is a wire-valid JSON Schema document.
 * Throws {@link ToolSchemaError} listing every violation, not just the first.
 */
export function validateToolParameters(label, schema) {
  const violations = []
  if (!isPlainRecord(schema)) {
    violations.push('parameters must be an object')
  } else {
    if (schema.type !== 'object') {
      violations.push(
        `root type must be "object" (got ${JSON.stringify(schema.type)}); a bare properties map is rejected by providers whenever a property name collides with a schema keyword such as "title"`,
      )
    }
    const properties = schema.properties
    if (!isPlainRecord(properties)) {
      violations.push('properties must be an object')
    } else {
      for (const [name, spec] of Object.entries(properties)) inspectProperty(name, spec, violations)
    }
    if (schema.required !== undefined) {
      if (!Array.isArray(schema.required)) {
        violations.push('required must be an array of property names')
      } else if (isPlainRecord(properties)) {
        for (const name of schema.required) {
          if (!(name in properties)) violations.push(`required lists "${name}", which is not a declared property`)
        }
      }
    }
  }
  if (violations.length > 0) throw new ToolSchemaError(label, violations)
  return schema
}

/**
 * Compile the author-facing property map into a JSON Schema document.
 *
 * Authors keep writing `{ question: { type: 'string', required: true, ... } }`;
 * the flag is hoisted into the object-level `required` array and removed from
 * the property, so the wire format can never carry a schema-keyword collision.
 * An already-compiled document passes through untouched.
 */
export function objectSchema(parameters, label = 'tool') {
  if (parameters === undefined || parameters === null) return validateToolParameters(label, { type: 'object', properties: {} })
  if (!isPlainRecord(parameters)) throw new ToolSchemaError(label, ['parameters must be an object'])

  // Already a document: let it through so a hand-written JSON Schema stays valid.
  if (parameters.type === 'object' && isPlainRecord(parameters.properties)) {
    return validateToolParameters(label, parameters)
  }

  const properties = {}
  const required = []
  for (const [name, spec] of Object.entries(parameters)) {
    if (!isPlainRecord(spec)) throw new ToolSchemaError(label, [`${name}: property schema must be an object`])
    const { required: isRequired, ...schema } = spec
    properties[name] = schema
    if (isRequired === true) required.push(name)
  }

  return validateToolParameters(label, {
    type: 'object',
    properties,
    ...(required.length === 0 ? {} : { required }),
  })
}
