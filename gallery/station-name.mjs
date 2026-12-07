import {esc} from '../prototype/reference/model.mjs';

const closing = new Map([['(', ')'], ['（', '）'], ['[', ']'], ['［', '］'], ['【', '】']]);

export function stationParts(value) {
  const full = String(value ?? '').trim();
  const expected = [];
  const secondary = [];
  let primary = '', begin = 0, previousEnd = 0;
  for (let i = 0; i < full.length; i++) {
    const char = full[i];
    if (closing.has(char)) {
      if (!expected.length) begin = i;
      expected.push(closing.get(char));
    } else if (expected.at(-1) === char) {
      expected.pop();
      if (!expected.length) {
        const note = full.slice(begin + 1, i).trim();
        if (note) {
          primary += full.slice(previousEnd, begin);
          secondary.push(note);
          previousEnd = i + 1;
        }
      }
    }
  }
  const name = (primary + full.slice(previousEnd)).trim();
  return name ? {name, subtitle: secondary.join(' · ')} : {name: full, subtitle: ''};
}

export function stationMarkup(full, prefix = '') {
  const {name, subtitle} = stationParts(full);
  return '<span class="gallery-station-name"><span class="gallery-main-name">' + esc(prefix + name) + '</span>' +
    (subtitle ? '<span class="gallery-subname">' + esc(subtitle) + '</span>' : '') + '</span>';
}

