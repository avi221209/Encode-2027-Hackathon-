/**
 * SpendRight AI — Application coordinator & public ES6 module surface.
 */

export {
  csvCell,
  escapeHtml,
  formatCompactViews,
  formatInr,
  formatInt,
  formatSignedInr,
} from "./js/formatters.js";
export {
  DEFAULT_BUDGET_INR,
  MAX_SAFE_BUDGET_INR,
  extractBudgetInr,
  extractCreatorIds,
  getRemovableConstraintChips,
  parseGoalText,
  parsePushbackText,
  removeConstraintKey,
} from "./js/parser.js";
export { getScaledCreatorSlot, optimizeBudget } from "./js/optimizer.js";
export { buildCreatorReasons, computePlanDiff, inspectCreator } from "./js/reasoning.js";
export {
  buildAllowedNumberTokens,
  buildOutreachMdFilename,
  buildShareCsvFilename,
  getGroundedNarrative,
  narratePlanSummary,
  planToCsv,
  planToOutreachMarkdown,
  verifyNarrativeGrounding,
} from "./js/narrative.js";
export { popSnapshot, pushSnapshot } from "./js/history.js";
export { decodePlanHash, encodePlanHash } from "./js/share.js";
export { renderCreatorCards } from "./js/render-cards.js";
export { renderValidationDrawer, renderWorkspace } from "./js/render.js";

import { popSnapshot, pushSnapshot } from "./js/history.js";
import {
  buildOutreachMdFilename,
  buildPlanJsonPayload,
  buildShareCsvFilename,
  planToCsv,
  planToOutreachMarkdown,
} from "./js/narrative.js";
import { optimizeBudget } from "./js/optimizer.js";
import { parseGoalText, parsePushbackText, removeConstraintKey } from "./js/parser.js";
import { computePlanDiff, inspectCreator } from "./js/reasoning.js";
import { renderValidationDrawer, renderWorkspace } from "./js/render.js";
import { decodePlanHash, encodePlanHash } from "./js/share.js";

function syncUrlHash(constraints) {
  if (typeof window !== "undefined" && window.history?.replaceState && constraints) {
    window.history.replaceState(null, "", encodePlanHash(constraints));
  }
}

function downloadTextFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function renderAll(state) {
  renderWorkspace(state, {
    onDropCreator: (cmd) => applyPushbackCommand(cmd, state),
    onUndo: () => undoLastChange(state),
    onRemoveConstraint: (key) => removeConstraintByKey(key, state),
  });
}

function removeConstraintByKey(key, state) {
  if (!state.constraints) return;
  const prevPlan = state.currentPlan;
  state.history = pushSnapshot(state.history, state);
  const { constraints: next, label } = removeConstraintKey(state.constraints, key);

  state.constraints = next;
  state.approved = false;
  state.approvedAt = null;
  const nextPlan = optimizeBudget(state.creators, next);
  state.lastDiff = prevPlan?.feasible && nextPlan.feasible ? computePlanDiff(prevPlan, nextPlan, next) : null;
  state.lastPushbackLabel = `Removed ${label}`;
  state.currentPlan = nextPlan;
  syncUrlHash(next);
  renderAll(state);
}

function undoLastChange(state) {
  const { snapshot, remainingHistory } = popSnapshot(state.history);
  if (!snapshot) return;
  state.history = remainingHistory;
  state.constraints = snapshot.constraints;
  state.currentPlan = snapshot.currentPlan;
  state.lastDiff = snapshot.lastDiff;
  state.lastPushbackLabel = snapshot.lastPushbackLabel;
  state.inspected = snapshot.inspected;
  state.approved = false;
  state.approvedAt = null;
  syncUrlHash(state.constraints);
  renderAll(state);
}

function applyPushbackCommand(commandText, state) {
  const prevPlan = state.currentPlan;
  const parsed = parsePushbackText(commandText, state.constraints);

  if (parsed.action === "INSPECT_CREATOR") {
    const found = inspectCreator(parsed.creatorId, state.creators, prevPlan);
    state.inspected = found || {
      notFound: true,
      requestedId: parsed.creatorId,
      verdict: `${parsed.creatorId} was not found in creators.json (valid IDs: Creator_01 to Creator_${String(state.creators.length).padStart(2, "0")}).`,
    };
    renderAll(state);
    document.getElementById("creator-inspector")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }

  state.history = pushSnapshot(state.history, state);
  state.constraints = parsed.constraints;
  state.approved = false;
  state.approvedAt = null;
  const nextPlan = optimizeBudget(state.creators, state.constraints);
  state.lastDiff = prevPlan?.feasible && nextPlan.feasible ? computePlanDiff(prevPlan, nextPlan, state.constraints) : null;
  state.lastPushbackLabel = parsed.reasonLabel;
  state.currentPlan = nextPlan;
  syncUrlHash(state.constraints);
  renderAll(state);
}

function setupModalFocusTrap(backdrop, drawer, openBtn, closeBtn) {
  const openDrawer = () => {
    if (!backdrop) return;
    backdrop.hidden = false;
    closeBtn?.focus();
  };
  const closeDrawer = () => {
    if (!backdrop) return;
    backdrop.hidden = true;
    openBtn?.focus();
  };

  openBtn?.addEventListener("click", openDrawer);
  closeBtn?.addEventListener("click", closeDrawer);
  backdrop?.addEventListener("click", (e) => {
    if (e.target === backdrop) closeDrawer();
  });

  document.addEventListener("keydown", (e) => {
    if (!backdrop || backdrop.hidden) return;
    if (e.key === "Escape") {
      closeDrawer();
      return;
    }
    if (e.key === "Tab" && drawer) {
      const focusables = drawer.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}

async function initApp() {
  const state = {
    creators: [],
    evalReport: null,
    constraints: null,
    currentPlan: null,
    lastDiff: null,
    lastPushbackLabel: null,
    inspected: null,
    history: [],
    approved: false,
    approvedAt: null,
  };

  try {
    const [creatorsRes, evalRes] = await Promise.all([fetch("./data/creators.json"), fetch("./data/eval_report.json")]);
    if (!creatorsRes.ok || !evalRes.ok) throw new Error("Failed to load creators.json or eval_report.json");
    const creatorsPayload = await creatorsRes.json();
    const evalPayload = await evalRes.json();
    state.creators = creatorsPayload.creators || [];
    state.evalReport = evalPayload;
    renderValidationDrawer(evalPayload);
  } catch (err) {
    const alert = document.getElementById("workspace-alert");
    if (alert) {
      alert.hidden = false;
      alert.textContent = `Could not load SpendRight datasets: ${err instanceof Error ? err.message : String(err)}`;
    }
    return;
  }

  const goalForm = document.getElementById("goal-form");
  const goalInput = document.getElementById("goal-input");
  const pushbackForm = document.getElementById("pushback-form");
  const pushbackInput = document.getElementById("pushback-input");

  const runConstraints = (constraints) => {
    state.constraints = constraints;
    state.currentPlan = optimizeBudget(state.creators, state.constraints);
    state.lastDiff = null;
    state.lastPushbackLabel = null;
    state.inspected = null;
    state.history = [];
    state.approved = false;
    state.approvedAt = null;
    syncUrlHash(state.constraints);
    renderAll(state);
  };

  // Restore shared #plan=... scenario automatically if present
  const shared = decodePlanHash(window.location.hash);
  if (shared) {
    if (goalInput && shared.goalText) goalInput.value = shared.goalText;
    runConstraints(shared);
  }

  goalForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (goalInput?.value.trim()) runConstraints(parseGoalText(goalInput.value));
  });

  document.querySelectorAll("[data-sample-goal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sample = btn.getAttribute("data-sample-goal") || "";
      if (goalInput) goalInput.value = sample;
      runConstraints(parseGoalText(sample));
    });
  });

  pushbackForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const cmd = pushbackInput?.value.trim();
    if (cmd && state.constraints) {
      applyPushbackCommand(cmd, state);
      pushbackInput.value = "";
    }
  });

  document.querySelectorAll("[data-pushback]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cmd = btn.getAttribute("data-pushback") || "";
      if (cmd && state.constraints) {
        if (pushbackInput) pushbackInput.value = cmd;
        applyPushbackCommand(cmd, state);
      }
    });
  });

  setupModalFocusTrap(
    document.getElementById("validation-backdrop"),
    document.getElementById("validation-drawer"),
    document.getElementById("open-validation-btn"),
    document.getElementById("close-validation-btn")
  );

  document.getElementById("approve-plan-btn")?.addEventListener("click", () => {
    state.approved = true;
    state.approvedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    renderAll(state);
  });

  document.getElementById("export-csv-btn")?.addEventListener("click", () => {
    if (state.currentPlan) {
      downloadTextFile(buildShareCsvFilename(state.currentPlan.budgetInr), planToCsv(state.currentPlan), "text/csv;charset=utf-8");
    }
  });

  document.getElementById("export-md-btn")?.addEventListener("click", () => {
    if (state.currentPlan && state.constraints) {
      downloadTextFile(
        buildOutreachMdFilename(state.currentPlan.budgetInr),
        planToOutreachMarkdown(state.currentPlan, state.constraints),
        "text/markdown;charset=utf-8"
      );
    }
  });

  document.getElementById("copy-link-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (!state.constraints) return;
    syncUrlHash(state.constraints);
    try {
      await navigator.clipboard?.writeText(window.location.href);
      if (btn) {
        btn.textContent = "Copied Plan Link";
        setTimeout(() => {
          btn.textContent = "Copy Plan Link";
        }, 1800);
      }
    } catch {
      window.prompt("Copy shareable SpendRight plan URL:", window.location.href);
    }
  });

  document.getElementById("export-json-btn")?.addEventListener("click", () => {
    if (state.currentPlan) {
      downloadTextFile("spendright_plan.json", JSON.stringify(buildPlanJsonPayload(state), null, 2), "application/json");
    }
  });

  document.getElementById("print-plan-btn")?.addEventListener("click", () => window.print());
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", initApp);
}
