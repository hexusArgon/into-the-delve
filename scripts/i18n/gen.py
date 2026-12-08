"""Собирает src/modules/room/game/locales/<lang>.ts из keys.json и <lang>.txt.

keys.json — список английских строк игры (ключи) по порядку. <lang>.txt — строки «номер<TAB>перевод»;
номер — позиция ключа в keys.json. Нет строки — игра показывает английский.
Новая строка в коде: добавьте её в конец keys.json (python3 scripts/i18n/extract.py покажет новые),
допишите переводы с её номером во все <lang>.txt и запустите: python3 scripts/i18n/gen.py
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "src", "modules", "room", "game", "locales")
keys = json.load(open(os.path.join(HERE, "keys.json"), encoding="utf8"))


def unesc(text: str) -> str:
    return text.replace("\\n", "\n").replace("\\'", "'").replace('\\"', '"')


langs = sys.argv[1:] or sorted(f[:-4] for f in os.listdir(HERE) if f.endswith(".txt"))
bad = 0
for lang in langs:
    rows = {}
    for line in open(os.path.join(HERE, f"{lang}.txt"), encoding="utf8"):
        line = line.rstrip("\n")
        if "\t" not in line:
            continue
        index, text = line.split("\t", 1)
        rows[int(index)] = unesc(text)
    table = {}
    for index, key in enumerate(keys):
        if index not in rows:
            continue
        key = unesc(key)
        value = rows[index]
        if not set(re.findall(r"\{\w+\}", value)) <= set(re.findall(r"\{\w+\}", key)):
            print(f"{lang} #{index}: лишняя подстановка в «{value}»")
            bad += 1
        table[key] = value
    body = json.dumps(table, ensure_ascii=False, indent=2)
    with open(os.path.join(OUT, f"{lang}.ts"), "w", encoding="utf8") as out:
        out.write(f"/* Перевод: {lang}. Создано scripts/i18n/gen.py — правьте scripts/i18n/{lang}.txt. */\n")
        out.write(f"const table: Record<string, string> = {body};\nexport default table;\n")
    print(lang, len(table), "из", len(keys))
sys.exit(1 if bad else 0)
