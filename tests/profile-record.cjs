// From repository root, with playwright-core and its browsers installed
// node tests/profile-record.cjs chromium firefox webkit
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const pw = require('playwright-core')
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
const md = read('README.md').replace(/\r\n/g, '\n')
const record = md.match(/^<!-- record-start -->\n## Papers & Contributions\n([\s\S]*?)^<!-- record-end -->$/m)
assert(record, 'Missing README section markers')
const section = record[1]
const refs = Array.from(section.matchAll(/\]\((https:\/\/(?:doi\.org|github\.com)\/[^)]+)\)/g), m => m[1])
const projects = Array.from(section.matchAll(/^\*\*(.+?)\*\* · (.+)<br>\n(.+?) (\[.+)$/gm), m => [
  m[1], m[2], m[3], Array.from(m[4].matchAll(/\[(.+?)\]\(([^)]+)\)/g), a => a.slice(1))
])
const titles = Array.from(section.matchAll(/^\| (\d{4}) \| \[(.+?)\]\(.+?\)<br>(.+) \|$/gm), m => m.slice(1))
assert.equal(titles.length, 8)
assert.equal(projects.length, 13)
assert.equal(refs.length, 30)
assert.equal(new Set(refs).size, 30)
assert(refs.includes('https://github.com/xpipe-io/xpipe/blob/25.5/dist/changelog/25.5.md'))
const picture = md.match(/#shell\/ad">\s*(<picture>[\s\S]*?<\/picture>)/)
assert(picture)
assert.match(picture[1], /<img src="\.\/assets\/transfer\.svg"/)
assert.match(picture[1], /media="\(prefers-reduced-motion: reduce\)" srcset="\.\/assets\/transfer-still\.svg"/)
assert.match(md, /\[8 publications\]/)
assert.doesNotMatch(md, /<details|7 peer-reviewed publications/)
const svg = read('assets/transfer.svg').trim().replace(/\r\n/g, '\n')
const still = read('assets/transfer-still.svg').trim().replace(/\r\n/g, '\n')
assert.doesNotMatch(still, /@keyframes|animation\s*:|<script|href="[^#]/i)
assert.equal(still.split('</style>')[1], svg.split('</style>')[1])
assert.doesNotMatch(svg, /<script|href="[^#]/i)

const map = md.match(/#shell\/arch">\s*(<picture>[\s\S]*?<\/picture>)/)
assert(map)
assert.match(map[1], /<img src="\.\/assets\/adrestus\.svg"/)
assert.match(map[1], /media="\(prefers-reduced-motion: reduce\)" srcset="\.\/docs\/adrestus\.webp"/)
const diagram = read('assets/adrestus.svg')
assert.doesNotMatch(diagram, /<script|href="[^#]|role="button"/i)
assert.equal(diagram.match(/class="ad-signal"/g)?.length, 11)
assert.match(svg, /--tx-repeat:infinite/)
assert.match(diagram, /animation:ad-edge [^;]*infinite/)

async function exercise(browser, width, reduce) {
  const page = await browser.newPage({ viewport: { width, height: 864 }, hasTouch: width <= 390, reducedMotion: reduce ? 'reduce' : 'no-preference' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(10000)
  try {
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      const file = url.pathname.slice(1) || 'index.html'
      if (url.href === 'http://profile.test/assets/transfer.svg' || url.href === 'http://profile.test/assets/transfer-still.svg') {
        return route.fulfill({ body: url.href.endsWith('-still.svg') ? still : svg, contentType: 'image/svg+xml' })
      }
      if (url.href === 'http://profile.test/assets/adrestus.svg') {
        return route.fulfill({ body: diagram, contentType: 'image/svg+xml' })
      }
      if (url.href === 'http://profile.test/docs/adrestus.webp') {
        return route.fulfill({ path: path.join(__dirname, '../docs/adrestus.webp') })
      }
      if (url.origin !== 'http://profile.test' || !/^(?:[\w-]+\.(?:html|js|css|webp)|art\/[\w-]+\.svg)$/.test(file)) {
        return route.abort()
      }
      return route.fulfill({ path: path.join(__dirname, '../docs', file) })
    })
    await page.goto('http://profile.test/?theme=chain/mr')
    await page.waitForFunction(() => location.hash === '#chain/rs' && document.activeElement.id === 'credit-heading')
    await page.evaluate(() => { location.hash = '#shell/record' })
    await page.waitForSelector('body[data-theme=shell] #record')
    await page.locator('#record [data-go=jump-rs]').click()
    await page.waitForFunction(() => location.hash === '#shell/rs')
    await page.evaluate(() => { location.hash = '#shell/rv' })
    await page.waitForFunction(() => location.hash === '#shell/rs' && document.activeElement.id === 'credit-heading')
    await page.evaluate(() => { location.hash = '#blueprint/rs' })
    await page.waitForFunction(() => location.hash === '#blueprint/rs' &&
      document.querySelector('body[data-theme=blueprint] #rs h2')?.textContent === 'Papers & Contributions')
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.locator('.profile-part').count(), 9)
    assert.equal(await page.locator('#rs details').count(), 0)
    assert.deepEqual(await page.locator('#rs .articles a[href^="https://doi.org"], #rs .credits a').evaluateAll(links => links.map(a => a.href)), refs)
    const decode = rows => page.evaluate(values => {
      const text = s => Array.isArray(s) ? s.map(text) : new DOMParser().parseFromString(s, 'text/html').body.textContent
      return text(values)
    }, rows)
    assert.deepEqual(await page.locator('#rs .articles li').evaluateAll(rows => rows.map(row =>
      ['time', 'a b', 'a span'].map(sel => row.querySelector(sel).textContent.replace(' · DOI ↗', '')))), await decode(titles))
    assert.deepEqual(await page.locator('#rs .articles u').evaluateAll(labels => labels.map(e => e.closest('a').href)), refs.slice(0, 8))
    assert.equal(await page.locator('#rs .articles a[href="https://github.com/Adrestus-net/Adrestus"]').count(), 1)
    assert.deepEqual(await page.locator('#rs .credits li').evaluateAll(rows => rows.map(row => [
      ...['h4', 'span', 'p'].map(sel => row.querySelector(sel).textContent),
      Array.from(row.querySelectorAll('a'), a => [a.textContent, a.href])
    ])), await decode(projects))
    assert.equal(await page.locator('#rs .articles li p').count(), 3)
    assert(await page.locator('#rs').evaluate(e => e.scrollWidth <= e.clientWidth + 1))
    if (width <= 390) {
      await page.locator('[data-go=credits]').click()
      await page.waitForFunction(() => document.activeElement.id === 'credit-heading' &&
        document.activeElement.getBoundingClientRect().top >= 0 &&
        document.activeElement.getBoundingClientRect().bottom < innerHeight)
    }
    await page.locator('#rs [data-go=jump-ad]').click()
    await page.waitForFunction(() => location.hash === '#blueprint/ad' &&
      document.querySelector('.profile-part #tx-flow'))
    const flow = page.locator('#tx-flow')
    assert(await flow.evaluate((current, source) => {
      const t = document.createElement('template')
      t.innerHTML = source
      return current.isEqualNode(t.content.firstElementChild)
    }, svg))
    const running = () => flow.locator('.tx-left').evaluate(e => getComputedStyle(e).animationName)
    assert.equal(await running(), reduce ? 'none' : 'tx-left')
    const animation = () => page.evaluate(() => ['.tx-left', '.ad-signal'].map(sel => {
      const css = getComputedStyle(document.querySelector(sel))
      return css.animationName === 'none' ? 'none' : css.animationIterationCount
    }))
    const expected = reduce ? 'none' : 'infinite'
    assert.deepEqual(await animation(), [expected, expected])
    if (!reduce) {
      await page.locator('#pause').click()
      await page.waitForFunction(() => document.body.classList.contains('paused'))
      assert.equal(await running(), 'none')
      assert.deepEqual(await animation(), ['none', 'none'])
      await page.locator('#pause').click()
      assert.deepEqual(await animation(), ['infinite', 'infinite'])
    }
    const mounted = await flow.elementHandle()
    const commits = new Set()
    for (const [index, name] of ['Transfer', 'Consensus', 'Receipt'].entries()) {
      const button = page.getByRole('button', { name, exact: true })
      assert.equal(await page.locator('[data-part=ad][inert]').count(), 0)
      const label = flow.locator('text').nth(index)
      await label.scrollIntoViewIfNeeded()
      // WebKit can report the SVG origin for every text bounding box.
      const point = await label.evaluate(el => {
        const x = el.x.baseVal.getItem(0).value
        const y = el.y.baseVal.getItem(0).value - parseFloat(getComputedStyle(el).fontSize) * 0.32
        const pt = new DOMPoint(x, y).matrixTransform(el.getScreenCTM())
        return [pt.x, pt.y]
      })
      assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.dataset.go, point), 'step-' + index)
      if (width <= 390) await page.touchscreen.tap(...point)
      else await page.mouse.click(...point)
      await page.waitForFunction(i => document.querySelector('#route [aria-pressed=true]')?.dataset.go === 'step-' + i, index)
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      assert.equal(await page.locator('#route button[aria-pressed=true]').count(), 1)
      assert.equal(await page.locator('#route h3').textContent(), ['Cross-zone transfer', 'Consensus', 'Receipt delivery'][index])
      const href = await page.locator('#route .entry a').getAttribute('href')
      assert.match(href, /^https:\/\/github\.com\/Adrestus-net\/Adrestus\/commit\/[a-f0-9]+$/i)
      commits.add(href)
    }
    assert.equal(commits.size, 3)
    assert(await mounted.evaluate(el => el === document.querySelector('#tx-flow')))
    await page.getByRole('button', { name: 'Transfer', exact: true }).press('Enter')
    assert.equal(await page.locator('#route [aria-pressed=true]').getAttribute('data-go'), 'step-0')
    await page.evaluate(async ([markup, reduced]) => {
      const host = document.createElement('div')
      host.style.width = '280px'
      host.innerHTML = markup
      document.body.appendChild(host)
      const image = host.querySelector('img')
      await image.decode()
      if (image.currentSrc.endsWith('-still.svg') !== reduced) throw new Error('Wrong motion preference')
      const rect = image.getBoundingClientRect()
      if (!image.naturalWidth || !image.naturalHeight || Math.abs(rect.height - rect.width * 196 / 900) > 1) {
        throw new Error('Standalone diagram failed ' + [image.naturalWidth, image.naturalHeight, rect.width, rect.height])
      }
    }, [picture[1], reduce])
    await page.evaluate(async ([markup, reduced]) => {
      const host = document.createElement('div')
      host.innerHTML = markup
      document.body.appendChild(host)
      const img = host.querySelector('img')
      await img.decode()
      if (img.currentSrc.endsWith('.webp') !== reduced || Math.abs(img.naturalWidth / img.naturalHeight - 1238 / 522) > .02) {
        throw new Error('Unexpected module map')
      }
    }, [map[1], reduce])
    assert.deepEqual(errors, [])
  } finally { await page.close() }
}

async function main(engine) {
  const browser = await pw[engine].launch()
  try {
    for (const width of [320, 390, 1366]) {
      await exercise(browser, width, width === 390)
      console.log(engine, width, 'record and transfer PASS')
    }
  } finally { await browser.close() }
}
const engines = process.argv.slice(2)
Promise.all((engines.length ? engines : ['chromium']).map(main)).catch(e => {
  console.error(e)
  process.exitCode = 1
})
