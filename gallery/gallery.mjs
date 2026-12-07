import {fitSequence, sequence, toggleSequence} from '../prototype/reference/detail.mjs';
import {decorateMapControls, icon} from '../prototype/reference/explore-icons.mjs';
import {initFullscreen} from '../prototype/reference/fullscreen.mjs';
import {badgeMarkup} from '../prototype/reference/metro-transfers.mjs';
import {createTrail} from '../prototype/reference/navigation.mjs';
import {esc} from '../prototype/reference/model.mjs';
import {initSplitLayout} from '../prototype/reference/split-layout.mjs';
import {readNetwork} from './network.mjs';
import {stationMarkup, stationParts} from './station-name.mjs';
import {stationSign} from './station-sign.mjs';
import {routeColor, loadAMap, mountMap} from './map.mjs';

const byId = id => document.getElementById(id);
const panel = byId('panel');
const mapMessage = byId('mapMessage');
const home = {view: 'home'};
const trail = createTrail();
const dataFile = new URL('../data/changzhou-brt/2026-12-07.3/network.json', import.meta.url);

let network;
let signData = {};
let map;
let state = home;
let visibility = {stops: true, names: true};

function mode(text) {
  byId('panelMode').textContent = text;
}
function announce(text) {
  byId('status').textContent = text;
}
function platform(id) {
  return network.platforms.get(id) || network.rail.get(id);
}
function railBadges(stop) {
  return (stop.lineIds || []).map(id => {
    const name = network.railLines.get(id).name;
    const number = name.replace('号线', '');
    return {number, color: number === '1' ? '#ae2635' : '#2768a4', title: '地铁 ' + name + ' · ' + stop.name};
  });
}
function transfersFor(stop) {
  return (stop?.metroStopIds || []).flatMap(id => railBadges(network.rail.get(id))
    .map(badge => ({...badge, lineId: id, index: 0})));
}
function metroButtons(station) {
  return station.metroStopIds.map(id => {
    const stop = network.rail.get(id);
    const lines = stop.lineIds.map(line => network.railLines.get(line).name).join('、');
    return '<button type="button" class="btn" data-pick-station="' + esc(id) + '">' +
      stationMarkup(stop.name) + '<span>' + esc(lines) + '</span></button>';
  }).join('');
}
function catalogCards(routes) {
  return '<div class="catalog-list">' + routes.map(route => {
    const example = network.directions.get(route.directionIds[0]);
    const note = route.inclusion === 'temporary-entry' ? '临时停靠 BRT 站台'
      : route.directionIds.some(id => network.directions.get(id).detours.length) ? '临时绕行' : '';
    const sign = stationSign(example, signData, {catalog: true});
    return note ? '<div class="lineEntry">' + sign + '<small class="catalog-note route-adjustment">' + note + '</small></div>' : sign;
  }).join('') + '</div>';
}
function brtBadge(station) {
  return station.kind === 'brt' ? '<span class="brt-badge" aria-label="快速公交专用站台">BRT</span>' : '';
}
function platformCards(stops) {
  return '<div class="catalog-list">' + stops.map(stop => {
    const rail = network.rail.has(stop.id);
    const heading = rail ? '地铁' : network.platformBearing(stop);
    const lines = rail
      ? stop.lineIds.map(id => '<span>' + esc(network.railLines.get(id).name) + '</span>').join('')
      : network.platformCalls(stop.id).map(({direction, boardable}) =>
        '<span class="candidate-line"><b style="--route-color:' + routeColor(direction.route) + '">' +
        esc(direction.route.name) + '</b>' + stationMarkup(direction.end_stop, '开往 ') +
        (boardable ? '' : '<small>终到下客</small>') + '</span>').join('');
    const aliases = stop.aliases?.length ? '<small>亦称 ' + esc(stop.aliases.join('、')) + '</small>' : '';
    return '<button type="button" class="rCard station-result" data-candidate="' + esc(stop.id) +
      '" data-pick-station="' + esc(stop.id) + '"><span class="candidate-heading"><strong class="station-heading">' +
      stationMarkup(stop.name) + brtBadge(stop) + '</strong><span>' + esc(heading || (!stop.location ? '站位待核' : '')) +
      '</span></span><span class="candidate-lines">' + lines + '</span>' + aliases + '</button>';
  }).join('') + '</div>';
}
function notesFor(direction) {
  if (!direction) return [];
  const notes = [];
  if (direction.detours.length) notes.push('虚线为临时绕行路段。');
  if (direction.route.temporaryNoticeIds.includes('czgj-1085640')) notes.push('施工期间在坊前水产市场折返。');
  if (direction.routeId === 'cz-bus-b1') notes.push('施工期间双向跳过兰陵路人民路站。');
  return notes;
}

function sequenceOptions(selected, station) {
  const located = platform(state.located);
  const occurrence = selected.via_stops[state.stopIndex]?.id === state.located
    ? state.stopIndex : selected.via_stops.findIndex(stop => stop.id === state.located);
  return {
    station,
    located: located?.location ? located : null, locatedIndex: occurrence,
    directionStatus: selected.loop ? '单向环线' : '本站停靠此方向',
    canLocate: stop => Boolean(stop.location), transfers: transfersFor,
    directionIds: line => line.route.directionIds,
    stationMarkup, stationParts,
  };
}
function signEntry(direction, {station, index, boardable, expanded} = {}) {
  const sign = stationSign(direction, signData, {station, index, expanded});
  const line = station ? {...direction, boardable, boardIndex: index} : direction;
  return '<div class="lineEntry" style="--c:' + routeColor(direction.route) + '">' + sign +
    (expanded ? sequence(line, null, sequenceOptions(direction, station)) : '') + '</div>';
}
function annotateSequence(direction) {
  const notes = notesFor(direction);
  if (notes.length) panel.querySelector('.dirTools')?.insertAdjacentHTML('afterend',
    '<p class="sourcehint route-adjustment">' + notes.map(esc).join(' ') + '</p>');
  for (const [index, stop] of direction.via_stops.entries()) {
    const button = panel.querySelector('[data-stop-index="' + index + '"]');
    if (!button) continue;
    const change = direction.adjustments.get(index);
    if (!stop.location) button.insertAdjacentHTML('beforeend', '<span class="seq-position-note">站位待核</span>');
    if (change) button.insertAdjacentHTML('beforeend', '<span class="seq-position-note temporary">' + esc(change) + '</span>');
  }
}
function renderSequencePanel(markup, selected) {
  const focus = document.activeElement;
  const focusKey = panel.contains(focus) && ['signRoute', 'stopIndex', 'action'].find(key => focus.dataset[key] != null);
  const scroll = panel.scrollTop;
  panel.innerHTML = markup;
  fitSequence(panel);
  if (selected) annotateSequence(selected);
  panel.scrollTop = scroll;
  if (focusKey) [...panel.querySelectorAll('button')].find(button => button.dataset[focusKey] === focus.dataset[focusKey])
    ?.focus({preventScroll: true});
}
function renderDirectionDetail(selected) {
  mode('线路详情');
  renderSequencePanel('<div class="eyeline">线路</div><div class="detail-title"><h2>' + esc(selected.route.name) + '</h2></div>' +
    signEntry(selected, {expanded: true}), selected);
}

function renderStationDetail(station, selected) {
  mode('站台详情');
  const calls = network.platformCalls(station.id);
  const aliases = station.aliases?.length
    ? '<p class="sourcehint">亦称 ' + station.aliases.map(name => stationMarkup(name)).join('、') + '</p>' : '';
  const rail = station.metroStopIds.length
    ? '<h3 class="station-section">地铁换乘</h3><div class="transfer-list">' + metroButtons(station) + '</div>' : '';
  const sameName = network.search(station.name).exactStops.some(stop => stop.id !== station.id);
  const other = sameName ? '<button type="button" class="chip" data-action="sameStation">查看同名站台</button>' : '';
  const changes = calls.filter(({direction, index}) => direction.adjustments.has(index));
  const note = changes.length ? '<p class="sourcehint route-adjustment">' + changes.map(({direction, index}) =>
    stationMarkup(direction.end_stop, direction.route.name + '往') + ' · ' + esc(direction.adjustments.get(index))).join('<br>') + '</p>' : '';
  const bearing = network.platformBearing(station);
  const count = new Set(calls.map(({direction}) => direction.routeId)).size;
  renderSequencePanel('<div class="eyeline">站台</div><div class="station-header"><h2 class="station-heading">' +
    stationMarkup(station.name) + brtBadge(station) + '</h2><div class="station-meta">' +
    (bearing ? '<strong>' + esc(bearing) + '</strong>' : '') + '<span>' + count + ' 条线路</span></div></div>' +
    (!station.location ? '<p class="sourcehint">站位待核</p>' : '') + aliases + note + rail +
    '<div class="station-sign-heading"><h3 class="station-section">经停站牌</h3>' + other + '</div>' +
    '<div class="station-signs">' + calls.map(({direction, boardable, index}) =>
      signEntry(direction, {station, index, boardable, expanded: direction === selected})).join('') + '</div>', selected);
}

function renderDetail() {
  if (state.view === 'home') {
    mode('线网总览');
    panel.innerHTML = '<h2>常州快速公交</h2><p>查看快速公交干线、支线及停靠专用站台的常规线路。</p>' +
      '<h3 class="catalog-heading">快速公交</h3>' + catalogCards(network.routeList.filter(route => route.category === 'system')) +
      '<h3 class="catalog-heading">在 BRT 站台停靠的常规公交</h3>' + catalogCards(network.routeList.filter(route => route.category === 'regular'));
  } else if (state.view === 'results') {
    mode('搜索结果');
    const total = state.buses.length + state.stops.length + state.metro.length;
    panel.innerHTML = '<h2>' + esc(state.term) + '</h2><p>' + (total ? '选择线路或具体站台。' : '没有匹配的站名或线路号。') + '</p>' +
      (state.buses.length ? catalogCards(state.buses) : '') + platformCards([...state.stops, ...state.metro]);
  } else if (state.view === 'metro') {
    const station = network.rail.get(state.station);
    const lines = station.lineIds.map(id => network.railLines.get(id).name).join('、');
    mode('地铁换乘');
    panel.innerHTML = '<h2>' + stationMarkup(station.name) + '</h2><p>' + badgeMarkup(railBadges(station)) +
      ' 地铁 ' + esc(lines) + '</p><button type="button" class="btn" data-action="locateMetro">在地图上定位</button>' +
      ' <button type="button" class="btn" data-back>返回上一步</button>';
  } else {
    const station = network.platforms.get(state.station);
    const selected = network.directions.get(state.focus);
    if (station) renderStationDetail(station, selected);
    else renderDirectionDetail(selected);
  }
}

function candidateStops() {
  return state.view === 'results' ? [...state.stops, ...state.metro] : [];
}
function paint() {
  renderDetail();
  map?.setSelection(state.focus, state.station, state.located, state.stopIndex, candidateStops().map(stop => stop.id));
  byId('navBack').disabled = !trail.length;
}
function show(next, text, mapAction, resetScroll = true) {
  trail.push({state, mapCamera: map?.camera(), scroll: panel.scrollTop});
  state = next;
  if (resetScroll) panel.scrollTop = 0;
  paint();
  if (resetScroll) panel.scrollTop = 0;
  const candidates = candidateStops();
  if (candidates.length) map?.fitCandidates(candidates);
  else mapAction?.();
  announce(text);
}
function back() {
  const previous = trail.pop();
  if (!previous) return;
  state = previous.state;
  paint();
  panel.scrollTop = previous.scroll;
  const candidates = candidateStops();
  if (candidates.length) map?.fitCandidates(candidates);
  else if (previous.mapCamera) map?.restore(previous.mapCamera);
  else if (state.located) map?.locate(platform(state.located));
  else map?.fit(state.focus);
}

function showDirection(id, retainStation = false) {
  const selected = network.directions.get(id);
  const station = retainStation ? state.station : undefined;
  if (id === state.focus && station === state.station) return;
  show({view: 'detail', focus: id, station}, selected.route.name + ' · 开往' + selected.end_stop, () => map?.fit(id), !retainStation);
}
function showStation(id) {
  const stop = platform(id);
  if (state.station === id && !state.focus) {
    map?.locate(stop);
    return;
  }
  const description = stop.location ? '已定位 · ' + stop.name : stop.name + ' · 站位待核';
  show({view: network.rail.has(id) ? 'metro' : 'detail', station: id, located: id}, description, () => map?.locate(stop));
}
function showChoices(name, choices) {
  show({view: 'results', term: name, buses: [], stops: choices.filter(s => s.kind !== 'rail'),
    metro: choices.filter(s => s.kind === 'rail')}, '选择要查看的站台');
}

byId('searchForm').addEventListener('submit', event => {
  event.preventDefault();
  const term = byId('q').value.trim();
  if (!network || !term) return;
  const {exact, buses, stops, metro, exactStops} = network.search(term);
  if (exact) return showDirection(exact.directionIds[0]);
  const matchingStops = exactStops.length > 1 ? exactStops : stops;
  const count = matchingStops.length + metro.length + buses.length;
  if (count === 1) {
    if (buses.length) return showDirection(buses[0].directionIds[0]);
    return showStation((matchingStops[0] || metro[0]).id);
  }
  show({view: 'results', term, buses, stops: matchingStops, metro}, count + ' 个搜索结果');
});

panel.addEventListener('pointerover', event => {
  if (state.view !== 'results' || event.pointerType !== 'mouse') return;
  const card = event.target.closest('[data-candidate]');
  if (card && !card.contains(event.relatedTarget)) map?.previewCandidate(platform(card.dataset.candidate));
});
panel.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const {pickRoute, pickStation, action, stopIndex, metroLine, signRoute} = button.dataset;
  if (pickRoute) return showDirection(network.routes.get(pickRoute).directionIds[0]);
  if (pickStation || metroLine) return showStation(pickStation || metroLine);
  if (button.hasAttribute('data-back')) return back();
  if (signRoute) {
    if (signRoute !== state.focus) return showDirection(signRoute, true);
    const stop = platform(state.station);
    return show({view: 'detail', station: stop.id, located: stop.id}, '已收起线路详情', () => map?.locate(stop), false);
  }
  if (action === 'sequenceLayout') return toggleSequence(panel);
  if (action === 'sameStation') {
    const selected = platform(state.station);
    return showChoices(selected.name, network.search(selected.name).exactStops);
  }
  if (action === 'locateMetro') return map?.locate(platform(state.station));
  if (action === 'direction') {
    const directions = network.directions.get(state.focus).route.directionIds;
    if (directions.length < 2) return;
    const next = directions[(directions.indexOf(state.focus) + 1) % directions.length];
    const servesCurrent = network.byPlatform.get(state.station)?.some(call => call.direction.id === next);
    return showDirection(next, servesCurrent);
  }
  if (stopIndex != null) {
    const stop = network.directions.get(state.focus).via_stops[Number(stopIndex)];
    show({...state, located: stop.id, stopIndex: Number(stopIndex)},
      '已定位 · ' + stop.name, () => map?.locate(stop), false);
  }
});

byId('navBack').addEventListener('click', back);
byId('navReset').addEventListener('click', () => {
  byId('q').value = '';
  if (state !== home) show(home, '已返回全网', () => map?.fit());
  else map?.fit();
});
byId('zoomIn').addEventListener('click', () => map?.zoom(1));
byId('zoomOut').addEventListener('click', () => map?.zoom(-1));
byId('resetZoom').addEventListener('click', () => map?.fit());

for (const [id, key, glyph, title] of [
  ['showStops', 'stops', 'bus', '站点'], ['showNames', 'names', 'lineLabels', '站名'],
]) {
  const button = byId(id);
  button.innerHTML = icon(glyph) + '<span>' + title + '</span>';
  const update = () => {
    button.setAttribute('aria-pressed', String(visibility[key]));
    button.title = (visibility[key] ? '隐藏' : '显示') + title;
  };
  button.addEventListener('click', () => {
    visibility = {...visibility, [key]: !visibility[key]};
    update();
    map?.setVisibility(visibility);
  });
  update();
}

const resize = () => { fitSequence(panel); map?.redraw(); };
decorateMapControls(document);
initSplitLayout(document, resize);
initFullscreen(resize);
window.addEventListener('resize', resize);
new MutationObserver(() => {
  if (network) renderDetail();
  map?.theme();
}).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});

function mapFailed() {
  mapMessage.hidden = false;
  mapMessage.textContent = '暂时无法加载高德地图，仍可查看线路和站序。';
}
const sdk = loadAMap().catch(() => null);

async function start() {
  try {
    const signs = fetch(new URL('station-signs.json', dataFile))
      .then(response => response.ok ? response.json() : {}).catch(() => ({}));
    const response = await fetch(dataFile);
    if (!response.ok) throw new Error('不能读取线网');
    const [data, supplemental] = await Promise.all([response.json(), signs]);
    network = readNetwork(data);
    signData = supplemental;
    byId('dataEdition').textContent = network.data.routes.length + ' 条线路';
    paint();
  } catch {
    mode('线网暂不可用');
    panel.innerHTML = '<p>暂时无法读取线网，请刷新后重试。</p>';
    mapMessage.textContent = '线网加载未完成';
    return;
  }

  const A = await sdk;
  if (!A) return mapFailed();
  try {
    map = mountMap(A, byId('liveMap'), byId('stationLayer'), network, {
      ready: () => {
        mapMessage.hidden = true;
        if (candidateStops().length) map?.fitCandidates(candidateStops());
        else if (state.located) map?.locate(platform(state.located));
        if (state === home) announce('常州全网已加载，共 ' + network.data.routes.length + ' 条线路');
      },
      failed: mapFailed, route: showDirection, station: showStation, choices: showChoices,
    });
    map.setVisibility(visibility);
    map.setSelection(state.focus, state.station, state.located, state.stopIndex, candidateStops().map(stop => stop.id));
  } catch (error) {
    console.error('常州地图初始化失败', error);
    mapFailed();
  }
}
start();

