import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveStationGroups} from '../data/changzhou-brt/station-rules.mjs';
import {terminalFacilities} from '../data/changzhou-brt/terminal-facilities.mjs';
import {readNetwork} from '../gallery/network.mjs';

const data = JSON.parse(readFileSync(new URL('../data/changzhou-brt/2026-12-07.3/network.json', import.meta.url)));
const groups = resolveStationGroups(data);
const network = readNetwork(data);
const knownSites = [
  ['西林公园公交枢纽', 5, ['94路', 'B2路', 'B22路']],
  ['常州北站', 6, ['529路', 'B1路', 'B10路']],
  ['武进公交中心站', 5, ['271路', '535路', 'B1路']],
  ['红梅公交中心站', 7, ['11路', '19路', '53路', '220路', 'Y2路(游2)']],
];
for (const [name, count, routes] of knownSites) {
  const [entry, ...others] = network.search(name).exactStops;
  assert.equal(others.length, 0);
  assert.equal(entry.memberIds.length, count);
  const calls = network.platformCalls(entry.id);
  for (const role of [true, false]) {
    assert.deepEqual(new Set(calls.filter(c => c.boardable === role).map(c => c.direction.route.name)), new Set(routes));
  }
  for (const {stop, direction, index} of calls) {
    assert.equal(direction.platformIds[index], stop.id);
    assert.deepEqual(network.platforms.get(stop.id).location, stop.location);
  }
}
assert.equal(network.search('常州北站东行').exactStops[0].name, '常州北站');
assert.equal(network.search('武进公交中心站东').exactStops[0].name, '武进公交中心站');
assert.equal(network.search('常州北站').metro.length, 1);
const [coach, alighting] = network.search('常州客运中心').exactStops;
assert.equal(coach.memberIds.length, 3);
assert(!alighting.memberIds);
assert.equal(network.linkedBoardingEntry(alighting.id).id, coach.id);
assert.equal(network.platformCalls(alighting.id).filter(call => !call.boardable).length, 3);
const [busCompany, ...otherCompanyStops] = network.search('公交二公司').exactStops;
assert.equal(otherCompanyStops.length, 0);
assert.equal(busCompany.display, 'roadside');
assert.deepEqual(new Set(busCompany.memberIds.map(id => network.platforms.get(id).location.join(','))),
  new Set(['119.971186,31.659121', '119.971507,31.659766', '119.971524,31.659774', '119.971821,31.661388']));
const companyCalls = network.platformCalls(busCompany.id);
assert.deepEqual(companyCalls.map(({direction, boardable}) => [direction.route.name, boardable]),
  [['302路', true], ['302路', false], ['B18路', true], ['B18路', false]]);
for (const {direction, index, stop} of companyCalls) {
  assert.equal(direction.platformIds[index], stop.id);
  assert.deepEqual(stop.location, data.platforms.find(platform => platform.id === stop.id).location);
}
const areaNames = ['常州北站', '龙虎塘公交枢纽', '西林公园公交枢纽', '武进公交中心站', '沿江高铁武进站'];
const isInside = ([x, y], border) => border.reduce((inside, [ax, ay], i) => {
  const [bx, by] = border.at(i - 1);
  return (ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay) ? !inside : inside;
}, false);
for (const name of areaNames) {
  const entry = network.search(name).exactStops.find(stop => stop.memberIds);
  assert(entry.area?.border.length >= 3, name + ' 应有场站范围');
  assert(isInside(entry.area.label, entry.area.border));
}
const school = network.search('信息学院').exactStops;
assert.equal(school.length, 2);
assert(school.every(stop => !stop.memberIds));
assert.deepEqual(new Set(school.map(stop => stop.travelBearing)), new Set(['东行', '西行']));
const highSpeed = network.search('沿江高铁武进站').exactStops;
const highSpeedArea = highSpeed.find(stop => stop.memberIds);
assert.equal(highSpeedArea.memberIds.length, 5);
assert.equal(highSpeed.find(stop => !stop.memberIds).name, '地铁沿江城际站');
const highSpeedRail = network.search('武进沿江城际').metro[0];
for (const stop of [...network.search('地铁沿江城际站').exactStops, highSpeedRail]) {
  assert(!isInside(stop.location, highSpeedArea.area.border), stop.id + ' 应在场站面外');
}
const triangle = network.search('三角场').exactStops[0];
assert.deepEqual(triangle.location, [119.989345, 31.77832]);
assert.deepEqual(new Set(network.platformCalls(triangle.id).map(call => call.direction.route.name)),
  new Set(['B2路', 'H1路', 'B23路']));
const b22 = network.directions.get('cz-dir-900000024914');
assert(b22.path.some(([lng, lat]) => lng === 119.960252 && lat === 31.780799));
assert(!b22.path.some(([lng, lat]) => lng === 119.964153 && lat === 31.775025));
const loops = network.search('永宁路公交枢纽').exactStops[0];
const h1 = network.platformCalls(loops.id).filter(call => call.direction.routeId === 'cz-bus-h1');
assert.equal(new Set(h1.map(call => call.direction.id)).size, 1);
assert.deepEqual(h1.map(call => call.boardable), [true, false]);

const renamed = structuredClone(data);
const rename = id => 'new-' + id;
for (const platform of renamed.platforms) platform.id = rename(platform.id);
for (const direction of renamed.directions) {
  direction.platformIds = direction.platformIds.map(rename);
}
renamed.platforms.find(platform => platform.id === rename('cz-p-5897bb3618303e')).name = '常州北站西行';
const updated = resolveStationGroups(renamed);
assert.deepEqual(updated, groups.map(group => ({
  ...group, anchorId: rename(group.anchorId), memberIds: group.memberIds.map(rename),
  ...(group.alightingId ? {alightingId: rename(group.alightingId)} : {}),
})));
assert.deepEqual(resolveStationGroups(renamed), updated);
assert.equal(readNetwork(renamed).search('常州北站西行').exactStops[0].memberIds.length, 6);

const endSite = network.search('锦海星城').exactStops[0];
assert.equal(endSite.memberIds.length, 2);
assert.equal(endSite.display, 'roadside');
assert.deepEqual(new Set(network.platformCalls(endSite.id).map(call => call.direction.route.name)), new Set(['B13路', '19路']));
const oneSide = {...data, directions: data.directions.filter(direction =>
  !endSite.memberIds.includes(direction.platformIds[0]))};
assert(!resolveStationGroups(oneSide).some(group => group.name === '锦海星城'));
// A changed upstream ID or a suffix doesn't turn a known roadside terminus into a separate entry.
const wide = structuredClone(renamed);
const moved = wide.platforms.find(point => point.id === rename('cz-p-296cb0a39fee03'));
moved.name = '锦海星城（终点）';
moved.location = [119.9673, 31.87255];
wide.platforms.push({...moved, id: 'ordinary-through-stop'});
const b13 = wide.directions.find(direction => direction.routeId === 'cz-bus-b13');
b13.platformIds.splice(1, 0, 'ordinary-through-stop');
const wideGroup = resolveStationGroups(wide).find(group => group.name === '锦海星城');
assert(wideGroup.memberIds.includes(moved.id));
assert(!wideGroup.memberIds.includes('ordinary-through-stop'));

// Three points each in the checked facility, but the first and last are over
// 150 m apart. Keeping the middle point must never join the two extremes.
const site = terminalFacilities.find(rule => rule.name === '新北公交中心站');
const [lng, lat] = site.center;
const delta = 82 / (111195 * Math.cos(lat * Math.PI / 180));
const points = [-delta, 0, delta].map((offset, index) => ({
  id: 'test-' + index, name: site.name, location: [lng + offset, lat], kind: 'regular',
}));
assert.equal(resolveStationGroups({platforms: points, directions: points.map(point => ({platformIds: [point.id]}))}).length, 0);
assert.equal(network.stationEntries.size,
  data.platforms.length - groups.reduce((sum, group) => sum + group.memberIds.length - 1, 0));
console.log('首末站验收通过：' + groups.length + ' 组，含 ' + groups.filter(group => group.area).length +
  ' 个场站面、' + groups.filter(group => group.display === 'roadside').length + ' 个路边组。' +
  groups.reduce((sum, group) => sum + group.memberIds.length, 0) + ' 个真实站位，' + network.stationEntries.size +
  ' 个公交入口。替换 ID、重复运行、普通对向站、独立道路公交和地铁入口均通过。');
