import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { aboutView } from '../public/js/views/about.js';
import { infoView } from '../public/js/views/public.js';

test('the public About route renders the complete design page',()=>{
  const dom=new JSDOM(infoView('/about'));
  try{
    assert.equal(dom.window.document.querySelectorAll('.about-experiences article').length,3);
    assert.ok(dom.window.document.querySelector('.about-story'));
    assert.match(dom.window.document.querySelector('.about-moments').textContent,/WE MAKE EVERY MOMENT SPECIAL/);
    const footer=dom.window.document.querySelector('main + footer');
    assert.ok(footer, 'The About page ends with a footer after its main content');
    assert.match(footer.textContent,/reservation, event registration, and ticketing prototype/i);
    assert.match(footer.textContent,/educational and project purposes/i);
    assert.match(footer.textContent,/restaurant names, event details, prices, and other information are fictional/i);
    assert.match(footer.textContent,/© 2026 Krusty Krab\. All rights reserved\./);
  }finally{dom.window.close();}
});

test('About visitors can read the complete experience, story, and closing message', () => {
  const document = new JSDOM(aboutView()).window.document;
  assert.deepEqual([...document.querySelectorAll('h2, h3')].map(node => node.textContent.trim()), [
    'Who we are', 'THE ATMOSPHERE', 'THE FOOD', 'THE BEVERAGE', 'Our Story', 'WE MAKE EVERY MOMENT SPECIAL'
  ]);
  for (const text of [
    'Everything you want to know', 'We aim to inspire',
    'Immersing guests in refined elegance', 'Presenting gastronomic excellence',
    'Elevating the bar experience', 'Led by John Daniel the Owner',
    'you are reserving an experience crafted to perfection',
    'Cooking is an art, but all art is knowing what to discard.', 'Krusty Krab'
  ]) assert.ok(document.body.textContent.includes(text), `Missing About content: ${text}`);
  assert.equal(document.querySelectorAll('h1').length, 1);
  assert.equal(document.querySelector('main')?.id, 'main');
});

test('About uses local design photography and decorative rules with accessible image text', async () => {
  const document = new JSDOM(aboutView()).window.document;
  const images = [...document.querySelectorAll('img')];
  for (const filename of ['16779.png', '63775.png', 'ed83f.png', 'fec53.png', '097ad.png', 'de63c.svg', '01ab8.svg']) {
    assert.ok(images.some(image => image.getAttribute('src') === `/assets/${filename}`), `Missing design asset ${filename}`);
    assert.ok((await readFile(new URL(`../public/assets/${filename}`, import.meta.url))).length > 0);
  }
  assert.ok(images.every(image => image.hasAttribute('alt')));
  assert.equal(document.querySelectorAll('[src^="https://www.figma.com"]').length, 0);
});
