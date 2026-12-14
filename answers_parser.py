import json
from datetime import datetime, timezone, timedelta
from pathlib import Path


def load_jsonl(filepath: Path) -> list[dict]:
    """Читает файл формата JSON Lines, пропуская пустые строки."""
    records = []
    with filepath.open("r", encoding="utf-8") as f:
        for line_num, line in enumerate(f, start=1):
            line = line.strip()
            if not line:
                continue
            try:
                records.append(json.loads(line))
            except json.JSONDecodeError as e:
                print(f"[Ошибка] {filepath}:{line_num} — некорректный JSON: {e}")
    return records


def format_timestamp_utc3(ts_str: str) -> str:
    """Переводит ISO-время (UTC) в формат ДД.ММ.ГГ ЧЧ:мм:сс для UTC+3."""
    dt_utc = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
    tz_utc3 = timezone(timedelta(hours=3))
    dt_local = dt_utc.astimezone(tz_utc3)
    return dt_local.strftime("%d.%m.%y %H:%M:%S")


def main() -> None:
    db_dir = Path("db")
    export_dir = Path("export")
    export_dir.mkdir(parents=True, exist_ok=True)

    # 1. Загружаем пользователей в словарь {user_id: user_dict}
    users = {
        user["id"]: user
        for user in load_jsonl(db_dir / "users.txt")
    }

    # 2. Загружаем задания в словарь {task_id: task_dict}
    tasks = {
        task["id"]: task
        for task in load_jsonl(db_dir / "tasks.txt")
    }

    # 3. Загружаем результаты в словарь {(user_id, task_id): result_dict}
    results = {
        (res["user_id"], res["task_id"]): res
        for res in load_jsonl(db_dir / "results.txt")
    }

    # 4. Обрабатываем ответы и генерируем .md файлы
    answers = load_jsonl(db_dir / "answers.txt")
    generated_count = 0

    for answer in answers:
        user_id = answer.get("user_id")
        task_id = answer.get("task_id")

        user = users.get(user_id)
        task = tasks.get(task_id)
        result = results.get((user_id, task_id))

        if not user or not task:
            print(
                f"[Пропуск] Ответ {answer.get('id')}: "
                f"не найден user_id={user_id} или task_id={task_id}"
            )
            continue

        doc_id = user["doc_id"]
        hints_used = result["hints_used"] if result else "н/д"
        formatted_ts = format_timestamp_utc3(answer["ts"])

        # Оформляем многострочный текст задания как единую цитату Markdown
        task_quote = "\n".join(
            f"> {line}" for line in task["text"].splitlines()
        )

        report_content = (
            f"# Отчет о выполнении задания\n\n"
            f"Идентификатор ученика: {doc_id}\n\n"
            f"## Условие задания\n\n"
            f"Задание: №{task['id']}\n"
            f"{task_quote}\n\n"
            f"## Результат\n\n"
            f"### Детали выполнения\n\n"
            f"Использовано подсказок: {hints_used}\n\n"
            f"Время сдачи: {formatted_ts}\n\n"
            f"### Код программы\n"
            f"```python\n"
            f"{answer['code']}\n"
            f"```\n"
        )

        output_path = export_dir / f"{doc_id}_{task_id}.md"
        output_path.write_text(report_content, encoding="utf-8")
        generated_count += 1

    print(f"Готово! Сгенерировано отчётов: {generated_count}")


if __name__ == "__main__":
    main()
