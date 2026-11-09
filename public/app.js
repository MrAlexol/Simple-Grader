// public/app.js

const els = {
  docId: document.getElementById("docId"),
  loadBtn: document.getElementById("loadBtn"),
  status: document.getElementById("status"),
  workspace: document.getElementById("workspace"),
  taskNav: document.getElementById("taskNav"),
  taskTitle: document.getElementById("taskTitle"),
  taskText: document.getElementById("taskText"),
  taskExample: document.getElementById("taskExample"),
  code: document.getElementById("code"),
  hint1Btn: document.getElementById("hint1Btn"),
  hint2Btn: document.getElementById("hint2Btn"),
  answerBtn: document.getElementById("answerBtn"),
  resultBox: document.getElementById("resultBox"),
  refreshResultsBtn: document.getElementById("refreshResultsBtn"),
  resultsTable: document.getElementById("resultsTable"),
  openResultsBtn: document.getElementById("openResultsBtn"),
  resultsOverlay: document.getElementById("resultsOverlay"),
  closeResultsBtn: document.getElementById("closeResultsBtn"),
  resultsBackdrop: document.getElementById("resultsBackdrop"),
  submittedBanner: document.getElementById("submittedBanner"),
  editorControls: document.getElementById("editorControls"),
  fileInput: document.getElementById("fileInput"),
  uploadBtn: document.getElementById("uploadBtn"),
  fileName: document.getElementById("fileName"),
  dropZone: document.getElementById("dropZone"),
  dropOverlay: document.getElementById("dropOverlay"),
};

let state = {
  user: null,
  tasks: [],
  activeIndex: 0,
};

function setBusy(isBusy, activeAction = null) {
  const btns = [els.hint1Btn, els.hint2Btn, els.answerBtn];
  btns.forEach((b) => (b.disabled = isBusy));

  // Текст “загрузки” только на нажатой кнопке
  if (activeAction) {
    const map = {
      hint1: els.hint1Btn,
      hint2: els.hint2Btn,
      answer: els.answerBtn,
    };
    const btn = map[activeAction];
    if (btn) {
      if (!btn.dataset.originalText) btn.dataset.originalText = btn.textContent;
      btn.textContent = "Загрузка...";
    }
  }

  // Вернуть исходные тексты, когда загрузка закончилась
  if (!isBusy) {
    btns.forEach((b) => {
      if (b.dataset.originalText) {
        b.textContent = b.dataset.originalText;
        delete b.dataset.originalText;
      }
    });
  }
}

function showStatus(message, kind = "info") {
  els.status.classList.remove("hidden", "error");
  els.status.textContent = message;
  if (kind === "error") els.status.classList.add("error");
}

function hideStatus() {
  els.status.classList.add("hidden");
}

function showWorkspace() {
  els.workspace.classList.remove("hidden");
}

function hideWorkspace() {
  els.workspace.classList.add("hidden");
}

function showResult(message, kind = "ok") {
  els.resultBox.classList.remove("hidden", "ok");
  if (kind === "ok") els.resultBox.classList.add("ok");

  const safe = String(message ?? "");

  // Если marked не загрузился — fallback на plain text
  if (window.marked && typeof window.marked.parse === "function") {
    els.resultBox.innerHTML = window.marked.parse(safe);
  } else {
    els.resultBox.textContent = safe;
  }
}

function hideResult() {
  els.resultBox.classList.add("hidden");
}

function renderNav() {
  els.taskNav.innerHTML = "";

  state.tasks.forEach((t, idx) => {
    const pill = document.createElement("div");
    pill.className = "pill" + (idx === state.activeIndex ? " active" : "");
    pill.textContent = String(idx + 1);
    pill.title = `Задание #${t.id}`;
    pill.addEventListener("click", () => {
      state.activeIndex = idx;
      hideResult();
      renderNav();
      renderTask();
    });
    els.taskNav.appendChild(pill);
  });
}

function renderTask() {
  const task = state.tasks[state.activeIndex];
  if (!task) return;

  els.taskTitle.textContent = `Задание #${task.id}`;
  els.taskText.textContent = task.text || "";

  const ex = task.example || { input: [], output: [] };

  const inputLines = Array.isArray(ex.input)
    ? ex.input.map(String).join("\n")
    : "";
  const outputLines = Array.isArray(ex.output)
    ? ex.output.map(String).join("\n")
    : "";

  els.taskExample.textContent =
    `Входные данные\n` +
    `${inputLines}\n\n` +
    `Выходные данные\n` +
    `${outputLines}`;

  // Управление кнопкой ответа
  if (task.submitted) {
    els.editorControls.classList.add("hidden");
    els.submittedBanner.classList.remove("hidden");
  } else {
    els.editorControls?.classList.remove("hidden");
    els.submittedBanner?.classList.add("hidden");
    if (els.code) els.code.value = "";
    if (els.fileName) els.fileName.textContent = ""; // Очищаем имя файла
    if (els.fileInput) els.fileInput.value = ""; // Сбрасываем input
  }
}

function renderResultsTable(view) {
  const table = els.resultsTable;
  const taskIds = Array.isArray(view.task_ids) ? view.task_ids : [];
  const rows = Array.isArray(view.rows) ? view.rows : [];

  // header
  const thead =
    `<thead><tr>` +
    `<th>doc_id</th>` +
    taskIds
      .map(
        (tid) =>
          `<th>Задание #${tid}<br/><span style="font-weight:400;">подсказки, результат</span></th>`,
      )
      .join("") +
    `</tr></thead>`;

  // body
  const tbodyRows = rows
    .map((r) => {
      const tds = taskIds.map((tid) => {
        const belongs = Array.isArray(r.tasks) && r.tasks.includes(tid);
        if (!belongs) return `<td></td>`;

        const cell = r.cells?.[tid];
        const hints = cell ? Number(cell.hints_used || 0) : 0;

        const submitted = cell ? Boolean(cell.submitted) : false;
        const cls = submitted ? "cellOk" : "cellBad";
        const resultText = submitted ? "отправлено" : "не отправлялось";

        return `<td class="${cls}">${hints}, ${resultText}</td>`;
      });

      return `<tr><td>${r.doc_id}</td>${tds.join("")}</tr>`;
    })
    .join("");

  table.innerHTML = thead + `<tbody>${tbodyRows}</tbody>`;
}

async function loadResultsView() {
  try {
    const resp = await fetch("/api/results");
    const data = await resp.json();
    if (!resp.ok)
      throw new Error(data?.error || "Не удалось загрузить results");
    renderResultsTable(data);
  } catch (e) {
    console.log("loadResultsView error:", e);
    // мягко: не ломаем страницу
    els.resultsTable.innerHTML =
      `<thead><tr><th>Results</th></tr></thead>` +
      `<tbody><tr><td>Ошибка загрузки результатов: ${String(e.message)}</td></tr></tbody>`;
  }
}

function openResults() {
  els.resultsOverlay.classList.remove("hidden");
  // Загружаем таблицу при открытии (чтобы не дергать API всегда)
  loadResultsView();
}

function closeResults() {
  els.resultsOverlay.classList.add("hidden");
}

async function loadTasks() {
  const docId = els.docId.value.trim();
  hideResult();

  if (!docId) {
    showStatus("Введите doc_id и нажмите «Загрузить».", "error");
    hideWorkspace();
    return;
  }

  showStatus("Загружаю задания…");
  hideWorkspace();

  try {
    const resp = await fetch(`/api/tasks?doc_id=${encodeURIComponent(docId)}`);
    const data = await resp.json();

    if (!resp.ok) {
      throw new Error(data?.error || "Неизвестная ошибка");
    }

    state.user = data.user;
    state.tasks = Array.isArray(data.tasks) ? data.tasks : [];
    state.activeIndex = 0;

    if (state.tasks.length === 0) {
      showStatus("Для этого пользователя нет заданий.", "error");
      hideWorkspace();
      return;
    }

    hideStatus();
    showWorkspace();
    renderNav();
    renderTask();
  } catch (e) {
    console.log("loadTasks error:", e);
    showStatus(`Ошибка загрузки: ${e.message}. Попробуйте ещё раз.`, "error");
    hideWorkspace();
  }
}

async function submit(action) {
  hideResult();

  const docId = els.docId.value.trim();
  const task = state.tasks[state.activeIndex];
  const code = els.code.value || "";

  if (!docId || !task) {
    console.log("submit: missing docId or task");
    showResult("Сначала загрузите задания (doc_id).", "error");
    return;
  }

  if (!code.trim()) {
    showResult(
      "Код пустой. Вставьте решение в поле и попробуйте снова.",
      "error",
    );
    return;
  }

  setBusy(true, action);

  let isSubmittedAnswer = false;

  try {
    const resp = await fetch("/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        doc_id: Number(docId),
        task_id: task.id,
        action,
        code,
      }),
    });

    const data = await resp.json();
    if (!resp.ok) throw new Error(data?.error || "Неизвестная ошибка");

    showResult(data.message || "OK", "ok");

    if (action === "answer") {
      task.submitted = true;
      isSubmittedAnswer = true;
    }
  } catch (e) {
    console.log("submit error:", e);
    showResult(`Ошибка: ${e.message}`, "error");
  } finally {
    setBusy(false);

    // Перерисовываем задачу после того, как сбросили флаг загрузки
    if (isSubmittedAnswer) {
      renderTask();
    }
  }
}

function readAndSetCodeFile(file) {
  if (!file) return;

  // Разрешённые расширения файлов
  const allowedExtensions = [".py", ".txt"];
  const fileNameLower = file.name.toLowerCase();
  
  // Проверяем, заканчивается ли имя файла на одно из допустимых расширений
  const isAllowed = allowedExtensions.some((ext) => fileNameLower.endsWith(ext));

  if (!isAllowed) {
    showResult("Можно загружать только файлы Python (.py) или текстовые файлы (.txt).", "error");
    return;
  }

  const reader = new FileReader();
  reader.onload = (event) => {
    els.code.value = event.target.result;
    els.fileName.textContent = `Загружен: ${file.name}`;
    hideResult(); // Скрываем прошлую ошибку, если она была
  };

  reader.onerror = () => {
    showResult("Ошибка при чтении файла", "error");
  };

  reader.readAsText(file);
}

els.loadBtn.addEventListener("click", loadTasks);
els.docId.addEventListener("keydown", (e) => {
  if (e.key === "Enter") loadTasks();
});

els.hint1Btn.addEventListener("click", () => submit("hint1"));
els.hint2Btn.addEventListener("click", () => submit("hint2"));
els.answerBtn.addEventListener("click", () => submit("answer"));
els.refreshResultsBtn.addEventListener("click", loadResultsView);
els.openResultsBtn.addEventListener("click", openResults);
els.closeResultsBtn.addEventListener("click", closeResults);
els.resultsBackdrop.addEventListener("click", closeResults);

// Закрытие по Escape
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !els.resultsOverlay.classList.contains("hidden")) {
    closeResults();
  }
});

// Клик по визуальной кнопке вызывает системное окно выбора файла
els.uploadBtn.addEventListener("click", () => {
  els.fileInput.click();
});

// Чтение файла при выборе
els.fileInput.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (event) => {
    els.code.value = event.target.result; // Вставляем содержимое файла в textarea
    els.fileName.textContent = `Загружен: ${file.name}`;
  };
  reader.onerror = () => {
    showStatus("Ошибка при чтении файла", "error");
  };

  reader.readAsText(file);
});

// Отменяем стандартное поведение браузера (чтобы он не открывал файл в новой вкладке)
["dragenter", "dragover", "dragleave", "drop"].forEach((eventName) => {
  els.dropZone.addEventListener(eventName, (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
});

// Показываем оверлей при заносе файла
["dragenter", "dragover"].forEach((eventName) => {
  els.dropZone.addEventListener(eventName, () => {
    els.dropOverlay?.classList.remove("hidden");
  });
});

// Скрываем оверлей при уходе курсора с файлом
els.dropZone.addEventListener("dragleave", (e) => {
  // Проверяем, что курсор реально вышел за пределы dropZone
  if (!els.dropZone.contains(e.relatedTarget)) {
    els.dropOverlay?.classList.add("hidden");
  }
});

// Обработка самого сброса файла (Drop)
els.dropZone.addEventListener("drop", (e) => {
  els.dropOverlay?.classList.add("hidden");

  const files = e.dataTransfer?.files;
  if (files && files.length > 0) {
    readAndSetCodeFile(files[0]);
  }
});

// Обновляем старый обработчик обычного выбора через кнопку
els.fileInput.addEventListener("change", (e) => {
  const file = e.target.files[0];
  readAndSetCodeFile(file);
});

// стартовое состояние
showStatus("Введите свой идентификатор и нажмите «Загрузить».");
