const DAY_NAMES = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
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

const calendarState = {
  form: document.getElementById("payroll-form"),
  calendarStack: document.getElementById("calendar-stack"),
  cycleLabel: document.getElementById("cycle-label"),
  rangePill: document.getElementById("range-pill"),
  selectionStatus: document.getElementById("selection-status"),
  vacationSummaryList: document.getElementById("vacation-summary-list"),
  vacationList: document.getElementById("vacation-list"),
  vacationEmptyHint: document.getElementById("vacation-empty-hint"),
  manualStart: document.getElementById("manual-vacation-start"),
  manualEnd: document.getElementById("manual-vacation-end"),
  manualStartLabel: document.getElementById("manual-start-label"),
  manualEndLabel: document.getElementById("manual-end-label"),
  manualAddBtn: document.getElementById("add-vacation-manual"),
  selectionButton: document.getElementById("toggle-selection"),
  datePickerLayer: document.getElementById("date-picker-layer"),
  datePickerGrid: document.getElementById("date-picker-grid"),
  datePickerTitle: document.getElementById("date-picker-title"),
  datePickerYearLabel: document.getElementById("date-picker-year"),
  datePickerPrev: document.getElementById("date-picker-prev"),
  datePickerNext: document.getElementById("date-picker-next"),
  datePickerClose: document.getElementById("date-picker-close"),
  datePickerTriggers: Array.from(document.querySelectorAll("[data-date-trigger]")),
  themeToggle: document.getElementById("theme-toggle"),
  formatter: new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }),
  vacationRanges: [],
  selectionMode: false,
  pendingSelectionStart: null,
  selectionPreviewRange: null,
  cellRefs: new Map(),
  popover: null,
  popoverTimeout: null,
  datePickerYear: new Date().getFullYear(),
  activeDateField: null,
  currentTheme: "light"
};

document.addEventListener("DOMContentLoaded", () => {
  initThemeControls();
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
  calendarState.selectionButton?.addEventListener("click", toggleSelectionMode);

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
    calendarState.themeToggle.textContent = isDark ? "Modo claro" : "Modo escuro";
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

  if (!formData.vacationRanges.length) {
    setSelectionStatus("Cadastre pelo menos um período de férias para gerar a grade completa.");
  }

  const scheduleBase = normalizeScheduleData(formData);
  const schedule = buildSchedule(scheduleBase, vacationPackages);
  const disabled = !formData.ready;
  renderCalendar(schedule, vacationPackages, { disabled });
  const rangeLabel = updateRangePill(schedule);
  updateCycleLabel(schedule.length ? `Calendário ${rangeLabel}` : "Pronto para calcular");

  if (formData.ready) {
    if (calendarState.selectionMode) {
      setSelectionStatus("Seleção ativa: clique na data inicial e depois na final para criar férias.");
    } else if (vacationPackages.length) {
      setSelectionStatus("Clique nos eventos para ver detalhes ou use o botão para adicionar novas férias.");
    } else {
      setSelectionStatus("Informe todos os períodos de férias usando o calendário ou os campos manuais.");
    }
  } else {
    setSelectionStatus("Preencha salário e valores líquidos para calcular os montantes. Você ainda pode cadastrar férias.");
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

    schedule.push({
      monthDate,
      daysInMonth,
      eventsByDay,
      vacationDaySet,
      monthTotal: advanceAmount + adjustedSalary + vacationPayout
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
  calendarState.calendarStack.classList.toggle("selection-mode", calendarState.selectionMode);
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
    total.textContent = `Total mês: ${!disabled ? calendarState.formatter.format(monthData.monthTotal) : "--"}`;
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
        if (calendarState.selectionMode) {
          handleCalendarCellClick(dateObj);
          return;
        }
        if (!events.length) {
          return;
        }
        evt.stopPropagation();
        showEventsPopover(cell, events, true);
      });

      cell.addEventListener("mouseenter", () => {
        handleCalendarCellHover(dateObj);
        if (calendarState.selectionMode || !events.length) {
          return;
        }
        showEventsPopover(cell, events);
      });

      cell.addEventListener("focus", () => {
        if (calendarState.selectionMode || !events.length) {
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

  updateSelectionStyles();
  updateCalendarColumns();
}

const EVENT_PRIORITY = ["vacation-payment", "salary", "advance", "vacation-start", "vacation-end"];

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
    const amount = pkg.details.ready
      ? calendarState.formatter.format(pkg.details.net)
      : "--";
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
    list.appendChild(item);
  });
  calendarState.vacationSummaryList.innerHTML = "";
  calendarState.vacationSummaryList.appendChild(list);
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
  const currentDate = getFieldDate(targetField) || new Date();
  calendarState.datePickerYear = currentDate.getFullYear();
  if (calendarState.datePickerTitle) {
    calendarState.datePickerTitle.textContent = targetField === "end"
      ? "Fim das férias"
      : "Início das férias";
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
  const selectedDate = getFieldDate(calendarState.activeDateField);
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
      if (selectedDate && isSameDay(dateObj, selectedDate)) {
        cell.dataset.selected = "true";
      }
      cell.addEventListener("click", () => handleDatePickerSelection(dateObj));
      grid.appendChild(cell);
    }
    card.appendChild(grid);
    calendarState.datePickerGrid.appendChild(card);
  });
}

function handleDatePickerSelection(date) {
  if (!calendarState.activeDateField) {
    return;
  }
  const value = formatDateInput(date);
  if (calendarState.activeDateField === "end" && calendarState.manualEnd) {
    calendarState.manualEnd.value = value;
  } else if (calendarState.manualStart) {
    calendarState.manualStart.value = value;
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

function toggleSelectionMode() {
  setSelectionModeState(!calendarState.selectionMode);
}

function setSelectionModeState(active, options = {}) {
  if (calendarState.selectionMode === active && options.force !== true) {
    return;
  }
  calendarState.selectionMode = active;
  calendarState.pendingSelectionStart = null;
  calendarState.selectionPreviewRange = null;
  updateSelectionStyles();
  if (calendarState.selectionButton) {
    calendarState.selectionButton.classList.toggle("active", active);
    calendarState.selectionButton.textContent = active
      ? "Selecionando..."
      : "Selecionar no calendário";
  }
  if (options.announce !== false) {
    setSelectionStatus(
      active
        ? "Seleção ativa: clique no primeiro dia e depois no último para registrar férias."
        : "Seleção desativada. Clique em um evento para ver detalhes."
    );
  }
}

function handleCalendarCellClick(date) {
  if (!calendarState.selectionMode) {
    return;
  }
  if (!calendarState.pendingSelectionStart) {
    calendarState.pendingSelectionStart = date;
    updateSelectionStyles();
    setSelectionStatus("Data inicial marcada. Agora escolha a data final das férias.");
    return;
  }
  const start = calendarState.pendingSelectionStart <= date ? calendarState.pendingSelectionStart : date;
  const end = calendarState.pendingSelectionStart <= date ? date : calendarState.pendingSelectionStart;
  addVacationRange(start, end);
  calendarState.pendingSelectionStart = null;
  calendarState.selectionPreviewRange = null;
  setSelectionStatus("Período adicionado. Continue selecionando ou finalize o modo seleção.");
  updateSelectionStyles();
  setSelectionModeState(false, { announce: false });
}

function handleCalendarCellHover(date) {
  if (!calendarState.selectionMode || !calendarState.pendingSelectionStart) {
    return;
  }
  const start = calendarState.pendingSelectionStart;
  const from = start <= date ? start : date;
  const to = start <= date ? date : start;
  calendarState.selectionPreviewRange = { from, to };
  updateSelectionStyles();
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

function updateSelectionStyles() {
  calendarState.cellRefs.forEach((ref) => {
    ref.element.classList.remove("selection-start", "selection-preview");
  });
  if (!calendarState.pendingSelectionStart) {
    return;
  }
  const startKey = formatDateKey(calendarState.pendingSelectionStart);
  const startRef = calendarState.cellRefs.get(startKey);
  if (startRef) {
    startRef.element.classList.add("selection-start");
  }
  if (!calendarState.selectionPreviewRange) {
    return;
  }
  calendarState.cellRefs.forEach((ref) => {
    if (
      ref.date >= calendarState.selectionPreviewRange.from &&
      ref.date <= calendarState.selectionPreviewRange.to
    ) {
      ref.element.classList.add("selection-preview");
    }
  });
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
  if (!events.length) {
    element.classList.remove("event-day");
    return;
  }
  const primary = pickPrimaryEvent(events);
  if (primary) {
    element.classList.add("event-day", `event-${primary.type}`);
  }
}

function pickPrimaryEvent(events) {
  let chosen = null;
  let bestScore = EVENT_PRIORITY.length;
  events.forEach((event) => {
    const score = EVENT_PRIORITY.indexOf(event.type);
    if (score !== -1 && score < bestScore) {
      bestScore = score;
      chosen = event;
    }
  });
  return chosen || events[0];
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
  calendarState.selectionStatus.textContent = message;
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
  if (!lock) {
    calendarState.popoverTimeout = setTimeout(() => hideEventPopover(), 2500);
  }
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
        <dt>Valor</dt><dd>${calendarState.formatter.format(event.value || 0)}</dd>
      </dl>
    `;
  }
  if (event.type === "salary") {
    const base = calendarState.formatter.format(event.meta.base || 0);
    const deduction = calendarState.formatter.format(event.meta.deductions || 0);
    const value = calendarState.formatter.format(event.value || 0);
    const sources = event.meta.deductionSources || [];
    const breakdown = sources.length
      ? `<dt>Referências</dt><dd>${sources
          .map((source) => `${source.pkg.label} · ${source.days}d (${calendarState.formatter.format(source.amount)})`)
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
        <dt>Base proporcional</dt><dd>${calendarState.formatter.format(d.grossBase)}</dd>
        <dt>1/3 constitucional</dt><dd>${calendarState.formatter.format(d.oneThird)}</dd>
        <dt>Variáveis</dt><dd>${calendarState.formatter.format(d.variable)}</dd>
        <dt>INSS</dt><dd>− ${calendarState.formatter.format(d.inss)}</dd>
        <dt>IR</dt><dd>− ${calendarState.formatter.format(d.ir)}</dd>
        <dt>Líquido</dt><dd>${calendarState.formatter.format(d.net)}</dd>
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
        <dt>Base proporcional</dt><dd>${calendarState.formatter.format(d.grossBase)}</dd>
        <dt>1/3 constitucional</dt><dd>${calendarState.formatter.format(d.oneThird)}</dd>
        <dt>Variáveis</dt><dd>${calendarState.formatter.format(d.variable)}</dd>
        <dt>INSS</dt><dd>− ${calendarState.formatter.format(d.inss)}</dd>
        <dt>IR</dt><dd>− ${calendarState.formatter.format(d.ir)}</dd>
        <dt>Líquido</dt><dd>${calendarState.formatter.format(d.net)}</dd>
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
