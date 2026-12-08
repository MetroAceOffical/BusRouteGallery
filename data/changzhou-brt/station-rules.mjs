import {stationParts} from '../../gallery/station-name.mjs';
import {roadsideTermini, terminalFacilities} from './terminal-facilities.mjs?v=20261208-4';

// Network rules shared by the display and future snapshot importers.
export const coachCenterRule = {
  hub: '常州客运中心',
  departureName: '常州客运中心[回车场]',
  anchorRouteId: 'cz-bus-b10',
  confirmedOn: '2026-12-08',
  radiusMeters: 80,
  departures: [
    {platformId: 'cz-p-e318c108bc0c4a', routeId: 'cz-bus-b10', to: '常州北站[回车场]', location: [119.972188, 31.787292]},
    {platformId: 'cz-p-3e80629f57d7d8', routeId: 'cz-bus-b22', to: '西林公园公交枢纽', location: [119.97187, 31.787245]},
    {platformId: 'cz-p-d2edc939d009de', routeId: 'cz-bus-2', to: '滆湖路花园街(地铁科教城北站)', location: [119.971952, 31.786741]},
  ],
  alighting: {platformId: 'cz-p-c4e647e51f9679', name: '常州客运中心[下客站]', location: [119.972559, 31.786615]},
};

export const triangleCorrection = {
  name: '三角场',
  location: [119.989345, 31.77832],
  platformId: 'cz-p-dffd6967d3a8e4',
  previousB2: {platformId: 'cz-p-2850bb49fe401c', location: [119.991253, 31.777413]},
  directions: [
    {routeId: 'cz-bus-b2', directionId: 'cz-dir-320400010935'},
    {routeId: 'cz-bus-h1', directionId: 'cz-dir-320400011079'},
    {routeId: 'cz-bus-b23', directionId: 'cz-dir-320400010941'},
  ],
  evidence: {
    snapshot: '2026-12-07.3',
    file: '2026-12-07.3/scope.json',
    record: 'platformReconciliation.coordinateCorrections',
    reason: '用户核实 B2、H1、B23 同站台，三个运营方向的轨迹均经过共享位置。',
  },
};

const standardName = name => (name || '').normalize('NFKC').replace(/\s+/gu, '')
  .replace(/[（(【]/gu, '[').replace(/[）)】]/gu, ']').replace(/\[B\]$/u, '');
export function sameTerminus(actual, expected) {
  const name = standardName(actual), full = standardName(expected);
  // The source can omit a terminus qualifier; the physical platform must match in full.
  return name === full || name === full.split('[', 1)[0];
}
function near(location, [lng, lat], meters) {
  return Boolean(location && Math.hypot((location[0] - lng) * 95000, (location[1] - lat) * 111000) <= meters);
}

// Return actual IDs from this network, leaving its platform positions and route sequences intact.
export function resolveCoachCenter({platforms, directions}) {
  const rule = coachCenterRule;
  function matchPlatform(record, name, qualifies) {
    const candidates = platforms.filter(platform => standardName(platform.name) === standardName(name) &&
      near(platform.location, record.location, rule.radiusMeters) && qualifies(platform.id));
    return candidates.find(platform => platform.id === record.platformId) ||
      (candidates.length === 1 ? candidates[0] : null);
  }
  const boards = rule.departures.map(member => matchPlatform(member, rule.departureName, id =>
    directions.some(direction => direction.routeId === member.routeId && direction.platformIds[0] === id &&
      sameTerminus(direction.fromName, rule.departureName) && sameTerminus(direction.toName, member.to))));
  const boardingIds = boards.map(board => board?.id);
  if (boardingIds.some(id => !id) || new Set(boardingIds).size !== rule.departures.length) return null;
  const anchorId = boardingIds[rule.departures.findIndex(member => member.routeId === rule.anchorRouteId)];
  const alighting = matchPlatform(rule.alighting, rule.alighting.name, id => rule.departures.every(member =>
    directions.some(direction => direction.routeId === member.routeId && direction.platformIds.at(-1) === id &&
      sameTerminus(direction.toName, rule.alighting.name))));
  return {anchorId, boardingIds, alightingId: alighting?.id};
}

function distanceMeters([aLng, aLat], [bLng, bLat]) {
  const longitudeScale = Math.cos((aLat + bLat) * Math.PI / 360);
  return Math.hypot((aLng - bLng) * longitudeScale, aLat - bLat) * 111195;
}

// Resolve against normalized input before comparison and publication. IDs in this
// output refer to this input only. Physical platform and direction records stay intact.
export function resolveStationGroups(data) {
  const departures = new Set(data.directions.map(direction => direction.platformIds[0]));
  const arrivals = new Set(data.directions.map(direction => direction.platformIds.at(-1)));
  const points = data.platforms.filter(platform => platform.location && (departures.has(platform.id) || arrivals.has(platform.id)));
  const coach = resolveCoachCenter(data);
  const groups = coach ? [{name: coachCenterRule.departureName, anchorId: coach.anchorId,
    memberIds: coach.boardingIds, alightingId: coach.alightingId}] : [];
  const claimed = new Set(coach ? [...coach.boardingIds, coach.alightingId] : []);
  const departurePriority = (a, b) => Number(departures.has(b.id)) - Number(departures.has(a.id)) ||
    Number(b.kind === 'brt') - Number(a.kind === 'brt');

  for (const {name, aliases = [], center, radius, fullName, directionSuffix, area, maxSpan = 150} of terminalFacilities) {
    const primaryNames = new Set([name, ...aliases].map(standardName));
    const members = points.filter(point => {
      const full = standardName(point.name);
      const primary = full.split('[', 1)[0];
      const matchesName = fullName ? full === standardName(fullName) :
        primaryNames.has(directionSuffix ? primary.replace(/[东西南北]行$/u, '') : primary);
      return !claimed.has(point.id) && matchesName && distanceMeters(point.location, center) <= radius;
    });
    for (const member of members) claimed.add(member.id);
    if (members.length < 2 || members.some((a, i) => members.slice(i + 1)
      .some(b => distanceMeters(a.location, b.location) > maxSpan))) continue;
    const anchors = [...members].sort((a, b) => departurePriority(a, b) ||
      distanceMeters(a.location, center) - distanceMeters(b.location, center));
    groups.push({name, aliases, anchorId: anchors[0].id, memberIds: members.map(point => point.id), ...(area ? {area} : {})});
  }
  const primaryName = name => standardName(stationParts(name).name);
  const roads = new Map(roadsideTermini.map(name => [primaryName(name), {name, members: []}]));
  for (const point of points) {
    if (!claimed.has(point.id)) roads.get(primaryName(point.name))?.members.push(point);
  }
  for (const {name, members} of roads.values()) {
    if (members.length < 2) continue;
    const anchors = [...members].sort((a, b) => departurePriority(a, b) ||
      a.location[0] - b.location[0] || a.location[1] - b.location[1]);
    groups.push({name, display: 'roadside', anchorId: anchors[0].id, memberIds: members.map(point => point.id)});
  }
  return groups;
}
