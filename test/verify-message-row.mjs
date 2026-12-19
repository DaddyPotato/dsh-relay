// Static verification for the message-row redesign: parse, class→rule
// coverage, removed selectors, and leftover inline a11y styles.
import fs from 'node:fs'
const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')

new Function(src)
console.log('parse: ok')

const start = src.indexOf('const CSS = `') + 'const CSS = `'.length
const css = src.slice(start, src.indexOf('`', start))

const classes = new Set([...src.matchAll(/className:\s*'([a-z0-9-]+)'/g)].map((m) => m[1]))
const missing = [...classes].filter((c) => !css.includes('.' + c) && c !== 'ghc-root')
console.log('classes without a rule:', missing.length ? missing : 'none')

// Modifier classes appended by string concatenation in renderMessage.
for (const mod of ['is-grouped', 'ghc-msg-act-danger']) {
  console.log(`modifier .${mod}:`, css.includes('.' + mod) ? 'has rule' : 'MISSING')
}

for (const dead of ['.ghc-msg-head .ghc-meta']) {
  console.log(`old selector ${dead}:`, css.includes(dead) ? 'STILL PRESENT' : 'removed')
}
console.log('inline clipPath left:', src.includes("clipPath: 'inset"))
console.log('HEART-style label left (content name as text):', /\(REACTION_EMOJI\[r\.content\] \|\| r\.content\) \+ ' ' \+ r\.count\)\)/.test(src))
