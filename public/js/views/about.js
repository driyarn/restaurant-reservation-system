export function aboutView() {
  return `<main id="main" class="about-page">
    <section class="about-hero" aria-labelledby="about-title">
      <img class="about-hero-photo" src="/assets/90db1.png" alt="" fetchpriority="high">
      <h1 id="about-title">About Us</h1>
    </section>
    <section class="about-introduction" aria-labelledby="about-who">
      <h2 id="about-who">Who we are</h2>
      <img class="about-intro-rule" src="/assets/de63c.svg" alt="">
      <p class="about-script">Everything you want to know</p>
    </section>
    <section class="about-experiences" aria-label="The Krusty Krab experience">
      <article class="about-experience">
        <div class="about-experience-photo about-atmosphere"><img src="/assets/16779.png" alt="An elegantly set dining room with warm lighting" loading="lazy"></div>
        <h3>THE ATMOSPHERE</h3>
        <p>Immersing guests in refined elegance through bespoke lighting, expertly crafted tablescapes, and stunning floral design tailored for every event.</p>
      </article>
      <article class="about-experience">
        <div class="about-experience-photo"><img src="/assets/63775.png" alt="An artfully plated fine dining dish" loading="lazy"></div>
        <h3>THE FOOD</h3>
        <p>Presenting gastronomic excellence at the hands of master chefs, featuring hand-selected seasonal ingredients served as exquisite plated creations.</p>
      </article>
      <article class="about-experience">
        <div class="about-experience-photo"><img src="/assets/ed83f.png" alt="A crafted cocktail served at the bar" loading="lazy"></div>
        <h3>THE BEVERAGE</h3>
        <p>Elevating the bar experience with artisanal cocktails, unique flavor profiles, and a meticulously curated collection of fine wines and spirits.</p>
      </article>
    </section>
    <section class="about-story" aria-labelledby="about-story-title">
      <div class="about-story-copy">
        <h2 id="about-story-title">Our Story</h2>
        <div class="about-story-subtitle"><img src="/assets/01ab8.svg" alt=""><p class="about-script">We aim to inspire</p></div>
        <p>Krusty Krab is an immersive celebration of modern luxury, world-class gastronomy, and curated hospitality. Designed as a haven for discerning palates and exclusive affairs, our venue blends architectural sophistication with an extraordinary culinary journey.</p>
        <p>Led by John Daniel the Owner, our menu redefines fine dining through innovative techniques, exquisite plating, and uncompromised flavor. Every dish tells a story, served in an environment crafted to elevate the senses.</p>
        <p>We believe that great food deserves an equally exceptional stage. From custom-tailored private event suites to full venue buyouts, we specialize in transforming gatherings into timeless memories. At Krusty Krab, you are not simply booking a table or an event space, you are reserving an experience crafted to perfection.</p>
      </div>
      <div class="about-story-photo"><img src="/assets/fec53.png" alt="The restaurant's warm and inviting interior" loading="lazy"></div>
    </section>
    <section class="about-moments" aria-labelledby="about-moments-title">
      <div class="about-moments-photo"><img src="/assets/097ad.png" alt="Sliced steak with fresh salad and golden fries" loading="lazy"></div>
      <div class="about-moments-copy">
        <h2 id="about-moments-title">WE MAKE EVERY MOMENT SPECIAL</h2>
        <blockquote>“Cooking is an art, but all art is knowing what to discard.”</blockquote>
        <p class="about-signature">Krusty Krab</p>
      </div>
    </section>
  </main>
  <footer class="about-footer">
    <div class="about-footer-columns">
      <div>
        <h2>About the project</h2>
        <p>This restaurant reservation, event registration, and ticketing prototype was developed for educational and project purposes. All restaurant names, event details, prices, and other information are fictional and were created by the developers.</p>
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
          Brgy. Yakal, Tagaytay City, Cavite<br>
          <a href="mailto:krustykrab@gmail.com">krustykrab@gmail.com</a><br>
          <a href="tel:09670709069">0967-070-9069</a>
        </address>
      </div>
    </div>
    <p class="about-copyright">
      <img src="/assets/155c5.png" alt="Krusty Krab" loading="lazy">
      <small>© 2026 Krusty Krab. All rights reserved.</small>
    </p>
  </footer>`;
}
