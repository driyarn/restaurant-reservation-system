const short = (label, value, max = 100) => ({ label, value, max });
const long = (label, value) => ({ label, value, max: 1200, multiline: true });

export const textGroups = {
  'Restaurant details': {
    restaurantName: short('Restaurant name', 'Krusty Krab', 70),
    location: short('Location', 'Brgy. Yakal, Tagaytay City, Cavite', 200),
    contactEmail: { ...short('Contact email', 'krustykrab@gmail.com', 254), type: 'email' },
    telephone: { ...short('Telephone', '0967-070-9069', 30), type: 'tel' },
    openingHours: short('Opening hours', '12 pm to 12 am')
  },
  Homepage: {
    homeKicker: short('Tagline', 'TASTE. HOST. INDULGE.'),
    homeHeadline: short('Headline', 'Exclusivity,', 65),
    homeHeadlineAccent: short('Headline accent', 'Elegantly Served.', 65),
    homeIntro: long('Introduction', 'Where the highest standard of culinary excellence converges with unforgettable, bespoke celebrations designed for life’s finest moments.')
  },
  'About Us': {
    aboutIntro: short('Introduction', 'Everything you want to know'),
    aboutAtmosphere: long('Atmosphere', 'Immersing guests in refined elegance through bespoke lighting, expertly crafted tablescapes, and stunning floral design tailored for every event.'),
    aboutFood: long('Food', 'Presenting gastronomic excellence at the hands of master chefs, featuring hand-selected seasonal ingredients served as exquisite plated creations.'),
    aboutBeverage: long('Beverage', 'Elevating the bar experience with artisanal cocktails, unique flavor profiles, and a meticulously curated collection of fine wines and spirits.'),
    aboutStoryTagline: short('Story tagline', 'We aim to inspire'),
    aboutStoryIntro: long('Story introduction', '{restaurantName} is an immersive celebration of modern luxury, world-class gastronomy, and curated hospitality. Designed as a haven for discerning palates and exclusive affairs, our venue blends architectural sophistication with an extraordinary culinary journey.'),
    aboutStoryMenu: long('Story menu', 'Led by John Daniel the Owner, our menu redefines fine dining through innovative techniques, exquisite plating, and uncompromised flavor. Every dish tells a story, served in an environment crafted to elevate the senses.'),
    aboutStoryEvents: long('Story events', 'We believe that great food deserves an equally exceptional stage. From custom-tailored private event suites to full venue buyouts, we specialize in transforming gatherings into timeless memories. At {restaurantName}, you are not simply booking a table or an event space, you are reserving an experience crafted to perfection.'),
    aboutMoments: short('Closing headline', 'WE MAKE EVERY MOMENT SPECIAL'),
    aboutQuote: long('Closing quote', '“Cooking is an art, but all art is knowing what to discard.”')
  },
  Contact: {
    contactIntro: long('Introduction', 'Whether you are planning an intimate dinner, a milestone, celebration, or an exclusive private gathering our team is here to assist you. Contact us to discuss menu customization, event availability or special requests.')
  },
  'Packages and events': {
    packagesIntro: short('Package introduction', 'Curated experiences designed for every occasion', 200),
    packagesHelpTitle: short('Assistance headline', 'Need something bespoke?'),
    packagesHelp: short('Assistance description', 'Find a dining experience for your occasion, guest count, and budget.', 200),
    eventsIntro: short('Event introduction', 'Exclusive dining experiences you can book', 200),
    eventsComingSoon: short('Coming soon copy', 'More events coming soon')
  },
  'Customer dashboard': {
    dashboardHeadline: short('Welcome headline', 'A seat for your finest moments'),
    dashboardIntro: short('Welcome introduction', 'Thoughtful dining and memorable celebrations, made yours.', 200),
    dashboardPackagesTitle: short('Packages headline', 'Explore our packages'),
    dashboardPackages: short('Packages description', 'Curated dining experiences for every occasion.', 200)
  }
};

export const textSlots = Object.assign({}, ...Object.values(textGroups));

const image = (label, group, filename) => ({ label, group, value: '/assets/' + filename });
export const imageSlots = {
  seasonTasting: image('Season Tasting', 'Packages', '67e6e.png'),
  chefsTable: image('Chef’s Table', 'Packages', 'cd6c7.png'),
  privateCelebration: image('Private Celebration', 'Packages', '28b34.png'),
  brandLogo: image('Restaurant logo', 'Restaurant details', '155c5.png'),
  homeHero: image('Hero photo', 'Homepage and Contact', '1732c.png'),
  aboutHero: image('Hero photo', 'About Us', '90db1.png'),
  aboutAtmosphere: image('Atmosphere photo', 'About Us', '16779.png'),
  aboutFood: image('Food photo', 'About Us', '63775.png'),
  aboutBeverage: image('Beverage photo', 'About Us', 'ed83f.png'),
  aboutStory: image('Story photo', 'About Us', 'fec53.png'),
  aboutMoments: image('Closing photo', 'About Us', '097ad.png'),
  eventsComingSoon: image('Coming soon photo', 'Events', 'a41d2.png'),
  dashboardHero: image('Hero photo', 'Customer dashboard', '5536f.png')
};

export const contentDefaults = {
  text: Object.fromEntries(Object.entries(textSlots).map(([key, slot]) => [key, slot.value])),
  images: Object.fromEntries(Object.entries(imageSlots).map(([key, slot]) => [key, slot.value]))
};
