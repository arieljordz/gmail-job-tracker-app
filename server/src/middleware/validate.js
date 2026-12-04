/**
 * Validates request parts with Zod schemas. Parsed (coerced, stripped) values
 * are exposed as req.valid.{body,query,params}; Express 5's req.query is
 * read-only, so handlers must read from req.valid rather than the raw request.
 * Validation failures throw ZodError, which the error handler maps to 400.
 */
export function validate(schemas) {
  return (req, _res, next) => {
    req.valid = {};
    for (const part of ['params', 'query', 'body']) {
      if (schemas[part]) req.valid[part] = schemas[part].parse(req[part] ?? {});
    }
    next();
  };
}
