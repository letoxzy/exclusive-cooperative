import express from "express";
import { requireService } from "../middleware/requireService.js";
import multer from "multer";
import Membership from "../models/Membership.js";
import User from "../models/User.js";
import Notification from "../models/Notification.js";
import MembershipDraft from "../models/MembershipDraft.js";
import MembershipFeePayment from "../models/MembershipFeePayment.js";
import { getMembershipFeeSettings, syncMembershipFee } from "../utils/membershipFee.js";
import { applicantView, isFeeExempt, isReapplyOpen } from "../utils/membershipReview.js";
import { protect } from "../middleware/authMiddleware.js";
import { memberOnly } from "../middleware/membershipMiddleware.js";
import { uploadBufferToCloudinary } from "../utils/cloudinaryUpload.js";

const router = express.Router();

// Files are held in memory just long enough to stream to Cloudinary —
// never written to disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 2, fields: 80, fieldSize: 20 * 1024 },
  fileFilter: (req, file, cb) => {
    if (String(file.mimetype || "").startsWith("image/")) return cb(null, true);
    const err = new Error("Please upload an image file.");
    err.status = 400;
    cb(err);
  },
});

const imageFields = upload.fields([
  { name: "passportPhoto", maxCount: 1 },
  { name: "signature", maxCount: 1 },
]);

const uploadImages = (req, res, next) =>
  imageFields(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ message: "Each image must be 10MB or smaller." });
    }
    return res.status(err.status || 400).json({ message: err.message });
  });

// Everything an applicant may fill in. Anything else sent by a client (status,
// user, fee fields, image links...) is ignored.
const APPLICATION_FIELDS = [
  "fullName", "gender", "phone", "email", "employmentStatus", "employmentOther",
  "lga", "dob", "maritalStatus", "whatsapp", "occupation", "stateOfOrigin", "address",
  "frequency", "voluntarySavings", "referralSource", "proposedAmount", "startDate",
  "membershipCategory", "membershipType",
  "kinName", "kinPhone", "kinAddress", "kinRelationship", "kinAltPhone", "kinEmail",
  "beneficiaryName", "beneficiaryPhone", "beneficiaryAddress", "beneficiaryRelationship",
  "declarationName", "declarationDate", "declarationPhone",
];

async function uploadMembershipImages(files) {
  const send = (file) =>
    file
      ? uploadBufferToCloudinary(file.buffer, { folder: "exclusive-cooperative/membership" })
      : Promise.resolve(null);
  const [passport, signature] = await Promise.all([
    send(files?.passportPhoto?.[0]),
    send(files?.signature?.[0]),
  ]);
  return { passportPhotoUrl: passport?.secure_url, signatureUrl: signature?.secure_url };
}

const clampStep = (value) => {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) ? Math.min(5, Math.max(1, n)) : null;
};

// A rejected applicant who may reapply starts from what they sent before. The
// declaration must be agreed to again.
function draftFromApplication(application) {
  const data = {};
  for (const field of APPLICATION_FIELDS) {
    const value = application[field];
    if (value !== undefined && value !== null) data[field] = String(value);
  }
  return {
    data,
    step: 1,
    maxStep: 5,
    passportPhotoUrl: application.passportPhotoUrl || "",
    signatureUrl: application.signatureUrl || "",
  };
}

const draftPayload = (draft) =>
  draft
    ? {
        data: draft.data || {},
        step: draft.step || 1,
        maxStep: Math.max(draft.maxStep || 1, draft.step || 1),
        passportPhotoUrl: draft.passportPhotoUrl || "",
        signatureUrl: draft.signatureUrl || "",
        updatedAt: draft.updatedAt,
      }
    : null;

// GET /api/membership/draft  -> { draft: {...} | null }
router.get("/draft", protect, memberOnly, async (req, res) => {
  try {
    let draft = await MembershipDraft.findOne({ user: req.user._id }).lean();
    if (!draft) {
      const application = await Membership.findOne({ user: req.user._id }).lean();
      if (isReapplyOpen(application)) draft = draftFromApplication(application);
    }
    res.json({ draft: draftPayload(draft) });
  } catch (err) {
    console.error("Load membership draft error:", err);
    res.status(500).json({ message: "Could not load your saved application." });
  }
});

// PUT /api/membership/draft   (JSON, or multipart when an image is included)
// Saves whatever has been filled in so far. Nothing is required, and only the
// fields that are sent are changed.
router.put("/draft", protect, memberOnly, uploadImages, async (req, res) => {
  try {
    const sent = await Membership.findOne({ user: req.user._id }).lean();
    if (sent && !isReapplyOpen(sent)) {
      return res.status(409).json({
        code: "ALREADY_SUBMITTED",
        message: "Your membership application has already been submitted.",
      });
    }

    const body = req.body || {};
    const set = {};

    for (const field of APPLICATION_FIELDS) {
      const value = body[field];
      if (typeof value === "string" || typeof value === "number") {
        set[`data.${field}`] = String(value).slice(0, 1000);
      }
    }
    if (body.agreed !== undefined) {
      set["data.agreed"] = body.agreed === true || body.agreed === "true";
    }

    const step = clampStep(body.step);
    if (step) set.step = step;
    const maxStep = clampStep(body.maxStep);

    const images = await uploadMembershipImages(req.files);
    if (images.passportPhotoUrl) set.passportPhotoUrl = images.passportPhotoUrl;
    if (images.signatureUrl) set.signatureUrl = images.signatureUrl;

    const update = {};
    if (Object.keys(set).length) update.$set = set;
    if (maxStep) update.$max = { maxStep };
    if (!update.$set && !update.$max) update.$set = { updatedAt: new Date() };

    // First save of a correction: store everything sent before, so that
    // saving one corrected answer does not lose the others.
    if (sent) {
      try {
        await MembershipDraft.updateOne(
          { user: req.user._id },
          { $setOnInsert: draftFromApplication(sent) },
          { upsert: true, setDefaultsOnInsert: false }
        );
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }

    const save = () =>
      MembershipDraft.findOneAndUpdate({ user: req.user._id }, update, {
        new: true,
        upsert: true,
        // A default for the whole "data" object would clash with setting
        // "data.<field>" on the first save. Missing values are filled in below.
        setDefaultsOnInsert: false,
      }).lean();

    let draft;
    try {
      draft = await save();
    } catch (err) {
      if (err?.code !== 11000) throw err; // two first saves at once
      draft = await save();
    }

    res.json({ draft: draftPayload(draft) });
  } catch (err) {
    console.error("Save membership draft error:", err);
    res.status(500).json({ message: "Could not save your draft. Please try again." });
  }
});

// GET /api/membership/fee
// Whether this applicant has to pay before submitting, and whether they have.
router.get("/fee", protect, memberOnly, async (req, res) => {
  try {
    const [settings, application] = await Promise.all([
      getMembershipFeeSettings(),
      Membership.findOne({ user: req.user._id }).lean(),
    ]);
    // Closed: an application is on file and cannot be sent again right now.
    const closed = Boolean(application) && !isReapplyOpen(application);
    const exempt = isFeeExempt(application);
    const payment = closed ? null : await syncMembershipFee(req.user._id);

    res.set("Cache-Control", "no-store");
    res.json({
      enabled: settings.enabled,
      amount: settings.enabled ? settings.amount : 0,
      exempt,
      paid: Boolean(payment),
      required: settings.enabled && !payment && !closed && !exempt,
      payment: payment
        ? { amount: payment.amountPaid, reference: payment.reference, paidAt: payment.paidAt }
        : null,
    });
  } catch (err) {
    console.error("Membership fee status error:", err);
    res.status(500).json({ message: "Could not check the membership fee." });
  }
});

// GET /api/membership/me
router.get("/me", protect, memberOnly, async (req, res) => {
  const application = await Membership.findOne({ user: req.user._id });
  res.json(applicantView(application));
});

// PATCH /api/membership/me
// Members can update their existing membership details from their profile.
// Sensitive application-only fields (savings setup, membership type,
// declaration, uploaded documents) remain unchanged here.
const MEMBER_EDITABLE_FIELDS = [
  "fullName",
  "gender",
  "phone",
  "email",
  "employmentStatus",
  "employmentOther",
  "lga",
  "dob",
  "maritalStatus",
  "whatsapp",
  "occupation",
  "stateOfOrigin",
  "address",
  "kinName",
  "kinPhone",
  "kinAddress",
  "kinRelationship",
  "kinAltPhone",
  "kinEmail",
  "beneficiaryName",
  "beneficiaryPhone",
  "beneficiaryAddress",
  "beneficiaryRelationship",
];

router.patch("/me", protect, memberOnly, async (req, res) => {
  try {
    const application = await Membership.findOne({ user: req.user._id });

    if (!application) {
      return res.status(404).json({
        message: "No membership application was found for this account.",
      });
    }

    const updates = {};
    for (const field of MEMBER_EDITABLE_FIELDS) {
      if (req.body[field] !== undefined) {
        const value = typeof req.body[field] === "string" ? req.body[field].trim() : req.body[field];
        updates[field] = value;
      }
    }

    if (updates.fullName !== undefined && !updates.fullName) {
      return res.status(400).json({ message: "Full name cannot be empty." });
    }

    if (updates.email !== undefined) {
      updates.email = updates.email.toLowerCase();
      if (!updates.email) {
        return res.status(400).json({ message: "Email cannot be empty." });
      }

      const existingUser = await User.findOne({
        email: updates.email,
        _id: { $ne: req.user._id },
      });

      if (existingUser) {
        return res.status(409).json({ message: "That email address is already in use." });
      }
    }

    Object.assign(application, updates);
    await application.save();

    const userUpdates = {};
    if (updates.fullName !== undefined) userUpdates.fullName = updates.fullName;
    if (updates.email !== undefined) userUpdates.email = updates.email;

    if (Object.keys(userUpdates).length) {
      Object.assign(req.user, userUpdates);
      await req.user.save();
    }

    res.json(applicantView(application));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/membership  (multipart/form-data)
router.post(
  "/",
  protect,
  memberOnly,
  requireService("membership_applications"),
  uploadImages,
  async (req, res) => {
    try {
      const existing = await Membership.findOne({ user: req.user._id });
      const resubmitting = isReapplyOpen(existing);
      if (existing && !resubmitting) {
        return res.status(400).json({
          message: "You already have a membership application on file.",
        });
      }

      const allowedFrequencies = ["Daily", "Weekly", "Monthly"];
      const frequency = String(req.body.frequency || "").trim();
      const proposedAmount = Number(req.body.proposedAmount);

      if (!allowedFrequencies.includes(frequency)) {
        return res.status(400).json({ message: "Select a valid contribution frequency." });
      }

      if (!Number.isFinite(proposedAmount) || proposedAmount < 10000) {
        return res.status(400).json({
          message: "The minimum regular contribution is ₦10,000.",
        });
      }

      // While the office has the fee switched on, nothing is accepted until
      // Paystack has confirmed this account's payment.
      const feeSettings = await getMembershipFeeSettings();
      const feePayment = await syncMembershipFee(req.user._id);

      if (feeSettings.enabled && !feePayment && !isFeeExempt(existing)) {
        return res.status(402).json({
          code: "MEMBERSHIP_FEE_REQUIRED",
          amount: feeSettings.amount,
          message: `Please pay the membership fee of ₦${feeSettings.amount.toLocaleString()} before submitting your application. If you do not see a payment button, update the app or use the website.`,
        });
      }

      const fields = {};
      for (const field of APPLICATION_FIELDS) {
        const value = req.body[field];
        if (typeof value === "string" && value !== "") fields[field] = value;
      }

      // Images picked just now win; otherwise use the ones saved in the draft.
      const [images, draft] = await Promise.all([
        uploadMembershipImages(req.files),
        MembershipDraft.findOne({ user: req.user._id }).lean(),
      ]);

      const record = {
        ...fields,
        passportPhotoUrl:
          images.passportPhotoUrl || draft?.passportPhotoUrl || existing?.passportPhotoUrl || undefined,
        signatureUrl:
          images.signatureUrl || draft?.signatureUrl || existing?.signatureUrl || undefined,
        feeStatus: feePayment ? "paid" : "not-required",
        feeAmount: feePayment ? feePayment.amountPaid : 0,
        feeReference: feePayment?.reference || "",
      };

      let application;
      if (resubmitting) {
        // An answer the applicant has emptied must not keep its old value.
        const cleared = {};
        for (const field of APPLICATION_FIELDS) {
          if (req.body[field] === "" && field !== "membershipType") cleared[field] = 1;
        }
        // The same record goes back for review (one application per person).
        // Matching on "rejected and allowed" means a double tap, or an admin
        // changing it at the same moment, changes nothing.
        application = await Membership.findOneAndUpdate(
          { _id: existing._id, status: "rejected", reapplyAllowed: true },
          {
            $set: { ...record, status: "pending", resubmittedAt: new Date() },
            $unset: {
              ...cleared,
              rejectionReason: 1, reapplyAllowed: 1, reapplyAfter: 1,
              rejectedAt: 1, rejectedBy: 1,
            },
          },
          { new: true, runValidators: true }
        );
        if (!application) {
          return res.status(409).json({
            message: "This application has changed. Please reopen the membership page.",
          });
        }
      } else {
        application = await Membership.create({ ...record, user: req.user._id });
      }

      // The application is saved. A problem with the tidying up below must not
      // tell the applicant that submitting failed.
      try {
        if (feePayment) {
          await MembershipFeePayment.updateOne(
            { _id: feePayment._id },
            { $set: { application: application._id } }
          );
        }
        await MembershipDraft.deleteOne({ user: req.user._id });
        await Notification.create({
          user: req.user._id,
          type: "membership",
          title: resubmitting
            ? "Membership Application Resubmitted"
            : "Membership Application Submitted",
          message:
            "Your membership application has been submitted and is awaiting review.",
        });
      } catch (cleanupError) {
        console.error("After membership submission:", cleanupError);
      }

      res.status(201).json(applicantView(application));
    } catch (err) {
      console.error("Submit membership error:", err);
      res.status(500).json({ message: err.message });
    }
  }
);

export default router;
