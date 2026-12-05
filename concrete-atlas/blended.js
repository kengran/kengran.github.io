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
      script.onerror = () => reject(Error("The model could not be loaded. Select Calculate strength to retry."));
      script.src = "data/blended-model.js";
      document.head.append(script);
    }).catch(error => { blendRequest = undefined; throw error; });
  }
  return blendRequest;
}

function predictBlendStrength(model, mix) {
  // Scikit-learn casts input features to float32 before comparing tree thresholds.
  const x = model.features.map(name => Math.fround(mix[name]));
  let sum = 0, low = Infinity, high = -Infinity;
  for (let tree of model.trees) {
    while (Array.isArray(tree)) tree = x[tree[0]] <= tree[1] ? tree[2] : tree[3];
    sum += tree;
    low = Math.min(low, tree);
    high = Math.max(high, tree);
  }
  return {mean: sum / model.trees.length, low, high};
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
  drawBlend();
  $("blend-key").hidden = $("blend-age-results").hidden = $("blend-metrics").hidden = true;
  $("blend-validation").textContent = "";
  $("blend-status").textContent = "Check the recipe inputs to see the strength trajectory.";
}

function drawBlend() {
  if (!$("blended-study").hidden) drawTrajectory($("blend-plot"), blendSeries);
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
      ...predictBlendStrength(model, {...mix, age})}));
    $("blend-key").hidden = $("blend-metrics").hidden = $("blend-age-results").hidden = false;
    renderTrajectory(blendSeries, $("blend-metrics"), $("blend-ages"), "Range across 64 trees");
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
  } else if (!$("recipe-view").hidden) {
    if (curve.length) drawRecipe();
    else refreshRecipe();
  }
}
window.addEventListener("hashchange", showStudy);
new ResizeObserver(drawBlend).observe($("blend-plot").parentElement);
showStudy();
