import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import request from "../utils/api";

const SAVE_DELAY_MS = 1200;
const IMAGE_FIELDS = ["passportPhoto", "signature"];
const NO_IMAGES = { passportPhotoUrl: "", signatureUrl: "" };

/**
 * Saves the membership form to the server while it is being filled in.
 *
 * Only fields the applicant changed are sent, so an old tab left open cannot
 * wipe answers saved from another device. Saves run one at a time, in order.
 */
export default function useMembershipDraft({ token, form, step, maxStep, onAlreadySubmitted }) {
  const [status, setStatus] = useState("idle"); // idle | saving | saved | error
  const [savedAt, setSavedAt] = useState(null);
  const [images, setImages] = useState(NO_IMAGES);
  const [changes, setChanges] = useState(0);

  const latest = useRef({});
  latest.current = { token, form, step, maxStep, onAlreadySubmitted };

  const dirty = useRef(new Set()); // changed fields not yet saved
  const unsaved = useRef(false); // anything (including the step) not yet saved
  const ready = useRef(false); // true once the saved draft has been loaded
  const paused = useRef(false);
  const queue = useRef(Promise.resolve(true));
  const version = useRef(0);

  const hydrate = useCallback((draft) => {
    dirty.current.clear();
    unsaved.current = false;
    paused.current = false;
    ready.current = true;
    setImages({
      passportPhotoUrl: draft?.passportPhotoUrl || "",
      signatureUrl: draft?.signatureUrl || "",
    });
    setSavedAt(draft?.updatedAt || null);
    setStatus(draft ? "saved" : "idle");
  }, []);

  /** Call whenever the applicant changes a field or moves between steps. */
  const touch = useCallback((field) => {
    if (field) dirty.current.add(field);
    unsaved.current = true;
    version.current += 1;
    setChanges(version.current);
  }, []);

  const send = useCallback(async () => {
    if (!ready.current || paused.current) return false;

    const { token: authToken, form: values, step: at, maxStep: furthest } = latest.current;
    const sentVersion = version.current;
    const fields = [...dirty.current];

    const body = new FormData();
    body.append("step", at);
    body.append("maxStep", furthest);
    fields.forEach((field) => {
      const value = values[field];
      if (IMAGE_FIELDS.includes(field)) {
        if (value) body.append(field, value);
      } else {
        body.append(field, String(value));
      }
    });

    setStatus("saving");
    try {
      const { draft } = await request("/membership/draft", {
        method: "PUT",
        token: authToken,
        body,
        isFormData: true,
      });
      fields.forEach((field) => {
        // Keep it marked if it changed again while this save was running.
        if (latest.current.form[field] === values[field]) dirty.current.delete(field);
      });
      if (version.current === sentVersion) unsaved.current = false;
      setImages({
        passportPhotoUrl: draft.passportPhotoUrl,
        signatureUrl: draft.signatureUrl,
      });
      setSavedAt(draft.updatedAt);
      setStatus("saved");
      return true;
    } catch (err) {
      setStatus("error");
      if (err.code === "ALREADY_SUBMITTED") {
        paused.current = true;
        unsaved.current = false;
        latest.current.onAlreadySubmitted?.();
      }
      return false;
    }
  }, []);

  /** Saves now. Resolves true only when the server has stored it. */
  const saveNow = useCallback(() => {
    queue.current = queue.current.then(send);
    return queue.current;
  }, [send]);

  // Save shortly after the applicant stops typing.
  useEffect(() => {
    if (!changes) return undefined;
    const timer = setTimeout(saveNow, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [changes, saveNow]);

  // Also save when the tab is hidden, the connection returns or the applicant
  // moves to another page, and warn before closing with unsaved changes.
  useEffect(() => {
    const flush = () => {
      if (unsaved.current && !paused.current) saveNow();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onBeforeUnload = (e) => {
      if (!unsaved.current || paused.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", flush);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", flush);
      window.removeEventListener("beforeunload", onBeforeUnload);
      flush();
    };
  }, [saveNow]);

  const pause = useCallback(async () => {
    paused.current = true;
    await queue.current;
  }, []);

  const resume = useCallback(() => {
    paused.current = false;
  }, []);

  /** The application was submitted: nothing left to save. */
  const finish = useCallback(() => {
    paused.current = true;
    unsaved.current = false;
    dirty.current.clear();
  }, []);

  return useMemo(
    () => ({ status, savedAt, images, hydrate, touch, saveNow, pause, resume, finish }),
    [status, savedAt, images, hydrate, touch, saveNow, pause, resume, finish],
  );
}
