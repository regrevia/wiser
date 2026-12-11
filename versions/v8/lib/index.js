/**
 * Bundled wiser skill provider for DeepSeek Harness.
 *
 * The package ships the skill at the repository root (`SKILL.md` next to
 * `scripts/`, `references/`, `evals/`), so this plugin only has to hand that
 * directory to the skill registry. Discovery reads the frontmatter of
 * `SKILL.md`; the instruction body and `references/*.md` are read on demand,
 * and the candidate carries the package root as its resource base so the
 * `node scripts/wiser.mjs ...` lines in the body resolve from there.
 *
 * Registration never throws into the host: a broken checkout, a missing
 * `SKILL.md` or a host without a skill registry only warns, because a skill
 * package that cannot load must not take the startup path down with it.
 *
 * @module dsh-skill-wiser
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Stable Loader identity (also the row id in `cordis.patch.yml`). */
export const name = 'wiser-skill'

/** The skill registry must exist before `apply` runs. */
export const inject = ['skills']

/** Skill name, matching the `name:` field in `SKILL.md`. */
export const SKILL_NAME = 'wiser'

/** Standard rank for packaged skill providers. */
const RANK = 600

/** Provider label carried by every candidate this plugin returns. */
const PROVIDER = 'wiser'

/** Source bucket shown in skill listings. */
const SOURCE = 'bundled'

/** Both the model and a human may load this skill. */
const INVOCATION = { modelInvocable: true, userInvocable: true }

/** Absolute package root; `scripts/` and `references/` resolve against it. */
const ROOT = fileURLToPath(new URL('../', import.meta.url))

/** Absolute path of the packaged `SKILL.md`. */
const SKILL_PATH = join(ROOT, 'SKILL.md')

/** The YAML frontmatter block at the start of a skill file. */
const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u

/**
 * Read one single-line scalar out of a frontmatter block.
 * @param block - frontmatter body without the `---` fences.
 * @param key - field name to look up.
 * @returns the unquoted value, or an empty string when absent.
 */
function field(block, key) {
  const line = new RegExp(`^${key}:[ \\t]*(.*)$`, 'mu').exec(block)
  if (line === null) return ''
  return (line[1] ?? '').trim().replace(/^["']|["']$/gu, '')
}

/**
 * Parse the packaged `SKILL.md` into the two parts the registry needs.
 * @returns frontmatter name, description and the body without frontmatter.
 * @throws when `SKILL.md` is unreadable or carries no frontmatter block.
 */
function loadSkill() {
  const raw = readFileSync(SKILL_PATH, 'utf8').replace(/^\uFEFF/u, '')
  const head = FRONTMATTER.exec(raw)
  if (head === null) throw new Error('SKILL.md carries no frontmatter block')
  const block = head[1] ?? ''
  const skillName = field(block, 'name') || SKILL_NAME
  const description = field(block, 'description')
  if (description === '') throw new Error('SKILL.md frontmatter carries no description')
  return { name: skillName, description, content: raw.slice(head[0].length).trimStart() }
}

/**
 * Register the bundled skill provider on `ctx.skills`.
 * @param ctx - Cordis context carrying the skill registry.
 */
export function apply(ctx) {
  const warn = (message) => ctx.logger?.warn?.(message)
  if (typeof ctx.skills?.registerProvider !== 'function') {
    warn('[wiser] 宿主没有 skills 服务，技能未注册')
    return
  }
  let cached = null
  const resolved = () => {
    cached ??= loadSkill()
    return cached
  }
  const provider = {
    name: PROVIDER,
    async list() {
      let skill
      try {
        skill = resolved()
      } catch (cause) {
        warn(`[wiser] SKILL.md 读不出，技能未注册：${cause.message}`)
        return []
      }
      return [
        {
          name: skill.name,
          description: skill.description,
          invocation: { ...INVOCATION },
          source: SOURCE,
          provider: PROVIDER,
          rank: RANK,
          locator: SKILL_PATH,
          path: SKILL_PATH,
          resourceBase: { kind: 'directory', path: ROOT },
        },
      ]
    },
    async get(candidate) {
      const skill = resolved()
      if (candidate.name !== skill.name) {
        throw new Error(`wiser: unknown skill "${candidate.name}"`)
      }
      return {
        name: skill.name,
        description: skill.description,
        invocation: { ...INVOCATION },
        source: SOURCE,
        provider: PROVIDER,
        path: SKILL_PATH,
        resourceBase: { kind: 'directory', path: ROOT },
        content: skill.content,
      }
    },
  }
  ctx.skills.registerProvider(() => provider)
}
