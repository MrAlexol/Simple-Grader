// server.js
const http = require("http");
const path = require("path");
const fs = require("fs/promises");
const { URL } = require("url");

const {
  ensureDbFiles,
  findUserByDocId,
  findTasksByIds,
  appendLog,
  findTaskById,
  getOrCreateResult,
  incrementHintsUsed,
  setResultCheck,
  readAllUsers,
  readAllResults,
  readAllTasks,
  appendAnswer,
  setResultSubmitted,
} = require("./db");
const { callOpenAIForHint, prepareCodeForPrompt } = require("./openAiHelpers");

const PUBLIC_DIR = path.resolve(__dirname, "public");

function sendJson(res, statusCode, obj) {
  const body = Buffer.from(JSON.stringify(obj), "utf-8");
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
  });
  res.end(body);
}

function sendText(res, statusCode, text) {
  const body = Buffer.from(text, "utf-8");
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": body.length,
  });
  res.end(body);
}

function contentTypeByExt(ext) {
  switch (ext) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".js":
      return "application/javascript; charset=utf-8";
    case ".ico":
      return "image/x-icon";
    default:
      return "application/octet-stream";
  }
}

async function serveStatic(req, res, pathname) {
  let decodedPath = pathname;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return sendText(res, 400, "Bad Request");
  }

  // Отсекаем нулевые байты и приводим корневой путь к index.html
  if (decodedPath.includes("\0")) {
    return sendText(res, 400, "Bad Request");
  }

  const safePath = decodedPath === "/" ? "/index.html" : decodedPath;
  const filePath = path.resolve(PUBLIC_DIR, `.${safePath.startsWith("/") ? "" : "/"}${safePath}`);

  // Строгая защита от выхода за пределы папки public
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    return sendText(res, 403, "Forbidden");
  }

  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": contentTypeByExt(ext),
      "Content-Length": data.length,
    });
    res.end(data);
  } catch {
    sendText(res, 404, "Not Found");
  }
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      // на всякий случай ограничим размер
      if (raw.length > 2_000_000) req.destroy();
    });
    req.on("end", () => {
      try {
        if (!raw) return resolve({});
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error("Некорректный JSON в теле запроса"));
      }
    });
    req.on("error", reject);
  });
}

async function handleApi(req, res, url) {
  // GET /api/tasks?doc_id=123
  if (req.method === "GET" && url.pathname === "/api/tasks") {
    const docIdStr = url.searchParams.get("doc_id");
    const docId = Number(docIdStr);

    if (!docIdStr || Number.isNaN(docId)) {
      return sendJson(res, 400, {
        error: "Идентификатор обязателен и должен быть числом.",
      });
    }

    const user = await findUserByDocId(docId);
    if (!user) {
      return sendJson(res, 404, {
        error: `Пользователь с идентификатором "${docId}" не найден.`,
      });
    }

    const tasks = await findTasksByIds(user.tasks || []);

    // Подтягиваем статус submitted из результатов
    const results = await readAllResults();
    const userResults = results.filter((r) => r.user_id === user.id);
    const enrichedTasks = tasks.map((t) => {
      const resRow = userResults.find((r) => r.task_id === t.id);
      return { ...t, submitted: resRow ? Boolean(resRow.submitted) : false };
    });

    return sendJson(res, 200, {
      user: { id: user.id, doc_id: user.doc_id, tasks: user.tasks || [] },
      tasks: enrichedTasks,
    });
  }

  // POST /api/submit  { doc_id, task_id, action: "hint1"|"hint2"|"answer", code: "..." }
  if (req.method === "POST" && url.pathname === "/api/submit") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }

    const docId = Number(body.doc_id);
    const taskId = Number(body.task_id);
    const action = String(body.action || "");
    const code = String(body.code || "");

    if (Number.isNaN(docId) || Number.isNaN(taskId) || !action) {
      return sendJson(res, 400, {
        error: "Нужны поля doc_id (number), task_id (number), action (string).",
      });
    }

    const user = await findUserByDocId(docId);
    if (!user) {
      return sendJson(res, 404, {
        error: `Пользователь с идентификатором "${docId}" не найден.`,
      });
    }

    const codeCheck = prepareCodeForPrompt(code);
    if (!codeCheck.ok) {
      return sendJson(res, 400, {
        ok: false,
        error: codeCheck.reason,
      });
    }
    const cleanCode = codeCheck.code;

    console.log("[SUBMIT]", {
      docId,
      taskId,
      action,
      codeLen: cleanCode.length,
    });

    const task = await findTaskById(taskId);
    if (!task) {
      return sendJson(res, 404, {
        error: `Задание task_id=${taskId} не найдено.`,
      });
    }

    // При первом действии с задачей создаём results-запись (если её нет)
    await getOrCreateResult(user.id, taskId);

    let message;

    try {
      if (action === "hint1") {
        message = await callOpenAIForHint({ level: 1, task, code: cleanCode });
        await incrementHintsUsed(user.id, taskId, 1);
      } else if (action === "hint2") {
        message = await callOpenAIForHint({ level: 2, task, code: cleanCode });
        await incrementHintsUsed(user.id, taskId, 1);
      } else if (action === "answer") {
        if (!cleanCode || !cleanCode.trim()) {
          return sendJson(res, 400, {
            ok: false,
            error: "Нельзя отправить пустой ответ. Введите или загрузите код.",
          });
        }
        await appendAnswer({ user_id: user.id, task_id: taskId, code: cleanCode });
        await setResultSubmitted(user.id, taskId, true);
        message = "Ответ успешно сохранен и отправлен на проверку.";
      } else {
        console.log("[UNKNOWN ACTION]", action);
        message = "Неизвестное действие";
      }
    } catch (e) {
      console.error("OpenAI API error:", e?.message || e);
      message = "Ошибка сервера!";
      await appendLog({
        user_id: user.id,
        body: `action=${action}; task_id=${taskId}\nCODE:\n${cleanCode}`,
        response: message,
      });
      return sendJson(res, 500, {
        ok: false,
        message: "",
        error: "Ошибка внешнего сервиса!",
      });
    }

    await appendLog({
      user_id: user.id,
      body: `action=${action}; task_id=${taskId}\nCODE:\n${cleanCode}`,
      response: message,
    });

    return sendJson(res, 200, { ok: true, message });
  }

  // GET /api/results
  // Возвращает таблицу: строки = doc_id, столбцы = задания (по union task_id),
  // ячейка = {hints_used, check, submitted}
  if (req.method === "GET" && url.pathname === "/api/results") {
    const users = await readAllUsers();
    const results = await readAllResults();
    const tasks = await readAllTasks();

    const taskById = new Map(tasks.map((t) => [t.id, t]));

    // Индекс результатов по (user_id, task_id)
    const resMap = new Map();
    for (const r of results) {
      resMap.set(`${r.user_id}:${r.task_id}`, {
        hints_used: Number(r.hints_used || 0),
        check: Boolean(r.check),
        submitted: Boolean(r.submitted),
      });
    }

    // Все task_id, встречающиеся у пользователей (по их tasks[])
    const allTaskIdsSet = new Set();
    for (const u of users) {
      (u.tasks || []).forEach((tid) => allTaskIdsSet.add(Number(tid)));
    }

    // Оставим только существующие задания
    const allTaskIds = [...allTaskIdsSet]
      .filter((tid) => taskById.has(tid))
      .sort((a, b) => a - b);

    // Строки: по doc_id, а по столбцам — только задания, относящиеся к этому пользователю.
    const rows = users
      .slice()
      .sort((a, b) => Number(a.doc_id) - Number(b.doc_id))
      .map((u) => {
        const cells = {};
        const userTaskIds = (u.tasks || []).map(Number);
        for (const tid of userTaskIds) {
          const key = `${u.id}:${tid}`;
          cells[tid] = resMap.get(key) || {
            hints_used: 0,
            check: false,
            submitted: false,
          };
        }
        return {
          doc_id: u.doc_id,
          tasks: userTaskIds,
          cells,
        };
      });

    return sendJson(res, 200, {
      task_ids: allTaskIds,
      rows,
    });
  }

  return sendJson(res, 404, { error: "API endpoint not found" });
}

async function main() {
  await ensureDbFiles();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

      if (url.pathname.startsWith("/api/")) {
        return await handleApi(req, res, url);
      }

      return await serveStatic(req, res, url.pathname);
    } catch (e) {
      console.error("Server error:", e);
      return sendJson(res, 500, { error: "Internal server error" });
    }
  });

  const PORT = process.env.PORT || 3000;
  const HOST = process.env.HOST || "127.0.0.1";

  server.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
