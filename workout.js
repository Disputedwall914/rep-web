// State
let splitData = null;
let workoutStartTime = Date.now();
let workoutTimerInterval = null;
let restTimeRemaining = 0;
let restDeadline = 0;
let finishedAt = 0;
let totalCompletedSets = 0;
let totalPlannedSets = 0;
let activeRestExerciseIndex = null;

// Rep Exercise Library Cache
let repCatalog = [];
let selectedCategory = 'all';

// Sheet touch physics
const sheet = document.getElementById('bottomSheet');
const dragHandle = document.getElementById('dragHandle');
const sheetContent = document.getElementById('sheetContent');
const pullWrap = document.getElementById('pullIndicatorWrap');
const pullCircle = document.getElementById('pullCircleFill');
const pullText = document.getElementById('pullIndicatorText');

let startY = 0;
let currentY = 0;
let initialTop = 0;
let isDragging = false;
let sheetState = 'half'; // 'half' (315px) or 'expanded' (52px)

// Pull down to add exercise state
let pullStartY = 0;
let isPullingBottom = false;

// Payloads and catalog/search text are untrusted. Escape every value used
// in HTML; never interpolate strings into inline JavaScript handlers.
function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function boundedNumber(value, fallback, maximum) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(number, maximum)) : fallback;
}

function payloadText(value, fallback) {
  return typeof value === 'string' ? value.slice(0, 200) : fallback;
}

function normalizeSplit(rawObj) {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
    throw new Error('Invalid workout');
  }
  const exercises = rawObj.e ?? rawObj.exercises ?? [];
  if (!Array.isArray(exercises) || exercises.length > 100) throw new Error('Invalid exercises');
  return {
    name: payloadText(rawObj.n ?? rawObj.name, 'Workout'),
    weightUnit: ['lb', 'lbs'].includes(rawObj.u ?? rawObj.weightUnit) ? 'lb' : 'kg',
    exercises: exercises.map(ex => {
      if (!ex || typeof ex !== 'object') throw new Error('Invalid exercise');
      const sets = ex.t ?? ex.sets ?? [];
      if (!Array.isArray(sets) || sets.length > 100) throw new Error('Invalid sets');
      return {
        name: payloadText(ex.n ?? ex.name, 'Exercise'),
        equipment: payloadText(ex.e ?? ex.equipment, ''),
        restSeconds: Math.floor(boundedNumber(ex.r ?? ex.restSeconds ?? 120, 120, 7200)),
        sets: sets.map(set => {
          if (!set || typeof set !== 'object') throw new Error('Invalid set');
          const kind = set.k ?? set.kind;
          return {
            reps: Math.floor(boundedNumber(set.r ?? set.reps ?? 10, 10, 10000)),
            weight: boundedNumber(set.w ?? set.weight ?? 0, 0, 10000),
            kind: ['working', 'warmup', 'drop', 'failure'].includes(kind) ? kind : 'working',
            completed: false
          };
        })
      };
    })
  };
}

function formatRestDuration(seconds) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

function exampleWorkoutPayload() {
  return {
    n: 'Push Day',
    u: 'kg',
    e: [
      {
        n: 'Barbell Bench Press',
        e: 'Barbell',
        r: 120,
        t: [
          { r: 12, w: 40, k: 'warmup' },
          { r: 8, w: 80, k: 'working' },
          { r: 8, w: 80, k: 'working' },
          { r: 8, w: 80, k: 'working' }
        ]
      },
      {
        n: 'Incline Dumbbell Press',
        e: 'Dumbbell',
        r: 90,
        t: [
          { r: 10, w: 26, k: 'working' },
          { r: 10, w: 26, k: 'working' },
          { r: 10, w: 26, k: 'working' }
        ]
      },
      {
        n: 'Cable Lateral Raise',
        e: 'Cable',
        r: 75,
        t: [
          { r: 12, w: 7.5, k: 'working' },
          { r: 12, w: 7.5, k: 'working' },
          { r: 12, w: 7.5, k: 'working' }
        ]
      }
    ]
  };
}

function initSplit() {
  const payloads = [
    ...new URLSearchParams(location.hash.slice(1)).getAll('data'),
    ...new URLSearchParams(location.search).getAll('data')
  ];
  if (payloads.length === 0 && new URLSearchParams(location.search).get('example') === '1') {
    splitData = normalizeSplit(exampleWorkoutPayload());
    // An example has no persistent split identity and cannot be imported.
    document.getElementById('downloadAppBtn').hidden = true;
    document.getElementById('downloadAppBtn').style.display = 'none';
    renderExercises();
    startWorkoutClock();
    return;
  }
  const rawData = payloads[0];
  if (!rawData || payloads.length !== 1 || rawData.length > 64000 ||
      !/^[A-Za-z0-9_+\/=-]+$/.test(rawData)) {
    showBlankLandingPage();
    return;
  }

  try {
    let base64 = rawData.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const jsonStr = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const rawObj = JSON.parse(jsonStr);

    splitData = normalizeSplit(rawObj);

    const appDeepLink = `de.julian.rep://split/import?data=${encodeURIComponent(rawData)}`;
    const downloadBtn = document.getElementById('downloadAppBtn');
    if (downloadBtn) {
      downloadBtn.href = appDeepLink;
      downloadBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
          <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.62-.75 1.04-1.8 0.92-2.85-.9.04-1.99.6-2.63 1.35-.57.66-1.06 1.73-.93 2.76 1.01.08 2.02-.51 2.64-1.26z"/>
        </svg>
        <span>Open in Rep</span>
      `;
    }

    renderExercises();
    startWorkoutClock();
  } catch (e) {
    splitData = null;
    showBlankLandingPage();
  }
}

function showBlankLandingPage() {
  if (document.getElementById('yearNow')) document.body.classList.add('landing-mode');
  document.getElementById('blankLandingPage').style.display = 'flex';
  document.getElementById('topNav').style.display = 'none';
  document.getElementById('timerArea').style.display = 'none';
  document.getElementById('bottomSheet').style.display = 'none';
  document.getElementById('completionScreen').classList.remove('open');
  const landing = document.getElementById('blankLandingPage');
  landing.scrollTop = 0;
  const year = document.getElementById('yearNow');
  if (year) year.textContent = new Date().getFullYear();
  const reveals = landing.querySelectorAll(year ? '.reveal' : '.landing-reveal');
  const visibleClass = year ? 'in-view' : 'is-visible';
  if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add(visibleClass);
          observer.unobserve(entry.target);
        }
      });
    }, { root: year ? null : landing, threshold: 0.12 });
    reveals.forEach(section => observer.observe(section));
  } else {
    reveals.forEach(section => section.classList.add(visibleClass));
  }
}

function renderExercises() {
  const container = document.getElementById('exercisesContainer');
  let html = '';
  totalPlannedSets = 0;
  totalCompletedSets = 0;

  splitData.exercises.forEach((ex, exIdx) => {
    totalPlannedSets += ex.sets.length;
    const restStr = formatRestDuration(ex.restSeconds);

    let setsHtml = '';
    ex.sets.forEach((set, sIdx) => {
      if (set.completed) totalCompletedSets++;
      const isDone = set.completed;
      const kind = set.kind || 'working';

      let kindBadgeText = 'W';
      if (kind === 'warmup') kindBadgeText = '🔥 Warmup';
      else if (kind === 'drop') kindBadgeText = '💧 Drop';
      else if (kind === 'failure') kindBadgeText = '⚡ Failure';
      else kindBadgeText = `${sIdx + 1}`;

      setsHtml += `
        <div class="set-row ${isDone ? '' : 'active'}" id="set-row-${exIdx}-${sIdx}">
          <div class="set-inputs-left">
            <div class="input-val-group">
              <input type="number" class="input-number" value="${escapeHTML(set.weight)}" aria-label="Weight" data-action="updateSetWeight" data-exercise="${exIdx}" data-set="${sIdx}" inputmode="decimal">
              <span class="input-label">${escapeHTML(splitData.weightUnit)}</span>
            </div>
            <div class="input-val-group">
              <input type="number" class="input-number" value="${escapeHTML(set.reps)}" aria-label="Repetitions" data-action="updateSetReps" data-exercise="${exIdx}" data-set="${sIdx}" inputmode="numeric">
              <span class="input-label">reps</span>
            </div>
          </div>
          <div class="set-actions-right">
            <button class="set-type-badge ${escapeHTML(kind)}" data-action="cycleSetKind" data-exercise="${exIdx}" data-set="${sIdx}">
              ${kindBadgeText}
            </button>
            <button class="checkbox-btn ${isDone ? 'checked' : ''}" aria-label="Complete set" aria-pressed="${isDone}" data-action="toggleSetComplete" data-exercise="${exIdx}" data-set="${sIdx}">
              <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"></polyline></svg>
            </button>
          </div>
        </div>
      `;
    });

    html += `
      <div class="exercise-block">
        <div class="exercise-title-row">
          <div class="exercise-name-wrap">
            <span class="status-dot"></span>
            <h3 class="exercise-title">${escapeHTML(ex.name)}</h3>
          </div>
          <button class="exercise-menu-btn" aria-label="Remove exercise" data-action="removeExercise" data-exercise="${exIdx}">✕</button>
        </div>
        <div class="exercise-meta-row">
          <span>${escapeHTML(ex.equipment || 'Exercise')}</span>
          <button class="rest-target-badge" data-action="openRestPicker" data-exercise="${exIdx}">⏱ ${escapeHTML(restStr)}</button>
        </div>
        <div class="sets-container" id="sets-list-${exIdx}">
          ${setsHtml}
        </div>
        <button class="add-set-btn" data-action="addSet" data-exercise="${exIdx}">
          <span>+ Add Set</span>
        </button>
      </div>
    `;
  });

  container.innerHTML = html;
  updateTopCounter();
}

// Set Types: working -> warmup -> drop -> failure
function cycleSetKind(exIdx, sIdx) {
  const set = splitData.exercises[exIdx].sets[sIdx];
  const order = ['working', 'warmup', 'drop', 'failure'];
  const nextIndex = (order.indexOf(set.kind || 'working') + 1) % order.length;
  set.kind = order[nextIndex];
  if (navigator.vibrate) navigator.vibrate(20);
  renderExercises();
}

function toggleSetComplete(exIdx, sIdx) {
  const set = splitData.exercises[exIdx].sets[sIdx];
  set.completed = !set.completed;

  if (navigator.vibrate) navigator.vibrate(40);

  if (set.completed) {
    startRestTimer(splitData.exercises[exIdx].restSeconds);
    snapSheet('half');
  }

  renderExercises();
}

function updateSetWeight(exIdx, sIdx, val) {
  splitData.exercises[exIdx].sets[sIdx].weight = boundedNumber(val, 0, 10000);
}

function updateSetReps(exIdx, sIdx, val) {
  splitData.exercises[exIdx].sets[sIdx].reps = Math.floor(boundedNumber(val, 0, 10000));
}

function addSet(exIdx) {
  const sets = splitData.exercises[exIdx].sets;
  if (sets.length >= 100) return showToast('Limit of 100 sets reached');
  const lastSet = sets[sets.length - 1] || { reps: 10, weight: 20, kind: 'working' };
  sets.push({
    reps: lastSet.reps,
    weight: lastSet.weight,
    kind: lastSet.kind || 'working',
    completed: false
  });
  renderExercises();
}

function removeExercise(exIdx) {
  if (confirm(`Remove ${splitData.exercises[exIdx].name}?`)) {
    splitData.exercises.splice(exIdx, 1);
    renderExercises();
  }
}

function updateTopCounter() {
  document.getElementById('topCounter').innerText = `${totalCompletedSets} / ${totalPlannedSets}`;
}

// Rest Target Picker
function openRestPicker(exIdx) {
  activeRestExerciseIndex = exIdx;
  const ex = splitData.exercises[exIdx];
  document.getElementById('restPickerExerciseTitle').innerText = `${ex.name} — Current: ${formatRestDuration(ex.restSeconds)}`;

  const buttons = document.querySelectorAll('.rest-preset-btn');
  buttons.forEach(btn => {
    const durationSec = Number(btn.dataset.seconds);
    if (durationSec === ex.restSeconds) {
      btn.classList.add('active-target');
    } else {
      btn.classList.remove('active-target');
    }
  });

  document.getElementById('restPickerModal').classList.add('open');
}

function selectRestTarget(seconds) {
  if (activeRestExerciseIndex !== null && splitData.exercises[activeRestExerciseIndex]) {
    splitData.exercises[activeRestExerciseIndex].restSeconds = seconds;
    showToast(`Rest target updated to ${formatRestDuration(seconds)}`);
  }
  closeRestPicker();
  renderExercises();
}

function closeRestPicker() {
  document.getElementById('restPickerModal').classList.remove('open');
  activeRestExerciseIndex = null;
}

// Both clocks use absolute time so background throttling cannot extend a rest.
function updateClocks() {
  const now = Date.now();
  const elapsed = Math.max(0, Math.floor((now - workoutStartTime) / 1000));
  document.getElementById('totalElapsedDisplay').innerText = formatClock(elapsed);
  if (!restDeadline) return;
  restTimeRemaining = Math.max(0, Math.ceil((restDeadline - now) / 1000));
  if (restTimeRemaining === 0) {
    restDeadline = 0;
    navigator.vibrate?.([100, 50, 100]);
  }
  updateRestTimerDisplay();
}

function formatClock(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function startWorkoutClock() {
  clearInterval(workoutTimerInterval);
  workoutTimerInterval = null;
  if (!splitData || finishedAt || document.hidden) return;
  updateClocks();
  workoutTimerInterval = setInterval(updateClocks, 1000);
}
document.addEventListener('visibilitychange', startWorkoutClock);

function startRestTimer(seconds) {
  restTimeRemaining = Math.floor(boundedNumber(seconds, 0, 7200));
  restDeadline = restTimeRemaining ? Date.now() + restTimeRemaining * 1000 : 0;
  updateRestTimerDisplay();
}

function updateRestTimerDisplay() {
  document.getElementById('restTimerDisplay').innerText = formatClock(restTimeRemaining);
}

function adjustRestTimer(delta) {
  startRestTimer(Math.max(0, Math.ceil((restDeadline - Date.now()) / 1000)) + delta);
  navigator.vibrate?.(20);
}

function skipRestTimer() {
  startRestTimer(0);
  navigator.vibrate?.(20);
}

// Sheet Touch Dragging Clamped strictly: No dragging all the way down
dragHandle.addEventListener('touchstart', (e) => {
  startY = e.touches[0].clientY;
  initialTop = sheet.getBoundingClientRect().top;
  isDragging = true;
  sheet.style.transition = 'none';
}, { passive: true });

window.addEventListener('touchmove', (e) => {
  if (!isDragging) return;
  currentY = e.touches[0].clientY;
  const deltaY = currentY - startY;
  let newTop = initialTop + deltaY;
  const minTop = 52;
  const maxTop = 315; // Clamped at half height
  if (newTop < minTop) newTop = minTop;
  if (newTop > maxTop) newTop = maxTop;
  sheet.style.top = `${newTop}px`;
}, { passive: true });

window.addEventListener('touchend', () => {
  if (!isDragging) return;
  isDragging = false;
  sheet.style.transition = 'top 0.32s cubic-bezier(0.18, 0.89, 0.32, 1)';

  const currentTop = sheet.getBoundingClientRect().top;
  if (currentTop < 185) {
    snapSheet('expanded');
  } else {
    snapSheet('half');
  }
});

function snapSheet(state) {
  sheetState = state;
  sheet.className = `sheet ${state}`;
  sheet.style.top = '';
}

// Pull bottom overscroll to add exercise (Visible ONLY while actively pulling)
sheetContent.addEventListener('touchstart', (e) => {
  const atBottom = (sheetContent.scrollHeight - sheetContent.scrollTop - sheetContent.clientHeight) < 8;
  if (atBottom) {
    pullStartY = e.touches[0].clientY;
    isPullingBottom = true;
  }
}, { passive: true });

sheetContent.addEventListener('touchmove', (e) => {
  if (!isPullingBottom) return;
  const currentTouchY = e.touches[0].clientY;
  const pullDelta = pullStartY - currentTouchY;
  if (pullDelta > 6) {
    pullWrap.classList.add('active');
    const progress = Math.min(100, (pullDelta / 85) * 100);
    pullCircle.style.strokeDashoffset = 100 - progress;
    if (progress >= 100) {
      pullText.innerText = "Release to add exercise!";
    } else {
      pullText.innerText = "Pull to add exercise";
    }
  } else {
    pullWrap.classList.remove('active');
  }
}, { passive: true });

sheetContent.addEventListener('touchend', (e) => {
  if (!isPullingBottom) return;
  isPullingBottom = false;
  const offset = parseFloat(pullCircle.style.strokeDashoffset || '100');
  pullCircle.style.strokeDashoffset = 100;
  pullWrap.classList.remove('active');

  if (offset <= 5) {
    if (navigator.vibrate) navigator.vibrate(50);
    openExerciseLibrary();
  }
});

// REP EXERCISE LIBRARY (GitHub free-exercise-db + Curated List)
const curatedFallbackExercises = [
  { name: "Barbell Bench Press", category: "chest", equipment: "Barbell", primaryMuscles: ["chest"], secondaryMuscles: ["deltoids", "triceps"] },
  { name: "Incline Dumbbell Press", category: "chest", equipment: "Dumbbell", primaryMuscles: ["chest"], secondaryMuscles: ["deltoids", "triceps"] },
  { name: "Cable Chest Fly", category: "chest", equipment: "Cable", primaryMuscles: ["chest"], secondaryMuscles: [] },
  { name: "Wide-Grip Lat Pulldown", category: "back", equipment: "Cable", primaryMuscles: ["lats"], secondaryMuscles: ["biceps", "trapezius"] },
  { name: "Barbell Bent-Over Row", category: "back", equipment: "Barbell", primaryMuscles: ["lats"], secondaryMuscles: ["middle back", "biceps"] },
  { name: "Pull-Up", category: "back", equipment: "Bodyweight", primaryMuscles: ["lats"], secondaryMuscles: ["biceps"] },
  { name: "Barbell Squat", category: "legs", equipment: "Barbell", primaryMuscles: ["quadriceps"], secondaryMuscles: ["glutes", "calves"] },
  { name: "Romanian Deadlift", category: "legs", equipment: "Barbell", primaryMuscles: ["hamstrings"], secondaryMuscles: ["glutes", "lower back"] },
  { name: "Leg Extension", category: "legs", equipment: "Machine", primaryMuscles: ["quadriceps"], secondaryMuscles: [] },
  { name: "Lying Leg Curl", category: "legs", equipment: "Machine", primaryMuscles: ["hamstrings"], secondaryMuscles: ["calves"] },
  { name: "Overhead Barbell Press", category: "shoulders", equipment: "Barbell", primaryMuscles: ["deltoids"], secondaryMuscles: ["triceps"] },
  { name: "Dumbbell Lateral Raise", category: "shoulders", equipment: "Dumbbell", primaryMuscles: ["deltoids"], secondaryMuscles: [] },
  { name: "Dumbbell Bicep Curl", category: "arms", equipment: "Dumbbell", primaryMuscles: ["biceps"], secondaryMuscles: ["forearms"] },
  { name: "Tricep Rope Pushdown", category: "arms", equipment: "Cable", primaryMuscles: ["triceps"], secondaryMuscles: [] },
  { name: "Hanging Leg Raise", category: "core", equipment: "Bodyweight", primaryMuscles: ["abdominals"], secondaryMuscles: ["obliques"] },
  { name: "Cable Woodchopper", category: "core", equipment: "Cable", primaryMuscles: ["abdominals"], secondaryMuscles: ["obliques"] }
];

let catalogRequest;
async function loadRepExerciseCatalog() {
  try {
    const res = await fetch("https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json", { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(10000) });
    if (res.ok) {
      const list = await res.json();
      if (!Array.isArray(list)) throw new Error('Invalid catalog');
      repCatalog = list.slice(0, 5000).filter(item => item && typeof item.name === 'string').map(item => ({
        name: payloadText(item.name, 'Exercise'),
        category: payloadText(item.category, 'other'),
        equipment: payloadText(item.equipment, 'Other'),
        primaryMuscles: Array.isArray(item.primaryMuscles) ? item.primaryMuscles.filter(m => typeof m === 'string') : [],
        secondaryMuscles: Array.isArray(item.secondaryMuscles) ? item.secondaryMuscles.filter(m => typeof m === 'string') : []
      }));
    } else {
      repCatalog = curatedFallbackExercises;
    }
  } catch (err) {
    repCatalog = curatedFallbackExercises;
  }
}

function openExerciseLibrary() {
  catalogRequest ??= loadRepExerciseCatalog().then(() => {
    if (document.getElementById('libraryModal').classList.contains('open')) {
      filterLibraryExercises(document.getElementById('librarySearchInput').value);
    }
  });
  document.getElementById('libraryModal').classList.add('open');
  filterLibraryExercises('');
}

function closeExerciseLibrary() {
  document.getElementById('libraryModal').classList.remove('open');
}

function selectLibraryCategory(cat, btn) {
  selectedCategory = cat;
  document.querySelectorAll('.lib-cat-pill').forEach(el => el.classList.remove('active'));
  btn.classList.add('active');
  filterLibraryExercises(document.getElementById('librarySearchInput').value);
}

function filterLibraryExercises(query) {
  const listEl = document.getElementById('libraryList');
  const q = query.toLowerCase().trim();
  const catalog = repCatalog.length > 0 ? repCatalog : curatedFallbackExercises;

  const filtered = catalog.filter(ex => {
    const matchesQuery = !q || ex.name.toLowerCase().includes(q) || (ex.equipment && ex.equipment.toLowerCase().includes(q));
    const matchesCat = selectedCategory === 'all' ||
      ex.category.toLowerCase().includes(selectedCategory) ||
      ex.primaryMuscles.some(m => m.toLowerCase().includes(selectedCategory));
    return matchesQuery && matchesCat;
  });

  listEl.replaceChildren();
  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'text-align:center; padding:30px 10px; color:#8e8e93;';
    const message = document.createElement('p');
    message.textContent = `No exercises found matching "${query}".`;
    const button = document.createElement('button');
    button.className = 'add-set-btn';
    button.textContent = '＋ Add as Custom Exercise';
    button.addEventListener('click', () => addCustomExercise(query));
    empty.append(message, button);
    listEl.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  filtered.slice(0, 50).forEach(ex => {
    const row = document.createElement('div');
    row.className = 'lib-exercise-item';
    row.addEventListener('click', () => insertExerciseIntoWorkout(ex.name, ex.equipment || 'Exercise'));
    const details = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'lib-item-name';
    name.textContent = ex.name;
    const meta = document.createElement('div');
    meta.className = 'lib-item-meta';
    meta.textContent = `${ex.equipment || 'Exercise'} · ${ex.primaryMuscles.join(', ') || ex.category}`;
    details.append(name, meta);
    const icon = document.createElement('span');
    icon.className = 'lib-add-icon';
    icon.textContent = '＋';
    row.append(details, icon);
    fragment.append(row);
  });
  listEl.append(fragment);
}

function insertExerciseIntoWorkout(name, equipment) {
  if (splitData.exercises.length >= 100) return showToast('Limit of 100 exercises reached');
  splitData.exercises.push({
    name: name,
    equipment: equipment,
    restSeconds: 120,
    sets: [
      { reps: 12, weight: 20, kind: 'warmup', completed: false },
      { reps: 10, weight: 30, kind: 'working', completed: false },
      { reps: 10, weight: 30, kind: 'working', completed: false }
    ]
  });

  closeExerciseLibrary();
  renderExercises();
  showToast(`Added ${name}!`);
}

function addCustomExercise(name) {
  const exName = name || prompt("Enter exercise name:") || "Custom Exercise";
  insertExerciseIntoWorkout(exName, "Custom");
}

// Finish Confirmation Dialog
function promptFinishWorkout() {
  document.getElementById('confirmDialog').classList.add('open');
}

function closeConfirmDialog() {
  document.getElementById('confirmDialog').classList.remove('open');
}

function confirmFinishWorkout() {
  closeConfirmDialog();
  finishWorkout();
}

// Fullscreen Completion & Heatmap (Official Wger SVGs)
function setCountLabel(count) {
  return count + (count === 1 ? ' set' : ' sets');
}

function finishWorkout() {
  if (workoutTimerInterval) clearInterval(workoutTimerInterval);
  finishedAt = Date.now();
  restDeadline = 0;
  document.querySelectorAll('img.anatomy-base').forEach(image => { image.src = image.dataset.src; });

  const elapsedSec = Math.floor(((finishedAt || Date.now()) - workoutStartTime) / 1000);
  const mins = Math.max(1, Math.floor(elapsedSec / 60));

  let totalVol = 0;
  splitData.exercises.forEach(ex => {
    ex.sets.forEach(s => {
      if (s.completed) totalVol += (s.weight * s.reps);
    });
  });

  document.getElementById('compSetsHighlight').innerText = `${setCountLabel(totalCompletedSets)}`;
  document.getElementById('compVolumeHighlight').innerText = `${totalVol.toLocaleString()} ${splitData.weightUnit}`;
  document.getElementById('compTimeHighlight').innerText = `${mins} min`;
  document.getElementById('compPillSets').innerText = `${setCountLabel(totalCompletedSets)}`;

  renderAnatomyHeatmap();
  document.getElementById('completionScreen').classList.add('open');
}

function renderAnatomyHeatmap() {
  const frontEl = document.getElementById('frontMuscleLayers');
  const backEl = document.getElementById('backMuscleLayers');
  const root = "https://raw.githubusercontent.com/wger-project/wger/master/wger/core/static/images/muscles";

  const muscleIDs = [];
  const text = splitData.exercises.filter(ex => ex.sets.some(s => s.completed)).map(e => e.name.toLowerCase()).join(' ');

  if (text.includes('bench') || text.includes('chest') || text.includes('push') || text.includes('fly') || text.includes('dip')) {
    muscleIDs.push({ id: 4, isPrimary: true }); // Chest
    muscleIDs.push({ id: 2, isPrimary: false }); // Deltoids
    muscleIDs.push({ id: 5, isPrimary: false }); // Triceps
  }
  if (text.includes('bicep') || text.includes('curl')) {
    muscleIDs.push({ id: 1, isPrimary: true }); // Biceps
    muscleIDs.push({ id: 13, isPrimary: false }); // Forearms
  }
  if (text.includes('lat') || text.includes('pull') || text.includes('row') || text.includes('chin')) {
    muscleIDs.push({ id: 12, isPrimary: true }); // Lats
    muscleIDs.push({ id: 9, isPrimary: false }); // Traps
  }
  if (text.includes('squat') || text.includes('leg') || text.includes('quad') || text.includes('extension')) {
    muscleIDs.push({ id: 10, isPrimary: true }); // Quads
    muscleIDs.push({ id: 8, isPrimary: true }); // Glutes
    muscleIDs.push({ id: 7, isPrimary: false }); // Calves
  }
  if (text.includes('hamstring') || text.includes('deadlift') || text.includes('rdl')) {
    muscleIDs.push({ id: 11, isPrimary: true }); // Hamstrings
    muscleIDs.push({ id: 8, isPrimary: false }); // Glutes
  }
  if (text.includes('shoulder') || text.includes('overhead') || text.includes('lateral') || text.includes('raise')) {
    muscleIDs.push({ id: 2, isPrimary: true }); // Deltoids
    muscleIDs.push({ id: 5, isPrimary: false }); // Triceps
  }
  if (text.includes('abs') || text.includes('crunch') || text.includes('core')) {
    muscleIDs.push({ id: 6, isPrimary: true }); // Abs
    muscleIDs.push({ id: 14, isPrimary: false }); // Obliques
  }

  const frontIDs = [1, 2, 3, 4, 6, 10, 13, 14];
  const backIDs = [5, 7, 8, 9, 11, 12, 15];

  let frontHtml = '';
  let backHtml = '';

  const seen = new Set();
  const uniqueMuscles = [];
  muscleIDs.forEach(m => {
    if (!seen.has(m.id)) {
      seen.add(m.id);
      uniqueMuscles.push(m);
    }
  });

  uniqueMuscles.forEach(m => {
    const folder = m.isPrimary ? 'main' : 'secondary';
    const roleClass = m.isPrimary ? 'primary' : 'secondary';
    const imgUrl = `${root}/${folder}/muscle-${m.id}.svg`;

    if (frontIDs.includes(m.id)) {
      frontHtml += `<img class="anatomy-layer ${roleClass}" src="${imgUrl}" alt="Muscle ${m.id}">`;
    }
    if (backIDs.includes(m.id)) {
      backHtml += `<img class="anatomy-layer ${roleClass}" src="${imgUrl}" alt="Muscle ${m.id}">`;
    }
  });

  frontEl.innerHTML = frontHtml;
  backEl.innerHTML = backHtml;
}

function buildWorkoutPlainText() {
  const dateStr = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const elapsedSec = Math.floor(((finishedAt || Date.now()) - workoutStartTime) / 1000);
  const mins = Math.max(1, Math.floor(elapsedSec / 60));

  let totalVol = 0;
  splitData.exercises.forEach(ex => {
    ex.sets.forEach(s => {
      if (s.completed) totalVol += (s.weight * s.reps);
    });
  });

  let text = `🏋️ ${splitData.name}\n`;
  text += `📅 ${dateStr} · ⏱ ${mins} min · ${setCountLabel(totalCompletedSets)} · ⚡ ${totalVol.toLocaleString()} ${splitData.weightUnit}\n\n`;

  splitData.exercises.forEach((ex, exIdx) => {
    const completedSets = ex.sets.filter(s => s.completed);
    const countStr = setCountLabel(completedSets.length || ex.sets.length);
    text += `${exIdx + 1}. ${ex.name} (${countStr})\n`;

    ex.sets.forEach((s, sIdx) => {
      const checkMark = s.completed ? '✓' : '•';
      let kindStr = '';
      if (s.kind === 'warmup') kindStr = ' (Warmup 🔥)';
      else if (s.kind === 'drop') kindStr = ' (Drop Set 💧)';
      else if (s.kind === 'failure') kindStr = ' (Failure ⚡)';
      text += `   ${checkMark} Set ${sIdx + 1}: ${s.reps} reps @ ${s.weight} ${splitData.weightUnit}${kindStr}\n`;
    });
    text += `\n`;
  });

  text += `Tracked with Rep ⚡\n`;
  return text;
}

async function exportWorkoutOnly() {
  const text = buildWorkoutPlainText();
  if (navigator.share) {
    try {
      await navigator.share({
        title: `${splitData.name} Workout`,
        text: text
      });
    } catch (err) {
      if (err.name !== 'AbortError') showToast('Sharing failed. Please try again.');
    }
  } else {
    try {
      await navigator.clipboard.writeText(text);
      showToast('Workout copied.');
    } catch {
      showToast('Clipboard unavailable.');
    }
  }
}

function redirectToBlankPage() {
  if (window.history.replaceState) {
    window.history.replaceState(null, null, window.location.pathname);
  }
  splitData = null;
  document.getElementById('exercisesContainer').replaceChildren();
  document.getElementById('downloadAppBtn').removeAttribute('href');
  showBlankLandingPage();
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  document.getElementById('toastMsg').innerText = msg;
  toast.classList.add('show');
  setTimeout(() => {
    toast.classList.remove('show');
  }, 2600);
}

// Only bind known controls. No executable attributes or string evaluation.
const simpleActions = {
  closeConfirmDialog, closeExerciseLibrary, closeRestPicker, confirmFinishWorkout,
  exportWorkoutOnly, openExerciseLibrary, promptFinishWorkout, redirectToBlankPage,
  skipRestTimer
};
document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action],button[data-category]');
  if (!button || !splitData) return;
  const { action, category, seconds, exercise, set } = button.dataset;
  if (category) return selectLibraryCategory(category, button);
  if (Object.hasOwn(simpleActions, action)) return simpleActions[action]();
  switch (action) {
    case 'adjustRestTimer': return adjustRestTimer(Number(seconds));
    case 'selectRestTarget': return selectRestTarget(Number(seconds));
    case 'addSet': return addSet(Number(exercise));
    case 'removeExercise': return removeExercise(Number(exercise));
    case 'openRestPicker': return openRestPicker(Number(exercise));
    case 'cycleSetKind': return cycleSetKind(Number(exercise), Number(set));
    case 'toggleSetComplete': return toggleSetComplete(Number(exercise), Number(set));
  }
});
document.getElementById('librarySearchInput').addEventListener('input', event => {
  filterLibraryExercises(event.target.value);
});
document.getElementById('exercisesContainer').addEventListener('change', event => {
  const input = event.target;
  const { action, exercise, set } = input.dataset;
  if (!splitData || !action) return;
  const target = splitData.exercises[exercise].sets[set];
  if (action === 'updateSetWeight') {
    updateSetWeight(exercise, set, input.value);
    input.value = target.weight;
  } else if (action === 'updateSetReps') {
    updateSetReps(exercise, set, input.value);
    input.value = target.reps;
  }
});

// Hosted links and embedded v1 plans share the same import validator. Never
// render a hosted value as markup or turn a workout summary into a plan.
async function openHostedLink(kind, code) {
  const panel = document.createElement('main');
  panel.className = 'rep-share';
  document.body.append(panel);
  const el = (tag, value, parent = panel) => {
    const node = document.createElement(tag);
    node.textContent = value;
    parent.append(node);
    return node;
  };
  const openApp = () => {
    const button = el('a', 'Open in Rep');
    button.href = 'de.julian.rep://share#' + kind + '=' + code;
    const download = el('a', 'Get Rep for iPhone ↗');
    download.href = 'https://testflight.apple.com/join/juxSXXRQ';
    download.className = 'rep-install';
  };
  const label = el('div', 'rep');
  label.className = 'rep-share-logo';
  const content = el('section', '');
  content.setAttribute('aria-live', 'polite');
  if (kind === 'i') {
    el('small', 'FRIEND INVITATION', content);
    el('h1', 'Train together', content);
    el('p', 'Sign in to Rep to preview this invitation. You choose whether to send a friend request.', content);
    openApp();
    return;
  }
  content.textContent = 'Opening your workout…';
  try {
    const response = await fetch('https://qcpbghcjpzpwnwcdjmgq.supabase.co/functions/v1/rep', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      credentials: 'omit', cache: 'no-store', redirect: 'error',
      body: JSON.stringify({ action: 'resolve', args: { kind, code } })
    });
    if (!response.ok) throw Error('Unavailable');
    const raw = await response.text();
    if (raw.length > 96000) throw Error('Too large');
    const data = JSON.parse(raw).payload;
    content.replaceChildren();
    if (kind === 'p') {
      if (data.v !== 1 || !Array.isArray(data.e)) throw Error('Unsupported plan');
      splitData = normalizeSplit(data);
      document.getElementById('downloadAppBtn').href = 'de.julian.rep://share#p=' + code;
      panel.remove();
      renderExercises();
      startWorkoutClock();
      return;
    }
    const unit = data.unit === 'lb' ? 'lb' : 'kg';
    el('small', 'COMPLETED WORKOUT', content);
    el('h1', payloadText(data.title, 'Workout'), content);
    if (Number.isFinite(data.date)) el('p', new Date(data.date * 1000).toLocaleDateString(), content);
    if (Number.isFinite(data.duration)) {
      const stats = el('div', '', content);
      stats.className = 'rep-share-stats';
      for (const [title,value] of [
        ['Duration', Math.floor(data.duration / 60) + ' min'],
        ['Sets', boundedNumber(data.sets, 0, 10000)],
        ['Volume', Math.round(boundedNumber(data.volume, 0, 1e12)).toLocaleString() + ' ' + unit]
      ]) {
        const metric = el('div', '', stats);
        el('span', title, metric);
        el('strong', value, metric);
      }
    }
    if (Array.isArray(data.muscles) && data.muscles.length) {
      el('h2', 'Muscles trained', content);
      const groups = el('div', '', content);
      for (const group of data.muscles.slice(0, 16)) el('span', payloadText(group.name,''), groups).className = 'rep-muscle';
    }
    if (Array.isArray(data.highlights) && data.highlights.length) {
      el('h2', 'Exercise highlights', content);
      for (const lift of data.highlights.slice(0, 100)) {
        const row = el('div', '', content);
        row.className = 'rep-lift';
        el('span', payloadText(lift.name,''), row);
        const load = boundedNumber(lift.weight, 0, 100000);
        el('strong', (load ? load.toLocaleString() + ' ' + unit + ' × ' : '') + boundedNumber(lift.reps,0,10000), row);
      }
    }
    openApp();
  } catch {
    content.replaceChildren();
    el('h1', 'Link unavailable', content);
    el('p', 'Check your connection or ask for a new link. This one may have expired or been revoked.', content);
  }
}

const hosted = /^#([pwi])=([A-Za-z0-9_-]{22})$/.exec(location.hash);
if (hosted && !location.search) openHostedLink(hosted[1], hosted[2]);
else if (/^#[pwi]=/.test(location.hash)) showBlankLandingPage();
else initSplit();
