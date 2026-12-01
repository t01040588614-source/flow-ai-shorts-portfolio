import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'

import { API_BASE, loginViaApi } from '../helpers/api'
import { dismissOnboardingIfVisible } from '../helpers/onboarding'

// README screenshots (docs/images/home.png, timeline.png, ai-chat.png) at 1440x900.
// Runs on the E2E servers of playwright.config.ts: every AI key is empty, so the script,
// pictures and voice come from the mock / rule paths and nothing is billed.
// Run: node scripts/capture-screenshots.mjs   (from the repo root)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', '..', '..', 'docs', 'images')
const VIEWPORT = { width: 1440, height: 900 }
const TOPIC = '출근 전 5분 스트레칭'
// Rule mode (no AI key) reads "이 클립 뒤 N초 잘라줘" on the selected clip as trim_clip.
// (Lengthening a clip is refused when it would overlap the next one on its track.)
const CHAT_COMMAND = '이 클립 뒤 0.5초 잘라줘'
const JOB_TIMEOUT_MS = 240_000

async function readyPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEWPORT, storageState: 'e2e/.auth/user.json' })
  // No cookie banner or first-run tour over the screenshots.
  await context.addInitScript(() => {
    localStorage.setItem('flow-cookie-consent', 'essential')
    localStorage.setItem('flow-onboarding-dismissed', '1')
  })
  return context.newPage()
}

async function shot(page: Page, name: string) {
  await dismissOnboardingIfVisible(page)
  // Let images, fonts and the last re-render settle so nothing is caught mid-load.
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: path.join(OUT, name) })
}

/** A finished sample short made in mock mode (demo script, card pictures, fake voice). */
async function makeSampleJob(request: APIRequestContext, token: string): Promise<string> {
  const headers = { Authorization: `Bearer ${token}` }
  const created = await request.post(`${API_BASE}/shorts/generate`, { headers, data: { topic: TOPIC, keywords: [] } })
  expect(created.ok(), await created.text()).toBeTruthy()
  const jobId = (await created.json()).job_id as string
  await expect
    .poll(
      async () => {
        const job = await (await request.get(`${API_BASE}/jobs/${jobId}`, { headers })).json()
        if (job.status === 'failed') throw new Error(`sample job failed: ${job.message}`)
        return job.status
      },
      { timeout: JOB_TIMEOUT_MS, intervals: [2000] },
    )
    .toBe('completed')
  return jobId
}

async function openTimeline(page: Page, jobId: string) {
  await page.goto(`/timeline/${jobId}`)
  await page.getByTestId('timeline-page').waitFor({ state: 'visible' })
  await expect.poll(() => page.locator('.tl-clip').count(), { timeout: 30_000 }).toBeGreaterThan(5)
  await page.locator('[data-testid="timeline-preview"] img, [data-testid="timeline-preview"] video').first()
    .waitFor({ state: 'visible', timeout: 30_000 })
    .catch(() => {})
}

test('README screenshots', async ({ browser, request }) => {
  test.setTimeout(JOB_TIMEOUT_MS + 180_000)

  // The sample project first, so the home "지난 작업" card shows it (not an old test job).
  const tokens = await loginViaApi(request)
  const jobId = await makeSampleJob(request, tokens.accessToken)

  // 1) Home: the dashboard with its task cards.
  let page = await readyPage(browser)
  await page.goto('/')
  await page.getByTestId('home-dashboard').waitFor({ state: 'visible' })
  await page.getByTestId('home-task-topic').waitFor({ state: 'visible' })
  await shot(page, 'home.png')
  await page.context().close()

  // 2) Timeline: a real multi-clip project (scenes, subtitles, narration, music).
  page = await readyPage(browser)
  await openTimeline(page, jobId)
  await page.locator('.tl-cliplist__row').filter({ hasText: '자막' }).first().click().catch(() => {})
  await shot(page, 'timeline.png')
  await page.context().close()

  // 3) AI chat: a natural-language edit becomes a command card, applied to the project.
  page = await readyPage(browser)
  await openTimeline(page, jobId)
  await page.locator('.tl-clip').first().click()
  await page.goto(`/?job=${jobId}`)
  await page.getByTestId('ai-assistant').waitFor({ state: 'visible' })
  await expect(page.getByTestId('context-panel')).toContainText(/\d+개 클립/, { timeout: 20_000 })
  await page.getByTestId('chat-new').click()
  const answered = page.waitForResponse(
    (response) => response.url().includes('/api/ai/chat') && response.ok(),
    { timeout: 60_000 },
  )
  await page.getByTestId('chat-input').fill(CHAT_COMMAND)
  await page.getByRole('button', { name: '보내기' }).click()
  await answered
  const card = page.getByTestId('command-proposal-card').last()
  await expect(card).toBeVisible({ timeout: 30_000 })
  const apply = card.locator('[data-testid^="apply-command-"]').first()
  if (await apply.isVisible().catch(() => false)) {
    await apply.click()
    await expect(apply).toHaveText('완료 ✓', { timeout: 20_000 })
  }
  await card.scrollIntoViewIfNeeded()
  await shot(page, 'ai-chat.png')
  await page.context().close()
})
