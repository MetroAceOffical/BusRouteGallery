import {resolveStationGroups} from '../data/changzhou-brt/station-rules.mjs?v=20261208-4';
import {applyB22JuqianStreetCorrection} from '../data/changzhou-brt/route-rules.mjs';
import {stationParts} from './station-name.mjs';
import {hasReturnPlatform, headingsFor} from './stop-direction.mjs';

const byId = items => new Map(items.map(item => [item.id, item]));
const nameKey = text => text.normalize('NFKC').replace(/\s+/gu, '').toUpperCase();
const stopKey = name => nameKey(stationParts(name).name);
const routeKey = name => nameKey(name).split('路', 1)[0];
const byName = new Intl.Collator('zh-CN', {numeric: true});

export const shortStopName = name => name.replace(/\[B\]$/u, '');

export function readNetwork(raw) {
  if (raw.dataKind !== 'operational-baseline' || raw.crs !== 'GCJ-02') throw new Error('不能读取线网版本');
  const {network: data} = applyB22JuqianStreetCorrection(raw);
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

  const stationEntries = new Map(platforms);
  const entriesByMember = new Map(), linkedBoardingEntries = new Map();
  for (const {name, anchorId, memberIds, aliases = [], alightingId, area, display} of resolveStationGroups(data)) {
    const members = memberIds.map(id => platforms.get(id));
    const entry = {...platforms.get(anchorId), name, memberIds, area, display, travelBearing: undefined, searchAliases: aliases,
      aliases: [...new Set(members.flatMap(stop => stop.aliases || []))],
      metroStopIds: [...new Set(members.flatMap(stop => stop.metroStopIds))]};
    for (const id of memberIds) {
      stationEntries.delete(id);
      entriesByMember.set(id, entry);
    }
    stationEntries.set(anchorId, entry);
    if (alightingId) linkedBoardingEntries.set(alightingId, entry);
  }
  function stationEntry(id) {
    return entriesByMember.get(id) || stationEntries.get(id);
  }
  function linkedBoardingEntry(id) {
    return linkedBoardingEntries.get(id);
  }

  function stationSymbol(platformId, focused, activeDirections, locatedOccurrence) {
    const entry = stationEntries.get(platformId);
    if (entry?.memberIds && locatedOccurrence == null) {
      const calls = platformCalls(platformId);
      return {shape: 'ring', transfer: new Set(calls.map(call => call.direction.routeId)).size > 1 &&
        calls.some(call => call.boardable), call: calls.find(call => call.direction.id === focused)};
    }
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
    const names = new Set([stop.name, ...(stop.aliases || []), ...(byPlatform.get(stop.id) || []).map(call => call.stop.name)]);
    return [stop.id, [...names].flatMap(full => {
      const {name, subtitle} = stationParts(full);
      return [nameKey(full), nameKey(name + subtitle), ...subtitle.split(' · ').map(nameKey)];
    })];
  }));
  const routeList = [...routes.values()].sort((a, b) => byName.compare(a.name, b.name));
  function platformCalls(id) {
    const calls = new Map();
    const group = stationEntries.get(id)?.memberIds;
    const physicalIds = group || [id];
    for (const call of physicalIds.flatMap(physicalId => byPlatform.get(physicalId) || [])) {
      const key = group ? call.direction.id + ':' + call.index : call.direction.id;
      if (!calls.has(key)) calls.set(key, call);
    }
    return [...calls.values()]
      .sort((a, b) => byName.compare(a.direction.route.name, b.direction.route.name) ||
        (group ? Number(b.boardable) - Number(a.boardable) || a.index - b.index : 0));
  }
  function platformBearing(platform) {
    if (platform.memberIds) return '';
    if (platform.travelBearing) return platform.travelBearing;
    const calls = platformCalls(platform.id);
    const bearings = new Set(calls.filter(call => Number.isFinite(call.stop.heading))
      .map(call => ['北行', '东行', '南行', '西行'][Math.round(call.stop.heading / 90 + 4) % 4]));
    return bearings.size === 1 ? [...bearings][0] : '';
  }
  function describeStation(platform, preferred) {
    if (platform.memberIds) return (platform.display === 'roadside' ? '路边首末站' : '同一场站') + ' · ' + platform.memberIds.length + ' 个站位';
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
    const namesOf = stop => [stop.name, ...(stop.aliases || []), ...(stop.searchAliases || []),
      ...(stop.memberIds || []).map(id => platforms.get(id).name)];
    const stops = [...stationEntries.values()].filter(stop =>
      (stop.memberIds || [stop.id]).some(id => searchNames.get(id).some(name => name.includes(key))) ||
      namesOf(stop).some(name => nameKey(name).includes(key)))
      .sort((a, b) => Number(b.kind === 'brt') - Number(a.kind === 'brt')
        || byName.compare(a.name, b.name)
        || Number(Boolean(b.location)) - Number(Boolean(a.location))
        || byName.compare(describeStation(a), describeStation(b)));
    const metro = [...rail.values()].filter(stop => nameKey(stop.name).includes(key) || nameKey(stop.name + '地铁站') === key);
    const exactStops = stops.filter(stop => namesOf(stop)
      .some(name => nameKey(name) === key || stopKey(name) === key));
    return {exact, buses, stops, metro, exactStops};
  }
  return {data, routes, routeList, platforms, directions, rail, railLines, byPlatform, stationEntries, stationEntry,
    linkedBoardingEntry, platformCalls, platformBearing,
    stationSymbol, describeStation, search, terminalIds};
}

