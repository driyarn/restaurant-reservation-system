const drafts = new Map();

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
  const links = document.createElement('div');
  links.className = 'auth-links small';
  links.innerHTML = '<a href="#/terms">Terms and Conditions</a><a href="#/privacy">Privacy Policy</a>';
  form.closest('.auth-form')?.querySelector('.auth-links')?.after(links);
 } else if (route === '/signup' && !form.elements.namedItem('agreement')) {
  const wrap = document.createElement('div');
  wrap.className = 'form-check mb-3';
  wrap.innerHTML = '<input id="signup-agreement" class="form-check-input" type="checkbox" name="agreement" required><label class="form-check-label" for="signup-agreement">I agree to the <a href="#/terms">Terms and Conditions</a> and <a href="#/privacy">Privacy Policy</a></label>';
  const error = form.querySelector('[data-form-error]');
  form.insertBefore(wrap, error || form.lastElementChild);
 }
}

export function installAuthFormEnhancements(document) {
 const apply = () => {
  const route = location.hash.split('?')[0].slice(1) || '/';
  if (['/signin','/signup'].includes(route)) enhanceAuthDocument(document, route);
 };
 const Observer = document.defaultView?.MutationObserver || globalThis.MutationObserver;
 if (Observer) new Observer(apply).observe(document.body, {childList:true, subtree:true});
 apply();
}
