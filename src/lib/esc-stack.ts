type EscFn = () => void

const stack: EscFn[] = []
let bound = false

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229 || stack.length === 0) return
  e.stopPropagation()
  stack[stack.length - 1]()
}

export function pushEsc(fn: EscFn): () => void {
  stack.push(fn)
  if (!bound && typeof document !== 'undefined') {
    document.addEventListener('keydown', onKey, true)
    bound = true
  }
  return () => {
    const i = stack.lastIndexOf(fn)
    if (i >= 0) stack.splice(i, 1)
  }
}

export function escDepth(): number {
  return stack.length
}
