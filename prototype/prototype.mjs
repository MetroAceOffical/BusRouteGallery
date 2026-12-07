import {P, R, drawSampleRoads, metroStops, routeColor, sampleLines, sampleScene, sampleStation, sampleViewBox, stopFor} from './sample.mjs';
import {fitSequence, renderPanel, toggleSequence} from './reference/detail.mjs';
import {decorateMapControls} from './reference/explore-icons.mjs';
import {initFullscreen} from './reference/fullscreen.mjs';
import {badgeMarkup} from './reference/metro-transfers.mjs';
import {esc} from './reference/model.mjs';
import {initSplitLayout} from './reference/split-layout.mjs';

const byId = id => document.getElementById(id);
const map = byId('map');
const panel = byId('panel');
const entryIds = ['B1', 'B2', 'B11', '20'];
const empty = {view: 'home', station: null, focus: null, located: null, zoom: 1};
const past = [];
let state = empty;
let groups = [];

function transfersFor(stop) {
  if (!stop?.metro) return [];
  const id = stop.metro;
  const metro = metroStops[id];
  return [{number: metro.line, color: metro.color, title: `地铁 ${metro.line} 号线 · ${P[id][2]}`, lineId: id, index: 0}];
}

function groupLines(lines) {
  return entryIds.map(id => ({name: `${id}路`, directions: lines.filter(line => R[line.id].num === id)}))
    .filter(group => group.directions.length);
}

function renderMap() {
  const center = state.located || state.station;
  const lines = entryIds.map(id => ({id: state.focus && R[state.focus].num === id ? state.focus : id}));
  map.setAttribute('viewBox', sampleViewBox(center, state.zoom).join(' '));
  sampleScene(state.station && stopFor(state.station), lines, state.focus, state.located && stopFor(state.located), state.zoom);
}

function catalogCards(ids) {
  return `<div class="catalog-list">${ids.map(id => {
    const route = sampleLines.find(line => line.id === id);
    return `<button type="button" class="rCard" data-pick-route="${id}" style="--c:${routeColor(id)}">
      <span class="linehead"><span class="rnum">${route.name}</span><span>${route.start_stop}</span><span class="arr">→</span><span>${route.end_stop}</span></span>
      ${R[id].detour ? '<small>临时绕行</small>' : ''}
    </button>`;
  }).join('')}</div>`;
}

function renderDetail() {
  groups = [];
  if (state.view === 'home') {
    byId('panelMode').textContent = '线网总览';
    panel.innerHTML = `<h2>常州快速公交</h2><p>南北和东西向的骨干线在城区交会，支线与常规公交把周边片区接进同一张快速公交网络。</p>
      <h3 class="catalog-heading">快速公交</h3>${catalogCards(entryIds.slice(0, 3))}
      <h3 class="catalog-heading">停靠 BRT 站台的常规公交</h3>${catalogCards(entryIds.slice(3))}`;
    return;
  }
  if (state.view === 'results') {
    byId('panelMode').textContent = '搜索结果';
    const result = state.lines.length || state.stops.length;
    panel.innerHTML = `<h2>${esc(state.term)}</h2><p>${result ? '选择线路或具体站台。' : '没有匹配的站名或线路号。'}</p>` +
      (state.lines.length ? catalogCards(state.lines) : '') +
      `<div class="catalog-list">${state.stops.map(id => {
        const stop = stopFor(id);
        const target = stop.side || (metroStops[id] ? `地铁 ${metroStops[id].line} 号线` : '公交站台');
        return `<button type="button" class="rCard" data-pick-station="${id}"><strong>${stop.name}</strong><small>${target}</small></button>`;
      }).join('')}</div>`;
    return;
  }
  if (state.view === 'metro') {
    const stop = stopFor(state.station);
    byId('panelMode').textContent = '地铁换乘';
    panel.innerHTML = `<h2>${stop.name}</h2><p>${badgeMarkup(transfersFor(stop))} 地铁 ${metroStops[stop.id].line} 号线</p>
      <div class="locinfo">已定位 · ${stop.name}</div><button type="button" class="btn transfer-return" data-back>返回上一步</button>`;
    return;
  }

  const data = state.station ? sampleStation(state.station) : {
    station: null, lines: sampleLines.filter(line => R[line.id].num === R[state.focus].num),
  };
  groups = groupLines(data.lines);
  const direction = data.lines.find(line => line.id === state.focus);
  byId('panelMode').textContent = data.station ? '站台详情' : '线路详情';
  renderPanel(panel, {
    ...data, gs: groups, focus: state.focus, preview: true, city: '常州', live: false,
    located: state.located && stopFor(state.located),
    locatedIndex: direction?.via_stops.findIndex(stop => stop.id === state.located),
    canLocate: stop => Boolean(P[stop.id]), transfers: transfersFor, color: (_, line) => routeColor(line.id),
  });
  if (state.focus && R[state.focus].detour) {
    panel.querySelector('.dirTools')?.insertAdjacentHTML('afterend', '<p class="sourcehint">临时绕行 · 虚线表示调整区段。</p>');
  }
}

function paint(message = '') {
  renderMap();
  renderDetail();
  byId('navBack').disabled = !past.length;
  byId('zoomOut').disabled = state.zoom === 1;
  byId('zoomIn').disabled = state.zoom === 3;
  if (message) byId('status').textContent = message;
}

function show(next, message) {
  past.push(state);
  state = next;
  paint(message);
}

function goBack() {
  if (!past.length) return;
  state = past.pop();
  paint();
}

function showLine(id, station = null) {
  if (state.view === 'detail' && state.focus === id && state.station === station) return;
  show({...empty, view: 'detail', station, focus: id}, `已打开 ${R[id].num} 路`);
}

function showStation(id) {
  const view = metroStops[id] ? 'metro' : 'detail';
  show({...empty, view, station: id, located: id, zoom: 1.65}, `已定位 · ${P[id][2]}`);
}

function zoomTo(zoom) {
  state = {...state, zoom: Math.min(3, Math.max(1, zoom))};
  renderMap();
  byId('zoomOut').disabled = state.zoom === 1;
  byId('zoomIn').disabled = state.zoom === 3;
}

byId('searchForm').addEventListener('submit', event => {
  event.preventDefault();
  const term = byId('q').value.trim();
  if (!term) return;
  const lineKey = term.toUpperCase().replace(/路$/u, '').trim();
  if (entryIds.includes(lineKey)) return showLine(lineKey);
  const lines = entryIds.filter(id => id.includes(lineKey));
  const stops = Object.keys(P).filter(id => P[id][2].includes(term));
  if (!lines.length && stops.length === 1) return showStation(stops[0]);
  if (lines.length === 1 && !stops.length) return showLine(lines[0]);
  show({...empty, view: 'results', lines, stops, term}, `${lines.length + stops.length} 个搜索结果`);
});

function openMapItem(target) {
  const station = target.closest('[data-station]');
  const route = target.closest('[data-route]');
  if (station) showStation(station.dataset.station);
  if (route) showLine(route.dataset.route);
  return Boolean(station || route);
}

map.addEventListener('click', event => openMapItem(event.target));
map.addEventListener('keydown', event => {
  if ((event.key === 'Enter' || event.key === ' ') && openMapItem(event.target)) event.preventDefault();
});

panel.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const {pickRoute, pickStation, line, action, stopIndex, metroLine} = button.dataset;
  if (pickRoute) return showLine(pickRoute);
  if (pickStation) return showStation(pickStation);
  if (metroLine) return showStation(metroLine);
  if (button.hasAttribute('data-back')) return goBack();
  if (line != null) {
    const {directions} = groups[Number(line)];
    const available = directions.find(direction => direction.boardable) || directions[0];
    return showLine(available.id, state.station);
  }
  if (action === 'sequenceLayout') return toggleSequence(panel);
  if (action === 'direction') {
    const directions = groups.find(group => group.directions.some(direction => direction.id === state.focus)).directions;
    const next = directions[(directions.findIndex(direction => direction.id === state.focus) + 1) % directions.length];
    return show({...state, focus: next.id, located: null, zoom: 1}, `开往 ${next.end_stop}`);
  }
  if (stopIndex != null) {
    const direction = sampleLines.find(lineItem => lineItem.id === state.focus);
    const stop = direction.via_stops[Number(stopIndex)];
    show({...state, located: stop.id, zoom: Math.max(state.zoom, 1.65)}, `已定位 · ${stop.name}`);
  }
});

byId('navBack').addEventListener('click', goBack);
byId('navReset').addEventListener('click', () => {
  if (state !== empty) show(empty, '已返回全网');
  byId('q').value = '';
});
byId('zoomIn').addEventListener('click', () => zoomTo(state.zoom * 1.3));
byId('zoomOut').addEventListener('click', () => zoomTo(state.zoom / 1.3));
byId('resetZoom').addEventListener('click', () => zoomTo(1));

const resize = () => { renderMap(); fitSequence(panel); };
decorateMapControls(document);
initSplitLayout(document, resize);
initFullscreen(resize);
window.addEventListener('resize', resize);
drawSampleRoads();
paint();
