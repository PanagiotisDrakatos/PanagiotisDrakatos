// From the repo root, with playwright-core and Chromium installed
// node tests/profile-layout.cjs
const assert = require('node:assert/strict')
const path = require('node:path')
const { chromium } = require('playwright-core')

async function check(browser, hash, width, failure = '') {
  const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: width < 600 })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.addInitScript(mode => {
      window.shiftSum = 0
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.shiftSum += e.value
      }).observe({ type: 'layout-shift', buffered: true })
      if (mode) {
        const load = document.fonts.load.bind(document.fonts)
        window.attempts = []
        document.fonts.load = (spec, text) => {
          if (!['16px Text', '16px Mono'].includes(spec)) return load(spec, text)
          window.firstAttempt ??= performance.now()
          window.attempts.push(spec)
          if (mode === 'reject') return Promise.reject(new Error('Test font failure'))
          return new Promise(() => {})
        }
      }
    }, failure)
    let release
    const gate = new Promise(resolve => { release = resolve })
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      const file = url.pathname.slice(1) || 'index.html'
      if (url.origin !== 'http://profile.test' || !/^(?:[\w-]+\.(?:html|js|css|webp)|art\/[\w-]+\.svg)$/.test(file)) {
        return route.abort()
      }
      if (file === 'home.js') await gate
      return route.fulfill({ path: path.join(__dirname, '../docs', file) })
    })
    await page.goto('http://profile.test/' + hash, { waitUntil: 'commit' })
    let before
    try {
      await page.locator('#status').waitFor({ state: 'visible' })
      before = await page.locator('#pause').boundingBox()
    } finally { release() }
    await page.waitForSelector('.slide:not([inert]) ' + (hash ? '#rs h2' : '#hello'))
    const elapsed = await page.evaluate(() => performance.now() - window.firstAttempt)
    if (failure) {
      const names = await page.evaluate(() => [...new Set(window.attempts)].sort())
      assert.deepEqual(names, ['16px Mono', '16px Text'])
      assert(elapsed < 1800 && (failure !== 'stall' || elapsed >= 430), 'Unbounded or premature fallback ' + elapsed)
      assert.equal(await page.evaluate(() => Array.from(document.fonts).some(f => ['Text', 'Mono'].includes(f.family))), false)
    } else {
      await page.waitForFunction(() => document.fonts.status === 'loaded' &&
        ['Text', 'Mono'].every(name => Array.from(document.fonts).some(f => f.family === name && f.status === 'loaded')))
    }
    await page.waitForTimeout(500)
    const total = await page.evaluate(() => window.shiftSum)
    assert(total < 0.1, 'Unexpected movement during loading ' + total)
    const after = await page.locator('#pause').boundingBox()
    assert(before && after && after.x >= 0 && after.x + after.width <= width)
    if (width < 600) assert(Math.abs(after.x - before.x) <= 2, 'Pause button moved')
    assert.equal(await page.locator('#status').isVisible(), false)
    assert.deepEqual(errors, [])
    console.log(hash || 'home', width, failure || 'initial render', total.toFixed(4), 'PASS')
  } finally { await page.close() }
}

async function main() {
  const browser = await chromium.launch()
  try {
    await check(browser, '', 390)
    for (const width of [320, 390, 1366]) await check(browser, '#shell/rs', width)
    for (const mode of ['stall', 'reject']) await check(browser, '#shell/rs', 390, mode)
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
