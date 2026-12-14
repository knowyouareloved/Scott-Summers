// The one DOM builder the page's modules share. Text is always appended as text nodes, so
// nothing a bank wrote into a CSV is ever parsed as HTML.

/** h('td', 'num', 'text', node, …) → element. null and false children are skipped. */
export function h(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}
