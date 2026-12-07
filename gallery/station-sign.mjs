import {esc} from '../prototype/reference/model.mjs';
import {stationParts} from './station-name.mjs';

function signName(full, englishNames, splitSubtitle = false) {
  const {name, subtitle} = stationParts(full);
  const note = subtitle ? '（' + esc(subtitle) + '）' : '';
  const chinese = esc(name) + (splitSubtitle && note ? '<span class="sign-subtitle">' + note + '</span>' : note);
  return '<span class="sign-name"><span lang="zh-CN">' + chinese +
    '</span>' + (englishNames[name] ? '<span class="sign-english" lang="en">' + esc(englishNames[name]) + '</span>' : '') +
    '</span>';
}

export function stationSign(direction, data, {station, index, expanded = false, catalog = false} = {}) {
  const {id, route, start_stop: start, end_stop: end, via_stops: stops} = direction;
  // The photographed B23 departure sign at 钟楼公交中心站 uses the regular layout.
  const standardB23 = route.id === 'cz-bus-b23' && id === 'cz-dir-320400010942' && station?.id === 'cz-p-8403db307e5e2a';
  const brt = route.category === 'system' && !standardB23;
  const english = data.englishNames || {};
  const {first = '06:00', last = '22:00'} = data.serviceHours?.[id] || {};
  const schedule = '<span class="sign-hours"><span><b>首</b><time>' + esc(first) + '</time></span>' +
    '<span><b>末</b><time>' + esc(last) + '</time></span></span>';
  const lineNumber = '<strong class="sign-number">' + esc(route.name.replace(/路$/u, '')) + '</strong>';
  const featuredStop = station ? stops[index + 1]?.name : start;
  const stopLabel = station ? (featuredStop ? '下站' : '本站') : '起点';
  const destination = signName(end, english, brt);
  const content = brt
    ? '<span class="sign-brt-top">' + lineNumber + '<span class="sign-next-label">' + stopLabel + '</span>' +
      '<span class="sign-next">' + (featuredStop ? signName(featuredStop, english) : '<span>终点站</span>') + '</span>' + schedule + '</span>' +
      '<span class="sign-destination"><span>开往</span>' + destination + '</span>'
    : '<span class="sign-standard-layout">' + lineNumber + '<span class="sign-standard-details">' +
      '<span class="sign-endpoints">' + signName(start, english) + '<i class="sign-arrow" aria-hidden="true"></i>' + destination + '</span>' +
      '<span class="sign-service">' + schedule + '<span>票价贰元</span><span>无人售票普通线路</span></span></span></span>';
  const action = station ? ' data-sign-route="' + esc(id) + '" aria-expanded="' + expanded + '"'
    : catalog ? ' data-pick-route="' + esc(route.id) + '"' : '';
  const face = action ? '<button class="sign-route" type="button"' + action + '>' + content + '</button>'
    : '<div class="sign-route">' + content + '</div>';
  return '<article class="station-sign ' + (brt ? 'brt-sign' : 'standard-sign') + '" data-sign="' + esc(id) + '">' +
    face + '</article>';
}
