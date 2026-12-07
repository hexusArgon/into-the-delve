/** Урок не пускает дальше: подсказка на карточке урока и короткая вспышка карточки. */
export function nudgeLesson(root: ParentNode, text: string): void {
  const card = root.querySelector<HTMLElement>(".dungeon-lesson");
  if (!card) return;
  let note = card.querySelector<HTMLElement>(".dungeon-lesson-note");
  if (!note) {
    note = document.createElement("p");
    note.className = "dungeon-lesson-note";
    note.setAttribute("role", "status");
    const button = card.querySelector("button");
    if (button?.parentElement === card) card.insertBefore(note, button);
    else card.append(note);
  }
  note.textContent = text;
  card.classList.remove("is-nudged");
  void card.offsetWidth;
  card.classList.add("is-nudged");
}
