"""Smoke-test the local or published guide with desktop and mobile browsers."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def check_flow(browser, url, profile, options):
    context = browser.new_context(**options)
    context.add_init_script("Object.defineProperty(navigator, 'share', {value: undefined, configurable: true})")
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    response = page.goto(url, wait_until='domcontentloaded')
    assert response and response.ok, url

    expect(page.locator('#featured-cities .destination')).to_have_count(4)
    expect(page.locator('#featured-cities button')).to_contain_text('Cluj-Napoca')
    expect(page.locator('#city option')).to_have_count(9)
    expect(page.locator('#city')).to_have_value('cluj-napoca')
    assert page.locator('#city option[disabled]').count() == 8
    rows = page.locator('#featured-cities').evaluate(
        "node => new Set([...node.children].map(card => card.offsetTop)).size")
    assert rows == (2 if options.get('is_mobile') else 1)
    assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
    expect(page.locator('.grid article')).to_have_count(12)

    for image in page.locator('.grid img').all():
        image.scroll_into_view_if_needed()
        expect(image).to_be_visible()
        image.evaluate('image => image.decode()')

    page.locator('#category').select_option('Muzee')
    expect(page.locator('.grid article')).to_have_count(2)
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#category')).to_have_value('Muzee')
    page.locator('#category').select_option('')
    page.locator('#search').fill('gradina')
    expect(page.locator('.grid article')).to_have_count(1)
    expect(page.locator('.grid h3')).to_contain_text('Grădina Botanică')
    page.get_by_role('button', name='Vezi pe hartă').click()
    expect(page.locator('.leaflet-popup')).to_contain_text('Grădina Botanică', timeout=20000)
    expect(page.locator('.leaflet-tile-loaded').first).to_be_visible(timeout=20000)
    page.locator('#search').fill('fără rezultate')
    expect(page.locator('.grid')).to_contain_text('Niciun obiectiv')
    page.locator('#search').fill('')

    for name in ('Piața Unirii', 'Grădina Botanică', 'Universitatea Babeș-Bolyai', 'Piața Muzeului'):
        page.locator('.grid article').filter(has_text=name).get_by_role('button', name='Adaugă în tur').first.click()
    page.locator('button[data-view=tour]').click()
    expect(page.locator('.stops li')).to_have_count(4)
    page.get_by_role('button', name='Optimizează ordinea').click()
    expect(page.locator('.stops li').first).to_contain_text('Piața Unirii')
    expect(page.locator('.stops li').nth(1)).to_contain_text('Piața Muzeului')
    page.get_by_role('button', name='Mută mai jos: Piața Unirii').click()
    expect(page.locator('.stops li').first).to_contain_text('Piața Muzeului')
    page.get_by_role('button', name='Mută mai sus: Piața Unirii').click()

    page.get_by_role('button', name='Distribuie turul').click()
    shared = page.get_by_role('textbox', name='Linkul turului').input_value()
    share_params = parse_qs(urlsplit(shared).fragment)
    assert share_params['city'] == ['cluj-napoca']
    assert len(share_params['tour'][0].split(',')) == 4
    page.evaluate("Object.defineProperty(navigator, 'share', {value: async data => window.sharedUrl = data.url})")
    page.get_by_role('button', name='Distribuie turul').click()
    assert page.evaluate('window.sharedUrl') == shared

    page.get_by_role('button', name='Pornește turul').click()
    expect(page.locator('#view-title')).to_have_text('Tour Mode')
    navigation = page.get_by_role('link', name='Mergi pe jos cu Google Maps').get_attribute('href')
    params = parse_qs(urlsplit(navigation).query)
    assert params['travelmode'] == ['walking']
    assert params['destination'] == ['46.76939,23.58982']
    player = page.locator('audio')
    expect(player).to_be_visible()
    player.evaluate('audio => { audio.muted = true; return audio.play(); }')
    page.wait_for_function('document.querySelector("audio").currentTime > 0.1')
    assert player.evaluate('audio => audio.duration') > 5
    page.get_by_role('button', name='Marchează ca vizitat').click()
    expect(page.locator('#view')).to_contain_text('1 vizitate')
    page.get_by_role('button', name='Următoare').click()
    expect(page.locator('#view')).to_contain_text('Oprirea 2 din 4')

    page.reload(wait_until='domcontentloaded')
    page.locator('button[data-view=mode]').click()
    expect(page.locator('#view')).to_contain_text('Oprirea 2 din 4')
    expect(page.locator('#view')).to_contain_text('1 vizitate')
    page.get_by_role('button', name='Anterioară').click()
    page.get_by_role('button', name='Anulează vizita').click()
    expect(page.locator('#view')).to_contain_text('0 vizitate')
    page.locator('button[data-view=tour]').click()
    page.get_by_role('button', name='Scoate din tur: Piața Unirii').click()

    page.goto(shared, wait_until='domcontentloaded')
    expect(page.locator('#shared-prompt')).to_be_visible()
    page.get_by_role('button', name='Păstrează turul meu').click()
    expect(page.locator('#tour-count')).to_have_text('(3)')
    page.goto(shared, wait_until='domcontentloaded')
    page.get_by_role('button', name='Încarcă turul distribuit').click()
    expect(page.locator('.stops li')).to_have_count(4)

    other = browser.new_context(**options)
    try:
        recipient = other.new_page()
        recipient.goto(shared, wait_until='domcontentloaded')
        expect(recipient.locator('.stops li')).to_have_count(4)
        recipient.reload(wait_until='domcontentloaded')
        expect(recipient.locator('#tour-count')).to_have_text('(4)')
    finally:
        other.close()

    assert not errors, errors
    context.close()
    print(f'PASS {profile}', flush=True)


def check_without_tiles(browser, url):
    context = browser.new_context()
    context.route('https://tile.openstreetmap.org/**', lambda route: route.abort())
    page = context.new_page()
    page.goto(url, wait_until='domcontentloaded')
    expect(page.locator('.grid article')).to_have_count(12)
    expect(page.locator('#map-warning')).to_be_visible()
    expect(page.locator('.leaflet-marker-icon')).to_have_count(12)
    page.get_by_role('button', name='Adaugă în tur').first.click()
    expect(page.locator('#tour-count')).to_have_text('(1)')
    context.close()
    print('PASS map fallback without base tiles', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', nargs='?', help='defaults to the local workspace served under /WeekendGuide/')
    parser.add_argument('--chromium-executable')
    parser.add_argument('--webkit', action='store_true')
    args = parser.parse_args()
    server = None
    url = args.url
    if not url:
        repo = Path(__file__).resolve().parents[1]
        handler = partial(QuietHandler, directory=repo.parent)
        server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
        Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}/{repo.name}/'

    try:
        with sync_playwright() as playwright:
            chromium = playwright.chromium.launch(executable_path=args.chromium_executable)
            try:
                check_flow(chromium, url, 'desktop Chromium', {'viewport': {'width': 1365, 'height': 820}})
                check_flow(chromium, url, 'Android Chrome emulation', playwright.devices['Galaxy S9+'])
                check_without_tiles(chromium, url)
            finally:
                chromium.close()

            if args.webkit:
                webkit = playwright.webkit.launch()
                try:
                    check_flow(webkit, url, 'mobile WebKit iPhone emulation', playwright.devices['iPhone 13'])
                finally:
                    webkit.close()
    finally:
        if server:
            server.shutdown()
            server.server_close()


if __name__ == '__main__':
    main()
