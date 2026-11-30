/*
  Home page section images.

  To use a real photograph, put it in  public/images/home/  with the name below
  (for example hero.jpg) and redeploy. Until that file exists, the matching
  illustration (hero.svg) is shown instead.

  Update the "photoAlt" text so that it describes your photograph.
*/
const IMAGES = {
  hero: {
    alt: "Illustration of members saving together",
    photoAlt: "People saving together",
  },
  about: {
    alt: "Illustration of a cooperative community",
    photoAlt: "A community working together",
  },
  services: {
    alt: "Illustration of a member account on a phone",
    photoAlt: "Using cooperative services",
  },
  "how-it-works": {
    alt: "Illustration of members moving up four steps",
    photoAlt: "Taking the steps to join",
  },
  why: {
    alt: "Illustration of a shield with a tick",
    photoAlt: "Trust and responsibility",
  },
  values: {
    alt: "Illustration of a tree growing from savings",
    photoAlt: "Shared values and growth",
  },
  join: {
    alt: "Illustration of a new member being welcomed",
    photoAlt: "Welcoming a new member",
  },
};

function SectionImage({ name, priority = false, className = "" }) {
  const image = IMAGES[name];

  // No photograph with this name (yet): show the illustration.
  const showIllustration = (event) => {
    const img = event.currentTarget;
    if (img.dataset.fallback) return;
    img.dataset.fallback = "true";
    img.alt = image.alt;
    img.src = `/images/home/${name}.svg`;
  };

  return (
    <figure className={`section-photo ${className}`} data-reveal="zoom">
      <img
        src={`/images/home/${name}.jpg`}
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

export default SectionImage;
