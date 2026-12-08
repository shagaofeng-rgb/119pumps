"use client";

import { useRef, useState, type FormEvent } from "react";
import {
  inquiryLengths, inquiryReference, otherProduct,
  type InquiryFieldErrors, type InquiryOptionGroup, type InquiryResponse,
} from "@/lib/inquiry-fields";

type Props = {
  endpoint: string;
  options: InquiryOptionGroup[];
  initialProduct?: string;
  unknownProduct?: boolean;
};

type FailedInquiry = Extract<InquiryResponse, { ok: false }>;
const networkFailure: FailedInquiry = {
  ok: false,
  error: "We couldn’t confirm your enquiry. Your details are still in the form. Please try again.",
};

export function InquiryFields({ endpoint, options, initialProduct = "", unknownProduct = false }: Props) {
  const [product, setProduct] = useState(initialProduct);
  const [outcome, setOutcome] = useState<InquiryResponse>();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const started = useRef(false);
  const fields = outcome?.ok === false ? outcome.fields : undefined;
  const showModelHelp = unknownProduct && !product;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    document.dispatchEvent(new CustomEvent("pumps-inquiry", { detail: "form_submit_attempt" }));
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    setOutcome(undefined);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      const result = await response.json() as InquiryResponse;
      if (response.ok && result?.ok === true && inquiryReference.test(result.reference)) {
        setOutcome(result);
      } else {
        document.dispatchEvent(new CustomEvent("pumps-inquiry", { detail: "form_submit_error" }));
        setOutcome(result?.ok === false && typeof result.error === "string" ? result : networkFailure);
      }
    } catch {
      document.dispatchEvent(new CustomEvent("pumps-inquiry", { detail: "form_submit_error" }));
      setOutcome(networkFailure);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function fieldError(name: keyof InquiryFieldErrors) {
    return fields?.[name] && <span className="field-error" id={`inquiry-error-${name}`}>{fields[name]}</span>;
  }

  return <>
    <div className={outcome?.ok ? "inquiry-receipt" : undefined} role="status">
      {outcome?.ok && <><h3>Enquiry received</h3><p>Your reference is <strong>{outcome.reference}</strong>.</p>
        <p>Keep this reference for follow-up.</p></>}
    </div>
    {outcome?.ok ? <button className="btn" type="button" onClick={() => { setOutcome(undefined); setProduct(initialProduct); }}>
      Send another enquiry
    </button> : <form className="rfq-fields" method="post" action={endpoint} onSubmit={submit} aria-busy={pending}
      onInput={() => {
        if (started.current) return;
        started.current = true;
        document.dispatchEvent(new CustomEvent("pumps-inquiry", { detail: "form_start" }));
      }}>
      <noscript><p className="notice">Enable JavaScript to send an online enquiry.</p></noscript>
      <label>Product / model
        <select name="product" value={product} onChange={(event) => setProduct(event.target.value)} required
          aria-invalid={!!fields?.product}
          aria-describedby={fields?.product ? "inquiry-error-product" : showModelHelp ? "inquiry-model-help" : undefined}>
          <option value="">Choose a product</option>
          <option value={otherProduct}>Not sure / other model</option>
          {options.map(({ category, choices }) => <optgroup key={category} label={category}>
            {choices.map(({ path, label }) => <option key={path} value={path}>{label}</option>)}
          </optgroup>)}
        </select>
        {fieldError("product")}
      </label>
      {showModelHelp && <p className="fine inquiry-model-help" id="inquiry-model-help">
        Choose the model from the catalog or select Not sure / other model.
      </p>}
      {product === otherProduct && <label>Model name (optional)
        <input name="otherModel" placeholder="Enter the model if known" maxLength={inquiryLengths.otherModel}
          aria-invalid={!!fields?.otherModel} aria-describedby={fields?.otherModel ? "inquiry-error-otherModel" : undefined} />
        {fieldError("otherModel")}
      </label>}
      <label>Work email
        <input name="email" type="email" autoComplete="email" placeholder="name@example.com" required maxLength={inquiryLengths.email}
          aria-invalid={!!fields?.email} aria-describedby={fields?.email ? "inquiry-error-email" : undefined} />
        {fieldError("email")}
      </label>
      <label>Project requirements
        <textarea name="requirements" rows={4} required maxLength={inquiryLengths.requirements}
          placeholder="Include flow, pressure or head, drive type, destination and quantity if known."
          aria-invalid={!!fields?.requirements} aria-describedby={fields?.requirements ? "inquiry-error-requirements" : undefined} />
        {fieldError("requirements")}
      </label>
      {outcome?.ok === false && <p className="inquiry-error" role="alert">{outcome.error}</p>}
      <button className="btn primary" type="submit" disabled={pending}>{pending ? "Submitting…" : "Submit enquiry"}</button>
      <p className="fine">We use your email and project details to respond to your enquiry.</p>
    </form>}
  </>;
}
