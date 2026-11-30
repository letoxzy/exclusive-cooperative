import "../styles/page-images.css";

/*
  Pictures for the menu pages (About, Savings, Loans and so on).

  To use a real photograph, put it in  public/images/pages/  with the name below
  (for example about-hero.jpg) and redeploy. Until that file exists, the
  matching illustration (about-hero.svg) is shown instead.

  Update the "photoAlt" text so that it describes your photograph.
*/
const IMAGES = {
  "about-hero": {
    alt: "Illustration of members meeting around a table",
    photoAlt: "People meeting together",
  },
  "about-mission": {
    alt: "Illustration of an arrow in the centre of a target",
    photoAlt: "Working towards a goal",
  },
  "about-who": {
    alt: "Illustration of people outside a small shop",
    photoAlt: "Working people and business owners",
  },
  "about-values": {
    alt: "Illustration of members around a shared heart",
    photoAlt: "People standing together",
  },
  "savings-hero": {
    alt: "Illustration of coins going into a piggy bank",
    photoAlt: "Saving money",
  },
  "savings-minimum": {
    alt: "Illustration of savings split between a locked jar and a second jar",
    photoAlt: "Putting a contribution aside",
  },
  "savings-frequency": {
    alt: "Illustration of a calendar with saving days ticked",
    photoAlt: "Planning regular savings",
  },
  "savings-voluntary": {
    alt: "Illustration of a plant growing from a savings jar",
    photoAlt: "Growing extra savings",
  },
  "loans-hero": {
    alt: "Illustration of two people shaking hands over a loan",
    photoAlt: "Two people reaching an agreement",
  },
  "loan-emergency": {
    alt: "Illustration of a medical bag",
    photoAlt: "Help with an urgent need",
  },
  "loan-business": {
    alt: "Illustration of a trader at a market stall",
    photoAlt: "A small business at work",
  },
  "loan-personal": {
    alt: "Illustration of a person beside a house",
    photoAlt: "Planning a personal goal",
  },
  "loans-eligibility": {
    alt: "Illustration of a completed checklist",
    photoAlt: "Checking requirements",
  },
  "contact-hero": {
    alt: "Illustration of an envelope and a phone",
    photoAlt: "Getting in touch",
  },
  "contact-location": {
    alt: "Illustration of a location pin on a map",
    photoAlt: "Our local area",
  },
  "gallery-hero": {
    alt: "Illustration of a stack of photographs",
    photoAlt: "Photographs of activities",
  },
  "membership-hero": {
    alt: "Illustration of a person filling in an application form",
    photoAlt: "Completing an application",
  },
  "withdrawals-hero": {
    alt: "Illustration of a wallet with money",
    photoAlt: "Managing money",
  },
};

// priority: the picture at the top of a page, loaded and shown straight away.
function PageImage({ name, priority = false, className = "" }) {
  const image = IMAGES[name];

  // No photograph with this name (yet): show the illustration.
  const showIllustration = (event) => {
    const img = event.currentTarget;
    if (img.dataset.fallback) return;
    img.dataset.fallback = "true";
    img.alt = image.alt;
    img.src = `/images/pages/${name}.svg`;
  };

  return (
    <figure
      className={`page-photo ${priority ? "page-photo-top" : ""} ${className}`}
      data-reveal={priority ? undefined : "zoom"}
    >
      <img
        // A fresh element per picture, so one fallback never carries over.
        key={name}
        src={`/images/pages/${name}.jpg`}
        alt={image.photoAlt}
        width="1200"
        height="900"
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        onError={showIllustration}
      />
    </figure>
  );
}

export default PageImage;
