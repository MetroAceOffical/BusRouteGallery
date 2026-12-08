import {sameTerminus} from './station-rules.mjs';

export const b22JuqianStreet = {
  routeId: 'cz-bus-b22',
  outbound: {id: 'cz-dir-900000024914', from: '常州客运中心[回车场]', to: '西林公园公交枢纽'},
  crs: 'GCJ-02',
  east: [119.964351, 31.780609],
  west: [119.957388, 31.780850],
  hospital: [119.960252, 31.780799],
  adjacentStops: ['鹤园路局前街', '第一医院', '县直街'],
  formerDetour: [
    [119.96661, 31.780378],
    [119.964153, 31.775025],
    [119.960843, 31.784198],
  ],
  roadGeometry: {
    source: {snapshot: '2026-12-07.3', directionId: 'cz-dir-900000024915', vertices: [220, 203]},
    // Verified westbound interior vertices. The outbound direction supplies both endpoints.
    interior: [
      [119.963368, 31.780677], [119.962969, 31.780703], [119.962808, 31.780716],
      [119.96253, 31.780729], [119.962209, 31.780751], [119.961636, 31.780773],
      [119.961476, 31.780777], [119.960964, 31.780790], [119.960898, 31.780790],
      [119.960252, 31.780799], [119.960200, 31.780803], [119.959935, 31.780807],
      [119.959727, 31.780807], [119.959236, 31.780812], [119.957509, 31.780842],
      [119.957452, 31.780842],
    ],
  },
  evidence: 'evidence/B22-常州客运中心出发-局前街.jpg',
  reason: '用户行车图确认从鹤园路转入局前街后连续向西。反向已采集的同一道路经过第一医院，并在两端与去程原接点吻合。',
};

// Local metric scale for central Changzhou.
const vector = (a, b) => [(b[0] - a[0]) * 95000, (b[1] - a[1]) * 111000];
const distance = (a, b) => Math.hypot(...vector(a, b));

function distanceToSegment(point, start, end) {
  const [x, y] = vector(start, end);
  const [px, py] = vector(start, point);
  const projection = (x * px + y * py) / (x * x + y * y || 1);
  const fraction = Math.max(0, Math.min(1, projection));
  return Math.hypot(px - fraction * x, py - fraction * y);
}

function anchorIndex(points, anchor) {
  const hits = [];
  points.forEach((point, index) => {
    const offset = distance(point, anchor);
    if (offset <= 16) hits.push({index, offset});
  });
  // Accept a single visit even when several consecutive vertices lie near the junction.
  if (!hits.length || hits.at(-1).index - hits[0].index + 1 !== hits.length) return -1;
  return hits.reduce((best, hit) => hit.offset < best.offset ? hit : best).index;
}

function followsJuqianStreet(points) {
  const {east, west, hospital} = b22JuqianStreet;
  const minLat = Math.min(east[1], west[1]) - .0002, maxLat = Math.max(east[1], west[1]) + .0002;
  let length = 0, passesHospital = false;
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1], point = points[i];
    if (point[0] > previous[0] + .00007 || point[1] < minLat || point[1] > maxLat) return false;
    length += distance(previous, point);
    passesHospital ||= distanceToSegment(hospital, previous, point) < 24;
  }
  return passesHospital && length < distance(east, west) * 1.15;
}

function matchesFormerDetour(points) {
  const waypoints = b22JuqianStreet.formerDetour;
  let next = 0;
  for (let i = 1; i < points.length; i++) {
    if (distanceToSegment(waypoints[next], points[i - 1], points[i]) > 45) continue;
    if (++next === waypoints.length) return true;
  }
  return false;
}

// Works on normalized input before station headings, comparisons and publishing.
// Review leaves the source intact when the old detour or its replacement is uncertain.
export function applyB22JuqianStreetCorrection(network) {
  const rule = b22JuqianStreet;
  const review = reason => ({network, status: 'review', reason});
  if (network.crs !== rule.crs) return review('坐标系与已核实路段不一致');
  const findDirection = ({from, to}) => network.directions.filter(direction => direction.routeId === rule.routeId &&
    sameTerminus(direction.fromName, from) && sameTerminus(direction.toName, to));
  const departures = findDirection(rule.outbound);
  if (departures.length !== 1) return review('去程方向无法唯一识别');

  const outbound = departures[0], coordinates = outbound.shape.coordinates;
  const east = anchorIndex(coordinates, rule.east), west = anchorIndex(coordinates, rule.west);
  const stopsMatch = outbound.stopNames.some((_, i, names) =>
    rule.adjacentStops.every((name, offset) => sameTerminus(names[i + offset], name)));
  if (east < 0 || west <= east || !stopsMatch) return review('去程锚点或局前街相邻站序有变化');
  const segment = coordinates.slice(east, west + 1);
  if (followsJuqianStreet(segment)) return {network, status: 'already-correct'};
  if (!matchesFormerDetour(segment)) return review('去程路段与已确认的旧绕行不同');
  if (outbound.shape.sections?.length) return review('去程有分段标注，需核对其与修正区段的关系');

  const interior = rule.roadGeometry.interior.map(point => [...point]);
  if (!followsJuqianStreet([coordinates[east], ...interior, coordinates[west]])) return review('已核实路段与去程锚点无法衔接');

  const shape = {...outbound.shape, coordinates: [...coordinates.slice(0, east + 1), ...interior, ...coordinates.slice(west)]};
  const directions = network.directions.map(direction => direction === outbound ? {...direction, shape} : direction);
  return {network: {...network, directions}, status: 'applied'};
}
