"use strict";

// This is the fitted Constant × RationalQuadratic kernel. WhiteKernel contributes
// zero cross-covariance between a query and training points when predicting a mean.
function predictRecipe(models, {age, na, ms, wb, react}) {
  const input = [Math.log1p(age), na, ms, wb, react];
  const estimates = models.map(model => {
    const query = input.map((v, i) => (v - model.mean[i]) / model.scale[i]);
    const denominator = 2 * model.alpha * model.length ** 2;
    let sum = 0;
    for (const center of model.centers) {
      let squaredDistance = center[5]; // Precomputed contribution of the ten fixed inputs.
      for (let i = 0; i < query.length; i++) {
        squaredDistance += (query[i] - center[i]) ** 2;
      }
      const kernel = model.amplitude * (1 + squaredDistance / denominator) ** -model.alpha;
      sum += kernel * center[6];
    }
    return Math.max(0, sum * model.targetScale + model.targetMean);
  });
  return {
    mean: estimates.reduce((a, b) => a + b, 0) / estimates.length,
    low: Math.min(...estimates),
    high: Math.max(...estimates)
  };
}

let modelRequest;
function getModels() {
  if (window.gprModels) return Promise.resolve(window.gprModels);
  if (!modelRequest) {
    modelRequest = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "data/gpr-model.js";
      script.onload = () => window.gprModels?.length === 10
        ? resolve(window.gprModels) : reject(Error("The GPR model file is incomplete."));
      script.onerror = () => reject(Error("Could not open data/gpr-model.js. Check that the local site folder is complete and try again."));
      document.head.append(script);
    }).catch(error => { modelRequest = undefined; throw error; });
  }
  return modelRequest;
}

const recipeFields = ["age", "na", "ms", "wb"];
// Oxide molar mass (g/mol), cations per formula unit, modified AMODE coefficient.
// Both Mn oxides contribute moles to the same N_Mn term in the supplied formula.
const oxideTerms = [
  ["CaO", 56.08, 1, 209], ["SiO₂", 60.08, 1, 424], ["Al₂O₃", 101.96, 2, 368],
  ["MgO", 40.30, 1, 174], ["Fe₂O₃", 159.69, 2, 331], ["Na₂O", 61.98, 2, 157],
  ["K₂O", 94.20, 2, 133], ["MnO", 70.94, 1, 198], ["Mn₂O₃", 157.87, 2, 198],
  ["TiO₂", 79.87, 1, 353]
];
const oxideInputs = oxideTerms.map(([oxide]) => {
  const label = el("label", oxide);
  const input = el("input");
  input.type = "number"; input.step = "any"; input.min = "0"; input.max = "100";
  input.placeholder = "—";
  input.setAttribute("aria-label", oxide + " in slag glass (wt%)");
  label.append(input);
  $("oxide-fields").append(label);
  return input;
});

function modifiedAmode(weights) {
  let cations = 0, weighted = 0;
  oxideTerms.forEach(([, mass, atoms, coefficient], i) => {
    const moles = weights[i] * atoms / mass;
    weighted += coefficient * moles;
    cations += moles;
  });
  return cations > 0 ? weighted / cations : NaN;
}

function readSlagReactivity() {
  const fromOxides = $("amode-source").value === "oxides";
  const known = $("recipe-react");
  $("oxide-panel").hidden = !fromOxides;
  $("known-panel").hidden = fromOxides;
  known.disabled = fromOxides;
  for (const input of oxideInputs) input.disabled = !fromOxides;
  let value, message;
  if (!fromOxides) {
    value = known.valueAsNumber;
    message = Number.isFinite(value) ? "Known AMODE: " + fmt(value, 2) : "Enter a known modified AMODE.";
  } else if (oxideInputs.some(input => !input.validity.valid)) {
    message = "Enter a value from 0 to 100 wt% for each reported oxide.";
  } else {
    const weights = oxideInputs.map(input => Number(input.value));
    value = modifiedAmode(weights);
    const total = weights.reduce((sum, w) => sum + w, 0);
    message = Number.isFinite(value)
      ? "Calculated AMODE: " + fmt(value, 2) + " · Oxide total: " + fmt(total, 2) + " wt%."
      : "Enter at least one positive oxide percentage.";
    if (total > 100.000001) message += " Check the total against your reported analysis.";
  }
  $("amode-result").textContent = message;
  if (!Number.isFinite(value)) return {error: message};
  if (value < 287 || value > 311) {
    const error = "AMODE is outside the 287–311 design range.";
    $("amode-result").textContent = message + " " + error;
    return {error};
  }
  return {value};
}
// Illustrative oxide percentages in the same order as oxideTerms.
const illustrativeWeights = [40, 35, 12, 8, 2, 1, 1, 0, 0, 1];
const defaultRecipe = {age: 28, na: 5, ms: 1, wb: 0.4};
let startingRecipe = defaultRecipe, curve = [], revision = 0;

function fillIllustrativeComposition() {
  oxideInputs.forEach((input, i) => { input.value = illustrativeWeights[i] || ""; });
}

function openRecipe(record) {
  $("find-view").hidden = true;
  $("recipe-view").hidden = false;
  $("find-mode").setAttribute("aria-pressed", "false");
  $("recipe-mode").setAttribute("aria-pressed", "true");
  $("summary").textContent = "Enter your paste recipe to predict compressive strength at a chosen curing age.";
  if (record) {
    startingRecipe = record;
    restoreRecipeInputs();
  } else if (curve.length) {
    drawRecipe();
  } else {
    markRecipeEdited();
  }
}

function restoreRecipeInputs() {
  for (const field of recipeFields) $("recipe-" + field).value = startingRecipe[field];
  const fromMix = startingRecipe.id != null;
  $("recipe-origin").hidden = !fromMix;
  $("recipe-origin").textContent = fromMix ? "Input values from predicted " + mixName(startingRecipe) + "." : "";
  $("amode-source").value = fromMix ? "known" : "oxides";
  $("recipe-react").value = fromMix ? startingRecipe.react : modifiedAmode(illustrativeWeights).toFixed(2);
  if (fromMix) oxideInputs.forEach(input => { input.value = ""; });
  else fillIllustrativeComposition();
  markRecipeEdited();
}

function recipeStatus(message) {
  curve = [];
  $("recipe-status").textContent = message;
  $("recipe-ages").replaceChildren();
  $("age-results").hidden = true;
  $("recipe-key").hidden = true;
  $("recipe-metrics").hidden = true;
  $("recipe-metrics").replaceChildren();
  drawRecipe();
}

function markRecipeEdited() {
  revision++;
  const reactivity = readSlagReactivity();
  recipeStatus(reactivity.error || "Calculate strength to see the prediction and curing-age curve.");
}

async function refreshRecipe() {
  const version = ++revision, draft = {};
  const reactivity = readSlagReactivity();
  if (reactivity.error) {
    recipeStatus(reactivity.error);
    return;
  }
  draft.react = reactivity.value;
  for (const field of recipeFields) {
    const input = $("recipe-" + field);
    if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) {
      recipeStatus("Enter " + input.labels[0].firstChild.textContent.trim().toLowerCase() +
        " between " + input.min + " and " + input.max + ".");
      return;
    }
    draft[field] = input.valueAsNumber;
  }
  if (!window.gprModels) recipeStatus("Loading the fitted GPR models…");
  try {
    const models = await getModels();
    if (version !== revision || $("recipe-view").hidden) return;
    const days = [...new Set([...ages, draft.age])].sort((a, b) => a - b);
    curve = days.map(age => ({
      age, ...predictRecipe(models, {...draft, age}), selected: age === draft.age
    }));
    const point = curve.find(row => row.selected);
    $("recipe-metrics").hidden = false;
    renderMetrics($("recipe-metrics"), [
      ["Mean at " + draft.age + " days", fmt(point.mean) + " MPa"],
      ["Range across 10 fits", fmt(point.low) + "–" + fmt(point.high) + " MPa"]
    ]);
    $("age-results").hidden = false;
    $("recipe-key").hidden = false;
    $("recipe-ages").replaceChildren(...curve.map(row => {
      const tr = el("tr");
      if (row.selected) tr.className = "selected-age";
      for (const value of [row.age, fmt(row.mean), fmt(row.low) + "–" + fmt(row.high)]) {
        tr.append(el("td", value));
      }
      return tr;
    }));
    $("recipe-status").textContent = "";
    drawRecipe();
  } catch (error) {
    if (version === revision && !$("recipe-view").hidden) recipeStatus(error.message);
  }
}

function drawRecipe() {
  const canvas = $("recipe-plot");
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if ($("recipe-view").hidden || !w || !h) return;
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
  trace("mean"); ctx.lineWidth = 3; ctx.strokeStyle = "#145b50"; ctx.stroke();
  const current = curve.find(row => row.selected);
  ctx.beginPath(); ctx.arc(px(current.age), py(current.mean), 5, 0, 2 * Math.PI);
  ctx.fillStyle = "#145b50"; ctx.fill(); ctx.strokeStyle = "white"; ctx.stroke();
}

$("recipe-mode").onclick = () => openRecipe();
$("amode-source").onchange = markRecipeEdited;
$("example-slag").onclick = () => {
  fillIllustrativeComposition();
  markRecipeEdited();
};
$("find-mode").onclick = updateStudy;
$("reset-recipe").onclick = restoreRecipeInputs;
$("recipe-form").oninput = markRecipeEdited;
$("recipe-form").onsubmit = async event => {
  event.preventDefault();
  await refreshRecipe();
  if (curve.length && !$("recipe-view").hidden) $("result-title").focus();
};
restoreRecipeInputs();
new ResizeObserver(drawRecipe).observe($("recipe-plot").parentElement);
