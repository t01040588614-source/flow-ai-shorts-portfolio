#!/usr/bin/env node
// README screenshots: docs/images/home.png, timeline.png, ai-chat.png (1440x900).
//
// Reuses the Playwright E2E setup (frontend/playwright.capture.config.ts → playwright.config.ts):
// it starts its own backend (127.0.0.1:8801) and frontend (127.0.0.1:5151) with every AI key
// empty, so the screens are made in mock / rule mode and nothing is billed.
//
//   node scripts/capture-screenshots.mjs
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const frontend = path.join(root, 'frontend')
mkdirSync(path.join(root, 'docs', 'images'), { recursive: true })

const result = spawnSync(
  'npx',
  ['playwright', 'test', '--config=playwright.capture.config.ts', 'e2e/capture/readme.capture.ts'],
  { cwd: frontend, stdio: 'inherit', shell: process.platform === 'win32' },
)
process.exit(result.status ?? 1)
