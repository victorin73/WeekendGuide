import { normalizeTour, optimize, routeKm, walkingLink } from './tour.js';

const byId = id => document.getElementById(id);
const view = byId('view');
const status = byId('status');
const citySelect = byId('city');
const featured = byId('featured-cities');
const nav = byId('nav');
const mapPanel = byId('map-panel');
const mapCaption = byId('map-caption');
const storageKey = 'weekendguide.v1';
const featuredIds = ['cluj-napoca', 'sibiu', 'brasov', 'alba-iulia'];
const formatNumber = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 });

let cities = [];
let city;
let attractions = [];
let byAttractionId = new Map();
let tour = [];
let visited = new Set();
let category = '';
let query = '';
let activeView = 'discover';
let activeStop;
let map;
let layers;
let markers = new Map();
let storageAvailable = true;
const saved = readStorage();

function readStorage() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function persist() {
  saved.city = city.id;
  saved.tours = { ...saved.tours, [city.id]: { tour, visited: [...visited], category } };
  try {
    localStorage.setItem(storageKey, JSON.stringify(saved));
  } catch {
    storageAvailable = false;
  }
}

function announce(message = '') {
  status.textContent = message || (storageAvailable ? '' : 'Salvarea locală este indisponibilă în acest browser.');
}

function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function button(label, action, id, options = {}) {
  const attributes = { type: 'button', 'data-action': action, ...options };
  if (id) attributes['data-id'] = id;
  return element('button', attributes, label);
}

function externalLink(label, href, attributes = {}) {
  return element('a', { href, target: '_blank', rel: 'noopener noreferrer', ...attributes }, label);
}

function heading(label) {
  return element('h2', { id: 'view-title', tabindex: '-1' }, label);
}

function empty(message, action, label) {
  return element('div', { class: 'card empty' }, element('p', {}, message),
    button(label, action, null, { class: 'primary' }));
}

async function loadJSON(file) {
  const response = await fetch(file, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  return response.json();
}

function renderCities() {
  citySelect.replaceChildren(...cities.map(destination => element('option', {
    value: destination.id,
    ...(destination.status !== 'available' ? { disabled: '' } : {}),
  }, destination.name + (destination.status === 'available' ? '' : ' · În pregătire'))));
  citySelect.value = city.id;
  citySelect.disabled = false;
  featured.replaceChildren(...featuredIds.map(id => cities.find(entry => entry.id === id))
    .filter(Boolean).map(destination => {
      const content = [element('strong', {}, destination.name), element('small', {},
        destination.status === 'available' ? 'Disponibil acum' : 'În pregătire')];
      return destination.status === 'available'
        ? element('button', { type: 'button', class: 'destination', 'data-city': destination.id,
          'aria-pressed': String(city.id === destination.id) }, ...content)
        : element('div', { class: 'destination' }, ...content);
    }));
}

async function openCity(destination) {
  if (!destination || destination.id === city?.id) return;
  const catalog = await loadJSON(destination.file);
  const local = saved.tours?.[destination.id];
  city = destination;
  attractions = catalog.attractions;
  byAttractionId = new Map(attractions.map(point => [point.id, point]));
  tour = normalizeTour(local?.tour, byAttractionId);
  visited = new Set(normalizeTour(local?.visited, new Set(tour)));
  category = attractions.some(point => point.category === local?.category) ? local.category : '';
  query = '';
  activeStop = undefined;
  renderCities();
}

function searchText(text) {
  return text.toLocaleLowerCase('ro').normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

function filteredAttractions() {
  return attractions.filter(point => (!category || point.category === category)
    && searchText(`${point.name} ${point.address}`).includes(searchText(query.trim())));
}

function attractionCard(point, inMode = false) {
  const content = element('div', { class: 'card-content' },
    element('h3', {}, point.name),
    element('p', { class: 'muted' }, `${point.category} · ${point.minutes} min · ${point.address}`),
    element('p', {}, point.story),
    element('dl', {}, element('dt', {}, 'Program'), element('dd', {}, point.hours),
      element('dt', {}, 'Intrare'), element('dd', {}, point.price)));
  if (point.note) content.append(element('p', { class: 'muted' }, point.note));
  const sources = element('div', { class: 'source-links' },
    ...point.sources.map(source => externalLink(source.label, source.url)));
  content.append(sources);

  const actions = element('div', { class: 'actions' });
  if (inMode) {
    actions.append(externalLink('Mergi pe jos cu Google Maps', walkingLink(point), { class: 'button' }),
      button(visited.has(point.id) ? 'Anulează vizita' : 'Marchează ca vizitat', 'visited', point.id,
        { class: 'primary', 'aria-pressed': String(visited.has(point.id)) }));
    if (point.audio) {
      const player = element('audio', { controls: '', preload: 'none', src: point.audio,
        'aria-label': `Ghid audio în română: ${point.name}` });
      player.addEventListener('error', () => announce('Ghidul audio nu se poate încărca. Poți citi povestea de mai sus.'));
      content.append(element('p', {}, 'Ghid audio în română'), player);
    }
  } else {
    actions.append(button(tour.includes(point.id) ? 'Scoate din tur' : 'Adaugă în tur', 'toggle', point.id,
      { class: tour.includes(point.id) ? '' : 'primary', 'aria-pressed': String(tour.includes(point.id)) }),
    button('Vezi pe hartă', 'map', point.id));
  }
  content.append(actions);

  const card = element('article', { class: 'card' });
  if (point.photo) {
    const image = element('img', { src: point.photo.url, alt: point.name, loading: 'lazy', decoding: 'async' });
    image.addEventListener('error', () => { image.hidden = true; image.style.display = 'none'; });
    card.append(element('figure', {}, image, element('figcaption', {},
      externalLink(point.photo.author, point.photo.page), ' · ',
      externalLink(point.photo.license, point.photo.licenseUrl), ' · imagine redimensionată')));
  }
  card.append(content);
  return card;
}

function renderDiscover() {
  const search = element('input', { id: 'search', type: 'search', placeholder: 'Nume sau adresă' });
  search.value = query;
  const categories = [...new Set(attractions.map(point => point.category))];
  const filter = element('select', { id: 'category' }, element('option', { value: '' }, 'Toate'),
    ...categories.map(name => element('option', { value: name }, name)));
  filter.value = category;
  const count = element('p', { id: 'result-count', class: 'muted', role: 'status' });
  const results = element('div', { class: 'grid' });
  function showResults() {
    const points = filteredAttractions();
    count.textContent = points.length === 1 ? '1 obiectiv' : `${points.length} obiective`;
    results.replaceChildren(...points.map(point => attractionCard(point)));
    if (!points.length) results.append(element('p', {}, 'Niciun obiectiv nu corespunde căutării.'));
    renderMap(points);
  }
  search.addEventListener('input', () => { query = search.value; showResults(); });
  filter.addEventListener('change', () => { category = filter.value; persist(); showResults(); });
  view.replaceChildren(heading(`Descoperă ${city.name}`),
    element('div', { class: 'filters' }, element('label', {}, 'Caută obiective', search),
      element('label', {}, 'Categorie', filter)), count, results);
  showResults();
}

function routeSummary(stops) {
  const minutes = stops.reduce((total, point) => total + point.minutes, 0);
  const length = stops.length;
  return `${length} ${length === 1 ? 'oprire' : 'opriri'} · ${minutes} min de vizitare · ${formatNumber.format(routeKm(stops))} km în linie dreaptă`;
}

function renderTour() {
  view.replaceChildren(heading('My Tour'));
  const stops = tour.map(id => byAttractionId.get(id));
  if (!stops.length) {
    view.append(empty('Adaugă obiective din Discover pentru a construi turul.', 'discover', 'Descoperă obiective'));
    renderMap([]);
    return;
  }
  const list = element('ol', { class: 'stops' }, ...stops.map((point, index) => {
    const label = point.name;
    return element('li', { class: 'card stop' },
      element('div', {}, element('h3', {}, `${index + 1}. ${label}`),
        element('small', {}, `${point.minutes} min${visited.has(point.id) ? ' · Vizitat' : ''}`)),
      element('div', { class: 'actions' },
        button('↑', 'up', point.id, { 'aria-label': `Mută mai sus: ${label}`, ...(index === 0 ? { disabled: '' } : {}) }),
        button('↓', 'down', point.id, { 'aria-label': `Mută mai jos: ${label}`, ...(index === stops.length - 1 ? { disabled: '' } : {}) }),
        button('Scoate', 'toggle', point.id, { 'aria-label': `Scoate din tur: ${label}` })));
  }));
  view.append(element('p', {}, routeSummary(stops)),
    element('div', { class: 'actions' }, button('Pornește turul', 'mode', null, { class: 'primary' }),
      button('Optimizează ordinea', 'optimize', null, stops.length < 3 ? { disabled: '' } : {}),
      button('Distribuie turul', 'share')),
    element('div', { id: 'share-result' }), list);
  renderMap(stops);
}

function renderMode() {
  view.replaceChildren(heading('Tour Mode'));
  const stops = tour.map(id => byAttractionId.get(id));
  if (!stops.length) {
    view.append(empty('După ce adaugi obiective, poți porni turul de aici.', 'discover', 'Descoperă obiective'));
    renderMap([]);
    return;
  }
  if (!tour.includes(activeStop)) activeStop = tour.find(id => !visited.has(id)) ?? tour[0];
  const index = tour.indexOf(activeStop);
  view.append(element('p', {}, `Oprirea ${index + 1} din ${stops.length} · ${visited.size} vizitate`));
  if (visited.size === stops.length) view.append(element('p', {}, 'Ai terminat turul!'));
  view.append(element('div', { class: 'actions' },
    button('← Anterioară', 'previous', null, index === 0 ? { disabled: '' } : {}),
    button('Următoare →', 'next', null, index === stops.length - 1 ? { disabled: '' } : {})),
    attractionCard(stops[index], true));
  renderMap(stops, stops[index]);
}

function renderMap(points, current) {
  mapPanel.hidden = !points.length;
  if (!points.length) return;
  if (!window.L) {
    mapCaption.textContent = 'Harta interactivă nu s-a încărcat. Cu Google Maps poți deschide fiecare oprire din Tour Mode.';
    return;
  }

  if (!map) {
    map = L.map('map', { scrollWheelZoom: false });
    layers = L.layerGroup().addTo(map);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    });
    tiles.on('tileerror', () => { byId('map-warning').hidden = false; });
    tiles.on('tileload', () => { byId('map-warning').hidden = true; });
    tiles.addTo(map);
  }
  markers = new Map();
  layers.clearLayers();
  const isTour = activeView !== 'discover';
  points.forEach((point, index) => {
    const marker = L.marker([point.lat, point.lon], {
      title: point.name, alt: point.name,
      icon: L.divIcon({ className: 'map-pin', iconSize: [28, 28], iconAnchor: [14, 14],
        html: `<span class="map-number${isTour && visited.has(point.id) ? ' visited' : ''}">${isTour ? index + 1 : '•'}</span>` }),
    }).bindPopup(element('div', {}, element('strong', {}, point.name), element('br'),
      externalLink('Google Maps · pe jos', walkingLink(point))));
    markers.set(point.id, marker.addTo(layers));
  });

  if (isTour && points.length > 1) {
    L.polyline(points.map(point => [point.lat, point.lon]), {
      color: '#17695f', weight: 3, dashArray: '6 7', interactive: false,
    }).addTo(layers);
  }
  map.invalidateSize();
  if (current) map.setView([current.lat, current.lon], 16);
  else map.fitBounds(points.map(point => [point.lat, point.lon]), { padding: [24, 24], maxZoom: 16 });
  mapCaption.textContent = isTour
    ? 'Linia punctată arată ordinea opririlor. Pentru indicații pietonale, deschide Google Maps.'
    : 'Selectează un punct pentru adresa pe hartă și indicații pietonale.';
}

function render(focusTarget) {
  view.removeAttribute('aria-busy');
  byId('tour-count').textContent = tour.length ? `(${tour.length})` : '';
  for (const tab of nav.querySelectorAll('button[data-view]')) {
    if (tab.dataset.view === activeView) tab.setAttribute('aria-current', 'true');
    else tab.removeAttribute('aria-current');
  }
  if (activeView === 'discover') renderDiscover();
  if (activeView === 'tour') renderTour();
  if (activeView === 'mode') renderMode();
  if (focusTarget) {
    const control = view.querySelector(focusTarget);
    (control && !control.disabled ? control : byId('view-title')).focus({ preventScroll: true });
  }
}

function stopAudio() {
  view.querySelector('audio')?.pause();
}

function setView(next) {
  stopAudio();
  if (activeView !== 'mode' && next === 'mode') activeStop = tour.find(id => !visited.has(id)) ?? tour[0];
  activeView = next;
  announce();
  render('#view-title');
  if (byId('view-title').getBoundingClientRect().top < nav.getBoundingClientRect().bottom) {
    byId('view-title').scrollIntoView();
  }
}

function shareUrl() {
  const url = new URL(location.pathname, location.origin);
  url.hash = new URLSearchParams({ city: city.id, tour: tour.join(',') }).toString();
  return url.href;
}

async function shareTour() {
  const url = shareUrl();
  const result = byId('share-result');
  if (navigator.share) {
    try {
      await navigator.share({ title: `WeekendGuide · ${city.name}`, url });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  if (!result.isConnected) return;
  const input = element('input', { type: 'url', readonly: '', value: url });
  result.replaceChildren(element('label', { class: 'share-field' }, 'Linkul turului', input),
    button('Copiază linkul', 'copy'));
  input.focus();
  input.select();
  announce();
}

async function copyTour() {
  const input = byId('share-result').querySelector('input');
  try {
    await navigator.clipboard.writeText(input.value);
    announce('Link copiat.');
  } catch {
    input.focus();
    input.select();
    announce('Link selectat. Copiază-l din meniul browserului.');
  }
}

function toggleStop(id) {
  if (tour.includes(id)) {
    tour = tour.filter(stop => stop !== id);
    visited.delete(id);
    return `${byAttractionId.get(id).name} a fost scos din tur.`;
  }
  tour.push(id);
  return `${byAttractionId.get(id).name} a fost adăugat în tur.`;
}

function moveStop(id, offset) {
  const index = tour.indexOf(id);
  const destination = index + offset;
  if (destination < 0 || destination >= tour.length) return;
  [tour[index], tour[destination]] = [tour[destination], tour[index]];
}

function toggleVisited(id) {
  if (visited.has(id)) {
    visited.delete(id);
    return 'Vizita a fost anulată.';
  }
  visited.add(id);
  return 'Oprire marcată ca vizitată.';
}

view.addEventListener('click', event => {
  const control = event.target.closest('button[data-action]');
  if (!control) return;
  const { action, id } = control.dataset;
  if (['discover', 'mode'].includes(action)) return setView(action);
  if (action === 'share') return void shareTour();
  if (action === 'copy') return void copyTour();
  if (action === 'map') {
    mapPanel.scrollIntoView({ block: 'center' });
    const marker = markers.get(id);
    if (marker) {
      map.setView(marker.getLatLng(), 16);
      marker.openPopup();
    }
    byId('map-title').setAttribute('tabindex', '-1');
    byId('map-title').focus({ preventScroll: true });
    return;
  }
  if (action === 'previous' || action === 'next') {
    stopAudio();
    activeStop = tour[tour.indexOf(activeStop) + (action === 'next' ? 1 : -1)];
    render(`[data-action="${action}"]`);
    return;
  }

  let message = '';
  if (action === 'toggle') message = toggleStop(id);
  if (action === 'visited') {
    stopAudio();
    message = toggleVisited(id);
  }
  if (action === 'up' || action === 'down') moveStop(id, action === 'up' ? -1 : 1);
  if (action === 'optimize') {
    tour = optimize(tour.map(stop => byAttractionId.get(stop))).map(point => point.id);
    message = 'Ordinea a fost optimizată. Prima oprire a rămas aceeași.';
  }
  persist();
  announce(message);
  render(`[data-action="${action}"]${id ? `[data-id="${CSS.escape(id)}"]` : ''}`);
});

nav.addEventListener('click', event => {
  const tab = event.target.closest('button[data-view]');
  if (tab && city) setView(tab.dataset.view);
});

async function selectCity(id) {
  const destination = cities.find(entry => entry.id === id && entry.status === 'available');
  try {
    await openCity(destination);
    persist();
    setView('discover');
  } catch (error) {
    console.error(error);
    citySelect.value = city.id;
    announce('Destinația nu s-a putut încărca. Încearcă din nou.');
  }
}

citySelect.addEventListener('change', () => void selectCity(citySelect.value));
featured.addEventListener('click', event => {
  const control = event.target.closest('button[data-city]');
  if (control) void selectCity(control.dataset.city);
});

function sharedDestination(params) {
  return params.has('tour') && cities.find(entry => entry.status === 'available' && entry.id === params.get('city'));
}

async function openSharedLink() {
  const params = new URLSearchParams(location.hash.slice(1));
  byId('shared-prompt')?.remove();
  if (!params.has('tour')) return false;
  const destination = sharedDestination(params);
  if (destination) {
    await openCity(destination);
    const imported = normalizeTour(params.get('tour').split(','), byAttractionId);
    if (imported.length) {
      if (tour.length && tour.join(',') !== imported.join(',')) {
        render();
        view.before(element('div', { class: 'card empty', id: 'shared-prompt' },
          element('p', {}, `Ai deschis un tur distribuit cu ${imported.length} opriri. Îl poți încărca în locul turului salvat.`),
          element('div', { class: 'actions' },
            element('button', { id: 'import-tour', type: 'button', class: 'primary' }, 'Încarcă turul distribuit'),
            element('button', { id: 'keep-tour', type: 'button' }, 'Păstrează turul meu'))));
        byId('import-tour').addEventListener('click', () => applySharedTour(imported), { once: true });
        byId('keep-tour').addEventListener('click', () => {
          clearSharedLink();
          byId('shared-prompt').remove();
          byId('view-title').focus();
        }, { once: true });
      } else {
        applySharedTour(imported);
      }
      return true;
    }
  }
  clearSharedLink();
  announce('Linkul distribuit nu conține un tur valid.');
  return false;
}

async function start() {
  cities = await loadJSON('./data/cities.json');
  const available = cities.filter(entry => entry.status === 'available');
  const destination = sharedDestination(new URLSearchParams(location.hash.slice(1)))
    || available.find(entry => entry.id === saved.city) || available[0];
  await openCity(destination);
  if (!await openSharedLink()) render();
}

window.addEventListener('hashchange', () => {
  if (!city) return;
  openSharedLink().catch(error => {
    console.error(error);
    announce('Turul distribuit nu s-a putut încărca.');
  });
});

function clearSharedLink() {
  history.replaceState(null, '', location.pathname + location.search);
}

function applySharedTour(imported) {
  byId('shared-prompt')?.remove();
  if (tour.join(',') !== imported.join(',')) visited.clear();
  tour = imported;
  persist();
  if (storageAvailable) clearSharedLink();
  setView('tour');
  announce('Turul distribuit a fost încărcat.');
}

start().catch(error => {
  console.error(error);
  view.removeAttribute('aria-busy');
  view.replaceChildren(heading('Ghidul nu s-a încărcat'),
    element('p', {}, 'Verifică conexiunea, apoi reîncarcă pagina.'));
});
window.addEventListener('load', () => {
  if (city && !map && window.L) render();
}, { once: true });
