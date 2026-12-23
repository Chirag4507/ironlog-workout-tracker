/**
 * IronLog Pure Vanilla SVG Charts
 * Zero external CDN dependencies — crisp dark/light adaptive data visualizations.
 */
window.IronCharts = (function () {
  function fmtNum(n) {
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(Math.round(n));
  }

  function renderGoalRing(done, goal) {
    const pct = Math.min(1, goal > 0 ? done / goal : 0);
    const r = 34;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - pct);
    return `
      <svg width="84" height="84" viewBox="0 0 84 84" aria-label="Weekly goal progress">
        <circle cx="42" cy="42" r="${r}" fill="none" stroke="var(--border-strong)" stroke-width="7" />
        <circle cx="42" cy="42" r="${r}" fill="none" stroke="var(--accent)" stroke-width="7"
          stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
          transform="rotate(-90 42 42)" style="transition: stroke-dashoffset 0.5s ease;" />
        <text x="42" y="40" text-anchor="middle" fill="var(--text)" font-size="18" font-weight="800">${done}/${goal}</text>
        <text x="42" y="55" text-anchor="middle" fill="var(--text-muted)" font-size="9.5" font-weight="600">THIS WK</text>
      </svg>
    `;
  }

  function renderVolumeBarChart(data, unit = 'kg') {
    if (!data || !data.length) {
      return '<div class="empty-state"><p>Log workouts to see your weekly volume trend.</p></div>';
    }
    const W = 640, H = 240, padL = 48, padR = 18, padT = 32, padB = 30;
    const maxVal = Math.max(100, ...data.map((d) => d.volume));
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const step = innerW / data.length;
    const barW = Math.min(40, step * 0.58);

    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const y = padT + (innerH * i) / 4;
      const val = maxVal * (1 - i / 4);
      grid += `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--border)" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="var(--text-faint)" font-size="10">${fmtNum(val)}</text>
      `;
    }

    const pts = data.map((d, idx) => {
      const x = padL + idx * step + step / 2;
      const y = padT + innerH - (d.volume / maxVal) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');

    const bars = data.map((d, idx) => {
      const h = (d.volume / maxVal) * innerH;
      const x = padL + idx * step + (step - barW) / 2;
      const y = padT + innerH - h;
      const isLast = idx === data.length - 1;
      const labelY = Math.max(14, y - 11);
      return `
        <g class="chart-bar-group">
          <rect x="${x}" y="${y}" width="${barW}" height="${Math.max(2, h)}" rx="6"
            fill="${isLast ? 'var(--palette-orange)' : 'var(--palette-red)'}" opacity="${isLast ? '1' : '0.78'}">
            <title>${d.label}: ${Math.round(d.volume).toLocaleString()} ${unit} (${d.sessions} sessions)</title>
          </rect>
          <text x="${x + barW / 2}" y="${H - 10}" text-anchor="middle" fill="var(--text-faint)" font-size="10">${d.label}</text>
        </g>
      `;
    }).join('');

    const labels = data.map((d, idx) => {
      if (d.volume <= 0) return '';
      const h = (d.volume / maxVal) * innerH;
      const cx = padL + idx * step + step / 2;
      const y = padT + innerH - h;
      const labelY = Math.max(14, y - 11);
      const txt = fmtNum(d.volume);
      const pillW = Math.max(28, txt.length * 6.5 + 8);
      return `
        <g pointer-events="none">
          <rect x="${cx - pillW / 2}" y="${labelY - 10}" width="${pillW}" height="14" rx="4" fill="var(--surface)" opacity="0.92" />
          <text x="${cx}" y="${labelY}" text-anchor="middle" fill="var(--text)" font-size="10" font-weight="700">${txt}</text>
        </g>
      `;
    }).join('');

    const dots = data.map((d, idx) => {
      const cx = (padL + idx * step + step / 2).toFixed(1);
      const cy = (padT + innerH - (d.volume / maxVal) * innerH).toFixed(1);
      return `<circle cx="${cx}" cy="${cy}" r="3.2" fill="var(--text)" stroke="var(--surface)" stroke-width="1.5" />`;
    }).join('');

    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">
        ${grid}
        ${bars}
        <polyline points="${pts}" fill="none" stroke="var(--text)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.72" />
        ${dots}
        ${labels}
      </svg>
    `;
  }

  function renderLineChart(points, color = 'var(--accent)', unitLabel = '') {
    if (!points || points.length === 0) {
      return '<div class="empty-state"><p>Not enough data points yet.</p></div>';
    }
    const W = 520, H = 220, padL = 48, padR = 20, padT = 20, padB = 30;
    const vals = points.map((p) => Number(p.value));
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(1, maxV - minV);
    const yMin = minV - span * 0.15;
    const yMax = maxV + span * 0.15;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const getX = (i) => padL + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
    const getY = (v) => padT + innerH - ((v - yMin) / (yMax - yMin)) * innerH;

    let grid = '';
    for (let i = 0; i <= 3; i++) {
      const y = padT + (innerH * i) / 3;
      const val = yMax - ((yMax - yMin) * i) / 3;
      grid += `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--border)" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="var(--text-faint)" font-size="10">${val.toFixed(1)}</text>
      `;
    }

    const linePts = points.map((p, i) => `${getX(i).toFixed(1)},${getY(Number(p.value)).toFixed(1)}`).join(' ');
    const areaPts = `${getX(0).toFixed(1)},${padT + innerH} ${linePts} ${getX(points.length - 1).toFixed(1)},${padT + innerH}`;

    const dots = points.map((p, i) => {
      const cx = getX(i).toFixed(1);
      const cy = getY(Number(p.value)).toFixed(1);
      const showLabel = points.length <= 8 || i === 0 || i === points.length - 1 || i % Math.ceil(points.length / 6) === 0;
      return `
        <circle cx="${cx}" cy="${cy}" r="4.5" fill="${color}" stroke="var(--bg-elev)" stroke-width="2">
          <title>${p.label}: ${Number(p.value).toFixed(1)} ${unitLabel}</title>
        </circle>
        ${showLabel ? `<text x="${cx}" y="${H - 10}" text-anchor="middle" fill="var(--text-faint)" font-size="10">${p.label}</text>` : ''}
      `;
    }).join('');

    return `
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" style="width:100%;height:auto;min-height:175px;display:block;">
        ${grid}
        <polygon points="${areaPts}" fill="${color}" opacity="0.12" />
        <polyline points="${linePts}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
        ${dots}
      </svg>
    `;
  }

  function renderMuscleSplit(split, unit = 'kg') {
    if (!split || !split.length) {
      return '<div class="empty-state"><p>No logged working sets yet.</p></div>';
    }
    const colors = {
      Chest: '#d55b30',
      Back: '#b32a1e',
      Legs: '#6a170d',
      Shoulders: '#a1a1aa',
      Arms: '#ffffff',
      Core: '#71717a',
      Cardio: '#3f3f46',
    };
    const total = split.reduce((s, m) => s + Number(m.volume || 0), 0) || 1;
    return `
      <div class="split-list">
        ${split.map((m) => {
          const pct = Math.round((Number(m.volume || 0) / total) * 100);
          const color = colors[m.category] || 'var(--accent)';
          return `
            <div>
              <div class="split-row-head">
                <strong>${m.category}</strong>
                <span class="text-muted">${m.sets} sets · ${Math.round(Number(m.volume || 0)).toLocaleString()} ${unit} (${pct}%)</span>
              </div>
              <div class="split-track">
                <div class="split-fill" style="width:${Math.max(3, pct)}%; background:${color};"></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderHeatmap(heatmapObj, unit = 'kg') {
    const today = new Date();
    const days = [];
    for (let i = 49; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const vol = Number(heatmapObj[iso] || 0);
      let lvl = 0;
      if (vol > 0 && vol < 2500) lvl = 1;
      else if (vol >= 2500 && vol < 5000) lvl = 2;
      else if (vol >= 5000 && vol < 7000) lvl = 3;
      else if (vol >= 7000) lvl = 4;
      days.push({ iso, vol, lvl });
    }
    return `
      <div class="heatmap-grid">
        ${days.map((d) => `<div class="heat-cell" data-level="${d.lvl}" title="${d.iso}: ${d.vol > 0 ? Math.round(d.vol).toLocaleString() + ' ' + unit : 'Rest day'}"></div>`).join('')}
      </div>
      <div class="heat-legend">
        <span>Rest</span>
        <i style="background:var(--surface-sunk);border:1px solid var(--border)"></i>
        <i style="background:var(--heat-1);border:1px solid var(--heat-1-border)"></i>
        <i style="background:var(--heat-2);border:1px solid var(--heat-2-border)"></i>
        <i style="background:var(--heat-3);border:1px solid var(--heat-3-border)"></i>
        <i style="background:var(--heat-4);border:1px solid var(--heat-4-border)"></i>
        <span>Peak</span>
      </div>
    `;
  }

  return {
    renderGoalRing,
    renderVolumeBarChart,
    renderLineChart,
    renderMuscleSplit,
    renderHeatmap,
  };
})();
