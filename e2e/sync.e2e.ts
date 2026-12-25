import type { Page } from '@playwright/test'
import {
  around,
  chooseTool,
  createBoard,
  drag,
  drawRectangle,
  expect,
  ink,
  joinBoard,
  test,
} from './helpers'

const FROM = { x: 100, y: 100 }
const TO = { x: 300, y: 200 }
const WHOLE = { x: 80, y: 80, width: 260, height: 140 }

// Ana makes a board and Ben joins it, each in a window of their own.
async function twoPeople(person: (name: string) => Promise<Page>) {
  const ana = await person('Ana Park')
  const boardId = await createBoard(ana)
  const ben = await person('Ben Okoye')
  await joinBoard(ben, boardId)
  return { ana, ben }
}

test.describe('two people on one board', () => {
  test('a shape one person draws appears for the other', async ({ person }) => {
    const { ana, ben } = await twoPeople(person)
    expect(await ink(ben, WHOLE)).toBe(0)

    await drawRectangle(ana, FROM, TO)

    await expect.poll(() => ink(ben, WHOLE)).toBeGreaterThan(0)
  })

  test('a shape that is already there shows for someone who joins later', async ({
    person,
  }) => {
    const ana = await person('Ana Park')
    const boardId = await createBoard(ana)
    await drawRectangle(ana, FROM, TO)
    const ben = await person('Ben Okoye')

    await joinBoard(ben, boardId)

    await expect.poll(() => ink(ben, WHOLE)).toBeGreaterThan(0)
  })

  test('moving a shape moves it for the other person too', async ({
    person,
  }) => {
    const { ana, ben } = await twoPeople(person)
    await drawRectangle(ana, FROM, TO)
    await expect.poll(() => ink(ben, WHOLE)).toBeGreaterThan(0)
    await chooseTool(ana, 'Select')

    await drag(ana, { x: 200, y: 150 }, { x: 500, y: 350 })

    await expect.poll(() => ink(ben, around(FROM))).toBe(0)
    await expect
      .poll(() => ink(ben, around({ x: 400, y: 300 })))
      .toBeGreaterThan(0)
  })

  test('resizing a shape resizes it for the other person too', async ({
    person,
  }) => {
    const { ana, ben } = await twoPeople(person)
    await drawRectangle(ana, FROM, TO)
    await chooseTool(ana, 'Select')
    await ana.mouse.click(200, 150)
    const newRightEdge = { x: 400, y: 150, width: 6, height: 20 }
    expect(await ink(ben, newRightEdge)).toBe(0)

    await drag(ana, TO, { x: 400, y: 260 })

    await expect.poll(() => ink(ben, newRightEdge)).toBeGreaterThan(0)
  })

  test('deleting a shape removes it for the other person too', async ({
    person,
  }) => {
    const { ana, ben } = await twoPeople(person)
    await drawRectangle(ana, FROM, TO)
    await expect.poll(() => ink(ben, WHOLE)).toBeGreaterThan(0)
    await chooseTool(ana, 'Select')
    await ana.mouse.click(200, 150)

    await ana.keyboard.press('Delete')

    await expect.poll(() => ink(ben, WHOLE)).toBe(0)
  })

  test('both can draw at the same time and each sees both shapes', async ({
    person,
  }) => {
    const { ana, ben } = await twoPeople(person)
    const left = { x: 100, y: 100, width: 80, height: 60 }
    const right = { x: 500, y: 100, width: 80, height: 60 }

    await Promise.all([
      drawRectangle(ana, { x: 100, y: 100 }, { x: 180, y: 160 }),
      drawRectangle(ben, { x: 500, y: 100 }, { x: 580, y: 160 }),
    ])

    for (const page of [ana, ben]) {
      await expect
        .poll(() => ink(page, { ...left, x: 90, width: 100 }))
        .toBeGreaterThan(0)
      await expect
        .poll(() => ink(page, { ...right, x: 490, width: 100 }))
        .toBeGreaterThan(0)
    }
  })

  test('new words show for someone who is dragging that text', async ({
    person,
  }) => {
    const { ana, ben } = await twoPeople(person)
    await chooseTool(ana, 'Text')
    await ana.mouse.click(100, 100)
    await ana.getByRole('textbox').fill('Hi')
    await ana.keyboard.press('Enter')
    await expect.poll(() => ink(ben, WHOLE)).toBeGreaterThan(0)
    await chooseTool(ana, 'Select')
    await chooseTool(ben, 'Select')

    // Ana holds the text, 300 pixels lower, while Ben changes its words.
    await ana.mouse.move(110, 110)
    await ana.mouse.down()
    await ana.mouse.move(110, 410, { steps: 5 })
    await ben.mouse.dblclick(110, 110)
    await ben.getByRole('textbox').fill('Many more words than before')
    await ben.keyboard.press('Enter')

    // Where only the new, longer words reach.
    const longer = { x: 250, y: 395, width: 100, height: 40 }
    await expect.poll(() => ink(ana, longer)).toBeGreaterThan(0)
    await ana.mouse.up()
    await expect.poll(() => ink(ben, longer)).toBeGreaterThan(0)
    expect(await ink(ana, longer)).toBeGreaterThan(0)
  })

  test('a shape moved by one person moves for someone who only presses on it', async ({
    person,
  }) => {
    const { ana, ben } = await twoPeople(person)
    await drawRectangle(ana, FROM, TO)
    await expect.poll(() => ink(ben, WHOLE)).toBeGreaterThan(0)
    await chooseTool(ana, 'Select')
    await chooseTool(ben, 'Select')

    await ana.mouse.move(200, 150)
    await ana.mouse.down()
    await drag(ben, { x: 200, y: 150 }, { x: 500, y: 350 })
    await expect
      .poll(() => ink(ana, around({ x: 400, y: 300 })))
      .toBeGreaterThan(0)
    await ana.mouse.up()

    // Drawing something else proves Ana's page is past the release.
    await drawRectangle(ana, { x: 100, y: 400 }, { x: 200, y: 450 })
    await expect
      .poll(() => ink(ben, around({ x: 100, y: 400 })))
      .toBeGreaterThan(0)
    for (const page of [ana, ben]) {
      expect(await ink(page, around(FROM))).toBe(0)
      expect(await ink(page, around({ x: 400, y: 300 }))).toBeGreaterThan(0)
    }
  })

  test('one person can move a shape while the other resizes it', async ({
    person,
  }) => {
    const { ana, ben } = await twoPeople(person)
    await drawRectangle(ana, FROM, TO)
    await expect.poll(() => ink(ben, WHOLE)).toBeGreaterThan(0)
    await chooseTool(ana, 'Select')
    await chooseTool(ben, 'Select')
    await ben.mouse.click(200, 150)

    // Ana holds the shape 200 pixels lower while Ben makes it 100 wider and 60 higher.
    await ana.mouse.move(200, 150)
    await ana.mouse.down()
    await ana.mouse.move(200, 350, { steps: 5 })
    await drag(ben, TO, { x: 400, y: 260 })
    const newCorner = around({ x: 400, y: 460 })
    await expect.poll(() => ink(ana, newCorner)).toBeGreaterThan(0)
    await ana.mouse.up()

    await expect.poll(() => ink(ben, newCorner)).toBeGreaterThan(0)
    for (const page of [ana, ben]) {
      expect(await ink(page, newCorner)).toBeGreaterThan(0)
      expect(await ink(page, around(FROM))).toBe(0)
    }
  })

  test("one person's mouse shows up as a name label for the other", async ({
    person,
  }) => {
    const { ana, ben } = await twoPeople(person)

    await ana.mouse.move(300, 300)
    await ana.mouse.move(400, 350, { steps: 5 })

    await expect(ben.getByText('Ana Park', { exact: true })).toBeVisible()
  })
})
