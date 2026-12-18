"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { useAuthCopy } from "@/components/auth/AuthFrame";
import { Form } from "@/components/ui/form";
import { requestPatientOtp, verifyPatientOtp } from "@/lib/actions/patient-auth.actions";
import { UserFormValidation } from "@/lib/validation";

import "react-phone-number-input/style.css";
import CustomFormField, { FormFieldType } from "../CustomFormField";
import SubmitButton from "../SubmitButton";

export const PatientForm = ({ variant = "legacy" }: { variant?: "legacy" | "night-ward" }) => {
  const router = useRouter();
  const copy = useAuthCopy();
  const [isLoading, setIsLoading] = useState(false);
  const [submissionError, setSubmissionError] = useState("");
  const [otpTokenId, setOtpTokenId] = useState("");
  const [otpEmail, setOtpEmail] = useState("");
  const [otp, setOtp] = useState("");
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  const form = useForm<z.infer<typeof UserFormValidation>>({
    resolver: zodResolver(UserFormValidation),
    defaultValues: { name: "", email: "", phone: "" },
  });

  const sendVerificationCode = async () => {
    const valid = await form.trigger(["name", "email", "phone"]);
    if (!valid) return;
    setIsLoading(true);
    setSubmissionError("");
    try {
      const values = form.getValues();
      const result = await requestPatientOtp({ name: values.name, email: values.email, phone: values.phone });
      if (!result.success) {
        setSubmissionError(result.error);
        return;
      }
      setOtpTokenId(result.tokenId);
      setOtpEmail(result.email);
      setOtp("");
    } catch {
      setSubmissionError("We could not send your verification code. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const onSubmit = async (values: z.infer<typeof UserFormValidation>) => {
    if (!otpTokenId) {
      await sendVerificationCode();
      return;
    }
    if (!/^\d{6}$/.test(otp)) {
      setSubmissionError("Enter the six-digit verification code.");
      return;
    }
    setIsLoading(true);
    setSubmissionError("");
    try {
      const result = await verifyPatientOtp({ tokenId: otpTokenId, code: otp, name: values.name, phone: values.phone });
      if (!result.success) {
        setSubmissionError(result.error);
        return;
      }
      router.push(`/patients/${result.userId}/register`);
    } catch {
      setSubmissionError("We could not verify your account. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendCode = async () => {
    setOtpTokenId("");
    setOtp("");
    await sendVerificationCode();
  };

  const updateOtp = (index: number, rawValue: string) => {
    const digits = rawValue.replace(/\D/g, "");
    if (digits.length > 1) {
      const value = digits.slice(0, 6);
      setOtp(value);
      otpRefs.current[Math.min(value.length, 5)]?.focus();
      return;
    }
    const next = otp.padEnd(6, " ").split("");
    next[index] = digits.slice(-1) || " ";
    setOtp(next.join("").replace(/\s+$/, ""));
    if (digits && index < 5) otpRefs.current[index + 1]?.focus();
  };

  if (variant === "night-ward") {
    return (
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="authv2-form" noValidate>
          {!otpTokenId ? (
            <>
              <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="name" label={copy.fullName} placeholder={copy.fullName} />
              <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="email" label={copy.email} placeholder="you@example.com" />
              <CustomFormField fieldType={FormFieldType.PHONE_INPUT} control={form.control} name="phone" label={copy.phone} placeholder="+254 7XX XXX XXX" />
              {submissionError && <p className="authv2-error" role="alert" aria-live="polite">{submissionError}</p>}
              <button className="authv2-primary" type="submit" disabled={isLoading}>{isLoading ? copy.sending : copy.continue}</button>
            </>
          ) : (
            <>
              <div className="authv2-code-intro"><p className="authv2-code-title">{copy.codeTitle}</p><p>{copy.codeDescription}</p><strong>{otpEmail}</strong></div>
              <label id="patient-otp-label" className="authv2-label">{copy.codeLabel}</label>
              <div className="authv2-code-grid" role="group" aria-labelledby="patient-otp-label" aria-describedby="patient-otp-help patient-otp-error">
                {Array.from({ length: 6 }, (_, index) => (
                  <input key={index} ref={(element) => { otpRefs.current[index] = element; }} type="text" inputMode="numeric" autoComplete={index === 0 ? "one-time-code" : "off"} maxLength={index === 0 ? 6 : 1} value={otp[index] || ""} aria-label={`${copy.digit} ${index + 1} ${copy.of} 6`}
                    onChange={(event) => updateOtp(index, event.currentTarget.value)}
                    onPaste={(event) => {
                      event.preventDefault();
                      const digits = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6 - index);
                      const next = otp.padEnd(6, " ").split("");
                      for (let position = 0; position < digits.length; position += 1) next[index + position] = digits[position];
                      setOtp(next.join("").replace(/\s+$/, ""));
                      otpRefs.current[Math.min(index + digits.length, 5)]?.focus();
                    }}
                    onKeyDown={(event) => { if (event.key === "Backspace" && !event.currentTarget.value && index > 0) otpRefs.current[index - 1]?.focus(); }}
                    className="authv2-code-cell"
                  />
                ))}
              </div>
              <p id="patient-otp-help" className="authv2-field-hint">{copy.codeHelp}</p>
              {submissionError && <p id="patient-otp-error" className="authv2-error" role="alert" aria-live="polite">{submissionError}</p>}
              <button className="authv2-primary" type="submit" disabled={isLoading}>{isLoading ? copy.verifying : copy.continue}</button>
              <div className="authv2-form-actions">
                <button className="authv2-text-button" type="button" onClick={() => { setOtpTokenId(""); setOtp(""); setSubmissionError(""); }}>{copy.back}</button>
                <button className="authv2-text-button" type="button" onClick={handleResendCode} disabled={isLoading}>{copy.resend}</button>
              </div>
            </>
          )}
        </form>
      </Form>
    );
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="flex-1 space-y-6">
        <section className="mb-12 space-y-4"><h1 className="header">Hi there 👋</h1><p className="text-dark-700">Get started with appointments.</p></section>
        <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="name" label="Full name" placeholder="John Doe" iconSrc="/assets/icons/user.svg" iconAlt="user" />
        <CustomFormField fieldType={FormFieldType.INPUT} control={form.control} name="email" label="Email" placeholder="johndoe@gmail.com" iconSrc="/assets/icons/email.svg" iconAlt="email" />
        <CustomFormField fieldType={FormFieldType.PHONE_INPUT} control={form.control} name="phone" label="Phone number" placeholder="(555) 123-4567" />
        {otpTokenId && <section className="space-y-3"><div><p className="text-dark-700 text-sm">We sent a six-digit verification code to:</p><p className="font-medium">{otpEmail}</p></div><label htmlFor="patient-otp" className="text-14-medium">Verification code</label><input id="patient-otp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Enter 6-digit code" className="shad-input w-full" aria-describedby="otp-help" /><p id="otp-help" className="text-dark-700 text-xs">The code expires after 15 minutes.</p><button type="button" onClick={handleResendCode} disabled={isLoading} className="text-green-500 text-sm underline disabled:opacity-50">Resend verification code</button></section>}
        {submissionError && <p role="alert" aria-live="polite" className="text-red-500 text-sm">{submissionError}</p>}
        <SubmitButton isLoading={isLoading}>{otpTokenId ? "Verify code and continue" : "Get Started"}</SubmitButton>
      </form>
    </Form>
  );
};
