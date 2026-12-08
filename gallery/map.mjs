import {layoutLabels} from '../prototype/reference/label-layout.mjs';
import {esc, point} from '../prototype/reference/model.mjs';
import {stationParts} from './station-name.mjs';
import {mountStationBubble} from './station-bubble.mjs';
import {facilityAreaZoom, mountFacilities} from './facility-map.mjs?v=20261208-4';
import {amapKey, amapSecurityCode} from './map-config.mjs';

const palettes = {
  light: ['#862536', '#244e8a', '#653786', '#88521d', '#2d6345', '#21656e', '#835665', '#64542d', '#414e74'],
  dark: ['#cb5364', '#6292d9', '#a975cc', '#c98d45', '#71ab84', '#65aab0', '#c1819c', '#b0a172', '#8797c8'],
};
const dark = () => document.documentElement.dataset.theme === 'dark';
const mapStyle = () => dark() ? 'amap://styles/dark' : 'amap://styles/normal';

export function routeColor(route) {
  const theme = dark() ? 'dark' : 'light';
  const family = /^B([1-9])(\d*)/iu.exec(route.name);
  if (!family) return theme === 'dark' ? '#747980' : '#41454d';
  const base = palettes[theme][Number(family[1]) - 1];
  if (!family[2]) return base;
  const amount = Math.min(.62, .13 + Number(family[2]) * .058);
  return '#' + base.slice(1).match(/../g).map(hex => {
    const channel = parseInt(hex, 16);
    return Math.round(channel + (255 - channel) * amount).toString(16).padStart(2, '0');
  }).join('');
}

export function loadAMap() {
  return new Promise((resolve, reject) => {
    const sdk = document.createElement('script');
    const callback = 'czGalleryMapReady';
    const fail = () => finish(new Error('高德地图暂未加载'));
    const timer = setTimeout(fail, 16000);
    function finish(error) {
      clearTimeout(timer);
      delete window[callback];
      sdk.remove();
      if (error) reject(error);
      else resolve(window.AMap);
    }
    window._AMapSecurityConfig = {securityJsCode: amapSecurityCode};
    window[callback] = () => window.AMap?.Map ? finish() : fail();
    const url = new URL('https://webapi.amap.com/maps');
    url.search = new URLSearchParams({v: '2.0', key: amapKey, callback});
    sdk.async = true;
    sdk.src = url.href;
    sdk.onerror = fail;
    document.head.append(sdk);
  });
}

function routePaths(direction) {
  const parts = [];
  let start = 0;
  const piece = (from, to, detour) => {
    if (to > from) parts.push({path: direction.path.slice(from, to + 1).map(p => [...p]), detour});
  };
  for (const section of direction.detours) {
    piece(start, section.fromVertex, false);
    piece(section.fromVertex, section.toVertex, true);
    start = section.toVertex;
  }
  piece(start, direction.path.length - 1, false);
  return parts;
}

export function mountMap(A, container, stationLayer, network, handlers) {
  const map = new A.Map(container, {
    center: [119.958, 31.760],
    zoom: 10.5,
    viewMode: '2D',
    resizeEnable: true,
    features: ['bg', 'road', 'building'],
    mapStyle: mapStyle(),
    showIndoorMap: false,
  });
  function project(location) {
    const pixel = map.lngLatToContainer([...location]);
    return pixel && [pixel.x ?? pixel.getX?.(), pixel.y ?? pixel.getY?.()];
  }
  const bubble = mountStationBubble(container.parentElement, project, {
    station: handlers.bubbleStation, close: handlers.closeBubble,
  });
  const facilities = mountFacilities(A, map, network, project, handlers.facility);
  const pins = document.createElement('div');
  pins.className = 'gallery-map-pins';
  stationLayer.replaceChildren(facilities.element, pins);
  const overlays = new Map();
  const allPaths = [];
  for (const direction of network.directions.values()) {
    const parts = routePaths(direction).map(({path, detour}) => {
      const layer = new A.Polyline({
        path, strokeColor: routeColor(direction.route), strokeStyle: detour ? 'dashed' : 'solid',
        strokeDasharray: [12, 7], lineJoin: 'round', lineCap: 'round', bubble: false,
        extData: {directionId: direction.id, detour},
      });
      layer.on('click', () => handlers.route(direction.id));
      allPaths.push(layer);
      return layer;
    });
    overlays.set(direction.id, parts);
  }
  map.add(allPaths);

  const spots = [
    ...[...network.stationEntries.values()].filter(platform => platform.location && platform.display !== 'roadside'),
    ...[...network.rail.values()].map(stop => ({...stop, kind: 'rail'})),
  ];
  const context = document.createElement('canvas').getContext('2d');
  const textFont = 'Inter, "Microsoft YaHei", sans-serif';
  const textWidth = (text, font) => {
    if (!context) return text.length * 12;
    context.font = font + ' ' + textFont;
    return Math.ceil(context.measureText(text).width);
  };
  const arrow = centre => '<g class="symbol-arrow">' +
    '<path d="M4 ' + (centre + 2) + ' 9 ' + (centre - 2) + ' 14 ' + (centre + 2) + '"/></g>';
  const ring = '<circle class="symbol-ring" cx="9" cy="9" r="4.2"/>';
  const symbol = {
    ring,
    arrow: arrow(9),
    mixed: ring + arrow(-.5),
  };
  let focused, selectedStation, located, occurrence, frame, facilityFrame;
  let terminals = network.terminalIds;
  let activeDirections = new Set(), activeStops = new Set();
  let candidateIds = new Set(), candidateZoom;
  let previewTimer, cameraTimer, previewEndsAt = 0;
  let previousFocus = '';
  let visibility = {stops: true, names: true};
  let ready = false;

  function styling(force = false) {
    const key = (focused || '') + '/' + [...activeDirections].join(',');
    if (!force && key === previousFocus) return;
    previousFocus = key;
    for (const [id, parts] of overlays) {
      const direction = network.directions.get(id);
      const selected = activeDirections.has(id);
      const system = direction.route.category === 'system';
      const backbone = ['cz-bus-b1', 'cz-bus-b2'].includes(direction.routeId);
      for (const layer of parts) {
        const {detour} = layer.getExtData();
        layer.setOptions({
          strokeColor: routeColor(direction.route),
          strokeOpacity: selected ? 1 : activeDirections.size ? .17 : system ? .88 : .72,
          strokeWeight: selected ? (focused ? 6 : 4.75) : backbone ? 4.5 : system ? 3.4 : 2.6,
          showDir: selected && !detour,
          isOutline: selected && !detour,
          outlineColor: dark() ? '#183025' : '#f5fff7',
          borderWeight: 1,
          zIndex: selected ? 80 : backbone ? 62 : system ? 60 : 50,
        });
      }
    }
  }

  function priority(stop) {
    if (stop.id === located) return 0;
    if (activeStops.has(stop.id)) return 1;
    if (stop.kind === 'rail') return 2;
    if (stop.area || (stop.kind === 'brt' && stop.metroStopIds.length)) return 3;
    if (stop.kind === 'brt') return 4;
    if (terminals.has(stop.id)) return 5;
    return stop.metroStopIds.length ? 6 : 7;
  }

  function redrawFacilities() {
    if (!ready || facilityFrame) return;
    facilityFrame = requestAnimationFrame(() => {
      facilityFrame = 0;
      facilities.draw({zoom: map.getZoom(), width: stationLayer.clientWidth, height: stationLayer.clientHeight,
        visibility, selected: selectedStation, located, activeStops, dark: dark(),
        dim: activeDirections.size > 0 || candidateIds.size > 0});
    });
  }

  function repaintStops() {
    frame = 0;
    if (!ready) return;
    const {clientWidth: width, clientHeight: height} = stationLayer;
    if (!width || !height) return;
    if (!visibility.stops && !visibility.names) {
      pins.replaceChildren();
      stationLayer.classList.remove('camera-moving');
      return;
    }
    const zoom = map.getZoom();
    const bounds = map.getBounds();
    const sw = point(bounds?.getSouthWest()), ne = point(bounds?.getNorthEast());
    const cells = new Map();
    const step = zoom >= 16 ? 11 : zoom >= 13.5 ? 16 : 21;
    const entry = network.stationEntry(located);
    const physicalStop = entry?.display !== 'roadside' && (occurrence != null || !network.stationEntries.has(located)) &&
      network.platforms.get(located);
    const visibleSpots = physicalStop?.location ? [...spots.filter(stop => stop.id !== physicalStop.id), physicalStop] : spots;
    for (const s of visibleSpots) {
      if (s.area && zoom >= facilityAreaZoom) continue;
      const rank = priority(s);
      if (rank > 4 && zoom < 13.5) continue;
      if (rank === 2 && zoom < 12.5) continue;
      const [lng, lat] = s.location;
      if (sw && ne && (lng < sw[0] || lng > ne[0] || lat < sw[1] || lat > ne[1])) continue;
      const [x, y] = project(s.location) || [];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < 12 || x > width - 12 || y < 12 || y > height - 22) continue;
      const key = Math.round(x / step) + ',' + Math.round(y / step);
      const existing = cells.get(key);
      if (!existing) cells.set(key, {x, y, rank, stop: s, choices: [s]});
      else {
        if (rank < existing.rank) Object.assign(existing, {x, y, rank, stop: s});
        existing.choices.push(s);
      }
    }

    const markers = [];
    const labels = [];
    const fragment = document.createDocumentFragment();
    const labelKeys = new Set();
    for (const cell of [...cells.values()].sort((a, b) => a.rank - b.rank)) {
      const {x, y, rank, stop, choices} = cell;
      const rail = stop.kind === 'rail';
      const style = network.stationSymbol(stop.id, focused, activeDirections, stop.id === located ? occurrence : undefined);
      const description = rail ? '地铁站' : network.describeStation(stop, style.call);
      const pick = () => {
        const nearby = choices.filter(item => item.kind === stop.kind || zoom >= 16 || item.name === stop.name);
        const targets = [...new Set(nearby.map(item => network.stationEntry(item.id) || item))];
        if (targets.length === 1) handlers.station(stop.id);
        else handlers.choices(stop.name, targets);
      };
      const locatedStyle = rank === 0 ? ' located' : rank === 1 ? ' active' : '';
      const emphasis = locatedStyle + ((activeDirections.size || candidateIds.size) && rank > 1 ? ' muted' : '');
      const title = stop.name + ' · ' + description;
      const lineColor = style.shape === 'ring' && focused && style.call?.direction.id === focused && !style.transfer
        ? routeColor(style.call.direction.route) : '';
      if (visibility.stops) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.platformId = stop.id;
        button.dataset.symbol = rail ? 'rail' : style.shape;
        button.className = 'gallery-pin ' + stop.kind + emphasis + (style.transfer ? ' transfer' : '');
        button.style.left = x + 'px';
        button.style.top = y + 'px';
        if (lineColor) button.style.setProperty('--station-ink', lineColor);
        if (!rail) {
          if (style.heading != null) button.style.setProperty('--bearing', style.heading.toFixed(2) + 'deg');
          button.innerHTML = '<svg class="gallery-symbol" viewBox="0 0 18 18" aria-hidden="true" focusable="false">' +
            symbol[style.shape] + '</svg>';
        }
        button.title = title;
        const note = style.shape === 'mixed' ? ' · 含单向停靠线路' : style.shape === 'arrow' ? ' · 单向停靠' : '';
        button.setAttribute('aria-label', title + (style.transfer ? ' · 公交换乘' : '') + note);
        button.addEventListener('click', pick);
        fragment.append(button);
        markers.push({x, y, radius: style.shape === 'mixed' ? 14 : rank < 2 ? 10 : 6});
      }

      const terminal = terminals.has(stop.id);
      const labelZoom = rank === 0 ? 0 : rank === 1 ? (terminal ? 10 : 11.5) : rank === 2 ? 12.5
        : rank === 3 ? 9 : rank === 4 ? 13 : 16;
      if (!visibility.names || zoom < labelZoom || labels.length >= 130 ||
        (physicalStop === stop && entry?.area && zoom >= facilityAreaZoom)) continue;
      const {name, subtitle} = stationParts(stop.name);
      const importantAtOverview = rank === 3 || terminal;
      if (zoom < 12 && rank > 0 && !importantAtOverview) continue;
      if (zoom < 16 && labelKeys.has(stop.name)) continue;
      labelKeys.add(stop.name);
      const main = zoom >= 16 && stop.travelBearing ? name + ' · ' + stop.travelBearing : name;
      const font = terminal ? '760 14px' : rank === 0 ? '800 12px' : '650 12px';
      labels.push({id: stop.id, x, y, main, subtitle, title, emphasis, terminal,
        width: Math.max(textWidth(main, font), textWidth(subtitle, '400 11px')) + 4,
        height: (terminal ? 19 : 17) + (subtitle ? 14 : 0),
        gap: visibility.stops ? (style.shape === 'mixed' ? 16 : rank < 2 ? 13 : 10) : 3,
        priority: rank});
    }
    const placed = layoutLabels({width, height, markers, labels});
    for (const label of labels) {
      const box = placed.get(label.id);
      if (!box) continue;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'gallery-label' + label.emphasis + (label.terminal ? ' terminal' : '');
      el.dataset.platformId = label.id;
      el.style.left = box.x + 'px';
      el.style.top = box.y + 'px';
      el.style.width = box.width + 'px';
      // Same alignment as the reference map's label layout.
      el.style.textAlign = box.x + box.width <= label.x ? 'right' : box.x >= label.x ? 'left' : 'center';
      el.innerHTML = '<span class="gallery-main-name">' + esc(label.main) + '</span>' +
        (label.subtitle ? '<span class="gallery-subname">' + esc(label.subtitle) + '</span>' : '');
      el.setAttribute('aria-label', label.title);
      if (visibility.stops) el.tabIndex = -1;
      el.addEventListener('click', () => handlers.station(label.id));
      fragment.append(el);
    }
    pins.replaceChildren(fragment);
    stationLayer.classList.remove('camera-moving');
  }

  function redraw() {
    if (!frame) frame = requestAnimationFrame(repaintStops);
    redrawFacilities();
    bubble.redraw();
  }
  function afterPreview(action) {
    clearTimeout(cameraTimer);
    const remaining = previewEndsAt - performance.now();
    // AMap can finish an in-progress hover animation after an immediate camera command.
    if (remaining > 0) cameraTimer = setTimeout(action, remaining + 24);
    else action();
  }
  function fit(directionId) {
    const direction = network.directions.get(directionId);
    const paths = direction ? [direction] : network.directions.values();
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    for (const item of paths) {
      for (const [lng, lat] of item.path) {
        west = Math.min(west, lng);
        south = Math.min(south, lat);
        east = Math.max(east, lng);
        north = Math.max(north, lat);
      }
    }
    afterPreview(() => {
      map.setBounds(new A.Bounds([west, south], [east, north]), true, [36, 40, 34, 32]);
      redraw();
    });
  }
  function locate(p) {
    afterPreview(() => {
      if (p?.location) map.setZoomAndCenter(Math.max(16.4, map.getZoom()), [...p.location], true);
      redraw();
    });
  }
  function fitCandidates(stops) {
    const locations = stops.map(stop => stop.location).filter(Boolean);
    if (!locations.length) return;
    const lngs = locations.map(location => location[0]), lats = locations.map(location => location[1]);
    const west = Math.min(...lngs), east = Math.max(...lngs);
    const south = Math.min(...lats), north = Math.max(...lats);
    const [zoom, center] = west === east && south === north ? [16.5, [west, south]]
      : map.getFitZoomAndCenterByBounds(new A.Bounds([west, south], [east, north]), [38, 38, 38, 38], 19);
    candidateZoom = zoom;
    afterPreview(() => {
      map.setZoomAndCenter(zoom, center, true);
      redraw();
    });
  }
  function previewCandidate(stop) {
    clearTimeout(previewTimer);
    if (!stop?.location || !candidateIds.has(stop.id)) return;
    previewTimer = setTimeout(() => {
      const duration = 320;
      previewEndsAt = performance.now() + duration;
      map.setZoomAndCenter(Math.min(20, Math.max(17.5, (candidateZoom ?? map.getZoom()) + .65)),
        [...stop.location], false, duration);
    }, 100);
  }
  function setSelection(directionId, stationId, platformId, stopIndex, candidates = []) {
    clearTimeout(previewTimer);
    clearTimeout(cameraTimer);
    focused = directionId;
    selectedStation = stationId;
    located = platformId;
    occurrence = stopIndex;
    candidateIds = new Set(candidates);
    candidateZoom = undefined;
    const selected = directionId ? [directionId] :
      (candidates.length ? candidates : [stationId]).flatMap(id => network.platformCalls(id).map(call => call.direction.id));
    activeDirections = new Set(selected);
    activeStops = candidates.length ? candidateIds
      : new Set([...activeDirections].flatMap(id => network.directions.get(id).platformIds)
        .flatMap(id => [id, network.stationEntry(id)?.id || id]));
    const stops = network.directions.get(directionId)?.platformIds;
    terminals = stops ? new Set([stops[0], stops.at(-1)]) : network.terminalIds;
    styling();
    redraw();
  }
  function theme() {
    map.setMapStyle(mapStyle());
    styling(true);
    redrawFacilities();
  }

  const abort = setTimeout(() => {
    if (!ready) handlers.failed();
  }, 17000);
  map.on('complete', () => {
    if (ready) return;
    ready = true;
    clearTimeout(abort);
    container.dataset.ready = 'true';
    try {
      fit(focused);
      handlers.ready();
    } catch (error) {
      console.error('无法设置常州线网视野', error);
      handlers.failed();
      redraw();
    }
  });
  for (const event of ['zoomend', 'moveend', 'resize']) map.on(event, redraw);
  for (const event of ['mapmove', 'zoomchange']) map.on(event, () => {
    bubble.redraw();
    redrawFacilities();
  });
  for (const event of ['zoomstart', 'movestart']) map.on(event, () => stationLayer.classList.add('camera-moving'));
  styling(true);
  return {
    setSelection, locate, fit, fitCandidates, previewCandidate, theme, redraw, setBubble: bubble.set,
    setVisibility: next => { visibility = next; redraw(); },
    zoom: by => map.setZoom(Math.max(3, Math.min(20, Math.round(map.getZoom()) + by)), true),
    camera: () => ({zoom: map.getZoom(), center: point(map.getCenter())}),
    restore: camera => { if (camera?.center) afterPreview(() => map.setZoomAndCenter(camera.zoom, camera.center, true)); },
  };
}

