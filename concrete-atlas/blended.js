"use strict";

const blendForm = $("blend-form");
const blendBinders = ["slag", "flyAsh", "silicaFume", "calcinedClay", "limestone"];
let blendRequest, blendSeries = [], blendRevision = 0;

function loadBlendForest() {
  if (!blendRequest) {
    blendRequest = new Promise((resolve, reject) => {
      const script = el("script");
      script.onload = () => {
        if (window.blendedForest?.trees?.length && window.blendedForest.features.length === 14) {
          resolve(window.blendedForest);
        } else {
          reject(Error("The blended cement model is incomplete."));
        }
      };
      script.onerror = () => reject(Error("The model could not be loaded. Select Predict strength trajectory to retry."));
      script.src = "data/blended-model.js";
      document.head.append(script);
    }).catch(error => { blendRequest = undefined; throw error; });
  }
  return blendRequest;
}

function predictBlendStrength(model, mix) {
  // Scikit-learn casts input features to float32 before comparing tree thresholds.
  const x = model.features.map(name => Math.fround(mix[name]));
  let sum = 0;
  for (let tree of model.trees) {
    while (Array.isArray(tree)) tree = x[tree[0]] <= tree[1] ? tree[2] : tree[3];
    sum += tree;
  }
  return sum / model.trees.length;
}

function blendComposition() {
  const inputs = blendBinders.map(name => blendForm.elements.namedItem(name));
  const total = inputs.reduce((sum, input) => sum + input.valueAsNumber, 0);
  const error = total > 100 + 1e-9 ? "Binder percentages must add up to 100% or less." : "";
  inputs[0].setCustomValidity(error);
  const valid = !error && inputs.every(input => input.validity.valid);
  $("blend-cement").textContent = valid ? "Cement · " + fmt(Math.max(0, 100 - total), 2) + "%" :
    error || "Enter a percentage for each binder. Use 0 for an unused material.";
}

function readBlendInputs() {
  const mix = {};
  for (const input of blendForm.querySelectorAll("input")) mix[input.name] = input.valueAsNumber;
  for (const binder of blendBinders) mix[binder] /= 100;
  mix.volume *= 1000; // cm³ entered in the form; the model was fitted in mm³.
  return mix;
}

function clearBlend() {
  blendSeries = [];
  $("blend-ages").replaceChildren();
  $("blend-plot").replaceChildren();
  $("blend-age-results").hidden = $("blend-metrics").hidden = true;
  $("blend-validation").textContent = "";
  $("blend-status").textContent = "Check the recipe inputs to see the strength trajectory.";
}

function drawBlend() {
  if (!blendSeries.length || $("blended-study").hidden) return;
  const svg = $("blend-plot");
  const width = svg.clientWidth, height = svg.clientHeight;
  if (!width || !height) return;
  svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  svg.replaceChildren();
  const add = (type, attrs, label) => {
    const shape = document.createElementNS("http://www.w3.org/2000/svg", type);
    for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
    if (label !== undefined) shape.textContent = label;
    svg.append(shape);
    return shape;
  };
  const left = 48, right = width - 20, bottom = height - 48, top = 24;
  const axis = niceAxis(0, Math.max(...blendSeries.map(point => point.strength)), true);
  const x = age => left + (right - left) * age / 180;
  const y = strength => bottom - (bottom - top) * strength / axis.high;
  for (let tick = 0; tick <= axis.high; tick += axis.step) {
    add("line", {x1:left, x2:right, y1:y(tick), y2:y(tick), stroke:"#e2e8e3"});
    add("text", {x:left - 8, y:y(tick) + 4, "text-anchor":"end"}, tick);
  }
  for (let age = 0; age <= 180; age += width < 450 ? 60 : 30) {
    add("text", {x:x(age), y:bottom + 18, "text-anchor":"middle"}, age);
  }
  add("text", {x:(left + right) / 2, y:height - 7, "text-anchor":"middle"}, "Curing age (days)");
  add("text", {x:left, y:15}, "Strength (MPa)");
  add("polyline", {points:blendSeries.map(p => x(p.age) + "," + y(p.strength)).join(" "),
    fill:"none", stroke:"#145b50", "stroke-width":2.5});
  for (const point of blendSeries) {
    const dot = add("circle", {cx:x(point.age), cy:y(point.strength), r:point.selected ? 5 : 3,
      fill:point.selected ? "#145b50" : "white", stroke:"#145b50", "stroke-width":1.5});
    const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
    title.textContent = point.age + " days · " + fmt(point.strength) + " MPa";
    dot.append(title);
  }
}

blendForm.oninput = () => updateBlend();
blendForm.onreset = () => queueMicrotask(() => updateBlend());
blendForm.addEventListener("invalid", event => {
  const details = event.target.closest("details");
  if (details) details.open = true;
}, true);
async function updateBlend(focusResult = false) {
  const version = ++blendRevision;
  blendComposition();
  if (![...blendForm.querySelectorAll("input")].every(input => input.validity.valid)) {
    clearBlend();
    return;
  }
  const mix = readBlendInputs();
  $("blend-status").textContent = "Calculating strength predictions…";
  try {
    const model = await loadBlendForest();
    if (version !== blendRevision) return;
    const days = [...new Set([...ages, mix.age])].sort((a, b) => a - b);
    blendSeries = days.map(age => ({age, selected:age === mix.age,
      strength:predictBlendStrength(model, {...mix, age})}));
    const selected = blendSeries.find(point => point.selected);
    renderMetrics($("blend-metrics"), [["Predicted at " + selected.age + " days", fmt(selected.strength) + " MPa"]]);
    $("blend-metrics").hidden = $("blend-age-results").hidden = false;
    $("blend-ages").replaceChildren(...blendSeries.map(point => {
      const row = el("tr");
      if (point.selected) row.className = "selected-age";
      row.append(el("td", String(point.age)), el("td", fmt(point.strength)));
      return row;
    }));
    $("blend-validation").textContent = " Model RMSE on " + model.testPapers +
      " held-out papers was " + fmt(model.testRmse, 2) + " MPa.";
    $("blend-status").textContent = "";
    drawBlend();
    if (focusResult && !$("blended-study").hidden) $("blend-result").focus();
  } catch (error) {
    if (version === blendRevision) {
      clearBlend();
      $("blend-status").textContent = error.message;
    }
  }
}
blendForm.onsubmit = event => {
  event.preventDefault();
  return updateBlend(true);
};

function showStudy() {
  const blended = location.hash === "#blended-cement";
  $("slag-study").hidden = blended;
  $("blended-study").hidden = !blended;
  $("slag-link").setAttribute("aria-current", blended ? "false" : "page");
  $("blended-link").setAttribute("aria-current", blended ? "page" : "false");
  if (blended) {
    if (blendSeries.length) drawBlend();
    else updateBlend();
  }
}
window.addEventListener("hashchange", showStudy);
new ResizeObserver(drawBlend).observe($("blend-plot").parentElement);
showStudy();
