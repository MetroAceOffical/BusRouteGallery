import {stationParts} from './station-name.mjs';

export const facilityAreaZoom = 16.4;

function roadOrder(stops) {
  const span = axis => Math.max(...stops.map(stop => stop.location[axis])) -
    Math.min(...stops.map(stop => stop.location[axis]));
  const latitude = stops[0].location[1];
  const axis = span(0) * Math.cos(latitude * Math.PI / 180) > span(1) ? 0 : 1;
  return stops.sort((a, b) => a.location[axis] - b.location[axis] ||
    a.location[1 - axis] - b.location[1 - axis]);
}

function mapButton(className, name, id, onPick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.dataset.platformId = id;
  button.setAttribute('aria-label', name);
  button.addEventListener('click', () => onPick(id));
  return button;
}

export function mountFacilities(A, map, network, project, onPick) {
  const element = document.createElement('div');
  element.className = 'gallery-facilities';
  const sites = [];
  for (const entry of network.stationEntries.values()) {
    const road = entry.display === 'roadside';
    if (!road && !entry.area) continue;
    const {id, area} = entry;
    const name = stationParts(entry.name).name;
    const stops = road ? roadOrder(entry.memberIds.map(member => network.platforms.get(member))) : [];
    const path = road ? stops.map(stop => stop.location) : area.border;
    const settings = {path: path.map(point => [...point]), zIndex: 84, bubble: false, cursor: 'pointer'};
    const shape = road ? new A.Polyline({...settings, strokeWeight: 2.5, lineJoin: 'round', lineCap: 'round'})
      : new A.Polygon({...settings, strokeWeight: 2, strokeStyle: 'dashed', strokeDasharray: [7, 5]});
    shape.on('click', () => onPick(id));
    map.add(shape);
    shape.hide();
    const label = mapButton('gallery-label terminal gallery-facility-name' + (road ? ' roadside' : ''), name, id, onPick);
    label.textContent = name;
    element.append(label);
    const dots = stops.map(stop => {
      const dot = mapButton('gallery-pin gallery-roadside-dot', name + ' · ' + network.describeStation(stop), stop.id, onPick);
      dot.dataset.facilityId = id;
      dot.dataset.symbol = 'ring';
      element.append(dot);
      return dot;
    });
    sites.push({entry, shape, label, dots, road, path, shown: false});
  }

  function draw({zoom, width, height, visibility, selected, located, activeStops, dim, dark}) {
    function place(button, [x, y] = [], enabled) {
      button.hidden = !enabled || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > width || y < 0 || y > height;
      if (button.hidden) return;
      button.style.left = `${x}px`;
      button.style.top = `${y}px`;
    }
    for (const site of sites) {
      const {entry, shape, label, dots, road, path} = site;
      const visibleAtZoom = road || zoom >= facilityAreaZoom;
      const showShape = visibility.stops && visibleAtZoom;
      const active = entry.id === selected;
      const muted = dim && !activeStops.has(entry.id);
      const themeKey = [dark, active, muted].join('/');
      if (site.themeKey !== themeKey && showShape) {
        shape.setOptions({
          strokeColor: dark ? (active ? '#b6f2cd' : road ? '#a7bdb2' : '#d3e5db') : (active ? '#426a53' : '#688075'),
          strokeOpacity: muted ? .35 : .92,
          ...(road ? {} : {fillColor: dark ? '#688477' : '#7a9c87', fillOpacity: muted ? .08 : active ? .30 : .20}),
        });
        site.themeKey = themeKey;
      }
      if (site.shown !== showShape) {
        if (showShape) shape.show(); else shape.hide();
        site.shown = showShape;
      }
      if (!visibleAtZoom || (!visibility.stops && !visibility.names)) {
        label.hidden = true;
        for (const dot of dots) dot.hidden = true;
        continue;
      }
      label.classList.toggle('active', active);
      label.classList.toggle('muted', muted);
      const pixels = road ? path.map(project) : [];
      dots.forEach((dot, i) => {
        dot.classList.toggle('located', located === dot.dataset.platformId);
        dot.classList.toggle('muted', muted);
        place(dot, pixels[i] || [], visibility.stops);
      });
      const middle = Math.floor(pixels.length / 2);
      const nameAt = road ? (pixels.length % 2 ? pixels[middle] : pixels[middle]?.map((value, i) =>
        (value + pixels[middle - 1]?.[i]) / 2)) : project(entry.area.label);
      place(label, nameAt || [], visibility.names);
      label.classList.toggle('name-left', road && nameAt?.[0] > width - label.textContent.length * 14 - 16);
    }
  }
  return {element, draw};
}
