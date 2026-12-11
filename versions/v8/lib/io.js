import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export async function readJsonInput(source) {
  try {
    const raw = source === '-' ? await new Promise((resolve, reject) => {
      let input = ''
      process.stdin.setEncoding('utf8')
      process.stdin.on('data', (chunk) => { input += chunk })
      process.stdin.on('end', () => resolve(input))
      process.stdin.on('error', reject)
    }) : readFileSync(source, 'utf8')
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('top level must be an object')
    return parsed
  } catch (error) {
    throw new TypeError(`读不出 JSON 决定 ${source}: ${error.message}`)
  }
}

export function writeFileAtomic(file, content, { overwrite = true } = {}) {
  mkdirSync(dirname(file), { recursive: true })
  if (!overwrite) writeFileSync(file, content, { flag: 'wx', mode: 0o600 })
  else {
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, content, { mode: 0o600 })
    renameSync(temporary, file)
  }
}

export const writeJsonAtomic = (file, value) => writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`)
