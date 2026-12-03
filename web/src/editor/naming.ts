// AcroForm field-name helpers. PDF readers link fields that share a name,
// so every non-radio field must get a unique name before export.

/** Keep letters, numbers, `_`, and `-`; collapse everything else to `_`. */
export function sanitizeFieldName(input: string): string {
  const cleaned = input
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "field";
}

/** Return `base`, or `base_2`, `base_3`, ... until it is unused. */
export function uniqueFieldName(base: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  const clean = sanitizeFieldName(base);
  if (!taken.has(clean)) {
    return clean;
  }
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${clean}_${suffix}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}
