import { useBoardStore } from '@/stores/boardStore'
import { useToolStore } from '@/stores/toolStore'
import type { DrawingObject, ObjectChange, ObjectPatch, Point } from '@/types'
import { boundsOf, rectsIntersect, type Rect } from './bounds'
import { handlesOf, hitHandle, resizePatch, type HandleId } from './handles'
import { findObjectAt } from './hitTest'

// A shape being moved, or resized when one of its handles was grabbed.
interface Drag {
  id: string
  handle: HandleId | null
  pointerStart: Point
  pointer: Point // where the pointer is now
  // Empty until the first real move. Then: the change held in the board store, which makes
  // its fields ours, and the values those fields had at that moment.
  change: ObjectPatch | null
  start: ObjectPatch
}

// The values the shape has for the fields in the patch.
function fieldsOf(shape: DrawingObject, patch: ObjectPatch): ObjectPatch {
  return Object.fromEntries(
    Object.entries(shape).filter(([key]) => key in patch),
  )
}

const isAtStart = ({ pointer, pointerStart }: Drag) =>
  pointer.x === pointerStart.x && pointer.y === pointerStart.y

// False once the shape was deleted or the board was loaded again during the drag.
const isHeld = ({ id, change }: Drag) =>
  change !== null &&
  !!useBoardStore.getState().unconfirmed[id]?.changes.includes(change)

// A box smaller than this in both directions is a click, not a selection box.
const MIN_BOX = 3

// The select tool. Press on a shape and drag to move it. Press on empty space and drag
// to draw a box that selects every shape it touches. Points are board coordinates.
// The server is not told while dragging: pointerUp returns the final change to send.
export function createSelectTool() {
  let drag: Drag | null = null
  let box: { start: Point; end: Point } | null = null

  function boxRect(): Rect | null {
    if (!box) return null
    return {
      x: Math.min(box.start.x, box.end.x),
      y: Math.min(box.start.y, box.end.y),
      width: Math.abs(box.start.x - box.end.x),
      height: Math.abs(box.start.y - box.end.y),
    }
  }

  // Drops what is going on. A dragged shape goes back to where it would be without the
  // drag, including what other people did to it meanwhile.
  function cancel() {
    if (drag?.change) {
      useBoardStore.getState().settleChange(drag.id, drag.change, false)
    }
    drag = null
    box = null
  }

  function startDrag(id: string, handle: HandleId | null, point: Point) {
    drag = {
      id,
      handle,
      pointerStart: point,
      pointer: point,
      change: null,
      start: {},
    }
  }

  return {
    pointerDown(point: Point) {
      cancel() // a drag whose release never came
      const { objects, order } = useBoardStore.getState()
      const tools = useToolStore.getState()

      // With one shape selected, a press on one of its handles starts a resize.
      const only =
        tools.selectedIds.length === 1
          ? objects[tools.selectedIds[0]]
          : undefined
      const grabbed = only && hitHandle(handlesOf(only), point)
      if (only && grabbed) {
        startDrag(only.id, grabbed.id, point)
        return
      }

      const shape = findObjectAt(
        order.map((id) => objects[id]),
        point,
      )
      tools.select(shape ? [shape.id] : [])
      if (shape) startDrag(shape.id, null, point)
      else box = { start: point, end: point }
    },

    // Always measured from where the drag started, so small errors never build up. Fields
    // the drag does not change may be changed by someone else meanwhile, so those are read
    // from the board each time.
    pointerMove(point: Point) {
      if (box) box.end = point
      if (!drag) return
      drag.pointer = point
      if (!drag.change && isAtStart(drag)) return
      const board = useBoardStore.getState()
      const shape = board.objects[drag.id]
      if (!shape || (drag.change && !isHeld(drag))) {
        drag = null
        return
      }

      const original: DrawingObject = { ...shape, ...drag.start }
      const patch = drag.handle
        ? resizePatch(original, drag.handle, point)
        : {
            x: original.x + point.x - drag.pointerStart.x,
            y: original.y + point.y - drag.pointerStart.y,
          }
      if (!drag.change) {
        drag.change = patch
        drag.start = fieldsOf(shape, patch)
        board.holdChange(drag.id, patch, drag.start)
      }
      board.updateObject(drag.id, patch)
    },

    // The selection box being dragged, for the canvas to draw.
    selectionBox: boxRect,

    // Puts the shape back, e.g. for Escape.
    cancel,

    // Returns the change to send to the server, or undefined if the shape did not move.
    pointerUp(): ObjectChange | undefined {
      const finishedBox = boxRect()
      box = null
      if (finishedBox) {
        if (finishedBox.width >= MIN_BOX || finishedBox.height >= MIN_BOX) {
          const { objects, order } = useBoardStore.getState()
          useToolStore
            .getState()
            .select(
              order.filter((id) =>
                rectsIntersect(boundsOf(objects[id]), finishedBox),
              ),
            )
        }
        return undefined
      }

      const finished = drag
      const board = useBoardStore.getState()
      if (!finished?.change || !isHeld(finished) || isAtStart(finished)) {
        cancel()
        return undefined
      }
      const { id, change } = finished
      const patch = fieldsOf(board.objects[id], change)
      cancel() // shows the values without the drag: the ones to go back to if refused
      const previous = fieldsOf(useBoardStore.getState().objects[id], change)
      board.updateObject(id, patch)
      return { id, patch, previous }
    },
  }
}
