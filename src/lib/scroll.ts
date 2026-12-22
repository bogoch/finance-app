// Each history entry remembers how far down it was, so going back can return there.
export function scrollMemory() {
  const saved = new Map<number, number>()
  let next = Date.now() // entries from before a reload never collide with new ones
  let current = 0
  return {
    /**
     * Call on every screen change. `key` is the one stored on the history entry (none on a new one),
     * `leftAt` the scroll position of the screen being left. Returns the entry's key and where to scroll.
     */
    visit(key: number | undefined, leftAt: number, restore: boolean) {
      saved.set(current, leftAt)
      current = key ?? ++next
      return { key: current, y: restore ? (saved.get(current) ?? 0) : 0 }
    },
  }
}
