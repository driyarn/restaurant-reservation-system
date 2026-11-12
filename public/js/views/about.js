import {contentText,contentImage,contactTelephone} from '../core.js';

export function aboutView() {
  return `<main id="main" class="about-page">
    <section class="about-hero" aria-labelledby="about-title">
      <img class="about-hero-photo" src="${contentImage('aboutHero')}" alt="" fetchpriority="high">
      <h1 id="about-title">About Us</h1>
    </section>
    <section class="about-introduction" aria-labelledby="about-who">
      <h2 id="about-who">Who we are</h2>
      <img class="about-intro-rule" src="/assets/de63c.svg" alt="">
      <p class="about-script">${contentText('aboutIntro')}</p>
    </section>
    <section class="about-experiences" aria-label="The ${contentText('restaurantName')} experience">
      <article class="about-experience">
        <div class="about-experience-photo about-atmosphere"><img src="${contentImage('aboutAtmosphere')}" alt="An elegantly set dining room with warm lighting" loading="lazy"></div>
        <h3>THE ATMOSPHERE</h3>
        <p>${contentText('aboutAtmosphere')}</p>
      </article>
      <article class="about-experience">
        <div class="about-experience-photo"><img src="${contentImage('aboutFood')}" alt="An artfully plated fine dining dish" loading="lazy"></div>
        <h3>THE FOOD</h3>
        <p>${contentText('aboutFood')}</p>
      </article>
      <article class="about-experience">
        <div class="about-experience-photo"><img src="${contentImage('aboutBeverage')}" alt="A crafted cocktail served at the bar" loading="lazy"></div>
        <h3>THE BEVERAGE</h3>
        <p>${contentText('aboutBeverage')}</p>
      </article>
    </section>
    <section class="about-story" aria-labelledby="about-story-title">
      <div class="about-story-copy">
        <h2 id="about-story-title">Our Story</h2>
        <div class="about-story-subtitle"><img src="/assets/01ab8.svg" alt=""><p class="about-script">${contentText('aboutStoryTagline')}</p></div>
        <p>${contentText('aboutStoryIntro')}</p>
        <p>${contentText('aboutStoryMenu')}</p>
        <p>${contentText('aboutStoryEvents')}</p>
      </div>
      <div class="about-story-photo"><img src="${contentImage('aboutStory')}" alt="The restaurant's warm and inviting interior" loading="lazy"></div>
    </section>
    <section class="about-moments" aria-labelledby="about-moments-title">
      <div class="about-moments-photo"><img src="${contentImage('aboutMoments')}" alt="Sliced steak with fresh salad and golden fries" loading="lazy"></div>
      <div class="about-moments-copy">
        <h2 id="about-moments-title">${contentText('aboutMoments')}</h2>
        <blockquote>${contentText('aboutQuote')}</blockquote>
        <p class="about-signature">${contentText('restaurantName')}</p>
      </div>
    </section>
  </main>
  <footer class="about-footer">
    <div class="about-footer-columns">
      <div>
        <h2>About the project</h2>
        <p>This restaurant reservation, event registration, and ticketing system was developed for educational and project purposes. All restaurant names, event details, prices, and other information are fictional and were created by the developers.</p>
      </div>
      <nav aria-label="Footer navigation">
        <h2>Navigation</h2>
        <ul>
          <li><a href="#/">Home</a></li>
          <li><a href="#/packages">Packages</a></li>
          <li><a href="#/about" aria-current="page">About Us</a></li>
          <li><a href="#/contact">Contact Us</a></li>
        </ul>
      </nav>
      <div>
        <h2>Contact</h2>
        <address>
          ${contentText('location')}<br>
          <a href="mailto:${contentText('contactEmail')}">${contentText('contactEmail')}</a><br>
          <a href="tel:${contactTelephone()}">${contentText('telephone')}</a>
        </address>
      </div>
    </div>
    <p class="about-copyright">
      <img src="${contentImage('brandLogo')}" alt="${contentText('restaurantName')}" loading="lazy">
      <small>© 2026 ${contentText('restaurantName')}. All rights reserved.</small>
    </p>
  </footer>`;
}
