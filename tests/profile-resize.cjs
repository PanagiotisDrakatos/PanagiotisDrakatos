// With playwright-core and the Firefox and WebKit binaries installed, run
// node tests/profile-resize.cjs from the repository root.
const assert = require('node:assert/strict')
const path = require('node:path')
const { firefox, webkit } = require('playwright-core')

async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 860 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(6000)
  try {
    // Serve only the static profile files. No running server or remote requests needed.
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      const file = url.pathname.slice(1) || 'index.html'
      if (url.origin !== 'http://profile.test' || !/^[\w-]+\.(html|js|css|webp)$/.test(file)) {
        return route.abort()
      }
      return route.fulfill({ path: path.join(__dirname, '../docs', file) })
    })
    await page.goto('http://profile.test/')
    await page.waitForSelector('#deck')
    await page.evaluate(() => document.fonts.ready)
    await page.locator('#fwd').click()
    await page.waitForFunction(() => location.hash.startsWith('#chain/'))
    await page.locator('#fwd').click()
    await page.waitForFunction(() => location.hash === '#chain/ad')

    for (const w of [width === 1366 ? 811 : 350, width, 768, 375, width]) {
      await page.setViewportSize({ width: w, height: 860 })
      await page.waitForFunction(expected => {
        const deck = document.querySelector('#deck')
        const slide = document.querySelector('.slide:not([inert])')
        return innerWidth === expected && slide?.dataset.slide === 'ad' &&
          Math.abs(deck.scrollLeft - 2 * deck.clientWidth) <= 2 &&
          Math.abs(deck.getBoundingClientRect().height - slide.offsetHeight) <= 3
      }, w)
      // Let the browser deliver resize notifications before checking errors.
      await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      assert.equal(new URL(page.url()).hash, '#chain/ad')
    }
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}

async function main() {
  for (const engine of [webkit, firefox]) {
    const browser = await engine.launch()
    try {
      for (const width of [1366, 390]) {
        await check(browser, width)
        console.log(engine.name(), width, 'passed')
      }
    } finally {
      await browser.close()
    }
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
