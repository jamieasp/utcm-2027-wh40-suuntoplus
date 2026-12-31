/*
 * UTCM 2027 WH40 — SuuntoPlus Sports App (Original Suunto Vertical)
 *
 * Strict ES5 (Duktape) rules:
 * - Only SuuntoPlus lifecycle callbacks use top-level `function name(...)`.
 * - All helper functions use `var name = function(...) { ... };`.
 * - Checkpoints trigger by GPS distance (50 m arrival buffer), NOT elevation.
 * - Targets: 0 = PLAN (5:44:09), 1 = FAST (5:15:00). Toggle on-watch via
 *   long-press of bottom (down) button, or pre-select in data.json.
 * - Fuel reminder: fixed 25-minute interval (1500 s) with visual banner + beep/vibe.
 */

// --- Race Card v20 Constants (metres & seconds) ---
var START_CLOCK_SEC = 10800;       // 03:00 ICT (3 * 3600)
var FUEL_INTERVAL_SEC = 1500;      // 25 minutes
var CP_BUFFER_M = 50;              // 50 m GPS arrival buffer
var BANNER_DURATION_SEC = 12;      // Auto-dismiss alert popup after 12 s
var MIN_RATIO_DIST_M = 500;        // Wait for 0.5 km before scaling ETA by pace ratio
var MIN_RATIO_TARGET_SEC = 120;    // Wait for >= 2 min of target time before scaling
var RATIO_MIN = 0.65;              // Clamp pace ratio against GPS glitches / aid stops
var RATIO_MAX = 1.60;
var ON_PACE_TOLERANCE_SEC = 15;    // +/- 15 s shown in white as on-pace

// Cumulative checkpoint definitions (distances in metres, elapsed targets in seconds)
var SEGMENTS = [
  { id: "SP01",   endM: 10900, planSec: 4920,  fastSec: 4484,  cue: "SAVE LEGS" },
  { id: "SP20",   endM: 18400, planSec: 9748,  fastSec: 8901,  cue: "THE WALL" },
  { id: "SP21",   endM: 24600, planSec: 13451, fastSec: 12292, cue: "SUNRISE" },
  { id: "SP22",   endM: 29000, planSec: 15522, fastSec: 14195, cue: "QUADS" },
  { id: "SP19",   endM: 35600, planSec: 18370, fastSec: 16807, cue: "KEEP EATING" },
  { id: "FINISH", endM: 40700, planSec: 20649, fastSec: 18900, cue: "HOME" }
];
var TOTAL_DIST_M = 40700;

// --- Runtime State ---
var targetMode = 0;         // 0 = PLAN (5:44), 1 = FAST (5:15)
var currentTemplate = "t";  // "t" = main pacing screen, "p" = alert banner
var isPaused = false;
var exerciseStarted = false;
var lastCpIdx = -1;         // Highest checkpoint index reached (0..5)
var nextFuelSec = FUEL_INTERVAL_SEC;
var fuelAlertCount = 0;
var bannerTimer = 0;
var viewAge = 0;            // Ticks since template load (physical watch setText guard)
var bannerTitle = "";
var bannerMain = "";
var bannerSub = "";
var bannerIsFuel = false;
var lastDeltaSec = 0;
var lastEtaSec = 20649;
var lastElapsedSec = 0;
var lastDistM = 0;

// --- Helpers (ES5 var-assigned functions) ---

var pad2 = function(n) {
  var v = Math.floor(Math.abs(n));
  return (v < 10 ? "0" : "") + v;
};

var formatSignedMMSS = function(sec) {
  var rounded = Math.round(sec);
  var sign = rounded < 0 ? "-" : (rounded > 0 ? "+" : "");
  var abs = Math.abs(rounded);
  var hrs = Math.floor(abs / 3600);
  var mins = Math.floor((abs % 3600) / 60);
  var secs = abs % 60;
  if (hrs > 0) {
    return sign + hrs + ":" + pad2(mins) + ":" + pad2(secs);
  }
  return sign + pad2(mins) + ":" + pad2(secs);
};

var formatHMM = function(sec) {
  var abs = Math.max(0, Math.round(sec));
  var hrs = Math.floor(abs / 3600);
  var mins = Math.floor((abs % 3600) / 60);
  return hrs + ":" + pad2(mins);
};

var formatClockHHMM = function(elapsedSec) {
  var total = Math.round(START_CLOCK_SEC + Math.max(0, elapsedSec));
  var daySec = ((total % 86400) + 86400) % 86400;
  var hrs = Math.floor(daySec / 3600);
  var mins = Math.floor((daySec % 3600) / 60);
  return pad2(hrs) + ":" + pad2(mins);
};

var formatKm1 = function(metres) {
  var km = Math.max(0, metres) / 1000.0;
  var tenths = Math.round(km * 10);
  var whole = Math.floor(tenths / 10);
  var frac = tenths % 10;
  return whole + "." + frac + " km";
};

var formatFuelCountdown = function(remSec) {
  var s = Math.max(0, Math.ceil(remSec));
  if (s <= 120) {
    var m = Math.floor(s / 60);
    var r = s % 60;
    return "FUEL " + m + ":" + pad2(r);
  }
  return "FUEL " + Math.ceil(s / 60) + "m";
};

var getSegTargetSec = function(seg, mode) {
  return mode === 1 ? seg.fastSec : seg.planSec;
};

var getTotalTargetSec = function(mode) {
  return getSegTargetSec(SEGMENTS[SEGMENTS.length - 1], mode);
};

var getModeLabel = function(mode) {
  return mode === 1 ? "FAST 5:15" : "PLAN 5:44";
};

// Determine active segment index (0..5) from GPS distance using 50 m arrival buffer.
// Returns 6 once FINISH is reached.
var getActiveSegmentIndex = function(distM) {
  for (var i = 0; i < SEGMENTS.length; i++) {
    if (distM < SEGMENTS[i].endM - CP_BUFFER_M) {
      return i;
    }
  }
  return SEGMENTS.length;
};

// Piece-wise linear target elapsed time (seconds) at distance distM
var getTargetElapsedAtDist = function(distM, mode) {
  if (distM <= 0) {
    return 0;
  }
  if (distM >= TOTAL_DIST_M) {
    return getTotalTargetSec(mode);
  }
  var prevEndM = 0;
  var prevSec = 0;
  for (var i = 0; i < SEGMENTS.length; i++) {
    var seg = SEGMENTS[i];
    var segSec = getSegTargetSec(seg, mode);
    if (distM <= seg.endM) {
      var segLen = seg.endM - prevEndM;
      var frac = segLen > 0 ? (distM - prevEndM) / segLen : 0;
      return prevSec + frac * (segSec - prevSec);
    }
    prevEndM = seg.endM;
    prevSec = segSec;
  }
  return getTotalTargetSec(mode);
};

// Terrain-aware finish ETA (total elapsed seconds)
var computeFinishEtaSec = function(distM, elapsedSec, mode) {
  var totalTarget = getTotalTargetSec(mode);
  if (distM >= TOTAL_DIST_M - CP_BUFFER_M) {
    return elapsedSec;
  }
  var targetSoFar = getTargetElapsedAtDist(distM, mode);
  var targetRem = totalTarget - targetSoFar;
  if (distM < MIN_RATIO_DIST_M || targetSoFar < MIN_RATIO_TARGET_SEC || elapsedSec <= 0) {
    return totalTarget;
  }
  var ratio = elapsedSec / targetSoFar;
  if (ratio < RATIO_MIN) { ratio = RATIO_MIN; }
  if (ratio > RATIO_MAX) { ratio = RATIO_MAX; }
  return elapsedSec + targetRem * ratio;
};

var switchTemplate = function(tpl) {
  if (currentTemplate === tpl) {
    return;
  }
  currentTemplate = tpl;
  viewAge = 0;
  if (tpl === "t") {
    bannerTimer = 0;
  }
  unload("_cm");
};

var showBanner = function(title, mainLine, subLine, isFuel, indication) {
  bannerTitle = title;
  bannerMain = mainLine;
  bannerSub = subLine;
  bannerIsFuel = isFuel;
  bannerTimer = BANNER_DURATION_SEC;
  playIndication(indication);
  if (currentTemplate === "p") {
    // Already showing popup; update text immediately
    renderBannerView();
  } else {
    switchTemplate("p");
  }
};

var renderMainView = function(cpIdx, distRemM, deltaSec, etaSec, cueText, fuelRemSec) {
  if (viewAge < 1) {
    return;
  }
  setText("#modeLbl", getModeLabel(targetMode));

  if (cpIdx >= SEGMENTS.length) {
    setText("#cpLine", "FINISH!");
  } else {
    setText("#cpLine", SEGMENTS[cpIdx].id + "  " + formatKm1(distRemM));
  }

  var deltaStr = formatSignedMMSS(deltaSec);
  setText("#deltaVal", deltaStr);
  if (deltaSec < -ON_PACE_TOLERANCE_SEC) {
    setStyle("#deltaVal", "color", "#00FF00");
  } else if (deltaSec > ON_PACE_TOLERANCE_SEC) {
    setStyle("#deltaVal", "color", "#FF3333");
  } else {
    setStyle("#deltaVal", "color", "#FFFFFF");
  }

  setText("#etaLine", "ETA " + formatHMM(etaSec) + " (" + formatClockHHMM(etaSec) + ")");
  setText("#cueLine", cueText);

  setText("#fuelLine", formatFuelCountdown(fuelRemSec));
  if (fuelRemSec <= 120) {
    setStyle("#fuelLine", "color", "#FFFF00");
  } else {
    setStyle("#fuelLine", "color", "#CCCCCC");
  }
};

var renderBannerView = function() {
  if (viewAge < 1) {
    return;
  }
  setText("#pTitle", bannerTitle);
  setText("#pMain", bannerMain);
  setText("#pSub", bannerSub);
  if (bannerIsFuel) {
    setStyle("#pBar", "background-color", "#FFFF00");
    setStyle("#pTitle", "color", "#FFFF00");
  } else {
    setStyle("#pBar", "background-color", "#00FF00");
    setStyle("#pTitle", "color", "#00FF00");
  }
};

var loadSettings = function() {
  try {
    if (typeof localStorage !== "undefined" && localStorage && localStorage.getObject) {
      var saved = localStorage.getObject("appSettings");
      if (saved && (saved.targetMode === 0 || saved.targetMode === 1)) {
        targetMode = saved.targetMode;
      }
    }
  } catch (e) {
    targetMode = 0;
  }
};

// --- SuuntoPlus Lifecycle Callbacks ---

function onLoad(input, output) {
  loadSettings();
  currentTemplate = "t";
  isPaused = false;
  exerciseStarted = false;
  lastCpIdx = -1;
  nextFuelSec = FUEL_INTERVAL_SEC;
  fuelAlertCount = 0;
  bannerTimer = 0;
  viewAge = 0;
  lastDeltaSec = 0;
  lastEtaSec = getTotalTargetSec(targetMode);
  lastElapsedSec = 0;
  lastDistM = 0;

  output.checkpointIdx = 0;
  output.distRemM = SEGMENTS[0].endM;
  output.deltaSec = 0;
  output.etaElapsedSec = lastEtaSec;
  output.fuelRemSec = FUEL_INTERVAL_SEC;
  output.targetMode = targetMode;
  output.fuelAlerts = 0;
}

function onExerciseStart(input, output) {
  exerciseStarted = true;
  isPaused = false;
}

function onExercisePause(input, output) {
  isPaused = true;
}

function onExerciseEnd(input, output) {
  isPaused = true;
}

function evaluate(input, output) {
  viewAge += 1;

  var distM = (input && typeof input.Distance === "number" && input.Distance >= 0) ? input.Distance : 0;
  var elapsedSec = (input && typeof input.Duration === "number" && input.Duration >= 0) ? input.Duration : 0;

  // Fallback: if watch starts delivering movement before onExerciseStart fires
  if (!exerciseStarted && (elapsedSec > 0 || distM > 0)) {
    exerciseStarted = true;
  }

  lastDistM = distM;
  lastElapsedSec = elapsedSec;

  var cpIdx = getActiveSegmentIndex(distM);
  var distRemM = cpIdx < SEGMENTS.length ? Math.max(0, SEGMENTS[cpIdx].endM - distM) : 0;
  var targetAtDist = getTargetElapsedAtDist(distM, targetMode);
  var deltaSec = Math.round(elapsedSec - targetAtDist);
  var etaSec = Math.round(computeFinishEtaSec(distM, elapsedSec, targetMode));
  var cueText = cpIdx < SEGMENTS.length ? SEGMENTS[cpIdx].cue : "WELL DONE";
  var fuelRemSec = Math.max(0, nextFuelSec - elapsedSec);

  lastDeltaSec = deltaSec;
  lastEtaSec = etaSec;

  // Update numeric outputs for Simulator & summary telemetry
  output.checkpointIdx = cpIdx;
  output.distRemM = Math.round(distRemM);
  output.deltaSec = deltaSec;
  output.etaElapsedSec = etaSec;
  output.fuelRemSec = Math.round(fuelRemSec);
  output.targetMode = targetMode;
  output.fuelAlerts = fuelAlertCount;

  // Handle popup auto-dismiss countdown
  if (currentTemplate === "p") {
    if (bannerTimer > 0) {
      bannerTimer -= 1;
    }
    if (bannerTimer <= 0) {
      switchTemplate("t");
    }
  }

  // Trigger alerts only while actively running (not paused and after start)
  if (exerciseStarted && !isPaused) {
    // 1. Checkpoint arrival detection (highest priority)
    var reachedCp = cpIdx - 1;
    if (reachedCp > lastCpIdx && reachedCp >= 0 && reachedCp < SEGMENTS.length) {
      lastCpIdx = reachedCp;
      var reachedSeg = SEGMENTS[reachedCp];
      var nextCue = (reachedCp + 1 < SEGMENTS.length) ? ("NEXT: " + SEGMENTS[reachedCp + 1].cue) : "RACE COMPLETE";
      showBanner(
        reachedSeg.id + " REACHED",
        formatSignedMMSS(deltaSec),
        nextCue,
        false,
        "Confirm"
      );
    }
    // 2. Fixed 25-minute fuel reminder
    else if (elapsedSec >= nextFuelSec && cpIdx < SEGMENTS.length) {
      fuelAlertCount += 1;
      while (nextFuelSec <= elapsedSec) {
        nextFuelSec += FUEL_INTERVAL_SEC;
      }
      fuelRemSec = Math.max(0, nextFuelSec - elapsedSec);
      output.fuelRemSec = Math.round(fuelRemSec);
      output.fuelAlerts = fuelAlertCount;
      showBanner(
        "FUEL NOW!",
        "GEL #" + fuelAlertCount,
        "25m · EAT + DRINK",
        true,
        "Interval"
      );
    }
  }

  // Render active view
  if (currentTemplate === "p") {
    renderBannerView();
  } else {
    renderMainView(cpIdx, distRemM, deltaSec, etaSec, cueText, fuelRemSec);
  }
}

function onEvent(input, output, eventId) {
  if (eventId === 1) {
    // Dismiss alert popup early (bottom button short press on p.html)
    switchTemplate("t");
  } else if (eventId === 2) {
    // Toggle target mode PLAN (5:44) <-> FAST (5:15) via bottom button long-press
    targetMode = (targetMode === 0) ? 1 : 0;
    output.targetMode = targetMode;
    playIndication("Confirm");
    // Re-evaluate immediately on next tick; update label now if view is ready
    if (currentTemplate === "t" && viewAge >= 1) {
      setText("#modeLbl", getModeLabel(targetMode));
    }
  }
}

function getUserInterface() {
  return {
    template: currentTemplate
  };
}

function getSummaryOutputs(input, output) {
  return [
    {
      id: "delta",
      name: "Target Delta",
      format: "Count_Fourdigits",
      value: Math.round(lastDeltaSec / 60)
    },
    {
      id: "fuels",
      name: "Fuel Alerts",
      format: "Count_Threedigits",
      value: fuelAlertCount
    }
  ];
}
