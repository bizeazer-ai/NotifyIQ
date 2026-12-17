/**
 * Escapes RegExp metacharacters in untrusted user input before constructing a RegExp.
 */
export function escapeRegExp(value: string): string {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
