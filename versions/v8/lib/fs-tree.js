import { chmodSync, copyFileSync, lstatSync, mkdirSync, readdirSync, readlinkSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'

/** Copy a tree without preserving ownership or following symlinks outside the source. */
export function copyTree(source, destination) {
  const stat = lstatSync(source)
  if (stat.isSymbolicLink()) {
    symlinkSync(readlinkSync(source), destination)
    return
  }
  if (stat.isDirectory()) {
    mkdirSync(destination)
    for (const entry of readdirSync(source)) copyTree(join(source, entry), join(destination, entry))
    chmodSync(destination, stat.mode)
    return
  }
  if (!stat.isFile()) throw new TypeError(`无法冻结非常规文件：${source}`)
  copyFileSync(source, destination)
}
