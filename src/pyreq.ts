/** The distribution name that opens a PEP 508 requirement: `deptry>=0.23` names `deptry`. */
const REQ_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*/u

export function reqNames(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.flatMap((item) => {
    if (typeof item !== 'string') {
      return []
    }
    const match = REQ_NAME.exec(item.trim())
    return match ?? []
  })
}
