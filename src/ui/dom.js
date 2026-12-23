// The one DOM builder the page's modules share. Text is always appended as text nodes, so
// nothing a bank wrote into a CSV is ever parsed as HTML.

/** h('td', 'num', 'text', node, …) → element. null and false children are skipped. */
export function h(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}

/**
 * Words for a screen reader that are not shown. The pattern used wherever a control shows
 * less than it means: the visible text stays the start of the control's name (so someone who
 * speaks to their computer can say what they see), and this adds the rest. An aria-label would
 * replace the visible text instead.
 */
export const unseen = text => h('span', 'sr-only', text);

/** A close button's content: the cross for the eye, the word for the name. */
export function closeMark(word) {
  const cross = h('span', '', '✕');
  cross.setAttribute('aria-hidden', 'true');
  return [cross, unseen(word)];
}

/** The arrow at the end of a <summary>; it turns when its <details> is open. */
export function chevron() {
  const arrow = h('span', 'chevron');
  arrow.setAttribute('aria-hidden', 'true');
  return arrow;
}

/** Hand `text` to the browser as a file download. Built in the tab: nothing is requested. */
export function download(fileName, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}
