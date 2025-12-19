const DAY_NAMES = ["d", "s", "t", "q", "q", "s", "s"];
const DEPENDENT_DEDUCTION = 189.59;
const DEFAULT_PAYMENT_DAY = 5;
const DEFAULT_ADVANCE_DAY = 20;
const INSS_TABLE = [
  { limit: 1412, rate: 0.075 },
  { limit: 2666.68, rate: 0.09 },
  { limit: 4000.03, rate: 0.12 },
  { limit: 7786.02, rate: 0.14 }
];
const IR_TABLE = [
  { limit: 2112, rate: 0, deduction: 0 },
  { limit: 2826.65, rate: 0.075, deduction: 158.4 },
  { limit: 3751.05, rate: 0.15, deduction: 370.4 },
  { limit: 4664.68, rate: 0.225, deduction: 651.73 },
  { limit: Infinity, rate: 0.275, deduction: 884.96 }
];
const STORAGE_KEY = "payroll-planner-state-v1";
const THEME_STORAGE_KEY = "payroll-theme-mode";
const PRIVACY_STORAGE_KEY = "payroll-privacy-visibility";
const VALUE_MASK = "****";
const TOTALS_LOCK_MESSAGE = "Os totais ficam indisponíveis enquanto a visualização de valores estiver desativada.";

const totalsHintElement = document.getElementById("totals-hint");

const calendarState = {
  form: document.getElementById("payroll-form"),
  calendarStack: document.getElementById("calendar-stack"),
  cycleLabel: document.getElementById("cycle-label"),
  rangePill: document.getElementById("range-pill"),
  selectionStatus: document.getElementById("selection-status"),
  vacationSummaryList: document.getElementById("vacation-summary-list"),
  totalsPanel: document.getElementById("totals-summary"),
  totalsSummaryTrigger: document.getElementById("totals-summary-head"),
  totalsControls: document.getElementById("totals-controls"),
  totalsYearSelect: document.getElementById("totals-year-select"),
  totalsBody: document.getElementById("totals-body"),
  totalsHint: totalsHintElement,
  totalsHintDefault: totalsHintElement?.dataset.defaultHint || "",
  selectedTotalsYear: null,
  lastTotalsSnapshot: null,
  vacationList: document.getElementById("vacation-list"),
  vacationEmptyHint: document.getElementById("vacation-empty-hint"),
  manualStart: document.getElementById("manual-vacation-start"),
  manualEnd: document.getElementById("manual-vacation-end"),
  manualStartLabel: document.getElementById("manual-start-label"),
  manualEndLabel: document.getElementById("manual-end-label"),
  manualAddBtn: document.getElementById("add-vacation-manual"),
  datePickerLayer: document.getElementById("date-picker-layer"),
  datePickerGrid: document.getElementById("date-picker-grid"),
  datePickerTitle: document.getElementById("date-picker-title"),
  datePickerYearLabel: document.getElementById("date-picker-year"),
  datePickerPrev: document.getElementById("date-picker-prev"),
  datePickerNext: document.getElementById("date-picker-next"),
  datePickerClose: document.getElementById("date-picker-close"),
  datePickerTriggers: Array.from(document.querySelectorAll("[data-date-trigger]")),
  heroPreferences: document.getElementById("hero-preferences"),
  themeToggle: document.getElementById("theme-toggle"),
  privacyToggle: document.getElementById("privacy-toggle"),
  formatter: new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }),
  vacationRanges: [],
  rangeDraftStart: null,
  rangeDraftEnd: null,
  cellRefs: new Map(),
  popover: null,
  popoverTimeout: null,
  datePickerYear: new Date().getFullYear(),
  activeDateField: null,
  currentTheme: "light",
  showValues: true
};

document.addEventListener("DOMContentLoaded", () => {
  initThemeControls();
  initPrivacyControls();
  initTotalsCardControls();
  initVacationInfoButtons();
  initAnimatedDetails();
  initHeroPreferencesDismiss();
  if (!calendarState.form) {
    return;
  }
  hydrateFormState();
  updateManualDateLabels();
  initDatePicker();
  initPopover();
  bindEvents();
  handleCalculate(undefined, { skipPersist: true });
});

function bindEvents() {
  calendarState.form.addEventListener("submit", (event) => handleCalculate(event));
  calendarState.form.addEventListener("input", debounce(() => handleCalculate(undefined), 300));
  calendarState.manualAddBtn?.addEventListener("click", handleManualVacationAdd);

  document.addEventListener("click", (event) => {
    if (!calendarState.popover) {
      return;
    }
    if (event.target.closest(".event-pill") || event.target.closest(".event-popover")) {
      return;
    }
    hideEventPopover();
  });

  window.addEventListener("scroll", hideEventPopover, true);

  const handleResize = debounce(() => {
    hideEventPopover();
    updateCalendarColumns();
  }, 150);
  window.addEventListener("resize", handleResize);
}

function initThemeControls() {
  const stored = getStoredTheme();
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const initial = stored || (prefersDark ? "dark" : "light");
  applyTheme(initial, { persist: false });
  calendarState.themeToggle?.addEventListener("click", () => {
    const next = calendarState.currentTheme === "dark" ? "light" : "dark";
    applyTheme(next);
  });
}

function applyTheme(theme, options = {}) {
  calendarState.currentTheme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  if (options.persist !== false && window.localStorage) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
      console.warn("Não foi possível salvar o tema", error);
    }
  }
  if (calendarState.themeToggle) {
    const isDark = theme === "dark";
    setToggleLabel(calendarState.themeToggle, isDark ? "Modo claro" : "Modo escuro");
    calendarState.themeToggle.setAttribute("aria-pressed", String(isDark));
  }
}

function getStoredTheme() {
  if (!window.localStorage) {
    return null;
  }
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "dark" || saved === "light" ? saved : null;
  } catch (error) {
    console.warn("Falha ao carregar tema salvo", error);
    return null;
  }
}

function initPrivacyControls() {
  const initialVisibility = getStoredPrivacyPreference();
  setShowValues(initialVisibility, { persist: false });
  calendarState.privacyToggle?.addEventListener("click", () => {
    setShowValues(!calendarState.showValues);
    handleCalculate(undefined, { skipPersist: true });
  });
}

function setShowValues(show, options = {}) {
  calendarState.showValues = show;
  document.body?.classList.toggle("hide-values", !show);
  if (calendarState.privacyToggle) {
    setToggleLabel(calendarState.privacyToggle, show ? "Ocultar valores" : "Mostrar valores");
    calendarState.privacyToggle.setAttribute("aria-pressed", String(!show));
    calendarState.privacyToggle.classList.toggle("is-hidden", !show);
  }
  syncTotalsLockState();
  if (options.persist !== false && window.localStorage) {
    try {
      localStorage.setItem(PRIVACY_STORAGE_KEY, show ? "visible" : "hidden");
    } catch (error) {
      console.warn("Não foi possível salvar a preferência de privacidade", error);
    }
  }
}

function setToggleLabel(button, text) {
  const labelNode = button?.querySelector?.(".btn-label");
  if (labelNode) {
    labelNode.textContent = text;
  } else if (button) {
    button.textContent = text;
  }
}

function getStoredPrivacyPreference() {
  if (!window.localStorage) {
    return true;
  }
  try {
    const saved = localStorage.getItem(PRIVACY_STORAGE_KEY);
    if (saved === "hidden") {
      return false;
    }
    if (saved === "visible") {
      return true;
    }
  } catch (error) {
    console.warn("Falha ao carregar preferência de privacidade", error);
  }
  return true;
}

function formatCurrency(value) {
  const safe = Number.isFinite(value) ? value : 0;
  return calendarState.showValues ? calendarState.formatter.format(safe) : VALUE_MASK;
}

function handleCalculate(event, options = {}) {
  if (event) {
    event.preventDefault();
  }

  if (!options.skipPersist) {
    persistFormState();
  }

  const formData = getFormData();
  const vacationPackages = buildVacationPackages(formData);
  renderVacationSummary(vacationPackages);

  const scheduleBase = normalizeScheduleData(formData);
  const schedule = buildSchedule(scheduleBase, vacationPackages);
  const totalsSnapshot = calculateTotalsSnapshot({
    formData,
    normalizedData: scheduleBase,
    schedule,
    vacationPackages
  });
  const disabled = !formData.ready;
  renderCalendar(schedule, vacationPackages, { disabled });
  renderTotalsSummary(totalsSnapshot);
  const rangeLabel = updateRangePill(schedule);
  updateCycleLabel(schedule.length ? `Calendário ${rangeLabel}` : "Pronto para calcular");

  if (!formData.ready) {
    setSelectionStatus("Preencha salário e valores líquidos para calcular os montantes. Você ainda pode cadastrar férias.");
  } else if (!formData.vacationRanges.length) {
    setSelectionStatus("Cadastre pelo menos um período de férias para gerar a grade completa.");
  } else {
    setSelectionStatus("");
  }
}

function getFormData() {
  const form = calendarState.form;
  const grossSalary = parseCurrencyInput(form.grossSalary.value);
  const advanceNet = parseCurrencyInput(form.advanceNet.value);
  const monthlyNet = parseCurrencyInput(form.monthlyNet.value);
  const variableAverage = parseCurrencyInput(form.variableAverage?.value);
  const dependentsRaw = Number(form.dependents?.value);
  const paymentDayRaw = Number(form.paymentDay?.value);
  const advanceDayRaw = Number(form.advanceDay?.value);
  const useFifthBusinessDay = Boolean(form.useFifthBusinessDay?.checked);
  const adjustPaymentBusiness = form.adjustPaymentBusiness?.checked !== false;

  const ready = Number.isFinite(grossSalary) && Number.isFinite(advanceNet) && Number.isFinite(monthlyNet);

  return {
    ready,
    grossSalary,
    advanceNet,
    monthlyNet,
    variableAverage: Number.isFinite(variableAverage) ? variableAverage : 0,
    dependents: Number.isFinite(dependentsRaw) && dependentsRaw > 0 ? Math.floor(dependentsRaw) : 0,
    paymentDay: normalizeDay(paymentDayRaw, DEFAULT_PAYMENT_DAY),
    advanceDay: normalizeDay(advanceDayRaw, DEFAULT_ADVANCE_DAY),
    useFifthBusinessDay,
    adjustPaymentBusiness,
    vacationRanges: calendarState.vacationRanges.slice()
  };
}

function normalizeScheduleData(data) {
  return {
    ...data,
    grossSalary: Number.isFinite(data.grossSalary) ? data.grossSalary : 0,
    advanceNet: Number.isFinite(data.advanceNet) ? data.advanceNet : 0,
    monthlyNet: Number.isFinite(data.monthlyNet) ? data.monthlyNet : 0
  };
}

function buildVacationPackages(data) {
  return calendarState.vacationRanges
    .slice()
    .sort((a, b) => a.start - b.start)
    .map((range, index) => ({
      ...range,
      label: `Férias ${index + 1}`,
      details: calcVacationPackage(range, data)
    }));
}

function buildSchedule(data, vacationPackages) {
  const months = generateTimelineMonths(vacationPackages);
  const paymentRefs = vacationPackages.map((pkg) => ({
    pkg,
    payDate: adjustToPreviousBusinessDay(subtractDays(startOfDay(pkg.start), 2))
  }));
  const netDailyBase = data.monthlyNet ? data.monthlyNet / 30 : 0;
  const deductionCarry = new Map();
  const schedule = [];

  months.forEach((monthDate) => {
    const monthKey = formatMonthKey(monthDate);
    const year = monthDate.getFullYear();
    const month = monthDate.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const eventsByDay = {};
    const monthVacations = vacationPackages
      .map((pkg) => ({ pkg, days: collectVacationDays(year, month, pkg) }))
      .filter((entry) => entry.days.length);
    const vacationDaySet = new Set();
    monthVacations.forEach((entry) => entry.days.forEach((day) => vacationDaySet.add(day)));

    const carryBucket = deductionCarry.get(monthKey);
    const carryAmount = carryBucket?.total || 0;
    const carryEntries = carryBucket?.entries || [];
    if (carryBucket) {
      deductionCarry.delete(monthKey);
    }
    const advanceAmount = data.advanceNet;
    const baseSalary = data.monthlyNet;
    const adjustedSalary = Math.max(0, baseSalary - carryAmount);

    const advanceDay = Math.min(data.advanceDay, daysInMonth);
    addEvent(eventsByDay, advanceDay, {
      type: "advance",
      label: "Adiantamento",
      value: advanceAmount,
      meta: {
        date: new Date(year, month, advanceDay)
      }
    });

    const paymentDay = resolvePaymentDay({ year, month, daysInMonth }, data);
    addEvent(eventsByDay, paymentDay, {
      type: "salary",
      label: "Pagamento",
      value: adjustedSalary,
      meta: {
        date: new Date(year, month, paymentDay),
        base: baseSalary,
        deductions: carryAmount,
        deductionSources: carryEntries
      }
    });

    monthVacations.forEach((entry) => {
      const { pkg } = entry;
      const isStartMonth = pkg.start.getMonth() === month && pkg.start.getFullYear() === year;
      const isEndMonth = pkg.end.getMonth() === month && pkg.end.getFullYear() === year;

      if (isStartMonth) {
        addEvent(eventsByDay, pkg.start.getDate(), {
          type: "vacation-start",
          label: `${pkg.label} · início`,
          meta: { package: pkg, date: pkg.start }
        });
      }

      if (isEndMonth) {
        addEvent(eventsByDay, pkg.end.getDate(), {
          type: "vacation-end",
          label: `${pkg.label} · fim`,
          meta: { package: pkg, date: pkg.end }
        });
      }
    });

    paymentRefs.forEach((entry) => {
      if (entry.payDate.getFullYear() === year && entry.payDate.getMonth() === month) {
        addEvent(eventsByDay, entry.payDate.getDate(), {
          type: "vacation-payment",
          label: `${entry.pkg.label} · pagamento`,
          value: entry.pkg.details.ready ? entry.pkg.details.net : null,
          meta: { package: entry.pkg, paymentDate: entry.payDate, date: entry.payDate }
        });
      }
    });

    const nextMonthKey = formatMonthKey(addMonths(monthDate, 1));
    const nextEntries = monthVacations
      .map((entry) => {
        if (!entry.days.length) {
          return null;
        }
        const vacationDaily = entry.pkg.details.ready && entry.pkg.details.netPerDay
          ? entry.pkg.details.netPerDay
          : netDailyBase;
        const amount = Math.max(0, (vacationDaily - netDailyBase) * entry.days.length);
        if (amount <= 0) {
          return null;
        }
        return {
          pkg: entry.pkg,
          days: entry.days.length,
          amount,
          netPerDay: vacationDaily,
          basePerDay: netDailyBase
        };
      })
      .filter(Boolean);
    if (nextEntries.length) {
      const bucket = deductionCarry.get(nextMonthKey) || { total: 0, entries: [] };
      nextEntries.forEach((item) => {
        bucket.total += item.amount;
        bucket.entries.push(item);
      });
      deductionCarry.set(nextMonthKey, bucket);
    }

    const vacationPayout = paymentRefs.reduce((total, entry) => {
      if (entry.payDate.getFullYear() === year && entry.payDate.getMonth() === month && entry.pkg.details.ready) {
        return total + entry.pkg.details.net;
      }
      return total;
    }, 0);

    const baseFlow = advanceAmount + adjustedSalary;

    schedule.push({
      monthDate,
      daysInMonth,
      eventsByDay,
      vacationDaySet,
      baseFlow,
      vacationPayout,
      monthTotal: baseFlow + vacationPayout
    });
  });

  return schedule;
}

function generateTimelineMonths(vacations) {
  if (!vacations.length) {
    return generateYearMonths(new Date().getFullYear());
  }
  let minDate = startOfDay(vacations[0].start);
  let maxDate = startOfDay(vacations[0].end);
  vacations.forEach((pkg) => {
    if (pkg.start < minDate) {
      minDate = pkg.start;
    }
    if (pkg.end > maxDate) {
      maxDate = pkg.end;
    }
    const paymentDate = adjustToPreviousBusinessDay(subtractDays(startOfDay(pkg.start), 2));
    if (paymentDate < minDate) {
      minDate = paymentDate;
    }
  });
  const startYear = minDate.getFullYear();
  const endYear = Math.max(maxDate.getFullYear(), startYear);
  const months = [];
  for (let year = startYear; year <= endYear; year += 1) {
    months.push(...generateYearMonths(year));
  }
  const lastRequiredKey = maxDate.getFullYear() * 12 + maxDate.getMonth() + 1;
  let lastKey = months[months.length - 1].getFullYear() * 12 + months[months.length - 1].getMonth();
  while (lastKey < lastRequiredKey) {
    const nextMonth = addMonths(months[months.length - 1], 1);
    months.push(nextMonth);
    lastKey = nextMonth.getFullYear() * 12 + nextMonth.getMonth();
  }
  return months;
}

function renderCalendar(schedule, vacationPackages, options = {}) {
  calendarState.calendarStack.innerHTML = "";
  calendarState.cellRefs.clear();
  const disabled = Boolean(options.disabled);

  if (!schedule.length) {
    renderPlaceholder("Nenhum mês encontrado. Cadastre ao menos uma férias.");
    return;
  }

  schedule.forEach((monthData) => {
    const card = document.createElement("article");
    card.className = "calendar-card";

    const header = document.createElement("div");
    header.className = "month-header";
    const title = document.createElement("h3");
    title.textContent = monthData.monthDate.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    const total = document.createElement("span");
    total.className = "month-total";
    total.textContent = `Total mês: ${!disabled ? formatCurrency(monthData.monthTotal) : "--"}`;
    header.append(title, total);
    card.appendChild(header);

    const grid = document.createElement("div");
    grid.className = "calendar-grid";

    DAY_NAMES.forEach((name) => {
      const dayNameCell = document.createElement("div");
      dayNameCell.className = "day-name";
      dayNameCell.textContent = name;
      grid.appendChild(dayNameCell);
    });

    const firstWeekday = new Date(
      monthData.monthDate.getFullYear(),
      monthData.monthDate.getMonth(),
      1
    ).getDay();
    for (let i = 0; i < firstWeekday; i += 1) {
      const emptyCell = document.createElement("div");
      emptyCell.className = "calendar-cell empty";
      grid.appendChild(emptyCell);
    }

    for (let day = 1; day <= monthData.daysInMonth; day += 1) {
      const dateObj = new Date(
        monthData.monthDate.getFullYear(),
        monthData.monthDate.getMonth(),
        day
      );
      const key = formatDateKey(dateObj);
      const cell = document.createElement("div");
      cell.className = "calendar-cell";
      cell.dataset.date = key;
      const label = document.createElement("span");
      label.className = "day-number";
      label.textContent = day;
      cell.appendChild(label);

      if (monthData.vacationDaySet.has(day)) {
        cell.classList.add("vacation-day");
      }

      const events = monthData.eventsByDay[day] || [];
      const cellRef = { element: cell, date: dateObj, events };
      calendarState.cellRefs.set(key, cellRef);
      decorateCellEvents(cellRef);

      cell.tabIndex = 0;
      cell.addEventListener("click", (evt) => {
        if (!events.length) {
          return;
        }
        evt.stopPropagation();
        showEventsPopover(cell, events, true);
      });

      cell.addEventListener("mouseenter", () => {
        if (!events.length) {
          return;
        }
        showEventsPopover(cell, events);
      });

      cell.addEventListener("focus", () => {
        if (!events.length) {
          return;
        }
        showEventsPopover(cell, events);
      });

      cell.addEventListener("mouseleave", () => hideEventPopover(true));
      cell.addEventListener("blur", () => hideEventPopover(true));

      grid.appendChild(cell);
    }

    card.appendChild(grid);
    calendarState.calendarStack.appendChild(card);
  });

  updateCalendarColumns();
}

const EVENT_PRIORITY = ["vacation-payment", "salary", "advance", "vacation-start", "vacation-end"];
const EVENT_BORDER_VARIABLES = {
  advance: "--event-advance-border",
  salary: "--event-salary-border",
  "vacation-payment": "--event-vacation-payment-border",
  "vacation-start": "--event-vacation-start-border",
  "vacation-end": "--event-vacation-end-border"
};

function renderVacationSummary(vacationPackages) {
  if (!calendarState.vacationSummaryList) {
    return;
  }
  if (!vacationPackages.length) {
    calendarState.vacationSummaryList.innerHTML = '<p class="hint">Nenhum período cadastrado.</p>';
    return;
  }
  const list = document.createElement("ul");
  list.className = "vacation-summary-list";
  vacationPackages.forEach((pkg) => {
    const item = document.createElement("li");
    item.className = "vacation-summary-item";
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    const amount = pkg.details.ready ? formatCurrency(pkg.details.net) : "--";
    item.innerHTML = `
      <div>
        <strong>${pkg.label}</strong>
        <p class="chip-meta">${formatRangeLabel(pkg)}</p>
      </div>
      <div>
        <strong>${amount}</strong>
        <p class="chip-meta">${pkg.details.days} dias</p>
      </div>
    `;
    const popoverEvent = createVacationSummaryPopoverEvent(pkg);
    if (popoverEvent) {
      const payload = [popoverEvent];
      const showPopover = (lock) => showEventsPopover(item, payload, lock);
      const hidePopover = () => hideEventPopover(true);
      item.addEventListener("mouseenter", () => showPopover());
      item.addEventListener("focus", () => showPopover());
      item.addEventListener("mouseleave", hidePopover);
      item.addEventListener("blur", hidePopover);
      item.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        showPopover(true);
      });
      item.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          showPopover(true);
        }
      });
    }
    list.appendChild(item);
  });
  calendarState.vacationSummaryList.innerHTML = "";
  calendarState.vacationSummaryList.appendChild(list);
}

function createVacationSummaryPopoverEvent(pkg) {
  if (!pkg) {
    return null;
  }
  const paymentDate = adjustToPreviousBusinessDay(subtractDays(startOfDay(pkg.start), 2));
  return {
    type: "vacation-payment",
    label: `${pkg.label} · pagamento`,
    value: pkg.details?.ready ? pkg.details.net : null,
    meta: {
      package: pkg,
      paymentDate,
      date: paymentDate
    }
  };
}

function calculateTotalsSnapshot({ formData, normalizedData, schedule, vacationPackages }) {
  const ready = Boolean(formData?.ready && Array.isArray(schedule) && schedule.length);
  const salaryComponent = Number.isFinite(normalizedData?.monthlyNet)
    ? normalizedData.monthlyNet
    : 0;
  const advanceComponent = Number.isFinite(normalizedData?.advanceNet)
    ? normalizedData.advanceNet
    : 0;
  const combinedSalaryPerMonth = salaryComponent + advanceComponent;
  const totalsByYear = new Map();

  const ensureYearEntry = (year) => {
    if (!totalsByYear.has(year)) {
      totalsByYear.set(year, {
        year,
        months: 0,
        salaryPerMonth: 0,
        salaryTotal: 0,
        vacationNetTotal: 0,
        oneThirdTotal: 0,
        vacationCount: 0,
        avgVacationTicket: 0,
        combinedMonthlyAverage: 0,
        totalFlow: 0
      });
    }
    return totalsByYear.get(year);
  };

  if (!ready) {
    return {
      ready: false,
      yearOrder: [],
      perYear: totalsByYear
    };
  }

  schedule.forEach((monthData) => {
    const year = monthData.monthDate.getFullYear();
    const entry = ensureYearEntry(year);
    entry.months += 1;
    const monthSalaryFlow = Number.isFinite(monthData.baseFlow)
      ? monthData.baseFlow
      : combinedSalaryPerMonth;
    entry.salaryTotal += monthSalaryFlow;
  });

  vacationPackages.forEach((pkg) => {
    if (!pkg.details.ready) {
      return;
    }
    const paymentDate = adjustToPreviousBusinessDay(subtractDays(startOfDay(pkg.start), 2));
    const year = paymentDate.getFullYear();
    const entry = ensureYearEntry(year);
    entry.vacationCount += 1;
    entry.vacationNetTotal += pkg.details.net;
    entry.oneThirdTotal += pkg.details.oneThird;
  });

  totalsByYear.forEach((entry) => {
    entry.salaryPerMonth = entry.months
      ? entry.salaryTotal / entry.months
      : combinedSalaryPerMonth;
    entry.avgVacationTicket = entry.vacationCount
      ? entry.vacationNetTotal / entry.vacationCount
      : 0;
    entry.combinedMonthlyAverage = entry.months
      ? (entry.salaryTotal + entry.vacationNetTotal) / entry.months
      : 0;
    entry.totalFlow = entry.salaryTotal + entry.vacationNetTotal;
  });

  const yearOrder = Array.from(totalsByYear.keys()).sort((a, b) => a - b);

  return {
    ready: true,
    perYear: totalsByYear,
    yearOrder
  };
}

function renderTotalsSummary(snapshot) {
  if (!calendarState.totalsBody || !calendarState.totalsPanel) {
    return;
  }
  calendarState.lastTotalsSnapshot = snapshot;
  const select = calendarState.totalsYearSelect;
  const hasData = Boolean(snapshot.ready && snapshot.yearOrder?.length);

  if (!hasData) {
    calendarState.selectedTotalsYear = null;
    calendarState.totalsBody.innerHTML =
      '<p class="totals-note">Informe salário líquido, adiantamento e cadastre as férias para comparar os totais anuais.</p>';
    if (select) {
      select.innerHTML = '<option value="">Selecione</option>';
      select.disabled = true;
    }
    syncTotalsLockState();
    return;
  }

  if (select) {
    const currentValue = calendarState.selectedTotalsYear;
    select.innerHTML = snapshot.yearOrder
      .map((year) => `<option value="${year}">${year}</option>`)
      .join("");
    if (!currentValue || !snapshot.perYear?.has(currentValue)) {
      calendarState.selectedTotalsYear = snapshot.yearOrder[0];
    }
    select.value = String(calendarState.selectedTotalsYear);
    select.disabled = !calendarState.showValues;
  }

  const year = calendarState.selectedTotalsYear;
  const yearStats = snapshot.perYear?.get(year);
  if (!yearStats) {
    calendarState.totalsBody.innerHTML =
      '<p class="totals-note">Nenhum dado disponível para o ano selecionado.</p>';
    syncTotalsLockState();
    return;
  }

  const monthsLabel = yearStats.months === 1 ? "mês" : "meses";
  const vacationLabel = yearStats.vacationCount === 1 ? "período" : "períodos";
  const entries = [
    {
      label: "Salários líquidos do ano",
      value: yearStats.salaryTotal,
      meta: `${yearStats.months} ${monthsLabel} × ${formatCurrency(yearStats.salaryPerMonth)} (inclui adiantamentos)`
    },
    {
      label: "Pagamentos de férias (líquido)",
      value: yearStats.vacationNetTotal,
      meta: yearStats.vacationCount
        ? `${yearStats.vacationCount} ${vacationLabel} com pagamento no ano`
        : "Ainda sem férias nesse ano"
    },
    {
      label: "1/3 constitucional acumulado",
      value: yearStats.oneThirdTotal,
      meta: "Já incluso nos pagamentos de férias"
    },
    {
      label: "Média mensal combinada",
      value: yearStats.combinedMonthlyAverage,
      meta: `Distribuição mensal de salário + férias em ${yearStats.months} ${monthsLabel}`
    },
    {
      label: "Ticket médio de férias",
      value: yearStats.avgVacationTicket,
      meta: yearStats.vacationCount ? "Por período pago" : "Cadastre e calcule as férias"
    },
    {
      label: "Fluxo total do ano",
      value: yearStats.totalFlow,
      meta: "Salários (incluindo adiantamentos) + férias"
    }
  ];
  const list = entries
    .map(
      (entry) => `
        <li class="total-stat">
          <p class="total-label">${entry.label}</p>
          <strong class="total-value">${formatCurrency(entry.value)}</strong>
          <span class="total-meta">${entry.meta}</span>
        </li>
      `
    )
    .join("");
  calendarState.totalsBody.innerHTML = `<ul class="totals-grid">${list}</ul>`;
  syncTotalsLockState();
}

function syncTotalsLockState() {
  const panel = calendarState.totalsPanel;
  const hint = calendarState.totalsHint;
  if (!panel || !hint) {
    return;
  }
  const locked = !calendarState.showValues;
  panel.classList.toggle("is-locked", locked);
  panel.setAttribute("aria-disabled", locked ? "true" : "false");
  if (locked && panel.open) {
    panel.open = false;
  }
  if (locked) {
    hint.textContent = TOTALS_LOCK_MESSAGE;
  } else {
    hint.textContent = calendarState.totalsHintDefault || hint.dataset.defaultHint || "";
  }
  if (calendarState.totalsYearSelect) {
    const hasData = Boolean(
      calendarState.lastTotalsSnapshot?.ready && calendarState.lastTotalsSnapshot.yearOrder?.length
    );
    calendarState.totalsYearSelect.disabled = locked || !hasData;
  }
}

function initTotalsCardControls() {
  if (!calendarState.totalsPanel) {
    return;
  }
  calendarState.totalsPanel.addEventListener("toggle", () => {
    if (!calendarState.showValues && calendarState.totalsPanel.open) {
      calendarState.totalsPanel.open = false;
    }
  });
  const summary = calendarState.totalsSummaryTrigger;
  if (summary) {
    summary.addEventListener("click", (event) => {
      if (!calendarState.showValues) {
        event.preventDefault();
      }
    });
    summary.addEventListener("keydown", (event) => {
      if (!calendarState.showValues && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
      }
    });
  }
  calendarState.totalsYearSelect?.addEventListener("change", (event) => {
    const value = Number(event.target.value);
    if (Number.isNaN(value)) {
      calendarState.selectedTotalsYear = null;
      return;
    }
    calendarState.selectedTotalsYear = value;
    if (calendarState.lastTotalsSnapshot) {
      renderTotalsSummary(calendarState.lastTotalsSnapshot);
    }
  });
  syncTotalsLockState();
}

function initVacationInfoButtons() {
  const buttons = document.querySelectorAll(".vacation-info-button");
  buttons.forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
      }
    });
  });
}

function initHeroPreferencesDismiss() {
  const dropdown = calendarState.heroPreferences;
  if (!dropdown) {
    return;
  }
  document.addEventListener("click", (event) => {
    if (!dropdown.open) {
      return;
    }
    if (event.target.closest("#hero-preferences")) {
      return;
    }
    collapseDetails(dropdown);
  });
}

function initAnimatedDetails() {
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion) {
    return;
  }
  const detailsElements = document.querySelectorAll("details[data-animate]");
  detailsElements.forEach((element) => {
    const summary = element.querySelector("summary");
    if (!summary || typeof element.animate !== "function") {
      return;
    }
    let animation = null;
    let isClosing = false;
    let isExpanding = false;
    const timing = { duration: 280, easing: "cubic-bezier(0.4, 0, 0.2, 1)" };

    const handleToggle = (event) => {
      event.preventDefault();
      if (element.open) {
        animateCollapse();
      } else {
        animateExpand();
      }
    };

    summary.addEventListener("click", handleToggle);
    summary.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
        handleToggle(event);
      }
    });

    const animateExpand = () => {
      if (isClosing) {
        animation?.cancel();
      }
      isExpanding = true;
      const startHeight = `${element.offsetHeight}px`;
      element.open = true;
      const endHeight = `${element.offsetHeight}px`;
      element.style.height = startHeight;
      element.style.overflow = "hidden";
      animation = element.animate({ height: [startHeight, endHeight] }, timing);
      animation.onfinish = () => finish(true);
      animation.oncancel = () => finish(true);
    };

    const animateCollapse = () => {
      if (isExpanding) {
        animation?.cancel();
      }
      isClosing = true;
      const startHeight = `${element.offsetHeight}px`;
      const summaryHeight = `${summary.offsetHeight}px`;
      element.style.height = startHeight;
      element.style.overflow = "hidden";
      animation = element.animate({ height: [startHeight, summaryHeight] }, timing);
      animation.onfinish = () => finish(false);
      animation.oncancel = () => finish(false);
    };

    const finish = (shouldRemainOpen) => {
      element.style.height = "";
      element.style.overflow = "";
      element.open = shouldRemainOpen;
      animation = null;
      isClosing = false;
      isExpanding = false;
    };

    element.__collapseDetails = animateCollapse;
    element.__expandDetails = animateExpand;
  });
}

function collapseDetails(element) {
  if (!element) {
    return;
  }
  if (typeof element.__collapseDetails === "function") {
    element.__collapseDetails();
  } else {
    element.open = false;
  }
}

function renderVacationList() {
  if (!calendarState.vacationList) {
    return;
  }
  calendarState.vacationList.innerHTML = "";
  const ranges = calendarState.vacationRanges;
  if (!ranges.length) {
    calendarState.vacationEmptyHint?.classList.remove("hidden");
    return;
  }
  calendarState.vacationEmptyHint?.classList.add("hidden");
  ranges.forEach((range, index) => {
    const item = document.createElement("li");
    item.className = "vacation-chip";
    item.innerHTML = `
      <div>
        <strong>Férias ${index + 1}</strong>
        <p class="chip-meta">${formatRangeLabel(range)}</p>
      </div>
      <button type="button" class="chip-remove" aria-label="Remover férias ${index + 1}">×</button>
    `;
    item.querySelector(".chip-remove").addEventListener("click", () => removeVacationRange(range.id));
    calendarState.vacationList.appendChild(item);
  });
}

function initDatePicker() {
  if (!calendarState.datePickerLayer) {
    return;
  }
  calendarState.datePickerTriggers.forEach((trigger) => {
    trigger.addEventListener("click", () => openDatePicker(trigger.dataset.dateTrigger));
  });
  calendarState.datePickerPrev?.addEventListener("click", () => shiftDatePickerYear(-1));
  calendarState.datePickerNext?.addEventListener("click", () => shiftDatePickerYear(1));
  calendarState.datePickerClose?.addEventListener("click", closeDatePicker);
  calendarState.datePickerLayer.addEventListener("click", (event) => {
    if (event.target === calendarState.datePickerLayer) {
      closeDatePicker();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && calendarState.datePickerLayer.classList.contains("visible")) {
      closeDatePicker();
    }
  });
  closeDatePicker();
}

function openDatePicker(targetField) {
  if (!calendarState.datePickerLayer) {
    return;
  }
  calendarState.activeDateField = targetField;
  const existingStart = getFieldDate("start");
  const existingEnd = getFieldDate("end");
  calendarState.rangeDraftStart = existingStart ? startOfDay(existingStart) : null;
  calendarState.rangeDraftEnd = existingEnd ? startOfDay(existingEnd) : null;
  const currentDate = getFieldDate(targetField) || calendarState.rangeDraftStart || new Date();
  calendarState.datePickerYear = currentDate.getFullYear();
  if (calendarState.datePickerTitle) {
    calendarState.datePickerTitle.textContent = "Selecione início e fim";
  }
  renderDatePicker();
  calendarState.datePickerLayer.classList.add("visible");
  calendarState.datePickerLayer.setAttribute("aria-hidden", "false");
}

function closeDatePicker() {
  if (!calendarState.datePickerLayer) {
    return;
  }
  calendarState.datePickerLayer.classList.remove("visible");
  calendarState.datePickerLayer.setAttribute("aria-hidden", "true");
  calendarState.activeDateField = null;
  calendarState.rangeDraftStart = null;
  calendarState.rangeDraftEnd = null;
}

function shiftDatePickerYear(delta) {
  calendarState.datePickerYear += delta;
  renderDatePicker();
}

function renderDatePicker() {
  if (!calendarState.datePickerGrid) {
    return;
  }
  if (calendarState.datePickerYearLabel) {
    calendarState.datePickerYearLabel.textContent = calendarState.datePickerYear;
  }
  const draftStart = calendarState.rangeDraftStart ? startOfDay(calendarState.rangeDraftStart) : null;
  const draftEnd = calendarState.rangeDraftEnd ? startOfDay(calendarState.rangeDraftEnd) : null;
  const months = generateYearMonths(calendarState.datePickerYear);
  calendarState.datePickerGrid.innerHTML = "";
  months.forEach((monthDate) => {
    const card = document.createElement("article");
    card.className = "calendar-card mini";
    const header = document.createElement("div");
    header.className = "month-header";
    const title = document.createElement("h3");
    title.textContent = monthDate.toLocaleDateString("pt-BR", { month: "long" });
    header.appendChild(title);
    card.appendChild(header);
    const grid = document.createElement("div");
    grid.className = "calendar-grid";
    DAY_NAMES.forEach((name) => {
      const dayNameCell = document.createElement("div");
      dayNameCell.className = "day-name";
      dayNameCell.textContent = name;
      grid.appendChild(dayNameCell);
    });
    const firstWeekday = new Date(
      monthDate.getFullYear(),
      monthDate.getMonth(),
      1
    ).getDay();
    for (let i = 0; i < firstWeekday; i += 1) {
      const empty = document.createElement("div");
      empty.className = "calendar-cell empty";
      grid.appendChild(empty);
    }
    const daysInMonth = new Date(
      monthDate.getFullYear(),
      monthDate.getMonth() + 1,
      0
    ).getDate();
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateObj = new Date(monthDate.getFullYear(), monthDate.getMonth(), day);
      const cell = document.createElement("div");
      cell.className = "calendar-cell";
      const label = document.createElement("span");
      label.className = "day-number";
      label.textContent = day;
      cell.appendChild(label);
      const isStart = draftStart && isSameDay(dateObj, draftStart);
      const isEnd = draftEnd && isSameDay(dateObj, draftEnd);
      const isBetween =
        draftStart &&
        draftEnd &&
        dateObj.getTime() > draftStart.getTime() &&
        dateObj.getTime() < draftEnd.getTime();
      if (isStart) {
        cell.classList.add("range-start");
      }
      if (isEnd) {
        cell.classList.add("range-end");
      }
      if (isBetween) {
        cell.classList.add("range-between");
      }
      cell.addEventListener("click", () => handleDatePickerSelection(dateObj));
      grid.appendChild(cell);
    }
    card.appendChild(grid);
    calendarState.datePickerGrid.appendChild(card);
  });
}

function handleDatePickerSelection(date) {
  const normalized = startOfDay(date);
  const hasStart = Boolean(calendarState.rangeDraftStart);
  const hasEnd = Boolean(calendarState.rangeDraftEnd);
  if (!hasStart || hasEnd) {
    calendarState.rangeDraftStart = normalized;
    calendarState.rangeDraftEnd = null;
    renderDatePicker();
    return;
  }
  if (normalized.getTime() < calendarState.rangeDraftStart.getTime()) {
    calendarState.rangeDraftEnd = calendarState.rangeDraftStart;
    calendarState.rangeDraftStart = normalized;
  } else {
    calendarState.rangeDraftEnd = normalized;
  }
  applyDatePickerRange();
}

function applyDatePickerRange() {
  if (!calendarState.rangeDraftStart || !calendarState.rangeDraftEnd) {
    return;
  }
  if (calendarState.manualStart) {
    calendarState.manualStart.value = formatDateInput(calendarState.rangeDraftStart);
  }
  if (calendarState.manualEnd) {
    calendarState.manualEnd.value = formatDateInput(calendarState.rangeDraftEnd);
  }
  updateManualDateLabels();
  closeDatePicker();
}

function getFieldDate(field) {
  if (!field) {
    return null;
  }
  const source = field === "end" ? calendarState.manualEnd : calendarState.manualStart;
  if (!source || !source.value) {
    return null;
  }
  const date = new Date(`${source.value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function updateManualDateLabels() {
  if (calendarState.manualStartLabel) {
    const startDate = getFieldDate("start");
    calendarState.manualStartLabel.textContent = startDate
      ? formatFullDate(startDate)
      : "Selecionar data";
  }
  if (calendarState.manualEndLabel) {
    const endDate = getFieldDate("end");
    calendarState.manualEndLabel.textContent = endDate
      ? formatFullDate(endDate)
      : "Selecionar data";
  }
}

function handleManualVacationAdd() {
  const startValue = calendarState.manualStart?.value;
  const endValue = calendarState.manualEnd?.value;
  if (!startValue || !endValue) {
    setSelectionStatus("Informe início e fim para adicionar manualmente.");
    return;
  }
  const start = new Date(`${startValue}T00:00:00`);
  const end = new Date(`${endValue}T00:00:00`);
  addVacationRange(start <= end ? start : end, start <= end ? end : start);
  if (calendarState.manualStart) {
    calendarState.manualStart.value = "";
  }
  if (calendarState.manualEnd) {
    calendarState.manualEnd.value = "";
  }
  updateManualDateLabels();
}


function addVacationRange(start, end) {
  if (!(start instanceof Date) || !(end instanceof Date)) {
    return;
  }
  if (end < start) {
    return;
  }
  const overlaps = calendarState.vacationRanges.some((range) => rangesOverlap(range, { start, end }));
  if (overlaps) {
    setSelectionStatus("Já existe um período que cruza essas datas. Ajuste antes de adicionar.");
    return;
  }
  const newRange = {
    id: createRangeId(),
    start,
    end
  };
  const updated = [...calendarState.vacationRanges, newRange].sort((a, b) => a.start - b.start);
  setVacationRanges(updated);
}

function removeVacationRange(id) {
  const updated = calendarState.vacationRanges.filter((range) => range.id !== id);
  setVacationRanges(updated);
}

function setVacationRanges(ranges, options = {}) {
  calendarState.vacationRanges = ranges.map((range) => ({
    ...range,
    start: new Date(range.start),
    end: new Date(range.end)
  }));
  renderVacationList();
  if (!options.skipPersist) {
    persistFormState();
  }
  if (!options.skipCalculate) {
    handleCalculate(undefined, { skipPersist: true });
  }
}

function addEvent(eventsByDay, day, event) {
  eventsByDay[day] = [...(eventsByDay[day] || []), event];
}

function renderPlaceholder(message) {
  const placeholder = document.createElement("div");
  placeholder.className = "calendar-placeholder";
  placeholder.innerHTML = `<p>${message}</p>`;
  calendarState.calendarStack.appendChild(placeholder);
  updateCalendarColumns();
}

function decorateCellEvents(cellRef) {
  const { element, events } = cellRef;
  resetMultiEventBorder(element);
  if (!events.length) {
    element.classList.remove("event-day");
    return;
  }
  const primary = pickPrimaryEvent(events);
  if (primary) {
    element.classList.add("event-day", `event-${primary.type}`);
  }
  applyMultiEventBorder(element, events);
}

function pickPrimaryEvent(events) {
  let chosen = null;
  let bestScore = EVENT_PRIORITY.length;
  events.forEach((event) => {
    const score = getEventPriorityIndex(event.type);
    if (score < bestScore) {
      bestScore = score;
      chosen = event;
    }
  });
  return chosen || events[0];
}

function resetMultiEventBorder(element) {
  element.classList.remove("multi-event");
  element.style.removeProperty("backgroundImage");
  element.style.removeProperty("backgroundOrigin");
  element.style.removeProperty("backgroundClip");
  element.style.removeProperty("--multi-base-bg");
  element.style.removeProperty("--multi-border-gradient");
  element.style.removeProperty("borderColor");
}

function applyMultiEventBorder(element, events) {
  if (events.length < 2) {
    return;
  }
  const uniqueByType = [];
  events.forEach((event) => {
    if (!uniqueByType.some((entry) => entry.type === event.type)) {
      uniqueByType.push(event);
    }
  });
  if (!uniqueByType.length) {
    return;
  }
  const sorted = uniqueByType.sort(compareEventPriority);
  const topEvent = sorted[0];
  const bottomEvent = sorted[sorted.length - 1] || topEvent;
  const topColor = resolveBorderColorVar(topEvent.type);
  const bottomColor = resolveBorderColorVar(bottomEvent.type);
  element.classList.add("multi-event");
  const baseBg = window.getComputedStyle(element).backgroundColor || "var(--panel)";
  const gradient = `linear-gradient(180deg, ${topColor}, ${bottomColor})`;
  element.style.setProperty("--multi-base-bg", baseBg);
  element.style.setProperty("--multi-border-gradient", gradient);
  element.style.backgroundImage = `linear-gradient(${baseBg}, ${baseBg}), ${gradient}`;
  element.style.backgroundOrigin = "border-box";
  element.style.backgroundClip = "padding-box, border-box";
  element.style.borderColor = "transparent";
}

function compareEventPriority(a, b) {
  return getEventPriorityIndex(a.type) - getEventPriorityIndex(b.type);
}

function getEventPriorityIndex(type) {
  const index = EVENT_PRIORITY.indexOf(type);
  return index === -1 ? EVENT_PRIORITY.length : index;
}

function resolveBorderColorVar(type) {
  const varName = EVENT_BORDER_VARIABLES[type];
  return varName ? `var(${varName})` : "var(--accent)";
}

function collectVacationDays(year, month, pkg) {
  const days = [];
  const cursor = new Date(year, month, 1);
  const monthEnd = new Date(year, month, new Date(year, month + 1, 0).getDate());
  const start = pkg.start > cursor ? pkg.start : cursor;
  const end = pkg.end < monthEnd ? pkg.end : monthEnd;
  if (end < start) {
    return days;
  }
  const loop = new Date(start);
  while (loop <= end) {
    if (loop.getMonth() === month && loop.getFullYear() === year) {
      days.push(loop.getDate());
    }
    loop.setDate(loop.getDate() + 1);
  }
  return days;
}

function calcVacationPackage(range, data) {
  const days = Math.max(1, differenceInDays(range.start, range.end) + 1);
  const ready = Boolean(data.ready && days > 0);
  if (!ready) {
    return {
      days,
      ready: false,
      grossBase: 0,
      oneThird: 0,
      variable: 0,
      grossTotal: 0,
      inss: 0,
      ir: 0,
      net: 0,
      netPerDay: 0
    };
  }
  const grossBase = (data.grossSalary / 30) * days;
  const oneThird = grossBase / 3;
  const variable = data.variableAverage;
  const grossTotal = grossBase + oneThird + variable;
  const inss = calcINSSContribution(grossTotal);
  const irBase = Math.max(0, grossTotal - inss - data.dependents * DEPENDENT_DEDUCTION);
  const ir = calcIRTax(irBase);
  const net = Math.max(0, grossTotal - inss - ir);
  const netPerDay = net / days;
  return {
    days,
    ready,
    grossBase,
    oneThird,
    variable,
    grossTotal,
    inss,
    ir,
    net,
    netPerDay
  };
}

function calcINSSContribution(amount) {
  let remaining = amount;
  let total = 0;
  let previousLimit = 0;
  for (const bracket of INSS_TABLE) {
    const bracketRange = Math.min(bracket.limit, amount) - previousLimit;
    if (bracketRange <= 0) {
      break;
    }
    total += bracketRange * bracket.rate;
    remaining -= bracketRange;
    previousLimit = bracket.limit;
    if (remaining <= 0) {
      break;
    }
  }
  return total;
}

function calcIRTax(base) {
  if (base <= 0) {
    return 0;
  }
  const bracket = IR_TABLE.find((entry) => base <= entry.limit);
  if (!bracket) {
    return 0;
  }
  return Math.max(0, base * bracket.rate - bracket.deduction);
}

function updateRangePill(schedule) {
  if (!calendarState.rangePill) {
    return "";
  }
  if (!schedule.length) {
    calendarState.rangePill.textContent = "Janela dinâmica";
    return "Janela dinâmica";
  }
  const firstYear = schedule[0].monthDate.getFullYear();
  const lastYear = schedule[schedule.length - 1].monthDate.getFullYear();
  const label = firstYear === lastYear ? `Ano ${firstYear}` : `${firstYear} – ${lastYear}`;
  calendarState.rangePill.textContent = `${label} · ${schedule.length} meses`;
  return label;
}

function updateCalendarColumns() {
  if (!calendarState.calendarStack) {
    return;
  }
  const width = calendarState.calendarStack.getBoundingClientRect().width;
  const gap = 24;
  const minCard = 240;
  const maxColumns = 6;
  if (!width) {
    document.documentElement.style.setProperty("--calendar-columns", 1);
    return;
  }
  const columns = Math.max(
    1,
    Math.min(maxColumns, Math.floor((width + gap) / (minCard + gap)))
  );
  document.documentElement.style.setProperty("--calendar-columns", columns);
}

function rangesOverlap(a, b) {
  return a.start <= b.end && b.start <= a.end;
}

function createRangeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatRangeLabel(range) {
  const start = range.start.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
  const end = range.end.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
  return `${start} – ${end}`;
}

function parseCurrencyInput(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : NaN;
  }
  if (!value) {
    return NaN;
  }
  let normalized = value.toString().trim();
  if (!normalized) {
    return NaN;
  }
  normalized = normalized.replace(/[\sR$]/gi, "");
  normalized = normalized.replace(/[^0-9,.-]/g, "");
  const lastComma = normalized.lastIndexOf(",");
  const lastDot = normalized.lastIndexOf(".");
  const hasComma = lastComma !== -1;
  const hasDot = lastDot !== -1;
  if (hasComma && (!hasDot || lastComma > lastDot)) {
    normalized = normalized.replace(/\./g, "").replace(",", ".");
  } else if (hasDot && (!hasComma || lastDot > lastComma)) {
    const decimals = normalized.length - lastDot - 1;
    if (decimals > 2) {
      normalized = normalized.replace(/\./g, "");
    } else {
      normalized = normalized.replace(/,/g, "");
    }
  } else {
    normalized = normalized.replace(/[.,]/g, "");
  }
  const result = Number(normalized);
  return Number.isFinite(result) ? result : NaN;
}

function normalizeDay(raw, fallback) {
  if (!Number.isFinite(raw)) {
    return fallback;
  }
  return Math.min(31, Math.max(1, Math.floor(raw)));
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date, amount) {
  const result = new Date(date);
  result.setDate(1);
  result.setMonth(result.getMonth() + amount);
  return result;
}

function generateYearMonths(year) {
  const months = [];
  for (let month = 0; month < 12; month += 1) {
    months.push(new Date(year, month, 1));
  }
  return months;
}

function differenceInDays(start, end) {
  const startTime = startOfDay(start).getTime();
  const endTime = startOfDay(end).getTime();
  return Math.round((endTime - startTime) / (1000 * 60 * 60 * 24));
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function formatDateKey(date) {
  return date.toISOString().split("T")[0];
}

function formatDateInput(date) {
  return date.toISOString().split("T")[0];
}

function formatMonthKey(date) {
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}`;
}

function formatFullDate(date) {
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
}

function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function setSelectionStatus(message) {
  if (!calendarState.selectionStatus) {
    return;
  }
  calendarState.selectionStatus.textContent = message || "";
}

function resolvePaymentDay(context, data) {
  if (data.useFifthBusinessDay) {
    return getFifthBusinessDay(context.year, context.month);
  }
  let day = Math.min(context.daysInMonth, data.paymentDay);
  if (!data.adjustPaymentBusiness) {
    return day;
  }
  const target = new Date(context.year, context.month, day);
  while (isWeekend(target)) {
    target.setDate(target.getDate() - 1);
  }
  day = target.getDate();
  return day;
}

function getFifthBusinessDay(year, month) {
  let count = 0;
  let day = 1;
  while (day <= 31) {
    const current = new Date(year, month, day);
    if (current.getMonth() !== month) {
      break;
    }
    if (!isWeekend(current)) {
      count += 1;
      if (count === 5) {
        return day;
      }
    }
    day += 1;
  }
  return 5;
}

function subtractDays(date, days) {
  const result = new Date(date);
  const amount = Math.max(0, days);
  result.setDate(result.getDate() - amount);
  return result;
}

function adjustToPreviousBusinessDay(date) {
  const result = new Date(date);
  while (isWeekend(result)) {
    result.setDate(result.getDate() - 1);
  }
  return result;
}

function isWeekend(date) {
  const day = date.getDay();
  return day === 0 || day === 6;
}

function persistFormState() {
  if (!window.localStorage) {
    return;
  }
  const form = calendarState.form;
  const payload = {
    grossSalary: form.grossSalary.value,
    advanceNet: form.advanceNet.value,
    monthlyNet: form.monthlyNet.value,
    variableAverage: form.variableAverage?.value || "",
    dependents: form.dependents?.value || "0",
    paymentDay: form.paymentDay?.value || DEFAULT_PAYMENT_DAY,
    advanceDay: form.advanceDay?.value || DEFAULT_ADVANCE_DAY,
    useFifthBusinessDay: Boolean(form.useFifthBusinessDay?.checked),
    adjustPaymentBusiness: Boolean(form.adjustPaymentBusiness?.checked),
    vacationRanges: calendarState.vacationRanges.map((range) => ({
      id: range.id,
      start: range.start.toISOString(),
      end: range.end.toISOString()
    }))
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.warn("Não foi possível salvar o estado", error);
  }
}

function hydrateFormState() {
  if (!window.localStorage) {
    return;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      renderVacationList();
      return;
    }
    const saved = JSON.parse(raw);
    const form = calendarState.form;
    if (saved.grossSalary != null) form.grossSalary.value = saved.grossSalary;
    if (saved.advanceNet != null) form.advanceNet.value = saved.advanceNet;
    if (saved.monthlyNet != null) form.monthlyNet.value = saved.monthlyNet;
    if (saved.variableAverage != null && form.variableAverage) form.variableAverage.value = saved.variableAverage;
    if (saved.dependents != null && form.dependents) form.dependents.value = saved.dependents;
    if (saved.paymentDay != null && form.paymentDay) form.paymentDay.value = saved.paymentDay;
    if (saved.advanceDay != null && form.advanceDay) form.advanceDay.value = saved.advanceDay;
    if (form.useFifthBusinessDay) form.useFifthBusinessDay.checked = Boolean(saved.useFifthBusinessDay);
    if (form.adjustPaymentBusiness) form.adjustPaymentBusiness.checked = Boolean(saved.adjustPaymentBusiness);
    if (Array.isArray(saved.vacationRanges)) {
      const ranges = saved.vacationRanges.map((range) => ({
        id: range.id || createRangeId(),
        start: new Date(range.start),
        end: new Date(range.end)
      }));
      setVacationRanges(ranges, { skipPersist: true, skipCalculate: true });
    } else {
      renderVacationList();
    }
  } catch (error) {
    console.warn("Falha ao carregar estado salvo", error);
    renderVacationList();
  }
}

function debounce(fn, delay = 200) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function updateCycleLabel(text) {
  if (!calendarState.cycleLabel) {
    return;
  }
  calendarState.cycleLabel.textContent = text;
}

function initPopover() {
  const popover = document.createElement("div");
  popover.className = "event-popover";
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-live", "polite");
  document.body.appendChild(popover);
  popover.addEventListener("mouseenter", () => {
    if (calendarState.popoverTimeout) {
      clearTimeout(calendarState.popoverTimeout);
      calendarState.popoverTimeout = null;
    }
  });
  popover.addEventListener("mouseleave", () => hideEventPopover(true));
  calendarState.popover = popover;
}

function showEventsPopover(trigger, events, lock) {
  if (!calendarState.popover || !events.length) {
    return;
  }
  if (calendarState.popoverTimeout) {
    clearTimeout(calendarState.popoverTimeout);
  }
  const content = events
    .map((event) => `<section class="popover-section">${buildPopoverContent(event)}</section>`)
    .join("<hr />");
  calendarState.popover.innerHTML = content;
  positionPopover(trigger, calendarState.popover);
  calendarState.popover.classList.add("visible");
}

function hideEventPopover(delayed) {
  if (!calendarState.popover) {
    return;
  }
  if (calendarState.popoverTimeout) {
    clearTimeout(calendarState.popoverTimeout);
    calendarState.popoverTimeout = null;
  }
  if (delayed) {
    calendarState.popoverTimeout = setTimeout(() => {
      calendarState.popover?.classList.remove("visible");
    }, 120);
    return;
  }
  calendarState.popover.classList.remove("visible");
}

function buildPopoverContent(event) {
  if (event.type === "advance") {
    return `
      <h4>Adiantamento</h4>
      <dl>
        <dt>Data</dt><dd>${event.meta.date.toLocaleDateString("pt-BR")}</dd>
        <dt>Valor</dt><dd>${formatCurrency(event.value || 0)}</dd>
      </dl>
    `;
  }
  if (event.type === "salary") {
    const base = formatCurrency(event.meta.base || 0);
    const deduction = formatCurrency(event.meta.deductions || 0);
    const value = formatCurrency(event.value || 0);
    const sources = event.meta.deductionSources || [];
    const breakdown = sources.length
      ? `<dt>Referências</dt><dd>${sources
          .map((source) => `${source.pkg.label} · ${source.days}d (${formatCurrency(source.amount)})`)
          .join("<br />")}</dd>`
      : "";
    return `
      <h4>Pagamento</h4>
      <dl>
        <dt>Base líquida</dt><dd>${base}</dd>
        <dt>Deduções de férias</dt><dd>− ${deduction}</dd>
        ${breakdown}
        <dt>Total previsto</dt><dd>${value}</dd>
      </dl>
    `;
  }
  if (event.type === "vacation-payment" && event.meta?.package) {
    const pkg = event.meta.package;
    const d = pkg.details;
    const payDate = event.meta.paymentDate?.toLocaleDateString("pt-BR");
    return `
      <h4>Pagamento de férias</h4>
      <dl>
        <dt>Data</dt><dd>${payDate || "--"}</dd>
        <dt>Período</dt><dd>${formatRangeLabel(pkg)}</dd>
        <dt>Dias</dt><dd>${d.days}</dd>
        <dt>Base proporcional</dt><dd>${formatCurrency(d.grossBase)}</dd>
        <dt>1/3 constitucional</dt><dd>${formatCurrency(d.oneThird)}</dd>
        <dt>Variáveis</dt><dd>${formatCurrency(d.variable)}</dd>
        <dt>INSS</dt><dd>− ${formatCurrency(d.inss)}</dd>
        <dt>IR</dt><dd>− ${formatCurrency(d.ir)}</dd>
        <dt>Líquido</dt><dd>${formatCurrency(d.net)}</dd>
      </dl>
    `;
  }
  if (event.type === "vacation-start" || event.type === "vacation-end") {
    const pkg = event.meta?.package;
    const dateLabel = event.meta?.date?.toLocaleDateString("pt-BR");
    const title = event.type === "vacation-start" ? "Início das férias" : "Fim das férias";
    return `
      <h4>${title}</h4>
      <dl>
        <dt>Data</dt><dd>${dateLabel || "--"}</dd>
        <dt>Período</dt><dd>${pkg ? formatRangeLabel(pkg) : "--"}</dd>
        <dt>Identificação</dt><dd>${pkg ? pkg.label : event.label}</dd>
      </dl>
    `;
  }
  const pkg = event.meta?.package;
  if (pkg) {
    const d = pkg.details;
    return `
      <h4>${pkg.label}</h4>
      <dl>
        <dt>Período</dt><dd>${formatRangeLabel(pkg)}</dd>
        <dt>Dias</dt><dd>${d.days}</dd>
        <dt>Base proporcional</dt><dd>${formatCurrency(d.grossBase)}</dd>
        <dt>1/3 constitucional</dt><dd>${formatCurrency(d.oneThird)}</dd>
        <dt>Variáveis</dt><dd>${formatCurrency(d.variable)}</dd>
        <dt>INSS</dt><dd>− ${formatCurrency(d.inss)}</dd>
        <dt>IR</dt><dd>− ${formatCurrency(d.ir)}</dd>
        <dt>Líquido</dt><dd>${formatCurrency(d.net)}</dd>
      </dl>
    `;
  }
  return "";
}

function positionPopover(trigger, popover) {
  const rect = trigger.getBoundingClientRect();
  const popRect = popover.getBoundingClientRect();
  const top = rect.top + window.scrollY - popRect.height - 12;
  const left = Math.min(
    Math.max(12, rect.left + window.scrollX + rect.width / 2 - popRect.width / 2),
    document.documentElement.clientWidth - popRect.width - 12
  );
  popover.style.top = `${top}px`;
  popover.style.left = `${left}px`;
}
