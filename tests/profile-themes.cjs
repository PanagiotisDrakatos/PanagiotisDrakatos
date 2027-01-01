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
      const pages = await page.locator('.slide').evaluateAll(s => s.map(e => e.dataset.slide))
      assert.deepEqual([...pages].sort(), ['ad','arch','drive','ethos','hello','intro','pj','record','rs'])
      for (const [i, id] of pages.entries()) {
        const result = await page.evaluate(async i => {
          document.querySelectorAll('.dot')[i].click()
          await document.fonts.ready
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
          const sel = s => document.querySelector(s)
          const d = sel('#deck'), s = sel('.slide:not([inert])')
          // The Numbers report can finish decoding after the first resize callback.
          for (let attempt=0; attempt<24 && Math.abs(d.clientHeight - s.offsetHeight)>3; attempt++) {
            await new Promise(resolve => requestAnimationFrame(resolve))
          }
          return { id: s?.dataset.slide, hash: location.hash,
            align: Math.abs(d.scrollLeft - d.clientWidth * i) <= 2,
            fit: document.documentElement.scrollWidth <= innerWidth + 1 && s.scrollWidth <= s.clientWidth + 2,
            height: Math.abs(d.clientHeight - s.offsetHeight) <= 3, noMotion: !sel('.outgoing') }
        }, i)
        assert.deepEqual(result, {id, hash: '#' + theme + (i ? '/' + id : ''), align:true, fit:true, height:true, noMotion:true},
          JSON.stringify([engine, width, theme, id, result]))
      }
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
    await page.goto(origin + '/themes.html?theme=orbit#chain')
    await page.waitForSelector('body[data-theme=chain] #cover')
    await page.evaluate(() => {location.hash = '#orbit/rs'})
    await page.waitForSelector('body[data-theme=orbit] .slide:not([inert]) #rs')
    await page.locator('#next-theme').click()
    assert.equal(new URL(page.url()).hash, '#blueprint/rs')
    await page.goBack()
    await page.waitForSelector('body[data-theme=orbit] .slide:not([inert]) #rs')
    assert.deepEqual(errors, [])
    console.log(engine, width, '8 themes, 72 pages, controls and history PASS')
  } finally { await page.close() }
}
;(async () => {
  for (const engine of process.argv.length > 2 ? process.argv.slice(2) : ['chromium', 'firefox', 'webkit']) {
    const browser = await pw[engine].launch()
    try { for (const w of [320, 390, 820, 1440]) await tour(browser, engine, w) }
    finally { await browser.close() }
  }
})().catch(e => { console.error(e); process.exitCode=1 })
