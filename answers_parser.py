import argparse
import json
from collections import defaultdict
from datetime import datetime, timedelta, timezone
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


def render_task_block(
    task: dict,
    answer: dict,
    result: dict | None,
    heading_offset: int = 0,
) -> str:
    """Формирует Markdown-блок для одного задания (с учетом уровня вложенности заголовков)."""
    h_task = "#" * (2 + heading_offset)
    h_sub = "#" * (3 + heading_offset)

    hints_used = result["hints_used"] if result else "н/д"
    formatted_ts = format_timestamp_utc3(answer["ts"])
    task_quote = "\n".join(f"> {line}" for line in task["text"].splitlines())

    return (
        f"{h_task} Условие задания\n\n"
        f"Задание: №{task['id']}\n"
        f"{task_quote}\n\n"
        f"{h_task} Результат\n\n"
        f"{h_sub} Детали выполнения\n\n"
        f"Использовано подсказок: {hints_used}\n\n"
        f"Время сдачи: {formatted_ts}\n\n"
        f"{h_sub} Код программы\n"
        f"```python\n"
        f"{answer['code']}\n"
        f"```\n"
    )


def render_individual_report(
    user: dict,
    task: dict,
    answer: dict,
    result: dict | None,
) -> str:
    """Формирует отдельный Markdown-документ для одного решения."""
    body = render_task_block(task, answer, result, heading_offset=0)
    return (
        f"# Отчет о выполнении задания\n\n"
        f"Идентификатор ученика: {user['doc_id']}\n\n"
        f"{body}"
    )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Генератор Markdown-отчетов по решениям учеников."
    )
    parser.add_argument(
        "-s",
        "--single",
        action="store_true",
        help="Собрать все отчеты в один общий файл вместо отдельных файлов.",
    )
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=Path("export/all_reports.md"),
        help="Путь к общему файлу при запуске с флагом --single (по умолчанию: export/all_reports.md).",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    db_dir = Path("db")
    export_dir = Path("export")
    export_dir.mkdir(parents=True, exist_ok=True)

    # 1. Загружаем справочники и результаты
    users = {user["id"]: user for user in load_jsonl(db_dir / "users.txt")}
    tasks = {task["id"]: task for task in load_jsonl(db_dir / "tasks.txt")}
    results = {
        (res["user_id"], res["task_id"]): res
        for res in load_jsonl(db_dir / "results.txt")
    }
    answers = load_jsonl(db_dir / "answers.txt")

    if not args.single:
        # Режим по умолчанию: отдельный файл на каждую запись в answers.txt
        generated_count = 0
        for answer in answers:
            user_id = answer.get("user_id")
            task_id = answer.get("task_id")

            user = users.get(user_id)
            task = tasks.get(task_id)
            if not user or not task:
                print(
                    f"[Пропуск] Ответ {answer.get('id')}: "
                    f"не найден user_id={user_id} или task_id={task_id}"
                )
                continue

            result = results.get((user_id, task_id))
            doc_id = user["doc_id"]
            report_content = render_individual_report(user, task, answer, result)

            output_path = export_dir / f"{doc_id}_{task_id}.md"
            output_path.write_text(report_content, encoding="utf-8")
            generated_count += 1

        print(f"Готово! Сгенерировано отдельных отчетов: {generated_count}")
        return

    # Режим --single: группировка по ученикам и сортировка
    # Если по одной задаче было несколько попыток, оставляем последнюю по порядку в файле
    grouped_answers: dict[int, dict[int, dict]] = defaultdict(dict)

    for answer in answers:
        user_id = answer.get("user_id")
        task_id = answer.get("task_id")

        if user_id not in users or task_id not in tasks:
            print(
                f"[Пропуск] Ответ {answer.get('id')}: "
                f"не найден user_id={user_id} или task_id={task_id}"
            )
            continue

        grouped_answers[user_id][task_id] = answer

    # Сортируем учеников по doc_id
    sorted_user_ids = sorted(
        grouped_answers.keys(),
        key=lambda uid: users[uid]["doc_id"],
    )

    sections = ["# Сводный отчет о выполнении заданий\n"]
    total_tasks_exported = 0

    for user_id in sorted_user_ids:
        user = users[user_id]
        doc_id = user["doc_id"]
        user_tasks = grouped_answers[user_id]

        sections.append(f"---\n\n## Ученик: {doc_id}\n")

        # Сортируем задания конкретного ученика по номеру task_id
        for task_id in sorted(user_tasks.keys()):
            task = tasks[task_id]
            answer = user_tasks[task_id]
            result = results.get((user_id, task_id))

            task_block = render_task_block(
                task=task,
                answer=answer,
                result=result,
                heading_offset=1,  # Сдвигаем заголовки на уровень вниз (### и ####)
            )
            sections.append(task_block)
            total_tasks_exported += 1

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("\n".join(sections), encoding="utf-8")
    print(
        f"Готово! Учеников: {len(sorted_user_ids)}, "
        f"решений: {total_tasks_exported}. Сохранено в {args.output}"
    )


if __name__ == "__main__":
    main()