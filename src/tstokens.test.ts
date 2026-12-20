import { expect, test } from 'bun:test'
import { readExportedObject } from './tsobject.ts'

test('cooks \\uXXXX, \\xHH, and \\u{...} string escapes', () => {
  expect(readExportedObject('export default { label: "\\u0041" }')).toEqual({ label: 'A' })
  expect(readExportedObject('export default { label: "\\x41" }')).toEqual({ label: 'A' })
  expect(readExportedObject('export default { label: "\\u{41}" }')).toEqual({ label: 'A' })
})
