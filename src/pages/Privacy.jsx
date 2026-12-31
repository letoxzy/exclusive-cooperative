import LegalPage from "./LegalPage";

// DRAFT: have a Nigerian lawyer review before publishing. Items in [BRACKETS]
// are placeholders the cooperative must fill in.
const sections = [
  {
    h: "Who we are",
    p: [
      "Exclusive (Oshodi/Isolo) Cooperative Multipurpose Society Limited (“the Cooperative”, “we”) operates this website and the Exclusive Cooperative mobile app. We are the data controller for the personal data described here.",
      "Contact: exclusivecooperative@gmail.com, Oshodi/Isolo, Lagos. Registration number: LSCS 20635.",
    ],
  },
  {
    h: "Information we collect",
    p: ["When you register and use our services we collect:"],
    ul: [
      "Account details: name, email address, phone number, and your password and 6-digit PINs (the app PIN and the withdrawal PIN). Passwords and PINs are stored hashed, never in readable form.",
      "Profile picture: the picture you choose from our ready-made pictures or upload yourself. It is shown in the app, including on your lock screen.",
      "Membership details: date of birth, gender, address, state and LGA, occupation, next of kin, passport photograph and signature. If you start the membership form and stop, we save your progress as a draft so you can continue later. If your application is not accepted, we keep the application and the reason given to you.",
      "Identity verification (KYC): BVN/NIN-related details and a selfie or liveness check, processed by our verification partner Dojah.",
      "Financial information: savings, top-ups, withdrawals, loan applications, repayments and dividends. Card payments, including the membership fee when it applies, are processed by Paystack; we do not store your card number.",
      "Device and usage information: a device identifier and device name, the app version and phone type (Android or iOS), your push notification token, and security logs such as sign-in times.",
      "Referral information: if you register with a friend’s referral code, we record which member invited you, so the reward can be given once you are approved. A member who invited you can see how many friends joined and were approved, but not your name or details.",
      "Chat messages and photos: what you send to the cooperative office through the chat, and the replies, are stored with your account so the office can help you and keep a record.",
      "Savings goals: the goal names, target amounts and dates you choose to set.",
      "Your choices: your preferred language, light or dark appearance and notification settings, saved on your account so the website and the app match.",
    ],
  },
  {
    h: "How we use it",
    p: [
      "To create and manage your membership and account; verify your identity; process savings, loans, repayments and dividends; send payment, loan and security notifications; prevent fraud; keep the records the law requires; and respond to your requests.",
      "We do not sell your personal data and do not use it for third-party advertising.",
    ],
  },
  {
    h: "Who we share it with",
    ul: [
      "Paystack, to process payments.",
      "GitHub, which hosts the Android app file for download. Visiting the download page does not send us your personal data; we only read GitHub’s public total of how many times the file was downloaded.",
      "Dojah, to verify your identity.",
      "Google Firebase, to deliver push notifications.",
      "EmailJS, which sends our emails, such as sign-in verification codes, password resets and security alerts. It receives your email address, your name and the code or message being sent.",
      "Our hosting and database providers, who process data on our behalf.",
      "Regulators, law enforcement or the courts where the law requires it.",
    ],
    p: ["These providers may only use your data to provide their service to us."],
  },
  {
    h: "Camera, microphone and photos",
    p: [
      "The camera (and, where the verification provider requires it, the microphone) is used only during the identity-verification step. Photos are only read when you choose a picture to upload, such as a profile picture. We do not access your contacts or location.",
    ],
  },
  {
    h: "Fingerprint and face unlock",
    p: [
      "If you turn on fingerprint or face unlock, the check is done by your phone. We never receive, see or store your fingerprint or face data. We only record whether you switched the option on. You can always unlock with your PIN instead.",
    ],
  },
  {
    h: "How long we keep it",
    p: [
      "We keep your personal data while your membership is active. If you close your account or your membership ends, we will delete or anonymise personal profile information that we no longer need. However, we may retain financial and accounting records, including savings, loans, repayments and payment references, for at least six (6) years where required for tax, accounting and legal compliance. Verification and identity records will be retained only for the period required by applicable laws and regulatory obligations. These retained records will be securely stored and used only for legitimate legal, regulatory and record-keeping purposes.",
    ],
  },
  {
    h: "Your rights",
    p: [
      "Under the Nigeria Data Protection Act 2023 you may ask to access, correct or delete your data, object to processing, or withdraw consent. To delete your account use Profile → Delete account in the app, or the page at /delete-account on this website. You may also complain to the Nigeria Data Protection Commission.",
    ],
  },
  {
    h: "Security",
    p: [
      "Data is sent over encrypted connections and passwords are stored hashed. No system is perfectly secure; tell us immediately if you suspect unauthorised access to your account.",
    ],
  },
  {
    h: "Children",
    p: ["Our services are for adults aged 18 and over. We do not knowingly collect data from children."],
  },
  {
    h: "Changes",
    p: ["We may update this policy. The date below shows the latest version. Last updated: Monday, December 28, 2026."],
  },
];

export default function Privacy({ embedded = false }) {
  return (
    <LegalPage
      title="Privacy Policy"
      intro="How Exclusive Cooperative collects, uses and protects your personal data"
      sections={sections}
      embedded={embedded}
    />
  );
}
