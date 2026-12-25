import { create } from 'zustand'
import type { DrawingObject, ObjectPatch } from '@/types'

// Our own changes to one shape that the server has not confirmed: the drag going on now
// and the updates waiting for a reply, oldest first. Their fields stay as ours on screen,
// and `server` remembers the newest values the server has for those fields.
interface Unconfirmed {
  changes: ObjectPatch[]
  server: ObjectPatch
}

interface BoardState {
  objects: Record<string, DrawingObject>
  unconfirmed: Record<string, Unconfirmed>
  order: string[] // z-order, bottom to top
  addObject: (object: DrawingObject) => void
  updateObject: (id: string, patch: ObjectPatch) => void
  applyUpdate: (id: string, patch: ObjectPatch, version: number) => void
  holdChange: (id: string, change: ObjectPatch, previous: ObjectPatch) => void
  settleChange: (id: string, change: ObjectPatch, accepted: boolean) => void
  deleteObject: (id: string) => void
  setObjects: (list: DrawingObject[]) => void
}

const owns = (changes: ObjectPatch[], key: string) =>
  changes.some((change) => key in change)

// The fields of the patch whose name passes the test.
function pick(patch: ObjectPatch, test: (key: string) => boolean): ObjectPatch {
  return Object.fromEntries(Object.entries(patch).filter(([key]) => test(key)))
}

function without<T>(record: Record<string, T>, id: string): Record<string, T> {
  const rest = { ...record }
  delete rest[id]
  return rest
}

export const useBoardStore = create<BoardState>()((set) => ({
  objects: {},
  unconfirmed: {},
  order: [],

  // A new shape goes on top. An id already on the board keeps its place in the order.
  addObject: (object) =>
    set((state) => ({
      objects: { ...state.objects, [object.id]: object },
      order: state.objects[object.id]
        ? state.order
        : [...state.order, object.id],
    })),

  // Changes only the given fields. The place in `order` and the version stay as they are.
  updateObject: (id, patch) =>
    set((state) => {
      const object = state.objects[id]
      if (!object) return state
      return { objects: { ...state.objects, [id]: { ...object, ...patch } } }
    }),

  // For a change that came from the server. Applied only if its version is newer than
  // ours, so a repeated or late message changes nothing. Fields we are changing ourselves
  // stay as ours on screen; the server's values for them are only remembered.
  applyUpdate: (id, patch, version) =>
    set((state) => {
      const object = state.objects[id]
      if (!object || version <= object.version) return state
      const own = state.unconfirmed[id]
      if (!own) {
        return {
          objects: { ...state.objects, [id]: { ...object, ...patch, version } },
        }
      }
      const theirs = pick(patch, (key) => !owns(own.changes, key))
      const hidden = pick(patch, (key) => owns(own.changes, key))
      return {
        objects: { ...state.objects, [id]: { ...object, ...theirs, version } },
        unconfirmed: {
          ...state.unconfirmed,
          [id]: { ...own, server: { ...own.server, ...hidden } },
        },
      }
    }),

  // From now on the fields of this change are ours. `previous` has their values from
  // before it. The same `change` object must be given to settleChange later.
  holdChange: (id, change, previous) =>
    set((state) => {
      if (!state.objects[id]) return state
      const own = state.unconfirmed[id]
      return {
        unconfirmed: {
          ...state.unconfirmed,
          [id]: {
            changes: [...(own?.changes ?? []), change],
            // an older change to the same field already knows the server's value
            server: { ...previous, ...own?.server },
          },
        },
      }
    }),

  // The change is over. Accepted: the server has our values now. Refused or cancelled:
  // its fields go back to our change before it, or else to the server's newest values.
  // A field that a later change also has stays as it is on screen.
  settleChange: (id, change, accepted) =>
    set((state) => {
      const object = state.objects[id]
      const own = state.unconfirmed[id]
      const index = own?.changes.indexOf(change) ?? -1
      if (!object || index === -1) return state
      const earlier = own.changes.slice(0, index)
      const later = own.changes.slice(index + 1)
      const changes = [...earlier, ...later]
      const server = accepted ? { ...own.server, ...change } : own.server
      const below: ObjectPatch = Object.assign({}, server, ...earlier)
      const back = accepted
        ? {}
        : pick(below, (key) => key in change && !owns(later, key))
      return {
        objects: { ...state.objects, [id]: { ...object, ...back } },
        unconfirmed: changes.length
          ? {
              ...state.unconfirmed,
              [id]: {
                changes,
                server: pick(server, (key) => owns(changes, key)),
              },
            }
          : without(state.unconfirmed, id),
      }
    }),

  deleteObject: (id) =>
    set((state) => {
      if (!state.objects[id]) return state
      return {
        objects: without(state.objects, id),
        unconfirmed: without(state.unconfirmed, id),
        order: state.order.filter((x) => x !== id),
      }
    }),

  // Replaces everything with the server's list (in drawing order), e.g. after joining.
  // The list already shows the server's answer to our changes, so stop waiting for them.
  setObjects: (list) =>
    set({
      objects: Object.fromEntries(list.map((object) => [object.id, object])),
      unconfirmed: {},
      order: list.map((object) => object.id),
    }),
}))
