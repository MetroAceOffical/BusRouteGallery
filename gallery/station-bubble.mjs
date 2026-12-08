import {decorateAction} from '../prototype/reference/explore-icons.mjs';
import {stationMarkup} from './station-name.mjs';

// Adapted from the reference map's stationBubble and openBubble.
export function mountStationBubble(stage, project, handlers) {
  const el = document.createElement('section');
  el.className = 'gallery-bubble';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.innerHTML = '<div class="gallery-bubble-head"><strong></strong><button type="button" class="gallery-bubble-close"></button></div>' +
    '<div class="gallery-bubble-actions"><button type="button" class="gallery-bubble-info"></button></div>';
  const title = el.querySelector('strong');
  const dismiss = el.querySelector('.gallery-bubble-close');
  const info = el.querySelector('.gallery-bubble-info');
  decorateAction(dismiss, 'close', '关闭站点气泡');
  decorateAction(info, 'info', '查看站台详情');
  dismiss.addEventListener('click', handlers.close);
  info.addEventListener('click', () => { if (stop) handlers.station(stop.id); });
  for (const event of ['click', 'pointerdown', 'dblclick', 'wheel']) {
    el.addEventListener(event, e => e.stopPropagation());
  }
  stage.append(el);

  let stop, frame, focusInfo;
  function place() {
    frame = 0;
    if (!stop) return;
    const [x, y] = project(stop.location) || [];
    const {clientWidth: width, clientHeight: height} = stage;
    el.hidden = !(x >= 0 && x <= width && y >= 0 && y <= height && width && height);
    if (el.hidden) return;
    const {offsetWidth: boxWidth, offsetHeight: boxHeight} = el;
    const margin = 5, gap = 16;
    const left = Math.max(margin, Math.min(x - boxWidth / 2, width - boxWidth - margin));
    const above = y - boxHeight - gap;
    const top = Math.max(margin, Math.min(above >= margin ? above : y + gap, height - boxHeight - margin));
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    if (focusInfo) {
      info.focus({preventScroll: true});
      focusInfo = false;
    }
  }
  function redraw() {
    if (stop && !frame) frame = requestAnimationFrame(place);
  }
  function set(next) {
    if (next === stop) return;
    stop = next?.location ? next : null;
    if (!stop) {
      el.hidden = true;
      return;
    }
    title.innerHTML = stationMarkup(stop.name);
    el.dataset.platformId = stop.id;
    el.setAttribute('aria-label', stop.name);
    focusInfo = true;
    redraw();
  }
  return {set, redraw};
}
