export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const latitude = (b.lat - a.lat) * rad;
  const longitude = (b.lon - a.lon) * rad;
  const h = Math.sin(latitude / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(longitude / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function routeKm(stops) {
  return stops.reduce((total, stop, index) => (
    index ? total + distanceKm(stops[index - 1], stop) : total
  ), 0);
}

export function optimize(stops) {
  // Keep the first stop. Find the shortest open route for up to 12 stops.
  const length = stops.length;
  if (length < 3) return stops.slice();
  const distances = stops.map(from => stops.map(to => distanceKm(from, to)));
  if (length > 12) {
    const ordered = [0];
    const remaining = new Set(stops.slice(1).map((_, index) => index + 1));
    while (remaining.size) {
      const current = ordered.at(-1);
      const next = [...remaining].reduce((best, candidate) => (
        distances[current][candidate] < distances[current][best] ? candidate : best
      ));
      remaining.delete(next);
      ordered.push(next);
    }
    const candidate = ordered.map(index => stops[index]);
    return routeKm(candidate) < routeKm(stops) ? candidate : stops.slice();
  }

  const size = 1 << (length - 1);
  const costs = Array.from({ length: size }, () => new Float64Array(length).fill(Infinity));
  const previous = Array.from({ length: size }, () => new Int16Array(length));
  costs[0][0] = 0;
  for (let mask = 0; mask < size; mask++) {
    for (let end = 0; end < length; end++) {
      if (!Number.isFinite(costs[mask][end])) continue;
      for (let next = 1; next < length; next++) {
        const bit = 1 << (next - 1);
        if (mask & bit) continue;
        const candidate = costs[mask][end] + distances[end][next];
        if (candidate < costs[mask | bit][next]) {
          costs[mask | bit][next] = candidate;
          previous[mask | bit][next] = end;
        }
      }
    }
  }

  let mask = size - 1;
  let end = costs[mask].indexOf(Math.min(...costs[mask]));
  const ordered = [stops[end]];
  while (mask) {
    const parent = previous[mask][end];
    mask ^= 1 << (end - 1);
    end = parent;
    ordered.unshift(stops[end]);
  }
  return ordered;
}

export function normalizeTour(ids, validIds) {
  return Array.isArray(ids) ? [...new Set(ids.filter(id => validIds.has(id)))] : [];
}

export function walkingLink(stop, from) {
  const params = new URLSearchParams({
    api: '1', destination: `${stop.lat},${stop.lon}`, travelmode: 'walking',
  });
  if (from) params.set('origin', `${from.lat},${from.lon}`);
  return `https://www.google.com/maps/dir/?${params}`;
}
