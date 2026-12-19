// Test-only: register the DSH resolve hook before the test module loads.
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'

register(pathToFileURL(join(import.meta.dirname, 'dsh-resolve-hook.mjs')))
