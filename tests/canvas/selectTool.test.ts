import { beforeEach, describe, expect, it } from 'vitest'
import { createSelectTool } from '@/canvas/selectTool'
import { useBoardStore } from '@/stores/boardStore'
import { useToolStore } from '@/stores/toolStore'

const initialBoard = useBoardStore.getState()
const initialTool = useToolStore.getState()

const board = () => useBoardStore.getState()
const tools = () => useToolStore.getState()

describe('select tool', () => {
  beforeEach(() => {
    useBoardStore.setState(initialBoard, true)
    useToolStore.setState(initialTool, true)
    board().addObject({
      id: 'r1',
      type: 'rect',
      authorId: 'u1',
      version: 1,
      x: 100,
      y: 50,
      width: 200,
      height: 80,
      stroke: '#000000',
      strokeWidth: 2,
    })
  })

  it('selects the shape under the press', () => {
    const tool = createSelectTool()

    tool.pointerDown({ x: 150, y: 90 })

    expect(tools().selectedIds).toEqual(['r1'])
  })

  it('selects nothing when the press is on empty space', () => {
    const tool = createSelectTool()

    tool.pointerDown({ x: 5, y: 5 })

    expect(tools().selectedIds).toEqual([])
  })

  it('moves the shape with the pointer and returns the final change on release', () => {
    const tool = createSelectTool()
    tool.pointerDown({ x: 150, y: 90 })

    tool.pointerMove({ x: 180, y: 110 })
    const change = tool.pointerUp()

    expect(board().objects.r1).toMatchObject({ x: 130, y: 70 })
    expect(change).toEqual({
      id: 'r1',
      patch: { x: 130, y: 70 },
      previous: { x: 100, y: 50 },
    })
  })

  it('returns nothing for a click that does not move the shape', () => {
    const tool = createSelectTool()
    tool.pointerDown({ x: 150, y: 90 })

    expect(tool.pointerUp()).toBeUndefined()
  })

  it('cancel puts the shape back and stops the drag', () => {
    const tool = createSelectTool()
    tool.pointerDown({ x: 150, y: 90 })
    tool.pointerMove({ x: 400, y: 300 })

    tool.cancel()

    expect(board().objects.r1).toMatchObject({ x: 100, y: 50 })
    expect(tool.pointerUp()).toBeUndefined()
  })

  describe('when someone else changes the shape meanwhile', () => {
    const addArrow = () =>
      board().addObject({
        id: 'a1',
        type: 'arrow',
        authorId: 'u1',
        version: 1,
        x: 500,
        y: 500,
        dx: 100,
        dy: 0,
        stroke: '#000000',
        strokeWidth: 2,
      })

    it('a press without moving takes their move and sends nothing', () => {
      const tool = createSelectTool()
      tool.pointerDown({ x: 150, y: 90 })

      board().applyUpdate('r1', { x: 700, y: 600 }, 2)

      expect(tool.pointerUp()).toBeUndefined()
      expect(board().objects.r1).toMatchObject({ x: 700, y: 600, version: 2 })
    })

    it('a move keeps our place and shows their other changes at once', () => {
      const tool = createSelectTool()
      tool.pointerDown({ x: 150, y: 90 })
      tool.pointerMove({ x: 160, y: 90 })

      board().applyUpdate('r1', { x: 0, y: 0, width: 500, height: 300 }, 2)

      expect(board().objects.r1).toMatchObject({
        x: 110,
        y: 50,
        width: 500,
        height: 300,
        version: 2,
      })
      tool.pointerMove({ x: 170, y: 95 })
      expect(tool.pointerUp()).toEqual({
        id: 'r1',
        patch: { x: 120, y: 55 },
        previous: { x: 0, y: 0 },
      })
    })

    it('cancel shows their place, not the one from before the drag', () => {
      const tool = createSelectTool()
      tool.pointerDown({ x: 150, y: 90 })
      tool.pointerMove({ x: 400, y: 300 })
      board().applyUpdate('r1', { x: 700, y: 600 }, 2)

      tool.cancel()

      expect(board().objects.r1).toMatchObject({ x: 700, y: 600 })
    })

    it('dragging out and back to the start sends nothing and shows their place', () => {
      const tool = createSelectTool()
      tool.pointerDown({ x: 150, y: 90 })
      tool.pointerMove({ x: 400, y: 300 })
      board().applyUpdate('r1', { x: 700, y: 600 }, 2)
      tool.pointerMove({ x: 150, y: 90 })

      expect(tool.pointerUp()).toBeUndefined()
      expect(board().objects.r1).toMatchObject({ x: 700, y: 600 })
    })

    it('a resize keeps our box and remembers theirs', () => {
      const tool = createSelectTool()
      tools().select(['r1'])
      tool.pointerDown({ x: 300, y: 130 })
      tool.pointerMove({ x: 400, y: 200 })
      board().applyUpdate('r1', { x: 700, y: 600 }, 2)
      tool.pointerMove({ x: 410, y: 210 })

      expect(tool.pointerUp()).toEqual({
        id: 'r1',
        patch: { x: 100, y: 50, width: 310, height: 160 },
        previous: { x: 700, y: 600, width: 200, height: 80 },
      })
      expect(board().objects.r1).toMatchObject({ x: 100, y: 50, width: 310 })
    })

    it('an arrow moved by them still ends at the pointer when we drag its end', () => {
      addArrow()
      tools().select(['a1'])
      const tool = createSelectTool()
      tool.pointerDown({ x: 600, y: 500 })
      tool.pointerMove({ x: 650, y: 500 })
      board().applyUpdate('a1', { x: 400, y: 450 }, 2)
      tool.pointerMove({ x: 660, y: 510 })

      expect(tool.pointerUp()?.patch).toEqual({ dx: 260, dy: 60 })
      expect(board().objects.a1).toMatchObject({ x: 400, y: 450 })
    })

    it('a deleted shape ends the drag', () => {
      const tool = createSelectTool()
      tools().select(['r1'])
      tool.pointerDown({ x: 300, y: 130 })
      tool.pointerMove({ x: 400, y: 200 })

      board().deleteObject('r1')
      tool.pointerMove({ x: 410, y: 210 })

      expect(tool.pointerUp()).toBeUndefined()
      expect(board().objects).toEqual({})
    })

    it('loading the board again ends the drag and keeps the loaded values', () => {
      const tool = createSelectTool()
      tool.pointerDown({ x: 150, y: 90 })
      tool.pointerMove({ x: 400, y: 300 })

      board().setObjects([{ ...board().objects.r1, x: 700, y: 600 }])
      tool.pointerMove({ x: 410, y: 310 })

      expect(tool.pointerUp()).toBeUndefined()
      expect(board().objects.r1).toMatchObject({ x: 700, y: 600 })
    })
  })

  it('a new press drops a drag that never got its release', () => {
    const tool = createSelectTool()
    tool.pointerDown({ x: 150, y: 90 })
    tool.pointerMove({ x: 400, y: 300 })

    tool.pointerDown({ x: 5, y: 5 })

    expect(board().objects.r1).toMatchObject({ x: 100, y: 50 })
    expect(board().unconfirmed).toEqual({})
  })

  describe('selection box', () => {
    const addRect = (id: string, x: number, y: number) =>
      board().addObject({
        id,
        type: 'rect',
        authorId: 'u1',
        version: 1,
        x,
        y,
        width: 50,
        height: 50,
        stroke: '#000000',
        strokeWidth: 2,
      })
    const dragBox = (
      from: { x: number; y: number },
      to: { x: number; y: number },
    ) => {
      const tool = createSelectTool()
      tool.pointerDown(from)
      tool.pointerMove(to)
      return tool
    }

    it('selects every shape the box touches, in drawing order', () => {
      addRect('r2', 400, 400)
      addRect('r3', 900, 900)

      dragBox({ x: 0, y: 0 }, { x: 450, y: 450 }).pointerUp()

      expect(tools().selectedIds).toEqual(['r1', 'r2'])
    })

    it('selects a shape that is only partly inside the box', () => {
      dragBox({ x: 250, y: 100 }, { x: 600, y: 300 }).pointerUp()

      expect(tools().selectedIds).toEqual(['r1']) // r1 ends at x 300
    })

    it('selects nothing for a box over empty space', () => {
      dragBox({ x: 800, y: 800 }, { x: 900, y: 900 }).pointerUp()

      expect(tools().selectedIds).toEqual([])
    })

    it('works when the box is dragged up and to the left', () => {
      dragBox({ x: 450, y: 450 }, { x: 0, y: 0 }).pointerUp()

      expect(tools().selectedIds).toEqual(['r1'])
    })

    it('a click on empty space clears the selection', () => {
      tools().select(['r1'])

      const tool = createSelectTool()
      tool.pointerDown({ x: 800, y: 800 })
      tool.pointerUp()

      expect(tools().selectedIds).toEqual([])
    })

    it('shows the box while dragging and not after the release', () => {
      const tool = dragBox({ x: 300, y: 200 }, { x: 100, y: 50 })

      expect(tool.selectionBox()).toEqual({
        x: 100,
        y: 50,
        width: 200,
        height: 150,
      })

      tool.pointerUp()
      expect(tool.selectionBox()).toBeNull()
    })

    it('cancel drops the box without selecting anything', () => {
      const tool = dragBox({ x: 0, y: 0 }, { x: 450, y: 450 })

      tool.cancel()
      tool.pointerUp()

      expect(tool.selectionBox()).toBeNull()
      expect(tools().selectedIds).toEqual([])
    })

    it('does not report a move for a selection box', () => {
      expect(dragBox({ x: 0, y: 0 }, { x: 450, y: 450 }).pointerUp()).toBe(
        undefined,
      )
    })
  })

  describe('resizing', () => {
    it('drags a corner handle of the one selected shape and returns the change', () => {
      const tool = createSelectTool()
      tools().select(['r1'])

      tool.pointerDown({ x: 300, y: 130 }) // the bottom right handle of r1
      tool.pointerMove({ x: 400, y: 200 })
      const change = tool.pointerUp()

      expect(board().objects.r1).toMatchObject({ width: 300, height: 150 })
      expect(change).toEqual({
        id: 'r1',
        patch: { x: 100, y: 50, width: 300, height: 150 },
        previous: { x: 100, y: 50, width: 200, height: 80 },
      })
      expect(tools().selectedIds).toEqual(['r1'])
    })

    it('does not move the shape while a handle is dragged', () => {
      const tool = createSelectTool()
      tools().select(['r1'])

      tool.pointerDown({ x: 300, y: 130 })
      tool.pointerMove({ x: 500, y: 400 })

      expect(board().objects.r1).toMatchObject({ x: 100, y: 50 })
    })

    it('returns nothing when the handle is pressed and released without moving', () => {
      const tool = createSelectTool()
      tools().select(['r1'])

      tool.pointerDown({ x: 300, y: 130 })

      expect(tool.pointerUp()).toBeUndefined()
    })

    it('puts the shape back on cancel', () => {
      const tool = createSelectTool()
      tools().select(['r1'])
      tool.pointerDown({ x: 300, y: 130 })
      tool.pointerMove({ x: 400, y: 200 })

      tool.cancel()

      expect(board().objects.r1).toMatchObject({ width: 200, height: 80 })
      expect(tool.pointerUp()).toBeUndefined()
    })

    it('only uses handles when exactly one shape is selected', () => {
      board().addObject({
        id: 'r2',
        type: 'rect',
        authorId: 'u1',
        version: 1,
        x: 600,
        y: 600,
        width: 50,
        height: 50,
        stroke: '#000000',
        strokeWidth: 2,
      })
      const tool = createSelectTool()
      tools().select(['r1', 'r2'])

      // (300, 130) is r1's corner: with two selected it is an ordinary press on r1
      tool.pointerDown({ x: 300, y: 130 })
      tool.pointerMove({ x: 400, y: 200 })

      expect(board().objects.r1).toMatchObject({ x: 200, y: 120, width: 200 })
    })
  })
})
