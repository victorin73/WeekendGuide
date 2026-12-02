import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import test from 'node:test';
import { distanceKm, normalizeTour, optimize, routeKm, walkingLink } from '../tour.js';

const root = new URL('../', import.meta.url);
const readJSON = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));

test('city selector resolves each active catalog and Cluj has complete, unique entries', async () => {
  const cities = await readJSON('data/cities.json');
  assert.equal(cities.length, 9);
  assert.equal(new Set(cities.map(city => city.id)).size, cities.length);
  const available = cities.filter(city => city.status === 'available');
  assert.deepEqual(available.map(city => city.id), ['cluj-napoca']);

  for (const city of available) {
    const data = await readJSON(city.file);
    assert.equal(data.id, city.id);
    assert.equal(data.attractions.length, 12);
    assert.equal(new Set(data.attractions.map(point => point.id)).size, data.attractions.length);
    for (const point of data.attractions) {
      for (const field of ['name', 'address', 'story', 'category', 'hours', 'price']) {
        assert.ok(point[field]?.trim(), `${point.id} missing ${field}`);
      }
      assert.ok(point.minutes > 0);
      assert.ok(point.lat > 46.7 && point.lat < 46.9 && point.lon > 23.4 && point.lon < 23.7);
      assert.ok(point.sources.length);
      for (const url of [...point.sources.map(source => source.url), point.photo.page, point.photo.licenseUrl]) {
        assert.equal(new URL(url).protocol, 'https:');
      }
      for (const path of [point.photo.url, point.audio]) {
        assert.ok((await stat(new URL(path, root))).size > 1024, `Invalid media: ${path}`);
      }
    }
  }
});

test('optimization preserves the start, minimizes the open route and leaves input intact', async () => {
  const { attractions } = await readJSON('data/cluj-napoca.json');
  const stops = [attractions[0], attractions[8], attractions[11], attractions[3]];
  const input = stops.slice();
  const result = optimize(stops);
  const [a, b, c, d] = stops;
  const alternatives = [
    [a, b, c, d], [a, b, d, c], [a, c, b, d],
    [a, c, d, b], [a, d, b, c], [a, d, c, b],
  ];
  assert.equal(result[0], a);
  assert.equal(routeKm(result), Math.min(...alternatives.map(routeKm)));
  assert.deepEqual(stops, input);
  assert.equal(new Set(optimize(attractions)).size, attractions.length);
  assert.ok(routeKm(optimize(attractions)) <= routeKm(attractions));
  assert.deepEqual(optimize([]), []);
  assert.deepEqual(optimize(stops.slice(0, 2)), stops.slice(0, 2));
});

test('old or malformed tour data is filtered without reordering valid stops', () => {
  const validIds = new Set(['unirii', 'arta', 'parc']);
  assert.deepEqual(normalizeTour(['arta', 'unirii', 'arta', 'unknown', 1, 'parc'], validIds),
    ['arta', 'unirii', 'parc']);
  assert.deepEqual(normalizeTour('unirii', validIds), []);
  assert.deepEqual(normalizeTour(null, validIds), []);
});

test('the walking link uses stop coordinates and walking directions', () => {
  const a = { lat: 46.76939, lon: 23.58982 };
  const b = { lat: 46.77039, lon: 23.59051 };
  const url = new URL(walkingLink(b, a));
  assert.equal(url.origin, 'https://www.google.com');
  assert.equal(url.searchParams.get('api'), '1');
  assert.equal(url.searchParams.get('travelmode'), 'walking');
  assert.equal(url.searchParams.get('origin'), `${a.lat},${a.lon}`);
  assert.equal(url.searchParams.get('destination'), `${b.lat},${b.lon}`);
  assert.equal(new URL(walkingLink(b)).searchParams.has('origin'), false);
  assert.equal(distanceKm(a, a), 0);
  assert.ok(distanceKm(a, b) > 0);
});
