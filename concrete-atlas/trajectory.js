"use strict";

function strengthTrajectory(ageInput, predict) {
  const age = ageInput.valueAsNumber;
  const valid = ageInput.validity.valid && Number.isFinite(age);
  ageInput.setAttribute("aria-invalid", String(!valid));
  $(ageInput.id + "-hint").hidden = valid;
  const days = valid ? [...new Set([...ages, age])].sort((a, b) => a - b) : ages;
  return days.map(day => ({age: day, selected: valid && day === age, ...predict(day)}));
}

function renderTrajectory(curve, metrics, tableBody, rangeLabel) {
  const selected = curve.find(row => row.selected);
  metrics.hidden = !selected;
  renderMetrics(metrics, selected ? [
    ["Mean at " + selected.age + " days", fmt(selected.mean) + " MPa"],
    [rangeLabel, fmt(selected.low) + "–" + fmt(selected.high) + " MPa"]
  ] : []);
  tableBody.replaceChildren(...curve.map(point => {
    const row = el("tr");
    if (point.selected) row.className = "selected-age";
    row.append(el("td", String(point.age)), el("td", fmt(point.mean)),
      el("td", fmt(point.low) + "–" + fmt(point.high)));
    return row;
  }));
}

function drawTrajectory(canvas, curve) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  if (!curve.length) return;

  const left = 45, right = w - 23, top = 22, bottom = h - 48;
  const yAxis = niceAxis(0, Math.max(...curve.map(row => row.high)), true);
  const px = age => left + (right - left) * age / 180;
  const py = strength => bottom - (bottom - top) * strength / yAxis.high;
  ctx.font = '13px "Segoe UI", sans-serif';
  ctx.fillStyle = "#53675f";
  ctx.strokeStyle = "#e2e8e3";
  ctx.textAlign = "right";
  for (let value = 0; value <= yAxis.high; value += yAxis.step) {
    ctx.fillText(String(value), left - 7, py(value) + 4);
    ctx.beginPath(); ctx.moveTo(left, py(value)); ctx.lineTo(right, py(value)); ctx.stroke();
  }
  ctx.textAlign = "left";
  ctx.fillText("Strength (MPa)", left, 15);
  ctx.textAlign = "center";
  const tickStep = w < 450 ? 60 : 30;
  for (let age = 0; age <= 180; age += tickStep) ctx.fillText(String(age), px(age), bottom + 19);
  ctx.fillText("Curing age (days)", (left + right) / 2, h - 6);

  function trace(key) {
    ctx.beginPath();
    curve.forEach((row, i) => {
      if (i === 0) ctx.moveTo(px(row.age), py(row[key]));
      else ctx.lineTo(px(row.age), py(row[key]));
    });
  }
  trace("high");
  for (let i = curve.length - 1; i >= 0; i--) ctx.lineTo(px(curve[i].age), py(curve[i].low));
  ctx.closePath(); ctx.fillStyle = "#d5e8d4"; ctx.fill();
  ctx.strokeStyle = "#569183"; ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (const row of curve) {
    const x = px(row.age), high = py(row.high), low = py(row.low);
    ctx.moveTo(x, high); ctx.lineTo(x, low);
    ctx.moveTo(x - 3, high); ctx.lineTo(x + 3, high);
    ctx.moveTo(x - 3, low); ctx.lineTo(x + 3, low);
  }
  ctx.stroke();
  trace("mean"); ctx.lineWidth = 3; ctx.strokeStyle = "#145b50"; ctx.stroke();
  const current = curve.find(row => row.selected);
  if (!current) return;
  ctx.beginPath(); ctx.arc(px(current.age), py(current.mean), 5, 0, 2 * Math.PI);
  ctx.fillStyle = "#145b50"; ctx.fill(); ctx.strokeStyle = "white"; ctx.stroke();
}
