const drafts = new Map();

export function clearAuthDraft(route, {preserveRemembered=false}={}) {
 const draft = drafts.get(route);
 if (preserveRemembered && draft?.remember) return;
 drafts.delete(route);
}

export function enhanceAuthDocument(document, route) {
 const form = document.querySelector('#auth-form');
 if (!form || form.dataset.authEnhanced === route) return;
 form.dataset.authEnhanced = route;
 const draft = drafts.get(route) || {};
 for (const name of ['display_name','email','password','confirm']) {
  const input = form.elements.namedItem(name);
  if (input && draft[name] !== undefined) input.value = draft[name];
 }
 for (const name of ['remember','agreement']) {
  const input = form.elements.namedItem(name);
  if (input && draft[name] !== undefined) input.checked = draft[name];
 }
 const save = () => {
  const next = {};
  for (const name of ['display_name','email','password','confirm','remember','agreement']) {
   const input = form.elements.namedItem(name);
   if (input) next[name] = input.type === 'checkbox' ? input.checked : input.value;
  }
  drafts.set(route, next);
 };
 form.addEventListener('input', save);
 form.addEventListener('change', save);
 if (route === '/signin') {
  form.querySelector('[name="agreement"]')?.closest('.form-check')?.remove();
 }
 form.closest('.auth-form')?.querySelectorAll('.auth-links.small').forEach(links => links.remove());
 if (route === '/signup' && !form.elements.namedItem('agreement')) {
  const wrap = document.createElement('div');
  wrap.className = 'form-check mb-3';
  wrap.innerHTML = '<input id="signup-agreement" class="form-check-input" type="checkbox" name="agreement" required><label class="form-check-label" for="signup-agreement">I agree to the <a href="#/terms?from=/signup">Terms and Conditions</a> and <a href="#/privacy?from=/signup">Privacy Policy</a></label>';
  const error = form.querySelector('[data-form-error]');
  form.insertBefore(wrap, error || form.lastElementChild);
 }
}

export function enhancePolicyBack(document, hash) {
 const match = hash.match(/^#\/(terms|privacy)\?from=(\/[^&]+)/);
 const back = document.querySelector('.privacy-copy a[href="#/signin"]');
 if (match && back) back.href = `#${decodeURIComponent(match[2])}`;
}

export function installAuthFormEnhancements(document) {
 const apply = () => {
  const hash = document.defaultView?.location?.hash ?? globalThis.location?.hash ?? '';
  const route = hash.split('?')[0].slice(1) || '/';
  if (['/signin','/signup','/forgot','/reset','/verify'].includes(route)) enhanceAuthDocument(document, route);
 };
 const Observer = document.defaultView?.MutationObserver || globalThis.MutationObserver;
 if (Observer) new Observer(() => { apply(); enhancePolicyBack(document, document.defaultView?.location?.hash ?? ''); }).observe(document.body, {childList:true, subtree:true});
 apply();
 enhancePolicyBack(document, document.defaultView?.location?.hash ?? '');
}
