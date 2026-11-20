const drafts = new Map();

export function authDraft(route) { return drafts.get(route) || {}; }
export function rememberAuthDraft(route, form) {
 const current = drafts.get(route) || {};
 for (const name of ['display_name','email','password','confirm','remember','agreement']) {
  const input = form.elements.namedItem(name);
  if (!input) continue;
  current[name] = input.type === 'checkbox' ? input.checked : input.value;
 }
 drafts.set(route, current);
}
export function clearAuthDraft(route) { drafts.delete(route); }
