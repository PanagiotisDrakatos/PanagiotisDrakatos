// node tests/profile-themes.cjs [chromium firefox webkit]
const assert = require('node:assert/strict')
const path = require('node:path')
const pw = require('playwright-core')
const themes = ['shell', 'cyberface', 'chain', 'atlas', 'phase', 'orbit', 'blueprint', 'dusk']
const origin = 'http://profile.test'
async function tour(browser, engine, width) {
  const page = await browser.newPage({ viewport: { width, height: 858 }, hasTouch: width < 500, reducedMotion: 'reduce' })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  try {
    await page.route('**/*', route => {
      const u = new URL(route.request().url())
      const f = u.pathname.slice(1) || 'index.html'
      if (u.origin !== origin || !/^(?:[\w-]+\.(?:html|js|css|webp)|art\/[\w-]+\.svg)$/.test(f)) return route.abort()
      return route.fulfill({ path: path.join(__dirname, '../docs', f) })
    })
    await page.goto(origin + '/themes.html?view=art')
    await page.waitForSelector('#cover')
    if (engine === 'chromium') {
      await page.emulateMedia({ forcedColors:'active', reducedMotion:'reduce' })
      const active = page.locator('#themes [aria-pressed=true]')
      await page.locator('#prev-theme').focus()
      assert.equal(await active.evaluate(b => getComputedStyle(b).outlineStyle), 'solid')
      await page.keyboard.press('Tab')
      assert(await active.evaluate(b => b === document.activeElement))
      assert.equal(await active.evaluate(b => getComputedStyle(b).outlineStyle), 'dashed')
      await page.emulateMedia({ forcedColors:'none', reducedMotion:'reduce' })
    }
    for (const theme of themes) {
      assert.equal(await page.getAttribute('body', 'data-theme'), theme)
      assert.equal(await page.getAttribute('#themes [aria-pressed=true]', 'data-skin'), theme)
      await page.locator('#cover img').evaluate(img => img.decode())
      assert.equal(await page.locator('#rs .articles li').count(), 8)
      assert.equal(await page.locator('#rs .credits li').count(), 13)
      assert.match(await page.locator('#rs').innerText(), /XPipe/i)
      // No clicks, horizontal scrolling or slide state needed to read the whole profile.
      const parts = await page.locator('.profile-part').evaluateAll(nodes => nodes.map((el, i) => {
        const bounds = el.getBoundingClientRect()
        const prev = nodes[i - 1]?.getBoundingClientRect()
        const css = getComputedStyle(el)
        return {
          id: el.dataset.part,
          visible: !el.closest('[hidden],[inert],[aria-hidden=true]') && css.visibility === 'visible' &&
            css.display !== 'none' && Number(css.opacity) > 0 && bounds.height > 50,
          flow: (!prev || bounds.top >= prev.bottom - 1) && bounds.left >= 0 && bounds.right <= innerWidth + 1,
          fit: document.documentElement.scrollWidth <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 2
        }
      }))
      const order = parts.map(p => p.id)
      assert.deepEqual([...order].sort(), ['ad','arch','drive','ethos','hello','intro','pj','record','rs'])
      for (const part of parts) {
        assert.deepEqual(part, { id: part.id, visible:true, flow:true, fit:true },
          JSON.stringify([engine, width, theme, part]))
      }
      assert.equal(await page.locator('#fwd,#back,#deck,.pager,[data-go^=slide-],.outgoing').count(), 0)
      assert.equal(await page.locator('#github-activity .gh-img').count(), 7)
      assert.equal(await page.locator('#tx-flow').count(), 1)
      assert.equal(await page.locator('.dgm .ad-signal').count(), 11)
      await page.locator('#jump [data-go=jump-intro]').click()
      await page.waitForFunction(() => document.activeElement.dataset.part === 'intro')
      assert.equal(new URL(page.url()).hash, '#' + theme + '/intro')
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
      await page.waitForFunction(() => document.querySelector('#ethos').getBoundingClientRect().top < innerHeight)
      await page.locator('#start').click()
      await page.locator('#next-theme').click()
    }
    await page.locator('#prev-theme').focus()
    await page.keyboard.press('ArrowLeft')
    assert.equal(new URL(page.url()).hash, '#dusk')
    await page.keyboard.press('Home')
    assert.equal(new URL(page.url()).hash, '#shell')
    await page.locator('#cover').evaluate(el => {
      for (const [kind,x] of [['pointerdown',230],['pointerup',70]]) {
        el.dispatchEvent(new PointerEvent(kind,{bubbles:true,isPrimary:true,pointerType:'touch',clientX:x,clientY:50}))
      }
    })
    assert.equal(new URL(page.url()).hash, '#cyberface')
    await page.goto(origin + '/#atlas/intro')
    await page.waitForFunction(() => {
      const target = document.querySelector('[data-part=intro]')
      if (!target || document.body.dataset.theme !== 'atlas') return false
      const gap = target.getBoundingClientRect().top - document.querySelector('#roof').getBoundingClientRect().bottom
      return gap >= 0 && gap < 28
    })
    assert.equal(await page.locator('.profile-part').count(), 9)
    await page.goto(origin + '/themes.html?theme=orbit#chain')
    await page.waitForSelector('body[data-theme=chain] #cover')
    await page.evaluate(() => {location.hash = '#orbit/rs'})
    await page.waitForSelector('body[data-theme=orbit] .profile-part #rs')
    await page.locator('#next-theme').click()
    assert.equal(new URL(page.url()).hash, '#blueprint/rs')
    await page.goBack()
    await page.waitForSelector('body[data-theme=orbit] .profile-part #rs')
    assert.deepEqual(errors, [])
    console.log(engine, width, '8 themes, 72 sections, controls and history PASS')
  } finally { await page.close() }
}
;(async () => {
  for (const engine of process.argv.length > 2 ? process.argv.slice(2) : ['chromium', 'firefox', 'webkit']) {
    const browser = await pw[engine].launch()
    try { for (const w of [320, 390, 820, 1440]) await tour(browser, engine, w) }
    finally { await browser.close() }
  }
})().catch(e => { console.error(e); process.exitCode=1 })
