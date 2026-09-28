import path from 'path'

/* Allow Unicode letters/numbers (incl. CJK), plus . _ - and space.
   Anything else (including path separators / URL-encoded escapes) gets
   collapsed to a single _. The `u` flag enables Unicode mode. */
const UNSAFE_CHARS = /[^\p{L}\p{N}._\- ]+/gu

const MAX_FILENAME_LEN = 200

/* Reduces an arbitrary client-supplied filename to a safe basename:
     - strips any directory components (path.basename)
     - replaces unsafe runs with a single _
     - rejects '' / '.' / '..'
     - clips to MAX_FILENAME_LEN
   Returns '' when the input cannot be sanitized into a usable name; the
   caller should respond with 400. */
export function sanitizeFilename(raw: string): string {
  const bn = path.basename(raw).replace(UNSAFE_CHARS, '_').trim()
  if (!bn || bn === '.' || bn === '..') return ''
  return bn.slice(0, MAX_FILENAME_LEN)
}

/* Path-traversal guard. Resolves `parts` under `base` and verifies the result
   stays inside `base`. Throws if the resolved path would escape. */
export function safeJoin(base: string, ...parts: string[]): string {
  const target = path.resolve(base, ...parts)
  const root = path.resolve(base)
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error('invalid path')
  }
  return target
}
