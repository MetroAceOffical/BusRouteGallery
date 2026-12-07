const cardinal = new Map([['北行', 0], ['东行', 90], ['南行', 180], ['西行', 270]]);
const xy = ([lng, lat]) => [lng * 94700, lat * 111200];
const bearing = (east, north) => (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
const difference = (a, b) => Math.abs((a - b + 540) % 360 - 180);

function fallbackHeading(stops, index) {
  const stop = stops[index];
  const before = stops.slice(0, index).findLast(item => item.location && item.id !== stop.id);
  const after = stops.slice(index + 1).find(item => item.location && item.id !== stop.id);
  const from = before?.location || stop.location, to = after?.location || stop.location;
  if (!from || !to || from === to) return undefined;
  const [east, north] = xy([to[0] - from[0], to[1] - from[1]]);
  return Math.hypot(east, north) ? bearing(east, north) : undefined;
}

function measurePath(path) {
  const vertices = path.map(xy);
  const length = [0];
  const segments = vertices.slice(1).map(([x, y], index) => {
    const [a, b] = vertices[index];
    const east = x - a, north = y - b;
    const distance = Math.hypot(east, north);
    length.push(length[index] + distance);
    return {a, b, east, north, distance};
  });
  function at(measure) {
    if (measure <= 0) return vertices[0];
    if (measure >= length.at(-1)) return vertices.at(-1);
    let left = 0, right = segments.length - 1;
    while (left < right) {
      const mid = (left + right) >> 1;
      if (length[mid + 1] <= measure) left = mid + 1;
      else right = mid;
    }
    const {a, b, east, north, distance} = segments[left];
    const t = distance ? (measure - length[left]) / distance : 0;
    return [a + t * east, b + t * north];
  }

  // Fit points in stop order. Within 8 m of the best match prefer the earlier passage.
  function project(location, cursor) {
    const [x, y] = xy(location);
    let best = null;
    for (let i = cursor; i < segments.length; i++) {
      const {a, b, east, north, distance} = segments[i];
      if (!distance) continue;
      const t = Math.max(0, Math.min(1, ((x - a) * east + (y - b) * north) / (distance * distance)));
      const separation = Math.hypot(x - a - t * east, y - b - t * north);
      if (!best || separation < best.separation - 8) {
        best = {index: i, separation, measure: length[i] + t * distance};
      }
      if (separation <= 8) break;
    }
    return best;
  }
  return {at, project, total: length.at(-1)};
}

export function headingsFor(direction) {
  const stops = direction.via_stops;
  const track = measurePath(direction.path);
  let cursor = 0;
  return stops.map((stop, index) => {
    const start = index === 0, end = index === stops.length - 1;
    const match = stop.location && track.project(stop.location, cursor);
    if (match && match.separation < 160) cursor = match.index;
    const verified = cardinal.get(stop.travelBearing);
    if (stop.locationStatus === 'screenshot-estimate' && verified != null) return verified;
    if (!match || match.separation > 100) return verified ?? fallbackHeading(stops, index);

    const centre = start ? 0 : end ? track.total : match.measure;
    const from = track.at(start ? centre : centre - 23);
    const to = track.at(end ? centre : centre + 23);
    const east = to[0] - from[0], north = to[1] - from[1];
    if (Math.hypot(east, north) < 5) return verified ?? fallbackHeading(stops, index);
    const angle = bearing(east, north);
    return verified != null && difference(verified, angle) > 80 ? verified : angle;
  });
}

export function hasReturnPlatform(stop, direction, index, other, nameKey) {
  if (!other) return false;
  return other.via_stops.some((candidate, oppositeIndex) => {
    if (candidate.id === stop.id) return true;
    if (candidate.kind !== stop.kind || nameKey(candidate.name) !== nameKey(stop.name)) return false;
    const heading = stop.heading, opposite = candidate.heading;
    if (heading != null && opposite != null && difference(heading, opposite) < 105) return false;
    const neighborsMatch = [-1, 1].some(offset => {
      const adjacent = direction.via_stops[index + offset], reverse = other.via_stops[oppositeIndex - offset];
      return adjacent && reverse && nameKey(adjacent.name) === nameKey(reverse.name);
    });
    if (!stop.location || !candidate.location) return neighborsMatch;
    const [east, north] = xy([candidate.location[0] - stop.location[0], candidate.location[1] - stop.location[1]]);
    return Math.hypot(east, north) <= 300 && ((heading != null && opposite != null) || neighborsMatch);
  });
}

