import {stationParts} from './station-name.mjs';
import {hasReturnPlatform, headingsFor} from './stop-direction.mjs';

const byId = items => new Map(items.map(item => [item.id, item]));
const nameKey = text => text.normalize('NFKC').replace(/\s+/gu, '').toUpperCase();
const stopKey = name => nameKey(stationParts(name).name);
const routeKey = name => nameKey(name).split('路', 1)[0];
const byName = new Intl.Collator('zh-CN', {numeric: true});

export const shortStopName = name => name.replace(/\[B\]$/u, '');

export function readNetwork(data) {
  if (data.dataKind !== 'operational-baseline' || data.crs !== 'GCJ-02') throw new Error('不能读取线网版本');
  const routes = byId(data.routes);
  const platforms = byId(data.platforms);
  const rail = byId(data.metroStops);
  const railLines = byId(data.metroLines);
  const terminalIds = new Set();
  const directions = byId(data.directions.map(direction => {
    const route = routes.get(direction.routeId);
    const {platformIds, stopNames, shape} = direction;
    terminalIds.add(platformIds[0]);
    terminalIds.add(platformIds.at(-1));
    return {
      ...direction, route, ready: true, name: route.name,
      start_stop: shortStopName(direction.fromName), end_stop: shortStopName(direction.toName),
      path: shape.coordinates,
      via_stops: platformIds.map((id, i) => ({...platforms.get(id), name: shortStopName(stopNames[i])})),
      adjustments: new Map((direction.temporaryCalls || []).map(call => [call.stopIndex, call.reason])),
      detours: shape.sections.filter(part => part.temporary && part.method !== 'operating-extent'),
    };
  }));
  const byPlatform = new Map();
  for (const direction of directions.values()) {
    const headings = headingsFor(direction);
    direction.via_stops.forEach((stop, index) => { stop.heading = headings[index]; });
  }
  for (const direction of directions.values()) {
    const other = directions.get(direction.route.directionIds.find(id => id !== direction.id));
    direction.via_stops.forEach((stop, index) => {
      stop.one = !hasReturnPlatform(stop, direction, index, other, stopKey);
      const calls = byPlatform.get(stop.id) || [];
      calls.push({direction, stop, index, boardable: index < direction.via_stops.length - 1 && !stop.name.includes('下客')});
      byPlatform.set(stop.id, calls);
    });
  }

  function stationSymbol(platformId, focused, activeDirections, locatedOccurrence) {
    const calls = byPlatform.get(platformId) || [];
    const focus = calls.find(call => call.direction.id === focused && call.index === locatedOccurrence)
      || calls.find(call => call.direction.id === focused);
    const relevant = focus ? [focus] : calls;
    const needles = relevant.filter(call => call.stop.one && Number.isFinite(call.stop.heading));
    const arrow = needles.find(call => activeDirections.has(call.direction.id)) || needles[0];
    const shape = !arrow ? 'ring' : relevant.some(call => !call.stop.one) ? 'mixed' : 'arrow';
    const transfer = new Set(calls.map(call => call.direction.routeId)).size > 1 && calls.some(call => call.boardable);
    return {shape, transfer, heading: arrow?.stop.heading,
      call: focus || arrow || relevant.find(call => activeDirections.has(call.direction.id)) || relevant[0]};
  }
  const searchNames = new Map([...platforms.values()].map(stop => {
    const names = new Set([stop.name, ...(stop.aliases || []), ...byPlatform.get(stop.id).map(call => call.stop.name)]);
    return [stop.id, [...names].flatMap(full => {
      const {name, subtitle} = stationParts(full);
      return [nameKey(full), nameKey(name + subtitle), ...subtitle.split(' · ').map(nameKey)];
    })];
  }));
  const routeList = [...routes.values()].sort((a, b) => byName.compare(a.name, b.name));
  function platformCalls(id) {
    const calls = new Map();
    for (const call of byPlatform.get(id) || []) {
      if (!calls.has(call.direction.id)) calls.set(call.direction.id, call);
    }
    return [...calls.values()]
      .sort((a, b) => byName.compare(a.direction.route.name, b.direction.route.name));
  }
  function platformBearing(platform) {
    if (platform.travelBearing) return platform.travelBearing;
    const calls = platformCalls(platform.id);
    const bearings = new Set(calls.filter(call => Number.isFinite(call.stop.heading))
      .map(call => ['北行', '东行', '南行', '西行'][Math.round(call.stop.heading / 90 + 4) % 4]));
    return bearings.size === 1 ? [...bearings][0] : '';
  }
  function describeStation(platform, preferred) {
    const types = [platform.travelBearing, platform.kind === 'brt' ? 'BRT 专用站' : '常规站'];
    if (!platform.location) types.push('站位待核');
    if (!platform.travelBearing) {
      const calls = byPlatform.get(platform.id) || [];
      const one = preferred || calls.find(({boardable}) => boardable) || calls[0];
      if (one) types.push(one.boardable ? '往' + stationParts(one.direction.end_stop).name : '终到下客');
    }
    return types.filter(Boolean).join(' · ');
  }
  function search(term) {
    const key = nameKey(term);
    const exact = routeList.find(route => nameKey(route.name) === key || routeKey(route.name) === key);
    const buses = exact ? [exact] : routeList.filter(route => nameKey(route.name).includes(key));
    const stops = [...platforms.values()].filter(stop => searchNames.get(stop.id).some(name => name.includes(key)))
      .sort((a, b) => Number(b.kind === 'brt') - Number(a.kind === 'brt')
        || byName.compare(a.name, b.name)
        || Number(Boolean(b.location)) - Number(Boolean(a.location))
        || byName.compare(describeStation(a), describeStation(b)));
    const metro = [...rail.values()].filter(stop => nameKey(stop.name).includes(key) || nameKey(stop.name + '地铁站') === key);
    const exactStops = stops.filter(stop => [stop.name, ...(stop.aliases || [])]
      .some(name => nameKey(name) === key || stopKey(name) === key));
    return {exact, buses, stops, metro, exactStops};
  }
  return {data, routes, routeList, platforms, directions, rail, railLines, byPlatform, platformCalls, platformBearing,
    stationSymbol, describeStation, search, terminalIds};
}

